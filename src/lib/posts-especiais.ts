/**
 * Fork: posts especiais do dois pila nos grupos do WhatsApp e no Telegram.
 * - corre do dia: nos horarios escolhidos, um resumo com as melhores ofertas que o grupo recebeu hoje
 * - convite: uma vez por semana, um post pedindo para compartilhar o grupo, com o link de convite
 * Config em `configuracoes` (chave posts_especiais). Roda pelo relogio do servidor (instrumentation-node).
 */
import { avaliacaoDaOferta } from "./contexto-nota";
import { getConfigOperacao, getDb, type Conexao } from "./db";
import { enviarParaConexao, fotoConfiavel, inicioDoDiaISO, PREFIXO_TELEGRAM, whatsComCodigo } from "./disparador";
import { PREFIXO_BUFFER, publicarChamadaGrupo, publicarReel, publicarReelRaioX, publicarReelSetup, publicarReelShowNota, publicarReelTop3, publicarSequenciaX } from "./buffer";
import { categoriaDoGancho } from "./ganchos";
import { falaEmBug } from "./bug-alerta";
import { grupoSetup } from "./reel-roteiro";
import { ofertaParaRaioX } from "./raiox";
import { definirSerieDoReel, montarSerie, type ModeloReel } from "./reel-serie";
import { gerarReel, gerarReelTop3 } from "./reel-video";
import { cabecalhosWhatsapp } from "./segredo-interno";
import { notaOferta, type DadosNota } from "./nota-oferta";
import { contextoDaNota } from "./contexto-nota";
import { linkDaMensagem, textoConvite, textoCorreDoDia, textoCorreDoDiaX, textoCorreDoDiaXSemRespostas, type ItemCorre } from "./posts-especiais-texto";
import { getDbGrupos } from "./grupos";
import { gerarArteCorre } from "./arte-corre";
import { enviarFotoPrivada, enviarTextoPrivado } from "./operacao-respostas";
import { relogioNoFuso } from "./fuso";
import { gerandoAmostrasReels } from "./reel-trava";
import { pautaParaVideo, registrarResultadoPauta } from "./pauta";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const WA_URL = (process.env.WHATSAPP_URL || "http://127.0.0.1:4320").replace(/\/+$/, "");
const CHAVE = "posts_especiais";
/** Passou disso do horario marcado (PC estava desligado), pula: resumo das 12h as 18h nao faz sentido. */
const TOLERANCIA_MIN = 60;

export type TipoPost = "corre" | "convite";

export interface ConfigPostsEspeciais {
  corre_ligado: boolean;
  corre_horarios: string[];
  /** Minimo de ofertas postadas no dia para sair o resumo. */
  corre_minimo: number;
  convite_ligado: boolean;
  /** 0 = domingo ... 6 = sabado */
  convite_dia: number;
  convite_hora: string;
  /** Link de convite por destino, quando o automatico nao consegue (ex.: Telegram com ID numerico). */
  convites_manuais: Record<string, string>;
  /** Fork: corre do dia tambem no X (1 por dia, post sem link + respostas com os links). */
  corre_x_ligado: boolean;
  corre_x_horario: string;
  /** Divulgacao cruzada: X, Threads e Instagram chamam para o grupo do WhatsApp, 1 vez por dia. */
  chamada_ligado: boolean;
  chamada_hora: string;
  /** Reels do achado do dia no Instagram (video curto feito da arte), 1 por dia. */
  reels_ligado: boolean;
  reels_hora: string;
  /** Fork (15/12/2026): videos extras so no TikTok, alem do das reels_hora (TikTok e a vitrine principal). */
  tiktok_extras: string[];
  /** Controle interno: ofertas (hash) que ja viraram Reels, para nao repetir. */
  reels_usados: string[];
  /** Controle interno: versao do Reels ja conferida no PC (gera uma amostra sem postar). */
  reels_amostra: string;
  /** Canal do TikTok no Buffer (os Reels saem nele tambem). Vazio = desligado. */
  tiktok_canal: string;
  /** Controle interno: quantos videos cada serie ja teve (o proximo leva o numero seguinte). */
  reels_series: Record<string, number>;
  /** Controle interno: "<tipo>:<horario>:<jid>" -> dia (YYYY-MM-DD) em que ja saiu. */
  feitos: Record<string, string>;
}

const PADRAO: ConfigPostsEspeciais = {
  corre_ligado: true,
  corre_horarios: ["12:30", "20:30"],
  corre_minimo: 3,
  convite_ligado: true,
  convite_dia: 0,
  convite_hora: "19:00",
  convites_manuais: {},
  corre_x_ligado: true,
  corre_x_horario: "20:30",
  chamada_ligado: true,
  chamada_hora: "18:00",
  reels_ligado: true,
  reels_hora: "20:00",
  tiktok_extras: ["12:00", "18:00"],
  reels_usados: [],
  reels_amostra: "",
  tiktok_canal: "6b2031f7b77058c040c0931c",
  reels_series: {},
  feitos: {},
};

export function lerConfigPostsEspeciais(): ConfigPostsEspeciais {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
  try {
    return { ...PADRAO, ...(row ? (JSON.parse(row.valor) as Partial<ConfigPostsEspeciais>) : {}) };
  } catch {
    return { ...PADRAO };
  }
}

function gravar(cfg: ConfigPostsEspeciais) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(cfg));
}

