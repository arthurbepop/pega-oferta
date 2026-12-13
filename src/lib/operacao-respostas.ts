/**
 * Fork: "operacao respostas" no X. Nos horarios escolhidos, manda no Telegram, numa conversa privada
 * com o bot, um kit com as melhores ofertas do dia, buscas prontas no X e respostas para copiar.
 * O Arthur responde a mao (resposta automatica em post dos outros e contra as regras do X).
 * Config em `configuracoes` (chave operacao_respostas).
 */
import crypto from "node:crypto";
import { getDb, type Conexao } from "./db";
import { inicioDoDiaISO } from "./disparador";
import { notaOferta, type DadosNota } from "./nota-oferta";
import { contextoDaNota } from "./contexto-nota";
import { textoDoKit, type ItemKit } from "./operacao-respostas-texto";
import { getDbGrupos } from "./grupos";
import { iguaisSemVazarTempo } from "./segredo-interno";

const CHAVE = "operacao_respostas";
const CHAVE_VINCULO = "operacao_respostas_vinculo";
const VINCULO_TTL_MS = 10 * 60_000;
const FUSO = process.env.PEGA_FUSO || "America/Sao_Paulo";

export interface ConfigOperacao {
  ligado: boolean;
  horarios: string[];
  quantidade: number;
  /** Conversa privada do Arthur com o bot (preenchido ao vincular). */
  chat_id: string;
  nome_chat: string;
  /** Controle interno: "<horario>" -> dia em que ja saiu. */
  feitos: Record<string, string>;
}

const PADRAO: ConfigOperacao = { ligado: true, horarios: ["12:00", "19:00"], quantidade: 5, chat_id: "", nome_chat: "", feitos: {} };

export function lerConfigOperacao(): ConfigOperacao {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
  try {
    return { ...PADRAO, ...(row ? (JSON.parse(row.valor) as Partial<ConfigOperacao>) : {}) };
  } catch {
    return { ...PADRAO };
  }
}

function gravar(cfg: ConfigOperacao) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(cfg));
}

const RE_HORA = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function salvarConfigOperacao(novo: Partial<ConfigOperacao>): ConfigOperacao {
  const cfg = lerConfigOperacao();
  if (typeof novo.ligado === "boolean") cfg.ligado = novo.ligado;
  if (Array.isArray(novo.horarios)) cfg.horarios = novo.horarios.filter((h) => RE_HORA.test(h)).slice(0, 4);
  if (Number.isFinite(novo.quantidade)) cfg.quantidade = Math.min(6, Math.max(2, Math.round(Number(novo.quantidade))));
  gravar(cfg);
  return cfg;
}

function botTelegram(): Conexao | undefined {
  return getDb().prepare("SELECT * FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1").get() as Conexao | undefined;
}

interface VinculoPendente {
  codigo: string;
  expira_em: string;
}

export function lerVinculoPendente(): VinculoPendente | null {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE_VINCULO) as { valor: string } | undefined;
  if (!row?.valor) return null;
  try {
    const v = JSON.parse(row.valor) as Partial<VinculoPendente>;
    if (!v.codigo || !v.expira_em || Date.parse(v.expira_em) <= Date.now()) return null;
    return { codigo: v.codigo, expira_em: v.expira_em };
  } catch {
    return null;
  }
}

/** Gera um codigo aleatorio de uso unico (10 min) para parear o chat privado administrativo do Telegram. */
export function gerarCodigoVinculoTelegram(): VinculoPendente {
  const novo: VinculoPendente = {
    codigo: crypto.randomBytes(8).toString("hex"),
    expira_em: new Date(Date.now() + VINCULO_TTL_MS).toISOString(),
  };
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE_VINCULO, JSON.stringify(novo));
  return novo;
}

function limparVinculoPendente() {
  getDb().prepare("DELETE FROM configuracoes WHERE chave = ?").run(CHAVE_VINCULO);
}

function mensagemContemCodigo(texto: string | undefined, codigoEsperado: string): boolean {
  const limpo = (texto || "").trim();
  if (!limpo) return false;
  const m = limpo.match(/^(?:\/start(?:@\w+)?\s+)?([a-f0-9]{12,64})$/i);
  if (!m) return false;
  return iguaisSemVazarTempo(m[1].toLowerCase(), codigoEsperado.toLowerCase());
}

