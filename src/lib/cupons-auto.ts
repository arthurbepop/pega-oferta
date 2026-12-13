/**
 * Fork: cupons automaticos do dois pila.
 * - As fontes (Telegram publico, espelho do WhatsApp) mandam o texto para `receberPostDeCupom`.
 * - Cupom geral liberado agora: posta com o SEU link de afiliado da pagina de cupons da loja.
 * - Aviso antecipado ("as 17h", "em 5 minutos"): posta o aviso e agenda a liberacao.
 * - Na hora: posta o cupom (com o codigo, se alguma fonte ja mandou; senao "ativa na pagina").
 * Respeita a janela de envio e um intervalo minimo entre posts para nao disparar rajadas.
 * Config em `configuracoes` (chave cupons_auto). Tabela `cupons_auto` guarda o que ja foi visto.
 */
import { getConfigOperacao, getDb, gerarId } from "./db";
import { dentroDaJanela } from "./disparador";
import { PREFIXO_BUFFER } from "./buffer";
import { lerPadraoCupom, resolverLinkCupomLojaAsync } from "./cupom-padrao-server";
import { registrarCupomAutomatico } from "./scraper-og";
import { enviarTexto } from "./posts-especiais";
import { gerarArteCupom } from "./arte-cupom-auto";
import { fusoHorario, inicioDoDiaNoFusoISO, relogioNoFuso } from "./fuso";
import {
  analisarCupomGeral,
  chaveDoCupom,
  ehCupomMuitoBom,
  resumoDoCupom,
  temCondicaoDeUso,
  textoAvisoCupom,
  textoCupom,
  type CupomGeral,
} from "./cupom-geral";

const CHAVE = "cupons_auto";
/** Intervalo minimo entre dois posts de cupom no mesmo destino (evita rajada e espalha ao longo do dia). */
export const INTERVALO_MIN_CUPOM_MS = 30 * 60_000;

export interface ConfigCuponsAuto {
  ligado: boolean;
  aviso_ligado: boolean;
  /** Maximo de posts de cupom (avisos + cupons) por destino por dia. */
  max_dia: number;
  /** Destinos escolhidos. Vazio = automatico (grupos e Telegram que nao sao so de perfume). */
  destinos: string[];
}

const PADRAO: ConfigCuponsAuto = { ligado: true, aviso_ligado: true, max_dia: 8, destinos: [] };

export function lerConfigCuponsAuto(): ConfigCuponsAuto {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
  try {
    return { ...PADRAO, ...(row ? (JSON.parse(row.valor) as Partial<ConfigCuponsAuto>) : {}) };
  } catch {
    return { ...PADRAO };
  }
}

export function salvarConfigCuponsAuto(novo: Partial<ConfigCuponsAuto>): ConfigCuponsAuto {
  const cfg = lerConfigCuponsAuto();
  if (typeof novo.ligado === "boolean") cfg.ligado = novo.ligado;
  if (typeof novo.aviso_ligado === "boolean") cfg.aviso_ligado = novo.aviso_ligado;
  if (Number.isFinite(novo.max_dia)) cfg.max_dia = Math.min(30, Math.max(1, Math.round(Number(novo.max_dia))));
  if (Array.isArray(novo.destinos)) cfg.destinos = novo.destinos.filter((d) => typeof d === "string").slice(0, 20);
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(cfg));
  return cfg;
}

function banco() {
  return getDb();
}

interface LinhaCupom {
  id: string;
  chave: string;
  loja: string;
  codigo: string;
  dados: string;
  fonte: string;
  libera_em: string | null;
  status: "aviso" | "agendado" | "postado" | "ignorado" | "revisao";
  detalhe: string;
  criado_em: string;
  postado_em: string | null;
}

interface Destino {
  jid: string;
  nome: string;
  instancia: string;
  nichos: string;
  lojas: string;
}

