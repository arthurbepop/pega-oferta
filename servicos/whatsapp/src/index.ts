/**
 * Servico local de WhatsApp do pega-oferta (Baileys por QR Code) - v3.0 Multi-Instancia
 *
 * - Suporta multiplas contas/numeros de WhatsApp simultaneos ("principal" em .sessao/, extras em .sessao-<id>/)
 * - Cache de grupos em memoria por instancia (TTL 5 min + pre-aquecimento ao conectar) -> abertura instantanea!
 * - Persiste grupos espelhados em .espelho.json e registro de instancias em .instancias.json
 * - GET  /status           -> estado da principal + lista completa de instancias
 * - GET  /grupos           -> lista grupos em cache (?instancia=principal|todas|<id>&forcar=1)
 * - GET  /convite?jid=...  -> gera/le link de convite do grupo (se admin)
 * - POST /conectar         -> conecta instancia existente ou cria nova ({ nova: true, nome })
 * - POST /desconectar      -> encerra sessao de uma instancia ({ instancia })
 * - POST /espelho          -> salva lista de grupos espelhados
 * - POST /enviar           -> envia texto (ou foto + legenda) pela instancia escolhida
 * - GET  /canal?link=...    -> (fork) JID de um canal do WhatsApp a partir do link, para virar destino
 */
import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  isJidGroup,
  S_WHATSAPP_NET,
  useMultiFileAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import { criarFilaFifo, escreverJsonAtomico, validarIdInstancia } from "./helpers.js";

const HOST = process.env.WHATSAPP_HOST || "127.0.0.1";
const PORT = Number(process.env.WHATSAPP_PORT) || 4320;
const APP_URL = (process.env.APP_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const ESPELHO_FILE = path.resolve(process.cwd(), ".espelho.json");
const INSTANCIAS_FILE = path.resolve(process.cwd(), ".instancias.json");
const CACHE_GRUPOS_TTL_MS = 5 * 60_000;

/**
 * Segredo compartilhado com o painel (dados/segredo-interno na raiz do projeto).
 * Autentica os pedidos que chegam aqui e as chamadas que este servico faz ao painel.
 */
function dirDados(): string {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const dir = process.env.PEGA_DADOS_DIR || path.join(raiz, "dados");
  fsSync.mkdirSync(dir, { recursive: true });
  return dir;
}

function lerSegredoInterno(): string {
  const doEnv = (process.env.PEGA_SEGREDO_INTERNO || "").trim();
  if (doEnv) return doEnv;
  const dir = dirDados();
  const arquivo = path.join(dir, "segredo-interno");
  for (let i = 0; i < 5; i++) {
    try {
      const lido = fsSync.readFileSync(arquivo, "utf8").trim();
      if (lido) return lido;
    } catch {
      /* ainda nao existe */
    }
    const novo = crypto.randomBytes(32).toString("hex");
    const tmp = `${arquivo}.${process.pid}.${Date.now()}.tmp`;
    try {
      fsSync.writeFileSync(tmp, novo, { mode: 0o600 });
      fsSync.linkSync(tmp, arquivo);
      return novo;
    } catch {
      /* outro processo criou antes */
    } finally {
      try {
        fsSync.unlinkSync(tmp);
      } catch {
        /* ja removido */
      }
    }
  }
  throw new Error(`Nao foi possivel criar ${arquivo}`);
}
const SEGREDO_INTERNO = lerSegredoInterno();
// Token exigido de quem chama este servico: WHATSAPP_TOKEN, ou o segredo interno (padrao).
const TOKEN = (process.env.WHATSAPP_TOKEN || "").trim() || SEGREDO_INTERNO;
const CABECALHOS_PAINEL = { "Content-Type": "application/json", "x-pega-segredo": SEGREDO_INTERNO };

function tokenConfere(recebido: string | string[] | undefined): boolean {
  if (typeof recebido !== "string" || !recebido) return false;
  const a = crypto.createHash("sha256").update(recebido).digest();
  const b = crypto.createHash("sha256").update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

type Estado = "desconectado" | "aguardando_qr" | "reconectando" | "conectado";

interface GrupoInfo {
  jid: string;
  nome: string;
  participantes: number;
  espelhando: boolean;
  souAdmin: boolean;
  instancia: string;
  instancia_nome: string;
  numero: string | null;
}

interface InstanciaWa {
  id: string;
  nome: string;
  sessaoDir: string;
  sock: WASocket | null;
  estado: Estado;
  qrDataUrl: string | null;
  numero: string | null;
  iniciando: boolean;
  gruposCache: GrupoInfo[];
  gruposCacheEm: number;
  buscandoGrupos: Promise<GrupoInfo[]> | null;
  /** Quedas seguidas sem reabrir: define a espera da proxima tentativa. */
  tentativas: number;
  /** Quedas seguidas por sessao ruim (so apaga a sessao se insistir). */
  sessaoRuim: number;
  reconexao: ReturnType<typeof setTimeout> | null;
  vigia: ReturnType<typeof setInterval> | null;
  /** Motivo da ultima queda, para a tela e o log. */
  ultimaQueda: string;
  /** "Saiu pelo celular" seguidos: so apaga a sessao se repetir (o 401 as vezes e passageiro). */
  saidas: number;
  /** Desde quando esta tentando reconectar (0 = conectado ou parado). */
  reconectandoDesde: number;
  /** True quando desconectada manualmente ou durante encerramento do servico (impede ressurreicao). */
  parada: boolean;
}

interface MsgCache {
  id: string;
  jid: string;
  texto: string;
  timestampMs: number;
}

const logger = pino({ level: "silent" });
const instancias = new Map<string, InstanciaWa>();
const enviadosIds = new Set<string>();
const processadosIds = new Set<string>();
const nomesGrupos = new Map<string, string>();
const historicoGrupos = new Map<string, MsgCache[]>();
const LIMITE_IDS = 20_000;

/** Guarda o id e esquece os mais antigos (Set mantem a ordem de insercao). */
function lembrarId(conjunto: Set<string>, id: string) {
  conjunto.add(id);
  if (conjunto.size > LIMITE_IDS) {
    for (const antigo of conjunto) {
      conjunto.delete(antigo);
      if (conjunto.size <= LIMITE_IDS * 0.8) break;
    }
  }
}

function dirDaInstancia(id: string): string {
  const valido = validarIdInstancia(id);
  if (!valido) throw new Error(`ID de instancia invalido: ${id}`);
  return valido === "principal"
    ? path.resolve(process.cwd(), ".sessao")
    : path.resolve(process.cwd(), `.sessao-${valido}`);
}

function criarRegistroInstancia(id: string, nome?: string): InstanciaWa {
  const existente = instancias.get(id);
  if (existente) {
    if (nome?.trim()) existente.nome = nome.trim();
    return existente;
  }
  const inst: InstanciaWa = {
    id,
    nome: nome?.trim() || (id === "principal" ? "WhatsApp Principal" : `WhatsApp ${instancias.size + 1}`),
    sessaoDir: dirDaInstancia(id),
    sock: null,
    estado: "desconectado",
    qrDataUrl: null,
    numero: null,
    iniciando: false,
    gruposCache: [],
    gruposCacheEm: 0,
    buscandoGrupos: null,
    tentativas: 0,
    sessaoRuim: 0,
    reconexao: null,
    vigia: null,
    ultimaQueda: "",
    saidas: 0,
    reconectandoDesde: 0,
    parada: false,
  };
  instancias.set(id, inst);
  return inst;
}

function carregarInstanciasSalvas() {
  criarRegistroInstancia("principal", "WhatsApp Principal");
  try {
    if (fsSync.existsSync(INSTANCIAS_FILE)) {
      const parsed = JSON.parse(fsSync.readFileSync(INSTANCIAS_FILE, "utf8")) as Array<{
        id: string;
        nome: string;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.id) criarRegistroInstancia(item.id, item.nome);
        }
      }
    }
  } catch {
    /* ignora arquivo corrompido */
  }
}