const RE_HORA = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function salvarConfigPostsEspeciais(novo: Partial<ConfigPostsEspeciais>): ConfigPostsEspeciais {
  const atual = lerConfigPostsEspeciais();
  const cfg: ConfigPostsEspeciais = { ...atual };
  if (typeof novo.corre_ligado === "boolean") cfg.corre_ligado = novo.corre_ligado;
  if (Array.isArray(novo.corre_horarios)) cfg.corre_horarios = novo.corre_horarios.filter((h) => RE_HORA.test(h)).slice(0, 4);
  if (Number.isFinite(novo.corre_minimo)) cfg.corre_minimo = Math.min(5, Math.max(2, Number(novo.corre_minimo)));
  if (typeof novo.convite_ligado === "boolean") cfg.convite_ligado = novo.convite_ligado;
  if (typeof novo.corre_x_ligado === "boolean") cfg.corre_x_ligado = novo.corre_x_ligado;
  if (novo.corre_x_horario && RE_HORA.test(novo.corre_x_horario)) cfg.corre_x_horario = novo.corre_x_horario;
  if (Number.isInteger(novo.convite_dia) && novo.convite_dia! >= 0 && novo.convite_dia! <= 6) cfg.convite_dia = novo.convite_dia!;
  if (novo.convite_hora && RE_HORA.test(novo.convite_hora)) cfg.convite_hora = novo.convite_hora;
  if (typeof novo.chamada_ligado === "boolean") cfg.chamada_ligado = novo.chamada_ligado;
  if (novo.chamada_hora && RE_HORA.test(novo.chamada_hora)) cfg.chamada_hora = novo.chamada_hora;
  if (typeof novo.reels_ligado === "boolean") cfg.reels_ligado = novo.reels_ligado;
  if (novo.reels_hora && RE_HORA.test(novo.reels_hora)) cfg.reels_hora = novo.reels_hora;
  if (Array.isArray(novo.tiktok_extras)) cfg.tiktok_extras = novo.tiktok_extras.filter((h) => RE_HORA.test(h)).slice(0, 4);
  if (novo.convites_manuais && typeof novo.convites_manuais === "object") {
    cfg.convites_manuais = Object.fromEntries(
      Object.entries(novo.convites_manuais)
        .map(([k, v]) => [k, String(v || "").trim()] as const)
        .filter(([, v]) => /^https:\/\/(chat\.whatsapp\.com|t\.me)\//.test(v))
    );
  }
  gravar(cfg);
  return cfg;
}

/** Data (YYYY-MM-DD), dia da semana e minuto do dia no fuso do painel. */
function agoraNoFuso(): { dia: string; semana: number; minuto: number; diaDoAno: number } {
  const { dia, semana, minuto, diaDoAno } = relogioNoFuso();
  return { dia, semana, minuto, diaDoAno };
}

function minutoDe(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

interface Destino {
  jid: string;
  nome: string;
  instancia: string;
}

/** Grupos do WhatsApp e canais do Telegram ligados na esteira (as redes do Buffer ficam de fora). */
export function destinosDosPosts(): Destino[] {
  return (
    getDb().prepare("SELECT jid, nome, instancia FROM grupos_auto WHERE ativo = 1 ORDER BY nome").all() as unknown as Destino[]
  ).filter((d) => !d.jid.startsWith(PREFIXO_BUFFER));
}

const cacheConvite = new Map<string, { link: string; em: number }>();

/** Link de convite do destino: o manual salvo, o do WhatsApp (o numero precisa ser admin) ou o @ publico do Telegram. */
export async function linkDeConvite(d: Destino): Promise<string> {
  const manual = lerConfigPostsEspeciais().convites_manuais[d.jid];
  if (manual) return manual;
  const cache = cacheConvite.get(d.jid);
  if (cache && Date.now() - cache.em < 6 * 3600_000) return cache.link;
  let link = "";
  if (d.jid.startsWith(PREFIXO_TELEGRAM)) {
    const c = getDb().prepare("SELECT destino FROM conexoes WHERE id = ?").get(d.jid.slice(PREFIXO_TELEGRAM.length)) as { destino: string } | undefined;
    const usuario = (c?.destino || "").trim();
    if (/^@\w{4,}$/.test(usuario)) link = `https://t.me/${usuario.slice(1)}`;
  } else if (d.jid.endsWith("@g.us")) {
    try {
      const qs = new URLSearchParams({ jid: d.jid, ...(d.instancia ? { instancia: d.instancia } : {}) });
      const res = await fetch(`${WA_URL}/convite?${qs}`, { headers: cabecalhosWhatsapp(), signal: AbortSignal.timeout(15_000) });
      const r = (await res.json().catch(() => ({}))) as { link?: string };
      link = r.link || "";
    } catch {
      link = "";
    }
  }
  if (link) cacheConvite.set(d.jid, { link, em: Date.now() });
  return link;
}

/** As melhores ofertas que este destino recebeu hoje, com o link que foi postado nele. */
export function melhoresDoDia(jid: string, quantidade = 3): ItemCorre[] {
  // getDbGrupos garante a coluna ofertas.nichos (criada pelo modulo de grupos)
  const linhas = getDbGrupos()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.nichos, o.hash_dedup,
              o.criado_em, MAX(e.mensagem) AS mensagem
       FROM envios e JOIN ofertas o ON o.id = e.oferta_id
       WHERE e.destino = ? AND e.status = 'enviado' AND e.criado_em >= ? AND o.status != 'descartada'
       GROUP BY o.id`
    )
    .all(jid, inicioDoDiaISO()) as unknown as Array<DadosNota & { id: string; mensagem: string; nichos: string | null; hash_dedup: string; criado_em: string }>;
  return linhas
    .map((o) => ({ o, nota: notaOferta(o, contextoDaNota(o)).nota, link: linkDaMensagem(o.mensagem) }))
    .filter((x) => x.link)
    .sort((a, b) => b.nota - a.nota)
    .slice(0, quantidade)
    .map(({ o, link }) => ({ titulo: o.titulo, preco: o.preco, desconto_pct: o.desconto_pct, link, imagem_url: fotoConfiavel(o) }));
}

/** Texto que sairia agora neste destino (null = nao tem o que postar). */
export async function textoDoPost(tipo: TipoPost, d: Destino): Promise<{ texto: string | null; motivo: string }> {
  const cfg = lerConfigPostsEspeciais();
  const { diaDoAno } = agoraNoFuso();
  const convite = await linkDeConvite(d);
  if (tipo === "convite") {
    if (!convite) return { texto: null, motivo: "sem link de convite (cole um em Posts especiais)" };
    return { texto: textoConvite(convite, Math.floor(diaDoAno / 7)), motivo: "" };
  }
  // Fork: as mesmas 4 da arte (antes o texto tinha 3 e a arte 4: a nº 4 ficava sem link)
  const itens = melhoresDoDia(d.jid, ITENS_DO_CORRE);
  if (itens.length < cfg.corre_minimo) return { texto: null, motivo: `só ${itens.length} oferta(s) postada(s) hoje` };
  return { texto: textoCorreDoDia(itens, convite, diaDoAno), motivo: "" };
}

/** Manda um texto para o destino, com imagem opcional (ex.: arte do cupom). Respeita o modo teste. */
export async function enviarTexto(d: Destino, texto: string, imagem?: Buffer): Promise<{ ok: boolean; detalhe: string }> {
  if (getConfigOperacao().modo_teste) return { ok: true, detalhe: "modo teste: não enviado" };
  if (d.jid.startsWith(PREFIXO_TELEGRAM)) {
    const conexao = getDb().prepare("SELECT * FROM conexoes WHERE id = ? AND tipo = 'telegram'").get(d.jid.slice(PREFIXO_TELEGRAM.length)) as Conexao | undefined;
    if (!conexao) return { ok: false, detalhe: "conexão do Telegram não encontrada" };
    return enviarParaConexao(conexao, texto, "", imagem);
  }
  try {
    const res = await fetch(`${WA_URL}/enviar`, {
      method: "POST",
      signal: AbortSignal.timeout(100_000),
      headers: { "Content-Type": "application/json", ...cabecalhosWhatsapp() },
      body: JSON.stringify({
        destino: d.jid,
        texto: whatsComCodigo(texto),
        ...(d.instancia ? { instancia: d.instancia } : {}),
        ...(imagem ? { imagem_base64: imagem.toString("base64") } : {}),
      }),
    });
    const r = (await res.json().catch(() => ({}))) as { ok?: boolean; erro?: string };
    return res.ok && r.ok ? { ok: true, detalhe: "enviado" } : { ok: false, detalhe: r.erro || `HTTP ${res.status}` };
  } catch {
    return { ok: false, detalhe: "WhatsApp não respondeu" };
  }
}

let imagemConvite: Buffer | null | undefined;

/**
 * Imagem do convite semanal: o sticker "dois pila" (maozinha fazendo dois) no papel pontilhado
 * da marca, 1080x1080. null se o sticker faltar (o convite sai so com texto).
 */
export async function imagemDoConvite(): Promise<Buffer | null> {
  if (imagemConvite !== undefined) return imagemConvite;
  try {
    const sticker = fs.readFileSync(path.join(process.cwd(), "public", "marca", "stickers", "maozinha-dois.png"));
    const pontos = Array.from({ length: 27 * 27 }, (_, i) => {
      const x = 20 + (i % 27) * 40;
      const y = 20 + Math.floor(i / 27) * 40;
      return `<circle cx="${x}" cy="${y}" r="2.4" fill="#111827" fill-opacity="0.13"/>`;
    }).join("");
    const fundo = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#f8f6f0"/>${pontos}</svg>`);
    // 40px de folga transparente em volta: a sombra desfocada nao corta na borda da imagem
    const meio = await sharp(sticker)
      .resize(720, 720, { fit: "inside" })
      .extend({ top: 40, bottom: 40, left: 40, right: 40, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const { width = 720, height = 720 } = await sharp(meio).metadata();
    // Sombra leve do manual (sombra-leve): o contorno branco do adesivo some no papel sem ela
    const sombra = await sharp(meio)
      .extractChannel("alpha")
      .toColourspace("b-w")
      .linear(0.3, 0)
      .blur(10)
      .toBuffer()
      .then((alfa) =>
        sharp({ create: { width, height, channels: 3, background: "#111827" } }).joinChannel(alfa).png().toBuffer()
      );
    const x = Math.round((1080 - width) / 2);
    const y = Math.round((1080 - height) / 2);
    imagemConvite = await sharp(fundo)
      .composite([
        { input: sombra, left: x, top: y + 8 },
        { input: meio, left: x, top: y },
      ])
      .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
      .toBuffer();
  } catch {
    imagemConvite = null;
  }
  return imagemConvite;
}

let rodando = false;

/** Marca o post como feito hoje (e limpa as marcas de dias anteriores). */
function marcarFeito(chave: string, dia: string) {
  const atual = lerConfigPostsEspeciais();
  atual.feitos = Object.fromEntries(Object.entries(atual.feitos).filter(([, v]) => v === dia));
  atual.feitos[chave] = dia;
  gravar(atual);
}

/** Tentativas que falharam hoje, por post. Na 3a falha desiste (nao fica tentando a hora inteira). */
const tentativas = new Map<string, number>();
const MAX_TENTATIVAS = 3;
function desistir(chave: string, dia: string): boolean {
  const k = `${dia}|${chave}`;
  const n = (tentativas.get(k) ?? 0) + 1;
  tentativas.set(k, n);
  if (tentativas.size > 200) for (const key of tentativas.keys()) if (!key.startsWith(dia)) tentativas.delete(key);
  return n >= MAX_TENTATIVAS;
}

/** Chamado a cada minuto: posta o que venceu agora e ainda nao saiu hoje. */
/** Fork: o canal do X na esteira (destino buffer:<id> com a rede twitter). */
/** Redes do Buffer que recebem a chamada para o grupo (a rede fica no campo instancia). */
export function destinosDaChamada(): Destino[] {
  return getDb()
    .prepare("SELECT jid, nome, instancia FROM grupos_auto WHERE ativo = 1 AND jid LIKE 'buffer:%' AND instancia IN ('twitter', 'instagram') ORDER BY nome")
    .all() as unknown as Destino[];
}

/**
 * Pecas do "setup com ofertas de hoje": uma por grupo (upgrade, tela, periferico, som, cadeira,
 * controle), as de melhor nota. null = hoje nao tem 3 grupos diferentes.
 */
export function pecasDoSetupParaReel(usados: string[] = lerConfigPostsEspeciais().reels_usados) {
  const pool = ofertasDoDiaParaReel(usados, 60);
  const grupos = new Set<string>();
  const pecas: Array<(typeof pool)[number] & { papel: string }> = [];
  for (const o of pool) {
    const g = grupoSetup(categoriaDoGancho(o.titulo)?.id);
    if (!g || grupos.has(g.grupo)) continue;
    grupos.add(g.grupo);
    pecas.push({ ...o, papel: g.papel });
    if (pecas.length === 3) return pecas;
  }
  return null;
}

/**
 * O achado do dia para o Reels: a oferta de nota mais alta que saiu hoje em qualquer canal,
 * com foto confiavel e que ainda nao virou Reels.
 */
export function achadoDoDiaParaReel(usados: string[] = lerConfigPostsEspeciais().reels_usados) {
  return ofertasDoDiaParaReel(usados, 1)[0] || null;
}

/**
 * As melhores ofertas de hoje para Reels, por nota, sem repetir produto (titulo parecido conta como
 * o mesmo) e sem as que ja viraram Reels.
 */
/** Piso de preco por tipo de produto: abaixo disso e erro de preco ou leitura errada. Puro. */
const PISOS: Array<[RegExp, number]> = [
  [/\b(smart\s*tv|tv\s+\d{2}|televis)/i, 400],
  [/\b(notebook|laptop|macbook)\b/i, 700],
  [/\b(iphone|galaxy s\d|smartphone|celular)\b/i, 300],
  [/\b(placa de v[ií]deo|rtx\s*\d|rx\s*\d{4})\b/i, 500],
  [/\b(playstation|ps5|xbox|nintendo switch)\b/i, 700],
  [/\bmonitor\b/i, 250],
];
export function precoAbsurdo(titulo: string, preco: number): boolean {
  if (!(preco > 0)) return false;
  return PISOS.some(([re, piso]) => re.test(titulo) && preco < piso);
}

export function ofertasDoDiaParaReel(usados: string[] = lerConfigPostsEspeciais().reels_usados, quantas = 3) {
  const linhas = getDbGrupos()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.nichos, o.hash_dedup, o.criado_em, o.texto_original
       FROM envios e JOIN ofertas o ON o.id = e.oferta_id
       WHERE e.status = 'enviado' AND e.criado_em >= ? AND o.status != 'descartada'
       GROUP BY o.id`
    )
    .all(inicioDoDiaISO()) as unknown as Array<DadosNota & { id: string; titulo: string; loja: string; preco: number; preco_antigo: number | null; desconto_pct: number | null; cupom: string | null; imagem_url: string; hash_dedup: string; criado_em: string; nichos: string | null }>;
  const ordenadas = linhas
    .filter((o) => !usados.includes(o.hash_dedup || o.id))
    // Fork (16/12/2026): erro de preco (BUG) dura minutos e no video parece erro do canal
    // (Smart TV 50" a R$ 69 no show da nota de 15/12)
    .filter((o) => !falaEmBug((o as { texto_original?: string | null }).texto_original || "") && !precoAbsurdo(o.titulo, o.preco))
    // Reels e destaque so com preco que se sustenta: maquiado ou acima do preco de mercado/normal
    // (historico, catalogo do ML ou busca do Google) fica de fora
    .filter((o) => {
      try {
        const a = avaliacaoDaOferta(o as never);
        return !a.maquiado && !a.acima_do_normal;
      } catch {
        return true;
      }
    })
    .map((o) => {
      const n = notaOferta(o, contextoDaNota(o));
      return { o, foto: fotoConfiavel(o), nota: n.nota, partes: n.partes };
    })
    .filter((x) => x.foto)
    .sort((a, b) => b.nota - a.nota);
  const vistos = new Set<string>();
  const nichos = new Set<string>();
  const saida: Array<(typeof linhas)[number] & { imagem_url: string; nota: number; partes: Array<{ nome: string; pontos: number; max: number }> }> = [];
  const chaveDe = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).slice(0, 4).join(" ");
  const nichoDe = (o: { nichos?: string | null }) => (o.nichos || "").split(",")[0].trim();
  // 1a passada: um produto por nicho (o top 3 fica variado); 2a: completa com os melhores
  for (const soNichoNovo of [true, false]) {
    for (const x of ordenadas) {
      if (saida.length >= quantas) break;
      const chave = chaveDe(x.o.titulo);
      if (vistos.has(chave)) continue;
      const nicho = nichoDe(x.o);
      if (soNichoNovo && nicho && nichos.has(nicho)) continue;
      vistos.add(chave);
      if (nicho) nichos.add(nicho);
      saida.push({ ...x.o, imagem_url: x.foto as string, nota: x.nota, partes: x.partes });
    }
  }
  // de volta na ordem da nota (1o lugar = melhor nota)
  const ordem = new Map(ordenadas.map((x, i) => [x.o.id, i]));
  return saida.sort((a, b) => (ordem.get(a.id) ?? 0) - (ordem.get(b.id) ?? 0));
}

/**
 * Modelo do Reels do dia: "top 3" na quarta e no domingo (se houver 3 ofertas); nos outros dias o
 * "raio-x" quando alguma oferta tem prova do historico (menor preco do mes); senao o "adivinha".
 */
export function modeloDoReel(semana: number, ofertasDisponiveis: number, temRaioX = false): "top3" | "raiox" | "shownota" | "adivinha" {
  if ((semana === 3 || semana === 0) && ofertasDisponiveis >= 3) return "top3";
  if (temRaioX) return "raiox";
  // show da nota na terca, quinta e sabado (precisa de 3 ofertas); nos outros dias o "adivinha"
  if ((semana === 2 || semana === 4 || semana === 6) && ofertasDisponiveis >= 3) return "shownota";
  return "adivinha";
}

export const VERSAO_AMOSTRA_REEL = "motion-v8-top3";

/** Gera um Reels com o achado de hoje em dados/backups/reel-amostra.mp4 (nao posta nada). */
async function gerarAmostraReel(): Promise<string> {
  const pasta = path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups");
  const marcar = (resumo: Record<string, unknown>) => {
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, "reel-amostra.json"), JSON.stringify({ versao: VERSAO_AMOSTRA_REEL, em: new Date().toISOString(), ...resumo }, null, 2));
    gravar({ ...lerConfigPostsEspeciais(), reels_amostra: VERSAO_AMOSTRA_REEL });
  };
  const achado = achadoDoDiaParaReel([]);
  if (!achado) return "sem oferta com foto ainda hoje";
  const inicio = Date.now();
  try {
    const r = await gerarReel(achado, relogioNoFuso().diaDoAno);
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, "reel-amostra.mp4"), r.mp4);
    // o top 3 tambem, quando ja tem 3 ofertas hoje
    const tres = ofertasDoDiaParaReel([], 3);
    let top3 = "sem 3 ofertas";
    if (tres.length === 3) {
      const i3 = Date.now();
      try {
        const t = await gerarReelTop3(tres);
        fs.writeFileSync(path.join(pasta, "reel-amostra-top3.mp4"), t.mp4);
        top3 = `ok (${t.audio}, ${t.mp4.length} bytes, ${Date.now() - i3} ms)`;
      } catch (e) {
        top3 = `erro: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    marcar({ ok: true, audio: r.audio, bytes: r.mp4.length, ms: Date.now() - inicio, titulo: achado.titulo, top3 });
    return `ok (${r.audio}); top3 ${top3}`;
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    marcar({ ok: false, erro, ms: Date.now() - inicio, titulo: achado.titulo });
    return `erro: ${erro}`;
  }
}

export function destinoDoX(): Destino | null {
  const d = getDb()
    .prepare("SELECT jid, nome, instancia FROM grupos_auto WHERE ativo = 1 AND jid LIKE 'buffer:%' AND instancia = 'twitter' LIMIT 1")
    .get() as Destino | undefined;
  return d ?? null;
}

/** Previa do corre do dia no X (null = nao tem o que postar). */
export function previaCorreX(): { post: string; respostas: string[]; imagem_url: string } | { motivo: string } {
  const x = destinoDoX();
  if (!x) return { motivo: "o X não está ligado na esteira" };
  // Mesma lista da arte (antes o texto do X tinha 5 e a arte 4: a nº 5 ficava fora da imagem)
  const itens = melhoresDoDia(x.jid, ITENS_DO_CORRE);
  const cfg = lerConfigPostsEspeciais();
  if (itens.length < cfg.corre_minimo) return { motivo: `só ${itens.length} oferta(s) postada(s) no X hoje` };
  const { diaDoAno } = agoraNoFuso();
  return { ...textoCorreDoDiaX(itens, diaDoAno), imagem_url: itens[0].imagem_url || "" };
}

/**
 * Fork: arte do corre do dia com as melhores que ESTE destino recebeu hoje (fotos baixadas na hora).
 * E a mesma funcao para o post de verdade e para a previa no Telegram privado.
 */
/** Quantas ofertas entram no corre dos grupos (texto e arte com a mesma lista). */
export const ITENS_DO_CORRE = 4;

export async function arteDoCorre(jid: string): Promise<Buffer | null> {
  try {
    return await gerarArteCorre(melhoresDoDia(jid, ITENS_DO_CORRE));
  } catch (e) {
    console.error("[corre] arte falhou:", e);
    return null;
  }
}

/** Publica o corre do dia no X agora (com a arte; sem arte, a foto da nº 1). Respeita o modo teste. */
export async function publicarCorreX(): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  const x = destinoDoX();
  const previa = previaCorreX();
  if (!x || "motivo" in previa) return { ok: false, detalhe: "motivo" in previa ? previa.motivo : "sem X" };
  if (getConfigOperacao().modo_teste) return { ok: true, detalhe: "modo teste: não enviado" };
  const arte = await arteDoCorre(x.jid);
  const canal = x.jid.slice(PREFIXO_BUFFER.length);
  const r = await publicarSequenciaX(canal, [previa.post, ...previa.respostas], arte ?? previa.imagem_url);
  // Timeout/5xx: a sequencia pode ter saido; o plano B duplicaria
  if (r.ok || r.incerto) return r;
  // Plano B: o Buffer recusou a sequencia; sai um post so, com a arte, mandando para o grupo
  const b = await publicarSequenciaX(canal, [textoCorreDoDiaXSemRespostas(previa.post)], arte ?? previa.imagem_url);
  return b.ok ? { ok: true, detalhe: `sequência recusada (${r.detalhe}); saiu o post único com a arte` } : b.incerto ? b : r;
}