/** Para onde vai cupom: os escolhidos, ou todos os grupos/Telegram que vendem na loja e nao sao so de perfume. */
export function destinosDeCupom(loja: string): Destino[] {
  const cfg = lerConfigCuponsAuto();
  const todos = (
    getDb().prepare("SELECT jid, nome, instancia, nichos, lojas FROM grupos_auto WHERE ativo = 1").all() as unknown as Destino[]
  ).filter((d) => !d.jid.startsWith(PREFIXO_BUFFER));
  if (cfg.destinos.length) return todos.filter((d) => cfg.destinos.includes(d.jid));
  return todos.filter((d) => {
    const nichos = (d.nichos || "").split(",").map((n) => n.trim()).filter(Boolean);
    const soPerfume = nichos.length > 0 && nichos.every((n) => n === "perfumes");
    const lojas = (d.lojas || "").split(",").map((l) => l.trim()).filter(Boolean);
    return !soPerfume && (lojas.length === 0 || lojas.includes(loja));
  });
}

function relogio(agora = new Date()): { dia: string; minuto: number } {
  const { dia, minuto } = relogioNoFuso(agora);
  return { dia, minuto };
}

/** Instante (ISO) da proxima vez que o relogio do painel marca HH:MM (hoje ou amanha). */
export function proximaVezAs(hhmm: string, agora = new Date()): string {
  const [h, m] = hhmm.split(":").map(Number);
  const { minuto } = relogio(agora);
  let delta = h * 60 + m - minuto;
  if (delta < -10) delta += 24 * 60; // ja passou (com folga de 10 min): e amanha
  const alvo = new Date(agora.getTime() + delta * 60_000);
  alvo.setSeconds(0, 0);
  return alvo.toISOString();
}

/** Cupom pode sair agora? Na janela de envio, ou a qualquer hora se for um cupom muito bom. */
function podePostarCupomAgora(c?: CupomGeral): boolean {
  const cfg = getConfigOperacao();
  if (dentroDaJanela(cfg.horario_inicio, cfg.horario_fim)) return true;
  return Boolean(c && ehCupomMuitoBom(c));
}

function postsDeCupomHoje(jid: string): number {
  const desde = inicioDoDiaNoFusoISO();
  const row = banco()
    .prepare("SELECT COUNT(*) AS n FROM cupons_auto WHERE postado_em >= ? AND detalhe LIKE ?")
    .get(desde, `%${jid}%`) as { n: number };
  return row.n;
}

function ultimoPostDeCupom(jid: string): number {
  const row = banco()
    .prepare(
      "SELECT MAX(postado_em) AS ultimo FROM cupons_auto WHERE postado_em IS NOT NULL AND detalhe NOT LIKE 'aviso:%' AND detalhe LIKE ?"
    )
    .get(`%${jid}%`) as { ultimo: string | null } | undefined;
  return row?.ultimo ? Date.parse(row.ultimo) || 0 : 0;
}

async function linkDaPaginaDeCupons(loja: string): Promise<string> {
  try {
    return await resolverLinkCupomLojaAsync(loja, lerPadraoCupom());
  } catch {
    return "";
  }
}

async function postarEmTodos(texto: string, loja: string, imagem?: Buffer): Promise<string[]> {
  const cfg = lerConfigCuponsAuto();
  const enviados: string[] = [];
  const agora = Date.now();
  for (const d of destinosDeCupom(loja)) {
    if (postsDeCupomHoje(d.jid) >= cfg.max_dia) continue;
    const ultimo = ultimoPostDeCupom(d.jid);
    if (ultimo && agora - ultimo < INTERVALO_MIN_CUPOM_MS) continue;
    const r = await enviarTexto(d, texto, imagem);
    if (r.ok) enviados.push(d.jid);
  }
  return enviados;
}

function acharRecente(chave: string, horas: number): LinhaCupom | undefined {
  const desde = new Date(Date.now() - horas * 3600_000).toISOString();
  return banco()
    .prepare("SELECT * FROM cupons_auto WHERE chave = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 1")
    .get(chave, desde) as unknown as LinhaCupom | undefined;
}