async function salvarInstancias() {
  const lista = Array.from(instancias.values()).map((i) => ({ id: i.id, nome: i.nome }));
  await escreverJsonAtomico(INSTANCIAS_FILE, lista);
}

function guardarNoHistorico(item: MsgCache) {
  const lista = historicoGrupos.get(item.jid) || [];
  if (lista.some((x) => x.id === item.id)) return;
  lista.push(item);
  if (lista.length > 200) lista.splice(0, lista.length - 200);
  historicoGrupos.set(item.jid, lista);
}

function extrairTextoMsg(msg: { message?: Record<string, unknown> | null }): string {
  const m = msg.message as
    | {
        conversation?: string;
        extendedTextMessage?: { text?: string };
        imageMessage?: { caption?: string };
        videoMessage?: { caption?: string };
      }
    | null
    | undefined;
  return (
    m?.conversation ||
    m?.extendedTextMessage?.text ||
    m?.imageMessage?.caption ||
    m?.videoMessage?.caption ||
    ""
  ).trim();
}

function extrairTimestampMs(raw: unknown): number {
  if (typeof raw === "number" && raw > 0) return raw > 1e12 ? raw : raw * 1000;
  if (typeof raw === "bigint") {
    const n = Number(raw);
    return n > 1e12 ? n : n * 1000;
  }
  if (raw && typeof raw === "object" && "low" in (raw as Record<string, unknown>)) {
    const n = Number((raw as { low: number }).low);
    return n > 0 ? n * 1000 : Date.now();
  }
  return Date.now();
}

function detectarLojaRapida(texto: string): string {
  const t = texto.toLowerCase();
  if (t.includes("amazon") || t.includes("amzn")) return "amazon";
  if (t.includes("mercado livre") || t.includes("mercadolivre") || t.includes("meli") || /\bml\b/.test(t))
    return "mercadolivre";
  if (t.includes("shopee") || t.includes("shope.ee")) return "shopee";
  if (t.includes("aliexpress")) return "aliexpress";
  if (t.includes("magalu") || t.includes("kabum")) return "awin";
  return "";
}

const filaEspelho = criarFilaFifo<MsgCache>({
  maxItens: 300,
  concorrencia: 2,
  chave: (item) => item.id,
  processar: processarMensagemGrupoEspelhado,
});

function enfileirarMensagemEspelhada(item: MsgCache, ignorarAntigas = false) {
  if (processadosIds.has(item.id)) return;
  if (ignorarAntigas && Date.now() - item.timestampMs > 3 * 60 * 60_000) return;
  filaEspelho.enfileirar(item);
}

async function processarMensagemGrupoEspelhado(item: MsgCache) {
  if (processadosIds.has(item.id)) return;
  const nomeGrupo = nomesGrupos.get(item.jid) || item.jid;
  const origemLabel = `WhatsApp · ${nomeGrupo}`;
  const texto = item.texto;
  const criadoEm = new Date(item.timestampMs).toISOString();

  const pareceExpirado = /(?:esgotou|acabou|expirou|encerrad[oa]|j[aá]\s+era|sem\s+estoque|n[aã]o\s+funciona\s+mais)/i.test(texto);
  const pareceAcabando = /(?:acabando|[uú]ltimas?\s+unidades?|pouco\s+estoque|quase\s+acabando|corra\s+que\s+acaba)/i.test(texto);
  if (pareceExpirado || pareceAcabando) {
    await fetch(`${APP_URL}/api/cupons/status-auto`, {
      method: "POST",
      headers: CABECALHOS_PAINEL,
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        texto,
        status: pareceExpirado ? "expirado" : "acabando",
        loja: detectarLojaRapida(texto),
      }),
    }).catch(() => {});
  }

  const temLink = /https?:\/\//i.test(texto);
  const temPistaCupom =
    /(?:cupom|cupons|c[oó]digo|desconto|off\b|meli|shopee|amazon|aliexpress)/i.test(texto) ||
    /\b[A-Z]{3,}[0-9]{1,}[A-Z0-9]*\b/.test(texto);

  let okEnvio = true;
  if (temLink) {
    const r = await fetch(`${APP_URL}/api/v1/ofertas`, {
      method: "POST",
      headers: CABECALHOS_PAINEL,
      signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({
        texto,
        disparar: false,
        origem_label: origemLabel,
        criado_em: criadoEm,
      }),
    }).catch(() => null);
    if (!r || !r.ok) okEnvio = false;
  }

  if (temPistaCupom) {
    const r = await fetch(`${APP_URL}/api/cupons/capturar`, {
      method: "POST",
      headers: CABECALHOS_PAINEL,
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        texto,
        origem_label: origemLabel,
      }),
    }).catch(() => null);
    if (!r || !r.ok) okEnvio = false;
  }

  if (okEnvio) lembrarId(processadosIds, item.id);
}

async function importarHistoricoGrupo(jid: string): Promise<number> {
  const lista = historicoGrupos.get(jid) || [];
  let importadas = 0;
  for (const item of lista) {
    if (processadosIds.has(item.id)) continue;
    await processarMensagemGrupoEspelhado(item);
    importadas++;
  }
  return importadas;
}