/**
 * Fork: previa REAL do corre do dia, no Telegram privado do dono: para cada destino, a arte e o
 * texto que sairiam agora (mesmas funcoes do post de verdade). Nao publica nada.
 */
export async function enviarPreviaCorre(): Promise<{ ok: boolean; detalhe: string }> {
  const cfg = lerConfigPostsEspeciais();
  const notas: string[] = [];
  const x = destinoDoX();
  if (x) {
    const p = previaCorreX();
    if ("motivo" in p) notas.push(`X: ${p.motivo}`);
    else {
      const arte = await arteDoCorre(x.jid);
      const legenda = `prévia · corre do dia no X (sai às ${cfg.corre_x_horario})\n\n${p.post}`;
      const r = arte ? await enviarFotoPrivada(arte, legenda) : await enviarTextoPrivado(`${legenda}\n\n(sem arte: menos de 2 ofertas com foto)`);
      notas.push(`X: ${r.ok ? "ok" : r.detalhe}`);
    }
  }
  for (const d of destinosDosPosts()) {
    const { texto, motivo } = await textoDoPost("corre", d);
    if (!texto) {
      notas.push(`${d.nome}: ${motivo}`);
      continue;
    }
    const arte = await arteDoCorre(d.jid);
    const legenda = `prévia · corre do dia em ${d.nome} (sai às ${cfg.corre_horarios.join(" e ")})`;
    const r = arte ? await enviarFotoPrivada(arte, legenda) : await enviarTextoPrivado(`${legenda}\n(sem arte: menos de 2 ofertas com foto)`);
    notas.push(`${d.nome}: ${r.ok ? "ok" : r.detalhe}`);
  }
  const ok = notas.some((n) => n.endsWith(": ok"));
  return { ok, detalhe: notas.join(" | ") || "nenhum destino" };
}