/**
 * Cupom sem condicao de uso (minimo, categoria, "sem minimo") nao sai: fica em revisao e o dono e avisado
 * no Telegram operacional com o texto original, para o jeito novo de escrever virar caso de teste.
 */
function mandarParaRevisao(id: string, c: CupomGeral, textoOriginal: string): string {
  banco().prepare("UPDATE cupons_auto SET status = 'revisao', detalhe = 'sem condicao de uso' WHERE id = ?").run(id);
  const aviso = `cupom em revisão (sem condição de uso): ${nomeLojaCurto(c.loja)} ${resumoDoCupom(c)}\n\ntexto original:\n${textoOriginal.slice(0, 800)}`;
  import("./operacao-respostas")
    .then((m) => m.enviarTextoPrivado(aviso))
    .catch((e) => console.error("[cupons-auto] aviso de revisao", e instanceof Error ? e.message : e));
  return "revisao: sem condicao de uso";
}

function nomeLojaCurto(loja: string): string {
  return loja === "mercadolivre" ? "mercado livre" : loja;
}

async function postarCupom(id: string, c: CupomGeral, textoOriginal = ""): Promise<string> {
  if (!temCondicaoDeUso(c)) return mandarParaRevisao(id, c, textoOriginal);
  const link = await linkDaPaginaDeCupons(c.loja);
  if (!link) {
    banco().prepare("UPDATE cupons_auto SET status = 'ignorado', detalhe = ? WHERE id = ?").run("sem link de afiliado da loja", id);
    return "ignorado: sem link de afiliado da loja";
  }
  // Arte com o sticker "cupom!" (se falhar, vai so o texto)
  const arte = await gerarArteCupom(c).catch(() => undefined);
  const enviados = await postarEmTodos(textoCupom(c, link), c.loja, arte);
  if (!enviados.length) {
    banco()
      .prepare("UPDATE cupons_auto SET status = 'ignorado', detalhe = 'intervalo ou cota atingida' WHERE id = ?")
      .run(id);
    return "ignorado: intervalo ou cota atingida";
  }
  banco()
    .prepare("UPDATE cupons_auto SET status = 'postado', codigo = ?, dados = ?, postado_em = ?, detalhe = ? WHERE id = ?")
    .run(c.codigo, JSON.stringify(c), new Date().toISOString(), `enviado: ${enviados.join(",")}`, id);
  return `postado em ${enviados.length} destino(s)`;
}

/**
 * Chamado pelas fontes para cada post novo. Devolve true se o post era cupom geral
 * (a fonte nao deve tentar trata-lo como oferta).
 */