function carregarEspelho(): Set<string> {
  const set = new Set<string>(
    (process.env.ESPELHO_GRUPOS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  try {
    if (fsSync.existsSync(ESPELHO_FILE)) {
      const parsed = JSON.parse(fsSync.readFileSync(ESPELHO_FILE, "utf8")) as string[];
      if (Array.isArray(parsed)) {
        for (const j of parsed) if (typeof j === "string" && j.trim()) set.add(j.trim());
      }
    }
  } catch {
    /* ignora arquivo corrompido */
  }
  return set;
}

const gruposEspelhados = carregarEspelho();

async function salvarEspelho() {
  await escreverJsonAtomico(ESPELHO_FILE, [...gruposEspelhados]);
}

function normalizarNumero(id?: string | null): string {
  if (!id) return "";
  return id.split(":")[0]!.split("@")[0]!.replace(/\D/g, "");
}

function mesmoNumero(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.startsWith("55") && b.startsWith("55") && a.slice(0, 4) === b.slice(0, 4)) {
    return a.slice(-8) === b.slice(-8);
  }
  return false;
}

async function atualizarCacheGrupos(inst: InstanciaWa, forcar = false): Promise<GrupoInfo[]> {
  if (!inst.sock || inst.estado !== "conectado") {
    return inst.gruposCache;
  }
  const agora = Date.now();
  if (!forcar && inst.gruposCache.length > 0 && agora - inst.gruposCacheEm < CACHE_GRUPOS_TTL_MS) {
    return inst.gruposCache.map((g) => ({ ...g, espelhando: gruposEspelhados.has(g.jid) }));
  }
  if (inst.buscandoGrupos) {
    return inst.buscandoGrupos;
  }

  const sockAtual = inst.sock;
  inst.buscandoGrupos = (async () => {
    try {
      const mapa = await sockAtual.groupFetchAllParticipating();
      const meuNum = normalizarNumero(sockAtual.user?.id);
      const meuLid = normalizarNumero((sockAtual.user as { lid?: string } | undefined)?.lid);

      const grupos: GrupoInfo[] = Object.values(mapa)
        .map((g) => {
          if (g.id && g.subject) nomesGrupos.set(g.id, g.subject);
          const ownerNum = normalizarNumero(g.owner);
          const ownerPn = normalizarNumero((g as { ownerPn?: string }).ownerPn);
          const souAdmin =
            mesmoNumero(meuNum, ownerNum) ||
            mesmoNumero(meuNum, ownerPn) ||
            (meuLid && ownerNum === meuLid) ||
            (g.participants || []).some((p) => {
              const pObj = p as {
                id?: string;
                jid?: string;
                lid?: string;
                phoneNumber?: string;
                admin?: string | null;
              };
              const candidatos = [
                normalizarNumero(pObj.id),
                normalizarNumero(pObj.jid),
                normalizarNumero(pObj.lid),
                normalizarNumero(pObj.phoneNumber),
              ].filter(Boolean);
              const bate = candidatos.some(
                (c) => mesmoNumero(meuNum, c) || (meuLid && c === meuLid)
              );
              return bate && (p.admin === "admin" || p.admin === "superadmin");
            });

          return {
            jid: g.id,
            nome: g.subject || g.id,
            participantes: g.participants?.length ?? 0,
            espelhando: gruposEspelhados.has(g.id),
            souAdmin: Boolean(souAdmin),
            instancia: inst.id,
            instancia_nome: inst.nome,
            numero: inst.numero,
          };
        })
        .sort((a, b) => Number(b.souAdmin) - Number(a.souAdmin) || b.participantes - a.participantes);

      inst.gruposCache = grupos;
      inst.gruposCacheEm = Date.now();
      return grupos;
    } catch {
      return inst.gruposCache;
    } finally {
      inst.buscandoGrupos = null;
    }
  })();

  return inst.buscandoGrupos;
}

function agora() {
  return new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/**
 * Historico de quedas em dados/whatsapp-quedas.log (so data, numero da conexao e motivo; nada de
 * mensagem ou sessao). Quando o WhatsApp cair de novo, o motivo exato fica registrado aqui.
 */
const LOG_QUEDAS = path.join(dirDados(), "whatsapp-quedas.log");
function registrar(inst: InstanciaWa | null, texto: string) {
  const linha = `[whatsapp${inst ? `:${inst.id}` : ""}] ${agora()} ${texto}`;
  console.log(linha);
  try {
    if (fsSync.existsSync(LOG_QUEDAS) && fsSync.statSync(LOG_QUEDAS).size > 512 * 1024) {
      const resto = fsSync.readFileSync(LOG_QUEDAS, "utf8").slice(-256 * 1024);
      fsSync.writeFileSync(LOG_QUEDAS, resto.slice(resto.indexOf("\n") + 1), { mode: 0o600 });
    }
    fsSync.appendFileSync(LOG_QUEDAS, linha + "\n", { mode: 0o600 });
  } catch {
    /* sem log em disco o servico segue igual */
  }
}

/**
 * Versao do WhatsApp Web: busca uma vez (com prazo) e reaproveita. Antes ia no GitHub a cada
 * reconexao, sem prazo; com a rede ruim a reconexao ficava parada esperando.
 */
let versaoWa: [number, number, number] | undefined;
let versaoWaEm = 0;
async function versaoWhatsApp() {
  if (versaoWa && Date.now() - versaoWaEm < 6 * 60 * 60_000) return versaoWa;
  const r = await comPrazo(fetchLatestBaileysVersion(), 8_000, "versao").catch(() => null);
  if (r?.version) {
    versaoWa = r.version as [number, number, number];
    versaoWaEm = Date.now();
  }
  return versaoWa;
}

const MOTIVOS: Record<number, string> = {
  [DisconnectReason.connectionClosed]: "conexao fechada pelo WhatsApp",
  [DisconnectReason.connectionLost]: "conexao perdida (rede ou computador dormiu)",
  [DisconnectReason.connectionReplaced]: "a mesma sessao abriu em outro lugar",
  [DisconnectReason.loggedOut]: "desconectado pelo celular",
  [DisconnectReason.badSession]: "sessao com erro",
  [DisconnectReason.restartRequired]: "o WhatsApp pediu para reiniciar",
  [DisconnectReason.multideviceMismatch]: "multi-dispositivo recusado",
  [DisconnectReason.forbidden]: "acesso recusado",
  [DisconnectReason.unavailableService]: "servico do WhatsApp indisponivel",
};

let encerrandoServico = false;

/** Para uma instancia limpando timers, listeners e socket para evitar vazamento ou ressurreicao. */
async function pararInstancia(inst: InstanciaWa, fazerLogout = false) {
  inst.parada = true;
  if (inst.reconexao) {
    clearTimeout(inst.reconexao);
    inst.reconexao = null;
  }
  if (inst.vigia) {
    clearInterval(inst.vigia);
    inst.vigia = null;
  }
  const s = inst.sock;
  inst.sock = null;
  inst.iniciando = false;
  inst.estado = "desconectado";
  inst.qrDataUrl = null;
  inst.reconectandoDesde = 0;
  if (s) {
    try {
      if (fazerLogout) await comPrazo(s.logout(), 5_000, "logout timeout").catch(() => {});
      else s.end(new Error("encerrado"));
    } catch {
      /* ignora erro ao fechar socket */
    }
  }
}

/** Espera da proxima tentativa: 2s, 4s, 8s... ate 1 minuto (5 min se a sessao abriu em outro lugar). */
function agendarReconexao(inst: InstanciaWa, motivo: string, esperaMinMs = 0) {
  if (encerrandoServico || inst.parada || !instancias.has(inst.id)) return;
  if (inst.reconexao) clearTimeout(inst.reconexao);
  inst.tentativas++;
  inst.reconectandoDesde ||= Date.now();
  const espera = Math.max(esperaMinMs, Math.min(60_000, 2_000 * 2 ** Math.min(inst.tentativas - 1, 5)));
  registrar(inst, `caiu: ${motivo}. Reconectando em ${Math.round(espera / 1000)}s (tentativa ${inst.tentativas}).`);
  inst.reconexao = setTimeout(() => {
    inst.reconexao = null;
    if (encerrandoServico || inst.parada || !instancias.has(inst.id)) return;
    conectarInstancia(inst.id).catch((e) => {
      registrar(inst, `falha ao reconectar: ${e instanceof Error ? e.message : e}`);
      agendarReconexao(inst, "falha ao abrir a conexao");
    });
  }, espera);
}

/**
 * Vigia da conexao. Pega o socket "zumbi" (parece conectado, mas nada sai), que aparece depois
 * de o computador dormir ou a rede trocar: forca a queda e o reconectar normal assume.
 */
function vigiar(inst: InstanciaWa, s: WASocket) {
  if (inst.vigia) clearInterval(inst.vigia);
  let ultimoTique = Date.now();
  let ultimoPing = Date.now();
  let falhas = 0;
  let pingando = false;
  inst.vigia = setInterval(async () => {
    if (inst.sock !== s) {
      if (inst.vigia) clearInterval(inst.vigia);
      inst.vigia = null;
      return;
    }
    const t = Date.now();
    const pulo = t - ultimoTique;
    ultimoTique = t;
    // O relogio pulou: o computador dormiu. A conexao antiga quase nunca sobrevive.
    if (pulo > 90_000) {
      registrar(inst, `o computador ficou parado ${Math.round(pulo / 60_000)} min; renovando a conexao.`);
      s.end(new Error("computador dormiu")).catch(() => {});
      return;
    }
    if (inst.estado !== "conectado" || pingando || t - ultimoPing < 3 * 60_000) return;
    pingando = true;
    ultimoPing = t;
    try {
      await s.query({ tag: "iq", attrs: { to: S_WHATSAPP_NET, type: "get", xmlns: "w:p" }, content: [{ tag: "ping", attrs: {} }] }, 20_000);
      falhas = 0;
    } catch {
      falhas++;
      if (falhas >= 2 && inst.sock === s) {
        registrar(inst, "o WhatsApp parou de responder; renovando a conexao.");
        s.end(new Error("sem resposta do WhatsApp")).catch(() => {});
      }
    } finally {
      pingando = false;
    }
  }, 30_000);
}

/** Espera a instancia (re)conectar por ate `ms`. Evita falhar o envio no meio de uma reconexao curta. */
async function esperarConexao(inst: InstanciaWa, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (inst.sock && inst.estado === "conectado") return true;
    if (inst.estado === "aguardando_qr") return false;
    await new Promise((r) => setTimeout(r, 500));
  }
  return Boolean(inst.sock && inst.estado === "conectado");
}

function comPrazo<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<T>((_, rej) => {
      timer = setTimeout(() => rej(new Error(msg)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function conectarInstancia(id = "principal", nome?: string) {
  const inst = criarRegistroInstancia(id, nome);
  inst.parada = false;
  await salvarInstancias();
  if (inst.iniciando || (inst.sock && inst.estado !== "desconectado")) return inst;
  inst.iniciando = true;
  try {
    await fs.mkdir(inst.sessaoDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(inst.sessaoDir);
    const version = await versaoWhatsApp();

    const s = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger,
      browser: Browsers.macOS("Desktop"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    inst.sock = s;
    inst.estado = "reconectando";
    inst.reconectandoDesde ||= Date.now();

    s.ev.on("creds.update", saveCreds);

    s.ev.on("connection.update", async (u) => {
      if (inst.sock !== s) return;
      if (u.qr) {
        inst.estado = "aguardando_qr";
        inst.qrDataUrl = await QRCode.toDataURL(u.qr, { margin: 1, width: 320 }).catch(() => null);
      }
      if (u.connection === "open") {
        inst.estado = "conectado";
        if (inst.tentativas > 0) registrar(inst, `voltou depois de ${inst.tentativas} tentativa(s).`);
        inst.tentativas = 0;
        inst.sessaoRuim = 0;
        inst.saidas = 0;
        inst.reconectandoDesde = 0;
        inst.ultimaQueda = "";
        vigiar(inst, s);
        inst.qrDataUrl = null;
        inst.numero = normalizarNumero(s.user?.id) || null;
        console.log(`[whatsapp:${inst.id}] conectado: ${inst.numero ?? "ok"}`);
        // Pre-aquece o cache de grupos assim que conecta (zero espera na UI!)
        atualizarCacheGrupos(inst, true).catch(() => {});
      }
      if (u.connection === "close") {
        if (encerrandoServico || inst.parada || !instancias.has(inst.id)) return;
        const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
          ?.output?.statusCode;
        const erroMsg = (u.lastDisconnect?.error as Error | undefined)?.message || "";
        const motivo = (code && MOTIVOS[code]) || erroMsg || `codigo ${code ?? "?"}`;
        inst.sock = null;
        inst.ultimaQueda = `${agora()}: ${motivo}`;
        if (inst.vigia) clearInterval(inst.vigia);
        inst.vigia = null;
        // "Sessao com erro" (500) e o codigo que a biblioteca da para QUALQUER erro desconhecido do
        // servidor do WhatsApp: nunca apaga a sessao por isso, so reconecta. Apagar exigia ler o QR
        // de novo e era o "desconectou sozinho depois de horas".
        if (code === DisconnectReason.badSession) inst.sessaoRuim++;
        // Saiu pelo celular: confirma com mais uma tentativa antes de apagar (o 401 as vezes e passageiro)
        if (code === DisconnectReason.loggedOut) inst.saidas++;
        if (code === DisconnectReason.loggedOut && inst.saidas >= 2) {
          registrar(inst, `${motivo}: sessao apagada, leia o QR de novo em Conexoes.`);
          await fs.rm(inst.sessaoDir, { recursive: true, force: true });
          inst.estado = "desconectado";
          inst.qrDataUrl = null;
          inst.numero = null;
          inst.gruposCache = [];
          inst.tentativas = 0;
          inst.sessaoRuim = 0;
          inst.saidas = 0;
          inst.reconectandoDesde = 0;
          return;
        }
        inst.estado = "reconectando";
        inst.qrDataUrl = null;
        if (fsSync.existsSync(path.join(inst.sessaoDir, "creds.json"))) {
          // Reiniciar pedido pelo WhatsApp e normal (logo depois do QR): volta na hora
          if (code === DisconnectReason.restartRequired) {
            inst.tentativas = 0;
            if (inst.reconexao) clearTimeout(inst.reconexao);
            inst.reconexao = setTimeout(() => {
              inst.reconexao = null;
              if (encerrandoServico || inst.parada || !instancias.has(inst.id)) return;
              conectarInstancia(inst.id).catch(() => agendarReconexao(inst, "falha ao reiniciar"));
            }, 500);
          } else if (code === DisconnectReason.loggedOut) {
            agendarReconexao(inst, `${motivo} (conferindo antes de apagar a sessao)`, 10_000);
          } else {
            agendarReconexao(inst, motivo, code === DisconnectReason.connectionReplaced ? 5 * 60_000 : 0);
          }
        } else {
          inst.estado = "desconectado";
          inst.reconectandoDesde = 0;
        }
      }
    });

    s.ev.on("messaging-history.set", async ({ messages }) => {
      for (const msg of messages || []) {
        const msgId = msg.key?.id;
        const jid = msg.key?.remoteJid || "";
        if (!msgId || !isJidGroup(jid) || enviadosIds.has(msgId)) continue;
        const texto = extrairTextoMsg(msg as { message?: Record<string, unknown> | null });
        if (!texto) continue;
        const item: MsgCache = {
          id: msgId,
          jid,
          texto,
          timestampMs: extrairTimestampMs(msg.messageTimestamp),
        };
        guardarNoHistorico(item);
        if (gruposEspelhados.has(jid)) {
          enfileirarMensagemEspelhada(item, true);
        }
      }
    });

    s.ev.on("messages.upsert", async ({ messages, type }) => {
      for (const msg of messages) {
        const msgId = msg.key.id;
        if (!msgId || enviadosIds.has(msgId)) continue;
        const jid = msg.key.remoteJid || "";
        const texto = extrairTextoMsg(msg as { message?: Record<string, unknown> | null });
        if (!texto) continue;

        if (!isJidGroup(jid)) {
          if (type !== "notify" || msg.key.fromMe) continue;
          if (/(?:quero|procurando|me\s*avisa|avisa\s*quando|alerta\s*de|buscando)/i.test(texto)) {
            const telefone = normalizarNumero(jid);
            if (telefone) {
              fetch(`${APP_URL}/api/crm/auto`, {
                method: "POST",
                headers: CABECALHOS_PAINEL,
                signal: AbortSignal.timeout(15_000),
                body: JSON.stringify({
                  telefone,
                  nome: msg.pushName || "",
                  texto,
                }),
              }).catch(() => {});
            }
          }
          continue;
        }

        const item: MsgCache = {
          id: msgId,
          jid,
          texto,
          timestampMs: extrairTimestampMs(msg.messageTimestamp),
        };
        guardarNoHistorico(item);
        if (gruposEspelhados.has(jid)) {
          enfileirarMensagemEspelhada(item, false);
        }
      }
    });
  } finally {
    inst.iniciando = false;
  }
  return inst;
}

function resumirInstancia(i: InstanciaWa) {
  return {
    id: i.id,
    nome: i.nome,
    estado: i.estado,
    qr: i.qrDataUrl,
    numero: i.numero,
    grupos_count: i.gruposCache.length,
    ultima_queda: i.ultimaQueda,
  };
}

/** Envio com prazo: se o socket travou, derruba a conexao (o vigia reconecta) em vez de pendurar. */
async function enviarComPrazo(inst: InstanciaWa, jid: string, conteudo: Parameters<WASocket["sendMessage"]>[1]) {
  const s = inst.sock;
  if (!s) throw new Error("O WhatsApp esta reconectando. Tente de novo em instantes.");
  try {
    return await comPrazo(s.sendMessage(jid, conteudo), 60_000, "O WhatsApp nao respondeu ao envio em 60s.");
  } catch (e) {
    if (e instanceof Error && e.message.includes("60s") && inst.sock === s) {
      registrar(inst, "envio travou; renovando a conexao.");
      s.end(new Error("envio travado")).catch(() => {});
    }
    throw e;
  }
}

function resolverInstanciaParaEnvio(idDesejado?: string): InstanciaWa | undefined {
  if (idDesejado && instancias.has(idDesejado)) {
    const chosen = instancias.get(idDesejado)!;
    // Numero escolhido caiu: NAO manda por outro numero (ele pode nem estar no grupo)
    return chosen.sock && chosen.estado === "conectado" ? chosen : undefined;
  }
  const principal = instancias.get("principal");
  if (principal?.sock && principal.estado === "conectado") return principal;
  return Array.from(instancias.values()).find((i) => i.sock && i.estado === "conectado");
}

class ErroHttp extends Error {
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

const LIMITE_JSON_PADRAO_BYTES = 2 * 1024 * 1024;
const LIMITE_JSON_ENVIAR_BYTES = 12 * 1024 * 1024;

async function lerJson(req: http.IncomingMessage, maxBytes = LIMITE_JSON_PADRAO_BYTES): Promise<Record<string, unknown>> {
  const cl = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    req.resume();
    throw new ErroHttp(413, `Payload muito grande (limite: ${maxBytes} bytes).`);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    total += buf.length;
    if (total > maxBytes) {
      req.destroy();
      throw new ErroHttp(413, `Payload muito grande (limite: ${maxBytes} bytes).`);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks, total).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new ErroHttp(400, "JSON invalido.");
  }
}

function responder(res: http.ServerResponse, status: number, dados: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(dados));
}

// ---------- Foto da oferta: so baixa de endereco publico (nada de 127.0.0.1 / rede interna) ----------
const ipsBloqueados = new BlockList();
for (const [r, b] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  ipsBloqueados.addSubnet(r, b, "ipv4");
}
for (const [r, b] of [
  ["::", 96],
  ["::ffff:0:0:0", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  ipsBloqueados.addSubnet(r, b, "ipv6");
}
function ipPrivado(ip: string): boolean {
  const v = ip.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const m4 = v.match(/^(?:::ffff:0:|::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (m4) return ipsBloqueados.check(m4[1], "ipv4");
  const mh = v.match(/^(?:::ffff:0:|::ffff:|::|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mh) {
    const a = parseInt(mh[1], 16), b = parseInt(mh[2], 16);
    return ipsBloqueados.check(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`, "ipv4");
  }
  const t = isIP(v);
  if (t === 4) return ipsBloqueados.check(v, "ipv4");
  if (t === 6) return ipsBloqueados.check(v, "ipv6");
  return true;
}
function parseUrlPublica(url: string): URL | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return null;
  if (isIP(host) && ipPrivado(host)) return null;
  return u;
}
/** Executa 1 salto HTTP/HTTPS pinando o IP validado diretamente no lookup do socket TCP (anti DNS rebinding). */
function baixarSaltoNoSocket(u: URL, maxBytes: number, timeoutMs: number): Promise<{ status: number; location?: string; contentType: string; buf: Buffer | null }> {
  return new Promise((resolve, reject) => {
    const hostLimpo = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const ipLiteral = isIP(hostLimpo);
    const cliente = u.protocol === "https:" ? https : http;
    const reqOpts: https.RequestOptions & { autoSelectFamily?: boolean } = {
      protocol: u.protocol,
      hostname: hostLimpo,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: `${u.pathname}${u.search}`,
      method: "GET",
      timeout: timeoutMs,
      autoSelectFamily: true,
      ...(u.protocol === "https:" && !ipLiteral ? { servername: hostLimpo } : {}),
      lookup: (hostname, opts, cb) => {
        const entregar = (lista: Array<{ address: string; family: number }>) => {
          const familiaPedida = opts && typeof opts === "object" ? opts.family : undefined;
          const filtrados =
            familiaPedida === 4 || familiaPedida === 6
              ? lista.filter((r) => r.family === familiaPedida)
              : lista;
          const candidatos = filtrados.length > 0 ? filtrados : lista;
          if (opts && typeof opts === "object" && opts.all) {
            (cb as (err: NodeJS.ErrnoException | null, addrs: Array<{ address: string; family: number }>) => void)(null, candidatos);
          } else {
            (cb as (err: NodeJS.ErrnoException | null, addr: string, fam: number) => void)(
              null,
              candidatos[0].address,
              candidatos[0].family
            );
          }
        };
        const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
        const tipo = isIP(h);
        if (tipo) {
          if (ipPrivado(h)) return cb(new Error("IP bloqueado") as NodeJS.ErrnoException, "", 0);
          return entregar([{ address: h, family: tipo }]);
        }
        lookup(h, { all: true, verbatim: true })
          .then((ips) => {
            if (!ips.length || !ips.every((r) => !ipPrivado(r.address))) {
              return cb(new Error("IP bloqueado") as NodeJS.ErrnoException, "", 0);
            }
            entregar(ips);
          })
          .catch((err) => cb(err as NodeJS.ErrnoException, "", 0));
      },
    };
    const req = cliente.request(
      reqOpts,
      (res) => {
        const status = res.statusCode || 500;
        const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
        const contentType = String(res.headers["content-type"] || "");
        if (status >= 300 && status < 400 && location) {
          res.resume();
          return resolve({ status, location, contentType, buf: null });
        }
        if (status < 200 || status >= 300 || !contentType.startsWith("image/")) {
          res.resume();
          return resolve({ status, contentType, buf: null });
        }
        const cl = Number(res.headers["content-length"] || 0);
        if (cl > maxBytes) {
          res.destroy();
          return resolve({ status, contentType, buf: null });
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > maxBytes) {
            res.destroy();
            resolve({ status, contentType, buf: null });
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          resolve({ status, contentType, buf: total > 0 && total <= maxBytes ? Buffer.concat(chunks) : null });
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("Timeout")));
    req.on("error", reject);
    req.end();
  });
}
/** Baixa a foto checando cada redirecionamento no proprio socket. null = nao baixa (manda so o texto). */
async function baixarImagemSegura(url: string): Promise<Buffer | null> {
  let atual = url;
  for (let pulo = 0; pulo <= 5; pulo++) {
    const u = parseUrlPublica(atual);
    if (!u) return null;
    try {
      const r = await baixarSaltoNoSocket(u, 8 * 1024 * 1024, 15_000);
      if (r.status >= 300 && r.status < 400 && r.location) {
        atual = new URL(r.location, atual).toString();
        continue;
      }
      return r.buf;
    } catch {
      return null;
    }
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  if (!tokenConfere(req.headers["x-whatsapp-token"])) {
    return responder(res, 401, { erro: "Token invalido." });
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const tipo = String(req.headers["content-type"] || "").toLowerCase();
    if (tipo && !tipo.startsWith("application/json")) {
      return responder(res, 415, { erro: "Envie o corpo como application/json." });
    }
  }

  let urlObj: URL;
  try {
    urlObj = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  } catch {
    return responder(res, 400, { erro: "URL invalida." });
  }
  const rota = urlObj.pathname;

  try {
    if (req.method === "GET" && rota === "/status") {
      const principal = instancias.get("principal") || criarRegistroInstancia("principal");
      const primeiraConectada = resolverInstanciaParaEnvio();
      return responder(res, 200, {
        estado: primeiraConectada?.estado || principal.estado,
        qr: principal.qrDataUrl,
        numero: primeiraConectada?.numero || principal.numero,
        grupos_espelhados: [...gruposEspelhados],
        instancias: Array.from(instancias.values()).map(resumirInstancia),
      });
    }

    if (req.method === "POST" && rota === "/conectar") {
      const body = await lerJson(req);
      let id = String(body.instancia || "").trim();
      const nome = String(body.nome || "").trim();
      if (body.nova === true || !id) {
        id = body.nova === true ? `wa_${Date.now().toString(36)}` : "principal";
      }
      const idValido = validarIdInstancia(id);
      if (!idValido) return responder(res, 400, { erro: "ID de instancia invalido." });
      const inst = await conectarInstancia(idValido, nome || undefined);
      return responder(res, 200, {
        ok: true,
        instancia: resumirInstancia(inst),
        estado: inst.estado,
        qr: inst.qrDataUrl,
      });
    }

    if (req.method === "POST" && rota === "/desconectar") {
      const body = await lerJson(req);
      const idValido = validarIdInstancia(String(body.instancia || "principal"));
      if (!idValido) return responder(res, 400, { erro: "ID de instancia invalido." });
      const inst = instancias.get(idValido);
      if (inst) {
        await pararInstancia(inst, true);
        await fs.rm(inst.sessaoDir, { recursive: true, force: true });
        inst.numero = null;
        inst.gruposCache = [];
        inst.gruposCacheEm = 0;
        inst.tentativas = 0;
        inst.sessaoRuim = 0;
        inst.saidas = 0;
        if (idValido !== "principal") {
          instancias.delete(idValido);
          await salvarInstancias();
        }
      }
      return responder(res, 200, { ok: true, instancia: idValido });
    }

    if (req.method === "GET" && rota === "/grupos") {
      const instParam = (urlObj.searchParams.get("instancia") || "").trim();
      const forcar = urlObj.searchParams.get("forcar") === "1";

      if (instParam && instParam !== "todas") {
        const idValido = validarIdInstancia(instParam);
        if (!idValido) return responder(res, 400, { erro: "ID de instancia invalido." });
        const inst = instancias.get(idValido);
        if (!inst || !inst.sock || inst.estado !== "conectado") {
          return responder(res, 200, { grupos: [] });
        }
        const grupos = await atualizarCacheGrupos(inst, forcar);
        return responder(res, 200, { grupos });
      }

      // Sem parametro ou "todas": junta grupos de todas as instancias conectadas (principal primeiro)
      const conectadas = Array.from(instancias.values()).filter(
        (i) => i.sock && i.estado === "conectado"
      );
      if (conectadas.length === 0) {
        return responder(res, 200, { grupos: [] });
      }
      const listas = await Promise.all(conectadas.map((i) => atualizarCacheGrupos(i, forcar)));
      const vistos = new Set<string>();
      const grupos: GrupoInfo[] = [];
      for (const lista of listas) {
        for (const g of lista) {
          const chave = instParam === "todas" ? `${g.instancia}::${g.jid}` : g.jid;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          grupos.push(g);
        }
      }
      return responder(res, 200, { grupos });
    }

    if (req.method === "GET" && rota === "/convite") {
      const jid = urlObj.searchParams.get("jid") || "";
      const instParam = urlObj.searchParams.get("instancia") || undefined;
      const inst = resolverInstanciaParaEnvio(instParam);
      if (!inst?.sock || !jid) {
        return responder(res, 400, { erro: "WhatsApp desconectado ou JID invalido." });
      }
      try {
        const codigo = await inst.sock.groupInviteCode(jid);
        return responder(res, 200, {
          ok: true,
          link: codigo ? `https://chat.whatsapp.com/${codigo}` : "",
        });
      } catch (e) {
        return responder(res, 403, {
          erro: e instanceof Error ? e.message : "Sem permissao de admin para gerar link de convite.",
        });
      }
    }

    // Fork: resolve o link de um canal do WhatsApp (whatsapp.com/channel/<codigo>) para o JID
    // "<id>@newsletter". Com o JID, o canal vira destino e o /enviar posta nele (precisa ser admin).
    if (req.method === "GET" && rota === "/canal") {
      const bruto = (urlObj.searchParams.get("link") || "").trim();
      const instParam = urlObj.searchParams.get("instancia") || undefined;
      const inst = resolverInstanciaParaEnvio(instParam);
      if (!inst?.sock) return responder(res, 503, { erro: "WhatsApp desconectado. Escaneie o QR Code em Conexoes." });
      const codigo = (bruto.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i) || [])[1] || (/^[A-Za-z0-9_-]{10,}$/.test(bruto) ? bruto : "");
      if (!codigo && !bruto.endsWith("@newsletter")) {
        return responder(res, 400, { erro: "Cole o link do canal (https://whatsapp.com/channel/...)." });
      }
      try {
        const meta = bruto.endsWith("@newsletter")
          ? await inst.sock.newsletterMetadata("jid", bruto)
          : await inst.sock.newsletterMetadata("invite", codigo);
        if (!meta?.id) return responder(res, 404, { erro: "Canal nao encontrado. Confira o link." });
        const nome =
          meta.name ||
          (meta as { thread_metadata?: { name?: { text?: string } } }).thread_metadata?.name?.text ||
          "Canal do WhatsApp";
        return responder(res, 200, { ok: true, jid: meta.id, nome, instancia: inst.id });
      } catch (e) {
        return responder(res, 502, { erro: e instanceof Error ? e.message : "Nao consegui ler o canal." });
      }
    }

    if (req.method === "POST" && rota === "/espelho") {
      const body = await lerJson(req);
      if (!Array.isArray(body.grupos)) {
        return responder(res, 400, { erro: "Campo 'grupos' deve ser um array de JIDs." });
      }
      const lista = body.grupos as string[];
      const anteriores = new Set(gruposEspelhados);
      gruposEspelhados.clear();
      for (const jid of lista) if (typeof jid === "string" && jid.trim()) gruposEspelhados.add(jid.trim());
      await salvarEspelho();
      let importadasHistorico = 0;
      for (const jid of gruposEspelhados) {
        if (!anteriores.has(jid)) {
          importadasHistorico += await importarHistoricoGrupo(jid);
        }
      }
      return responder(res, 200, {
        ok: true,
        grupos_espelhados: [...gruposEspelhados],
        importadas_historico: importadasHistorico,
      });
    }

    if (req.method === "POST" && rota === "/enviar") {
      const body = await lerJson(req, LIMITE_JSON_ENVIAR_BYTES);
      const instParam = String(body.instancia || "").trim() || undefined;
      let inst = resolverInstanciaParaEnvio(instParam);
      // Caiu ha pouco e esta voltando: espera um pouco antes de desistir do envio
      if (!inst) {
        const alvo =
          instParam && instancias.has(instParam)
            ? instancias.get(instParam)
            : Array.from(instancias.values()).find((i) => i.estado === "reconectando");
        if (alvo?.estado === "reconectando" && (await esperarConexao(alvo, 25_000))) inst = resolverInstanciaParaEnvio(instParam);
      }
      if (!inst?.sock) {
        return responder(res, 503, {
          erro:
            instParam && instancias.has(instParam)
              ? `O WhatsApp "${instancias.get(instParam)!.nome}" desse grupo esta desconectado. Reconecte em Conexoes.`
              : "WhatsApp desconectado. Escaneie o QR Code em Conexoes.",
        });
      }
      const destinoRaw = String(body.destino || "").trim();
      const texto = String(body.texto || "").trim();
      const imagemUrl = String(body.imagem_url || "").trim();
      const imagemBase64 = String(body.imagem_base64 || "").trim();
      if (!destinoRaw || !texto) {
        return responder(res, 400, { erro: "Informe destino e texto." });
      }
      const jid = destinoRaw.includes("@")
        ? destinoRaw
        : `${destinoRaw.replace(/\D/g, "")}@s.whatsapp.net`;

      let sent;
      if (imagemBase64) {
        if (imagemBase64.length > LIMITE_JSON_ENVIAR_BYTES) {
          return responder(res, 413, { erro: "Imagem base64 acima do limite permitido." });
        }
        try {
          const limpo = imagemBase64.replace(/^data:image\/\w+;base64,/, "");
          const buf = Buffer.from(limpo, "base64");
          if (buf.length > 8 * 1024 * 1024) {
            return responder(res, 413, { erro: "Imagem decodificada acima do limite de 8 MB." });
          }
          sent = await enviarComPrazo(inst, jid, { image: buf, caption: texto });
        } catch {
          sent = await enviarComPrazo(inst, jid, { text: texto });
        }
      } else if (imagemUrl && /^https?:\/\//i.test(imagemUrl)) {
        try {
          const foto = await baixarImagemSegura(imagemUrl);
          sent = foto
            ? await enviarComPrazo(inst, jid, { image: foto, caption: texto })
            : await enviarComPrazo(inst, jid, { text: texto });
        } catch {
          sent = await enviarComPrazo(inst, jid, { text: texto });
        }
      } else {
        sent = await enviarComPrazo(inst, jid, { text: texto });
      }
      if (sent?.key?.id) lembrarId(enviadosIds, sent.key.id);
      return responder(res, 200, { ok: true, id: sent?.key?.id || null, instancia: inst.id });
    }

    responder(res, 404, { erro: "Rota nao encontrada." });
  } catch (err) {
    if (err instanceof ErroHttp) {
      return responder(res, err.status, { erro: err.message });
    }
    responder(res, 500, { erro: err instanceof Error ? err.message : "Erro interno" });
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;

// A biblioteca do WhatsApp as vezes solta um erro fora de qualquer try (ex.: consulta que estava
// no ar quando a conexao caiu). Sem isso o Node derruba o servico inteiro e o WhatsApp "cai".
process.on("unhandledRejection", (e) => {
  registrar(null, `erro solto ignorado: ${e instanceof Error ? e.message : String(e)}`);
});
process.on("uncaughtException", (e) => {
  registrar(null, `erro inesperado ignorado: ${e instanceof Error ? e.stack || e.message : String(e)}`);
});

/**
 * Supervisor (a cada 1 min): nenhuma conexao com sessao salva fica parada. Pega o que a
 * reconexao normal nao pega: socket que fechou sem avisar e tentativa que travou no meio.
 */
const supervisorTimer = setInterval(() => {
  if (encerrandoServico) return;
  for (const inst of instancias.values()) {
    if (inst.parada || inst.iniciando || inst.reconexao || inst.estado === "aguardando_qr") continue;
    if (!fsSync.existsSync(path.join(inst.sessaoDir, "creds.json"))) continue;
    const s = inst.sock;
    const ws = (s as unknown as { ws?: { isClosed?: boolean } } | null)?.ws;
    if (inst.estado === "conectado" && s && ws?.isClosed) {
      registrar(inst, "a conexao fechou sem avisar; renovando.");
      s.end(new Error("socket fechado sem aviso")).catch(() => {});
      continue;
    }
    if (inst.estado === "reconectando" && inst.reconectandoDesde && Date.now() - inst.reconectandoDesde > 2 * 60_000) {
      registrar(inst, "reconexao travada ha mais de 2 min; tentando de novo.");
      inst.reconectandoDesde = Date.now();
      if (s) {
        inst.sock = null;
        s.end(new Error("reconexao travada")).catch(() => {});
      }
      agendarReconexao(inst, "reconexao travada");
      continue;
    }
    // Ficou "desconectado" com a sessao salva (ex.: falha antes de abrir o socket): volta sozinho
    if (inst.estado === "desconectado" && !s) {
      agendarReconexao(inst, "sessao salva sem conexao");
    }
  }
}, 60_000);

async function encerrarServicoLimpo(sinal: string) {
  if (encerrandoServico) return;
  encerrandoServico = true;
  console.log(`[pega-oferta/whatsapp] recebendo ${sinal}; encerrando conexoes e servidor...`);
  clearInterval(supervisorTimer);
  const forcaSaida = setTimeout(() => process.exit(0), 5_000);
  forcaSaida.unref();
  await Promise.allSettled(Array.from(instancias.values()).map((inst) => pararInstancia(inst, false)));
  await new Promise<void>((resolve) => server.close(() => resolve()));
  process.exit(0);
}

process.on("SIGINT", () => {
  encerrarServicoLimpo("SIGINT").catch(() => process.exit(1));
});
process.on("SIGTERM", () => {
  encerrarServicoLimpo("SIGTERM").catch(() => process.exit(1));
});

carregarInstanciasSalvas();

server.listen(PORT, HOST, () => {
  console.log(`[pega-oferta/whatsapp] ouvindo em http://${HOST}:${PORT} (multi-instancia)`);
  for (const inst of instancias.values()) {
    if (fsSync.existsSync(path.join(inst.sessaoDir, "creds.json"))) {
      console.log(`[whatsapp:${inst.id}] sessao encontrada, reconectando automaticamente...`);
      conectarInstancia(inst.id).catch(() => {});
    }
  }
});
