/**
 * Fork (16/12/2026): repost quando o preco cai.
 *
 * Vigia: a cada volta (5 min), confere na loja ate POR_VOLTA produtos postados nas ultimas
 * JANELA_H horas (cada produto no maximo a cada REVISAR_MIN minutos). Se o preco caiu pelo menos
 * 5% (QUEDA_PARA_REPETIR, o mesmo corte que libera a repeticao em lib/grupos) em relacao ao menor
 * preco que o canal ja postou, cria uma oferta nova com o preco de agora e
 * repost_preco_anterior = preco postado. Ela entra na esteira dos grupos como qualquer oferta.
 *
 * Gancho: oferta com repost_preco_anterior sai com "baixou mais ainda 👀 era R$ X ontem"
 * (ganchoDeQueda, usado em parser.escolhaDaOferta).
 *
 * Fica de fora: oferta com cupom, Pix ou preco de app (a pagina mostra o preco cheio, a leitura
 * nao compara com o postado). Desligue com PEGA_REPOST_QUEDA=0.
 */
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { chaveDoProduto } from "./produto-chave";
import { temCondicao } from "./conferir-preco";

export const JANELA_H = 48;
export const REVISAR_MIN = 120;
export const POR_VOLTA = 2;
/** Leitura abaixo de 50% do postado e tratada como erro de leitura (frete, banner, outro item). */
export const PISO_QUEDA = 0.5;
/** Mesmo corte de lib/grupos (QUEDA_PARA_REPETIR); copiado para nao criar import circular. */
export const QUEDA_PARA_REPETIR = 0.95;

/** Decisao pura (tests/repost-queda.test.mjs): a leitura de agora pede repost? */
export function pedeRepost(precoPostado: number, leitura: { precoAtual: number; esgotado?: boolean } | null): boolean {
  if (!leitura || leitura.esgotado || !(leitura.precoAtual > 0) || !(precoPostado > 0)) return false;
  const p = leitura.precoAtual;
  return p <= precoPostado * QUEDA_PARA_REPETIR && p >= precoPostado * PISO_QUEDA;
}

function moedaCurta(v: number): string {
  const casas = v >= 100 ? 0 : 2;
  return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
}

/** "ontem", "hoje cedo", "mais cedo": quando o preco anterior saiu no canal. Puro. */
export function quandoFoi(postadoEm: string | null | undefined, agora: Date = new Date()): string {
  const t = postadoEm ? Date.parse(postadoEm) : NaN;
  if (!Number.isFinite(t)) return "";
  const dia = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const ontem = new Date(agora.getTime() - 86_400_000);
  if (dia(new Date(t)) === dia(agora)) return "mais cedo";
  if (dia(new Date(t)) === dia(ontem)) return "ontem";
  return "esses dias";
}

/** Gancho do repost (puro): "baixou mais ainda 👀 era R$ 264 ontem". */
export function textoGanchoQueda(precoAnterior: number, postadoEm?: string | null, agora: Date = new Date()): string {
  const quando = quandoFoi(postadoEm, agora);
  return `baixou mais ainda 👀 era ${moedaCurta(precoAnterior)}${quando ? ` ${quando}` : ""}`;
}

/** Gancho de queda para esta oferta (titulo + preco), ou "" se ela nao e um repost. */
export function ganchoDeQueda(titulo: string, preco: number): string {
  if (process.env.PEGA_REPOST_QUEDA === "0") return "";
  try {
    const desde = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const r = getDb()
      .prepare(
        `SELECT repost_preco_anterior AS ant, repost_postado_em AS em FROM ofertas
         WHERE repost_preco_anterior IS NOT NULL AND preco = ? AND titulo = ? AND criado_em >= ?
         ORDER BY criado_em DESC LIMIT 1`
      )
      .get(preco, titulo, desde) as { ant: number; em: string | null } | undefined;
    return r && r.ant > preco ? textoGanchoQueda(r.ant, r.em) : "";
  } catch {
    return "";
  }
}

interface Postada {
  id: string;
  fonte_id: string | null;
  marca_id: string | null;
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  cupom: string | null;
  url_original: string | null;
  url_afiliado: string;
  imagem_url: string | null;
  hash_dedup: string | null;
  texto_original: string | null;
  postado_em: string;
}