export async function tickPostsEspeciais(): Promise<string[]> {
  if (rodando) return [];
  rodando = true;
  const notas: string[] = [];
  try {
    const cfg = lerConfigPostsEspeciais();
    const { dia, semana, minuto } = agoraNoFuso();
    const vencidos: Array<{ tipo: TipoPost; horario: string }> = [];
    if (cfg.corre_ligado) for (const h of cfg.corre_horarios) vencidos.push({ tipo: "corre", horario: h });
    if (cfg.convite_ligado && semana === cfg.convite_dia) vencidos.push({ tipo: "convite", horario: cfg.convite_hora });
    for (const { tipo, horario } of vencidos) {
      const desde = minuto - minutoDe(horario);
      if (desde < 0 || desde > TOLERANCIA_MIN) continue;
      for (const d of destinosDosPosts()) {
        const chave = `${tipo}:${horario}:${d.jid}`;
        if (cfg.feitos[chave] === dia) continue;
        const { texto, motivo } = await textoDoPost(tipo, d);
        if (!texto) {
          // Sem texto: marca o dia e nao fica tentando o minuto todo
          marcarFeito(chave, dia);
          notas.push(`${tipo} ${d.nome}: pulado (${motivo})`);
          continue;
        }
        // Fork: o corre do dia vai com a arte das melhores do dia (sem arte, so o texto)
        const imagem = tipo === "convite" ? await imagemDoConvite() : await arteDoCorre(d.jid);
        const r = await enviarTexto(d, texto, imagem || undefined);
        // Fork: so marca como feito se saiu (ou depois de 3 tentativas). Antes marcava antes de
        // mandar: WhatsApp fora do ar as 20h30 = corre perdido no dia.
        if (r.ok || desistir(chave, dia)) marcarFeito(chave, dia);
        notas.push(`${tipo} ${d.nome}: ${r.ok ? "ok" : `${r.detalhe} (tenta de novo no próximo minuto)`}`);
      }
    }
    // Divulgacao cruzada: cada rede do Buffer chama para o grupo do WhatsApp, 1 vez por dia
    if (cfg.chamada_ligado) {
      const desde = minuto - minutoDe(cfg.chamada_hora);
      if (desde >= 0 && desde <= TOLERANCIA_MIN) {
        const { diaDoAno } = agoraNoFuso();
        for (const d of destinosDaChamada()) {
          const chave = `chamada:${cfg.chamada_hora}:${d.jid}`;
          if (lerConfigPostsEspeciais().feitos[chave] === dia) continue;
          const r = await publicarChamadaGrupo(d.jid.slice(PREFIXO_BUFFER.length), d.instancia, diaDoAno);
          const semCota = !r.ok && /sem cota/.test(r.detalhe);
          if (r.ok || r.incerto || semCota || desistir(chave, dia)) marcarFeito(chave, dia);
          notas.push(`chamada ${d.nome}: ${r.ok ? "ok" : r.detalhe}`);
        }
      }
    }
    // Amostra do Reels (uma vez por versao, sem postar): confere no PC que o video e o som saem
    // amostras narradas rodando (botao do painel): os Reels esperam o proximo minuto, dentro da janela do horario
    const reelsLivres = !gerandoAmostrasReels();
    if (!reelsLivres && cfg.reels_ligado) notas.push("reels: esperando as amostras narradas terminarem");
    if (reelsLivres && cfg.reels_ligado && cfg.reels_amostra !== VERSAO_AMOSTRA_REEL) {
      notas.push(`reels amostra: ${await gerarAmostraReel()}`);
    }
    // Reels do dia no Instagram e no TikTok, 1 vez por dia (o mesmo modelo e as mesmas ofertas nas duas redes)
    if (reelsLivres && cfg.reels_ligado) {
      const desde = minuto - minutoDe(cfg.reels_hora);
      if (desde >= 0 && desde <= TOLERANCIA_MIN) {
        const { diaDoAno, semana } = agoraNoFuso();
        const alvos = [
          ...destinosDaChamada()
            .filter((x) => x.instancia === "instagram")
            .map((x) => ({ nome: x.nome, canal: x.jid.slice(PREFIXO_BUFFER.length), rede: "instagram" as const, chave: `reels:${cfg.reels_hora}:${x.jid}` })),
          ...(cfg.tiktok_canal ? [{ nome: "tiktok", canal: cfg.tiktok_canal, rede: "tiktok" as const, chave: `reels:${cfg.reels_hora}:tiktok:${cfg.tiktok_canal}` }] : []),
        ].filter((x) => lerConfigPostsEspeciais().feitos[x.chave] !== dia);
        // ofertas e modelo escolhidos uma vez: as duas redes recebem o mesmo Reels
        const ofertas = alvos.length ? ofertasDoDiaParaReel() : [];
        const raiox = ofertas.length ? ofertaParaRaioX(ofertas) : null;
        const modelo = modeloDoReel(semana, ofertas.length, Boolean(raiox));
        let usadasNoDia: string[] = [];
        const series = lerConfigPostsEspeciais().reels_series || {};
        const serie = (m: ModeloReel, titulo: string) => montarSerie(m, (series[m] || 0) + 1, titulo);
        const publicados = new Set<ModeloReel>();
        try {
        for (const a of alvos) {
          if (!ofertas.length) {
            marcarFeito(a.chave, dia);
            notas.push(`reels ${a.nome}: pulado (nenhuma oferta com foto hoje)`);
            continue;
          }
          let usadas = modelo === "top3" || modelo === "shownota" ? ofertas : modelo === "raiox" && raiox ? [raiox.oferta] : ofertas.slice(0, 1);
          let usado: ModeloReel = modelo === "raiox" && !raiox ? "adivinha" : modelo;
          definirSerieDoReel({ ...serie(usado, usadas[0]?.titulo || ""), rede: a.rede });
          let r =
            modelo === "top3"
              ? await publicarReelTop3(a.canal, usadas, diaDoAno, undefined, a.rede)
              : modelo === "shownota"
                ? await publicarReelShowNota(a.canal, usadas, diaDoAno, undefined, a.rede)
                : modelo === "raiox" && raiox
                  ? await publicarReelRaioX(a.canal, raiox.oferta, raiox.prova, diaDoAno, undefined, a.rede)
                  : await publicarReel(a.canal, usadas[0], diaDoAno, undefined, a.rede);
          // a critica automatica segurou o video: tenta o modelo simples com a melhor oferta
          if (!r.ok && /crítica reprovou/.test(r.detalhe) && modelo !== "adivinha") {
            notas.push(`reels ${a.nome} (${modelo}): ${r.detalhe}; tentando o adivinha`);
            usadas = ofertas.slice(0, 1);
            usado = "adivinha";
            definirSerieDoReel({ ...serie(usado, usadas[0]?.titulo || ""), rede: a.rede });
            r = await publicarReel(a.canal, usadas[0], diaDoAno, undefined, a.rede);
          }
          if (r.ok) {
            usadasNoDia = [...new Set([...usadasNoDia, ...usadas.map((o) => o.hash_dedup || o.id)])];
            publicados.add(usado);
          }
          const semCota = !r.ok && /sem cota/.test(r.detalhe);
          if (r.ok || semCota || desistir(a.chave, dia)) marcarFeito(a.chave, dia);
          notas.push(`reels ${a.nome} (${modelo}): ${r.ok ? "ok" : r.detalhe}`);
        }
        } finally {
          definirSerieDoReel(null);
        }
        if (usadasNoDia.length || publicados.size) {
          const atual = lerConfigPostsEspeciais();
          const contagem = { ...(atual.reels_series || {}) };
          for (const m of publicados) contagem[m] = (contagem[m] || 0) + 1;
          gravar({ ...atual, reels_usados: [...usadasNoDia, ...atual.reels_usados].slice(0, 30), reels_series: contagem });
        }
      }
    }
    // Fork (15/12/2026): videos extras so no TikTok, cada horario com um modelo diferente do dia
    // (12h: bomba/raio-x, 18h: top 3 ou show da nota; sem oferta para isso, cai no adivinha)
    if (reelsLivres && cfg.reels_ligado && cfg.tiktok_canal) {
      const extras = cfg.tiktok_extras || [];
      for (let i = 0; i < extras.length; i++) {
        const hora = extras[i];
        const desde = minuto - minutoDe(hora);
        const chave = `reels:${hora}:tiktok:${cfg.tiktok_canal}`;
        if (desde < 0 || desde > TOLERANCIA_MIN || lerConfigPostsEspeciais().feitos[chave] === dia) continue;
        const { diaDoAno, semana } = agoraNoFuso();
        const ofertas = ofertasDoDiaParaReel();
        if (!ofertas.length) {
          marcarFeito(chave, dia);
          notas.push(`reels tiktok ${hora}: pulado (nenhuma oferta com foto)`);
          continue;
        }
        const raiox = ofertaParaRaioX(ofertas);
        const setup = i % 2 === 1 && diaDoAno % 2 === 0 ? pecasDoSetupParaReel() : null;
        // 12h: raio-x ou "caro ou barato?" (dia sim, dia nao); 18h: setup (dia sim, dia nao), top 3 ou show da nota
        let modelo: ModeloReel =
          i % 2 === 0
            ? raiox
              ? diaDoAno % 2 === 0
                ? "caroubarato"
                : "raiox"
              : "adivinha"
            : setup
              ? "setup"
              : ofertas.length >= 3
                ? semana % 2 === 0
                  ? "top3"
                  : "shownota"
                : modeloDoReel(semana, ofertas.length, Boolean(raiox));
        const series = lerConfigPostsEspeciais().reels_series || {};
        let usadas =
          modelo === "setup" && setup
            ? setup
            : modelo === "top3" || modelo === "shownota"
              ? ofertas
              : (modelo === "raiox" || modelo === "caroubarato") && raiox
                ? [raiox.oferta]
                : ofertas.slice(0, 1);
        // Fork (20/12/2026): pauta do dia do time de agentes (lib/pauta). Em simulacao so registra o
        // que faria; sem pauta valida (vencida, oferta fora dos filtros, OpenBot fora) segue o fluxo acima.
        const pp = pautaParaVideo("tiktok", hora, dia, ofertasDoDiaParaReel(undefined, 60));
        if (pp) {
          const outras = ofertas.filter((o) => o.id !== pp.oferta.id);
          if ((pp.modelo === "raiox" || pp.modelo === "caroubarato") && raiox && raiox.oferta.id === pp.oferta.id) {
            modelo = pp.modelo;
            usadas = [raiox.oferta];
          } else if ((pp.modelo === "top3" || pp.modelo === "shownota") && outras.length >= 2) {
            modelo = pp.modelo;
            usadas = [pp.oferta, ...outras].slice(0, 3);
          } else {
            modelo = "adivinha";
            usadas = [pp.oferta];
          }
          notas.push(`reels tiktok ${hora}: pauta ${pp.pauta.id} (${pp.pauta.agente || "agente"}) -> ${modelo}`);
        }
        let r: { ok: boolean; detalhe: string };
        try {
          definirSerieDoReel({ ...montarSerie(modelo, (series[modelo] || 0) + 1, usadas[0]?.titulo || ""), rede: "tiktok" });
          r =
            modelo === "setup" && setup
              ? await publicarReelSetup(cfg.tiktok_canal, setup, diaDoAno + i + 1, undefined, "tiktok")
              : modelo === "caroubarato" && raiox
                ? await publicarReelRaioX(cfg.tiktok_canal, raiox.oferta, raiox.prova, diaDoAno + i + 1, undefined, "tiktok", "caroubarato")
                : modelo === "top3"
              ? await publicarReelTop3(cfg.tiktok_canal, usadas, diaDoAno + i + 1, undefined, "tiktok")
              : modelo === "shownota"
                ? await publicarReelShowNota(cfg.tiktok_canal, usadas, diaDoAno + i + 1, undefined, "tiktok")
                : modelo === "raiox" && raiox
                  ? await publicarReelRaioX(cfg.tiktok_canal, raiox.oferta, raiox.prova, diaDoAno + i + 1, undefined, "tiktok")
                  : await publicarReel(cfg.tiktok_canal, usadas[0], diaDoAno + i + 1, undefined, "tiktok");
          if (!r.ok && /crítica reprovou/.test(r.detalhe) && modelo !== "adivinha") {
            notas.push(`reels tiktok ${hora} (${modelo}): ${r.detalhe}; tentando o adivinha`);
            modelo = "adivinha";
            usadas = ofertas.slice(0, 1);
            definirSerieDoReel({ ...montarSerie(modelo, (series[modelo] || 0) + 1, usadas[0]?.titulo || ""), rede: "tiktok" });
            r = await publicarReel(cfg.tiktok_canal, usadas[0], diaDoAno + i + 1, undefined, "tiktok");
          }
        } finally {
          definirSerieDoReel(null);
        }
        const semCota = !r.ok && /sem cota/.test(r.detalhe);
        if (r.ok || semCota || desistir(chave, dia)) marcarFeito(chave, dia);
        notas.push(`reels tiktok ${hora} (${modelo}): ${r.ok ? "ok" : r.detalhe}`);
        if (pp) registrarResultadoPauta(pp.pauta.id, r.ok, { rede: "tiktok", horario: hora, modelo, oferta_id: usadas[0]?.id, detalhe: r.detalhe.slice(0, 200) });
        if (r.ok) {
          const atual = lerConfigPostsEspeciais();
          const contagem = { ...(atual.reels_series || {}) };
          contagem[modelo] = (contagem[modelo] || 0) + 1;
          gravar({ ...atual, reels_usados: [...usadas.map((o) => o.hash_dedup || o.id), ...atual.reels_usados].slice(0, 30), reels_series: contagem });
        }
      }
    }
    // Fork: corre do dia no X, 1 vez por dia
    if (cfg.corre_x_ligado) {
      const desde = minuto - minutoDe(cfg.corre_x_horario);
      const chave = `corre_x:${cfg.corre_x_horario}`;
      if (desde >= 0 && desde <= TOLERANCIA_MIN && cfg.feitos[chave] !== dia) {
        const r = await publicarCorreX();
        // Sem o que postar (poucas ofertas) nao adianta tentar de novo; erro de envio tenta ate 3 vezes
        const semConteudo = !r.ok && /oferta\(s\) postada|não está ligado/.test(r.detalhe);
        if (r.ok || r.incerto || semConteudo || desistir(chave, dia)) marcarFeito(chave, dia);
        notas.push(`corre X: ${r.ok ? "ok" : r.detalhe}`);
      }
    }
  } finally {
    rodando = false;
  }
  return notas;
}