export async function receberPostDeCupom(texto: string, fonte: string): Promise<boolean> {
  const c = analisarCupomGeral(texto);
  if (!c) return false;
  try {
    if (c.codigo) registrarCupomAutomatico(c.codigo, c.loja, `${resumoDoCupom(c)} · ${fonte}`.slice(0, 120));
    const cfg = lerConfigCuponsAuto();
    const db = banco();
    const chave = chaveDoCupom(c);
    const existente = acharRecente(chave, 12);
    const agoraIso = new Date().toISOString();

    // Ja visto: so completa o codigo de um agendado (o aviso veio sem codigo)
    if (existente) {
      if (existente.status === "agendado" && c.codigo && !existente.codigo) {
        const antigo = JSON.parse(existente.dados) as CupomGeral;
        db.prepare("UPDATE cupons_auto SET codigo = ?, dados = ? WHERE id = ?").run(c.codigo, JSON.stringify({ ...antigo, codigo: c.codigo }), existente.id);
      }
      return true;
    }

    const id = gerarId("cpa");
    let liberaEm: string | null = null;
    if (c.em_minutos) liberaEm = new Date(Date.now() + c.em_minutos * 60_000).toISOString();
    else if (c.hora) liberaEm = proximaVezAs(c.hora);
    const futuro = liberaEm && Date.parse(liberaEm) - Date.now() > 3 * 60_000;

    db.prepare(
      "INSERT INTO cupons_auto (id, chave, loja, codigo, dados, fonte, libera_em, status, detalhe, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)"
    ).run(id, chave, c.loja, c.codigo, JSON.stringify({ ...c, texto: texto.slice(0, 800) }), fonte, futuro ? liberaEm : null, futuro ? "agendado" : "aviso", agoraIso);

    if (!cfg.ligado) {
      db.prepare("UPDATE cupons_auto SET status = 'ignorado', detalhe = 'cupons automaticos desligados' WHERE id = ?").run(id);
      return true;
    }
    // Sem condicao de uso: nem aviso nem cupom
    if (!temCondicaoDeUso(c)) {
      mandarParaRevisao(id, c, texto);
      return true;
    }
    if (futuro) {
      // Aviso antecipado: so se for para hoje (ate 12h antes) e der para postar agora
      if (cfg.aviso_ligado && Date.parse(liberaEm!) - Date.now() < 12 * 3600_000 && podePostarCupomAgora()) {
        const enviados = await postarEmTodos(textoAvisoCupom(c, c.hora || horaDe(liberaEm!)), c.loja);
        if (enviados.length > 0) {
          db.prepare("UPDATE cupons_auto SET detalhe = ?, postado_em = ? WHERE id = ?").run(`aviso: ${enviados.join(",")}`, agoraIso, id);
        } else {
          db.prepare("UPDATE cupons_auto SET detalhe = 'aviso: nao enviado' WHERE id = ?").run(id);
        }
      }
      return true;
    }
    if (!podePostarCupomAgora(c)) {
      db.prepare("UPDATE cupons_auto SET status = 'ignorado', detalhe = 'fora do horario' WHERE id = ?").run(id);
      return true;
    }
    await postarCupom(id, c, texto);
  } catch (e) {
    console.error("[cupons-auto]", e instanceof Error ? e.message : e);
  }
  return true;
}

function horaDe(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: fusoHorario(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

let rodando = false;

/** Chamado a cada minuto: libera os cupons agendados que chegaram na hora. */
export async function tickCuponsAuto(): Promise<string[]> {
  if (rodando) return [];
  rodando = true;
  const notas: string[] = [];
  try {
    if (!lerConfigCuponsAuto().ligado) return notas;
    const vencidos = banco()
      .prepare("SELECT * FROM cupons_auto WHERE status = 'agendado' AND libera_em <= ? ORDER BY libera_em LIMIT 1")
      .all(new Date().toISOString()) as unknown as LinhaCupom[];
    for (const v of vencidos) {
      const c = JSON.parse(v.dados) as CupomGeral & { texto?: string };
      // Passou mais de 1h da hora (PC desligado): nao posta cupom velho
      if (Date.now() - Date.parse(v.libera_em || "") > 3600_000 || !podePostarCupomAgora(c)) {
        banco().prepare("UPDATE cupons_auto SET status = 'ignorado', detalhe = 'perdeu a hora' WHERE id = ?").run(v.id);
        continue;
      }
      notas.push(`${v.loja} ${resumoDoCupom(c)}: ${await postarCupom(v.id, { ...c, codigo: v.codigo || c.codigo }, c.texto || "")}`);
    }
  } finally {
    rodando = false;
  }
  return notas;
}

/** Ultimos cupons vistos, para a tela do painel. */
export function cuponsRecentes(limite = 15): Array<LinhaCupom & { resumo: string }> {
  return (banco().prepare("SELECT * FROM cupons_auto ORDER BY criado_em DESC LIMIT ?").all(limite) as unknown as LinhaCupom[]).map((l) => {
    let resumo = "";
    try {
      resumo = resumoDoCupom(JSON.parse(l.dados) as CupomGeral);
    } catch {
      resumo = "";
    }
    return { ...l, resumo };
  });
}