const conferidoEm = new Map<string, number>();
let rodando = false;

/** Produtos postados na janela: o menor preco que ja saiu de cada um (o que o canal "prometeu"). */
function candidatos(): Array<Postada & { chave: string }> {
  const db = getDb();
  const desde = new Date(Date.now() - JANELA_H * 3_600_000).toISOString();
  const rows = db
    .prepare(
      `SELECT o.id, o.fonte_id, o.marca_id, o.titulo, o.loja, o.preco, o.preco_antigo, o.cupom, o.url_original, o.url_afiliado,
              o.imagem_url, o.hash_dedup, o.texto_original, MAX(e.criado_em) AS postado_em
       FROM envios e JOIN ofertas o ON o.id = e.oferta_id
       WHERE e.status = 'enviado' AND e.criado_em >= ? AND o.exemplo = 0 AND o.preco > 0
       GROUP BY o.id ORDER BY postado_em DESC LIMIT 500`
    )
    .all(desde) as unknown as Postada[];
  const porChave = new Map<string, Postada & { chave: string }>();
  for (const r of rows) {
    const chave = chaveDoProduto(r);
    if (!chave) continue;
    const atual = porChave.get(chave);
    if (!atual || r.preco < atual.preco) porChave.set(chave, { ...r, chave });
  }
  const limite = Date.now() - REVISAR_MIN * 60_000;
  return [...porChave.values()].filter((c) => !temCondicao(c) && (conferidoEm.get(c.chave) || 0) < limite);
}

async function lerPrecoAgora(o: Postada): Promise<{ precoAtual: number; esgotado?: boolean } | null> {
  const { extrairMetadadosUrl } = await import("./scraper-og");
  try {
    const meta = await extrairMetadadosUrl(o.url_original || o.url_afiliado);
    if (meta.precoAtual > 0 || meta.esgotado) return { precoAtual: meta.precoAtual, esgotado: meta.esgotado };
  } catch {
    /* tenta a API do ML */
  }
  try {
    const { leituraNaApiDoML } = await import("./monitor-precos");
    return await leituraNaApiDoML(chaveDoProduto(o));
  } catch {
    return null;
  }
}

function criarRepost(o: Postada, precoAgora: number): string {
  const id = randomUUID();
  const de = o.preco_antigo && o.preco_antigo > precoAgora ? o.preco_antigo : null;
  const pct = de ? Math.round((1 - precoAgora / de) * 100) : null;
  getDb()
    .prepare(
      `INSERT INTO ofertas (
        id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct, cupom, url_original, url_afiliado,
        imagem_url, hash_dedup, status, cliques, exemplo, origem_label, texto_original, criado_em, enviada_em,
        repost_preco_anterior, repost_postado_em
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'nova', 0, 0, 'queda de preço', ?, ?, NULL, ?, ?)`
    )
    .run(
      id, o.marca_id, o.fonte_id, o.titulo, o.loja, precoAgora, de, pct, o.url_original, o.url_afiliado,
      o.imagem_url, o.hash_dedup, o.texto_original, new Date().toISOString(), o.preco, o.postado_em
    );
  return id;
}

export async function tickRepostQueda(): Promise<string[]> {
  if (rodando || process.env.PEGA_REPOST_QUEDA === "0") return [];
  rodando = true;
  const notas: string[] = [];
  try {
    for (const c of candidatos().slice(0, POR_VOLTA)) {
      conferidoEm.set(c.chave, Date.now());
      const leitura = await lerPrecoAgora(c);
      if (!pedeRepost(c.preco, leitura)) continue;
      // Ja existe oferta (de fonte ou repost) desse produto com preco igual ou menor depois do post?
      const jaTem = getDb()
        .prepare("SELECT 1 FROM ofertas WHERE titulo = ? AND preco <= ? AND criado_em > ? AND exemplo = 0 LIMIT 1")
        .get(c.titulo, leitura!.precoAtual, c.postado_em);
      if (jaTem) continue;
      criarRepost(c, leitura!.precoAtual);
      notas.push(`${c.titulo.slice(0, 50)}: ${c.preco} -> ${leitura!.precoAtual}`);
    }
    if (conferidoEm.size > 2000) conferidoEm.clear();
  } finally {
    rodando = false;
  }
  return notas;
}