/**
 * Vincula a conversa privada administrativa com o bot exigindo um codigo de pareamento de uso unico
 * gerado no painel (`/start <codigo>`), impedindo que terceiros sequestrem o chat apenas com `/start`.
 */
export async function vincularTelegram(): Promise<{ ok: boolean; detalhe: string; codigo?: string }> {
  const bot = botTelegram();
  if (!bot?.token) return { ok: false, detalhe: "nenhum bot do Telegram em Conexões" };

  const pendente = lerVinculoPendente();
  if (!pendente) {
    const novo = gerarCodigoVinculoTelegram();
    return {
      ok: false,
      codigo: novo.codigo,
      detalhe: `envie "/start ${novo.codigo}" para o bot no Telegram e clique em vincular de novo (vale por 10 min)`,
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${bot.token}/getUpdates?allowed_updates=${encodeURIComponent('["message"]')}`, {
      signal: AbortSignal.timeout(15_000),
    });
    const d = (await res.json()) as {
      ok: boolean;
      description?: string;
      result?: Array<{ message?: { text?: string; chat?: { id: number; type: string; first_name?: string; username?: string } } }>;
    };
    if (!d.ok) return { ok: false, detalhe: d.description || "o Telegram recusou" };
    const autorizadas = (d.result || [])
      .map((u) => u.message)
      .filter((m): m is { text?: string; chat: { id: number; type: string; first_name?: string; username?: string } } =>
        Boolean(m?.chat && m.chat.type === "private" && mensagemContemCodigo(m.text, pendente.codigo))
      );
    const ultimo = autorizadas[autorizadas.length - 1]?.chat;
    if (!ultimo) {
      return {
        ok: false,
        codigo: pendente.codigo,
        detalhe: `envie "/start ${pendente.codigo}" para o bot no Telegram e tente de novo`,
      };
    }
    const cfg = lerConfigOperacao();
    cfg.chat_id = String(ultimo.id);
    cfg.nome_chat = ultimo.first_name || ultimo.username || "";
    gravar(cfg);
    limparVinculoPendente();
    await enviarMensagens(["✅ pronto: o kit da operação respostas vai chegar aqui."]);
    return { ok: true, detalhe: `vinculado a ${cfg.nome_chat || cfg.chat_id}` };
  } catch {
    return { ok: false, detalhe: "o Telegram não respondeu" };
  }
}

async function enviarMensagens(mensagens: string[]): Promise<{ ok: boolean; detalhe: string }> {
  const bot = botTelegram();
  const { chat_id } = lerConfigOperacao();
  if (!bot?.token) return { ok: false, detalhe: "nenhum bot do Telegram em Conexões" };
  if (!chat_id) return { ok: false, detalhe: "Telegram ainda não vinculado" };
  for (const texto of mensagens) {
    const res = await fetch(`https://api.telegram.org/bot${bot.token}/sendMessage`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id, text: texto, parse_mode: "HTML", disable_web_page_preview: true }),
    }).catch(() => null);
    const d = (await res?.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!d?.ok) return { ok: false, detalhe: d?.description || "o Telegram não respondeu" };
  }
  return { ok: true, detalhe: "enviado" };
}

/** Fork: manda uma imagem (JPEG) com legenda no Telegram privado do dono (prévias de arte). */
export async function enviarFotoPrivada(jpeg: Buffer, legenda: string): Promise<{ ok: boolean; detalhe: string }> {
  const bot = botTelegram();
  const { chat_id } = lerConfigOperacao();
  if (!bot?.token) return { ok: false, detalhe: "nenhum bot do Telegram em Conexões" };
  if (!chat_id) return { ok: false, detalhe: "Telegram ainda não vinculado" };
  const form = new FormData();
  form.append("chat_id", String(chat_id));
  form.append("caption", legenda.slice(0, 1024));
  form.append("photo", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "previa.jpg");
  const res = await fetch(`https://api.telegram.org/bot${bot.token}/sendPhoto`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    body: form,
  }).catch(() => null);
  const d = (await res?.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  return d?.ok ? { ok: true, detalhe: "enviado" } : { ok: false, detalhe: d?.description || "o Telegram não respondeu" };
}

/** Fork: texto ja em HTML do Telegram (so <b>, com o resto escapado) no privado do dono. */
export async function enviarTextoHtmlPrivado(html: string): Promise<{ ok: boolean; detalhe: string }> {
  return enviarMensagens([html.slice(0, 4000)]);
}

/** Fork: texto simples no Telegram privado do dono. */
export async function enviarTextoPrivado(texto: string): Promise<{ ok: boolean; detalhe: string }> {
  const esc = texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return enviarMensagens([esc]);
}

/** As melhores ofertas postadas hoje em qualquer grupo ou canal (uma vez cada). */
export function ofertasDoKit(quantidade: number): ItemKit[] {
  // getDbGrupos garante a coluna ofertas.nichos (criada pelo modulo de grupos)
  const linhas = getDbGrupos()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.url_afiliado,
              o.nichos, o.hash_dedup, o.criado_em
       FROM envios e JOIN ofertas o ON o.id = e.oferta_id
       WHERE e.status = 'enviado' AND e.criado_em >= ? AND o.status != 'descartada' AND o.preco > 0
       GROUP BY o.id`
    )
    .all(inicioDoDiaISO()) as unknown as Array<DadosNota & { id: string; url_afiliado: string; nichos: string | null; hash_dedup: string; criado_em: string }>;
  return linhas
    .filter((o) => /^https?:\/\//.test(o.url_afiliado || ""))
    .map((o) => ({ o, nota: notaOferta(o, contextoDaNota(o)).nota }))
    .sort((a, b) => b.nota - a.nota)
    .slice(0, quantidade)
    .map(({ o }) => ({ titulo: o.titulo, preco: o.preco, desconto_pct: o.desconto_pct, loja: o.loja, link: o.url_afiliado }));
}

function relogio(): { dia: string; minuto: number; hora: string; diaDoAno: number } {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const v = (t: string) => p.find((x) => x.type === t)?.value || "";
  const dia = `${v("year")}-${v("month")}-${v("day")}`;
  return {
    dia,
    minuto: Number(v("hour")) * 60 + Number(v("minute")),
    hora: `${v("hour")}h${v("minute") === "00" ? "" : v("minute")}`,
    diaDoAno: Math.floor((Date.parse(dia) - Date.parse(`${v("year")}-01-01`)) / 86_400_000),
  };
}

/** Monta e manda o kit agora. */
export async function mandarKit(): Promise<{ ok: boolean; detalhe: string }> {
  const cfg = lerConfigOperacao();
  const itens = ofertasDoKit(cfg.quantidade);
  if (itens.length === 0) return { ok: false, detalhe: "nenhuma oferta postada hoje ainda" };
  const { hora, diaDoAno, minuto } = relogio();
  return enviarMensagens(textoDoKit(itens, hora, diaDoAno * 7 + Math.floor(minuto / 60)));
}

let rodando = false;

/** Chamado a cada minuto: manda o kit nos horarios (ate 30 min depois, se o PC estava desligado). */
export async function tickOperacaoRespostas(): Promise<string[]> {
  if (rodando) return [];
  rodando = true;
  try {
    const cfg = lerConfigOperacao();
    if (!cfg.ligado) return [];
    // Sem conversa vinculada: aguarda pareamento autenticado pelo painel (nunca vincula sozinho em background)
    if (!cfg.chat_id) return [];
    const { dia, minuto } = relogio();
    for (const h of cfg.horarios) {
      const [hh, mm] = h.split(":").map(Number);
      const desde = minuto - (hh * 60 + mm);
      if (desde < 0 || desde > 30 || cfg.feitos[h] === dia) continue;
      const atual = lerConfigOperacao();
      atual.feitos = Object.fromEntries(Object.entries(atual.feitos).filter(([, v]) => v === dia));
      atual.feitos[h] = dia;
      gravar(atual);
      const r = await mandarKit();
      return [`kit ${h}: ${r.detalhe}`];
    }
    return [];
  } finally {
    rodando = false;
  }
}
