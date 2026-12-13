/**
 * Feed publico das ofertas que ja sairam nos canais do dois pila (para a operacao de respostas no X).
 * - So oferta postada com sucesso nas ultimas JANELA_HORAS (preco ainda recente).
 * - Link rastreado no canal "x-respostas" (os cliques aparecem separados no rastreamento).
 * - Cache de 60 s em memoria: a rota e publica e nao pode virar carga no SQLite.
 */
import { getDb } from "./db";
import { encurtarSeLigado } from "./link-proprio";
import { fotoConfiavel } from "./disparador";

export const JANELA_HORAS = 6;
export const CANAL_FEED = "x-respostas";
/** Canais que podem pedir o feed (cada um com o seu link rastreado, para ver de onde vem o clique). */
export const CANAIS_FEED = ["x-respostas", "landing"] as const;
export type CanalFeed = (typeof CANAIS_FEED)[number];
const MAX_OFERTAS = 40;

export interface OfertaFeed {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string;
  nichos: string[];
  postado_em: string;
  link: string;
  imagem: string;
}

type CorpoFeed = { atualizado_em: string; janela_horas: number; ofertas: OfertaFeed[] };
const cache = new Map<string, { em: number; corpo: CorpoFeed }>();

export function canalDoFeed(pedido: string | null | undefined): CanalFeed {
  return (CANAIS_FEED as readonly string[]).includes(pedido || "") ? (pedido as CanalFeed) : CANAL_FEED;
}

export function ofertasDoFeed(agora = Date.now(), canal: CanalFeed = CANAL_FEED): CorpoFeed {
  const guardado = cache.get(canal);
  if (guardado && agora - guardado.em < 60_000) return guardado.corpo;
  const desde = new Date(agora - JANELA_HORAS * 3600_000).toISOString();
  const linhas = getDb()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.nichos, o.url_afiliado, o.imagem_url, MAX(e.criado_em) AS postado_em
         FROM envios e JOIN ofertas o ON o.id = e.oferta_id
        WHERE e.status = 'enviado' AND e.criado_em >= ? AND o.preco > 0 AND o.url_afiliado != ''
        GROUP BY o.id
        ORDER BY postado_em DESC
        LIMIT ?`
    )
    .all(desde, MAX_OFERTAS) as Array<{
    id: string;
    titulo: string;
    loja: string;
    preco: number;
    preco_antigo: number | null;
    desconto_pct: number | null;
    cupom: string;
    nichos: string | null;
    url_afiliado: string;
    imagem_url: string;
    postado_em: string;
  }>;
  const ofertas = linhas.map((l) => ({
    titulo: l.titulo,
    loja: l.loja,
    preco: l.preco,
    preco_antigo: l.preco_antigo && l.preco_antigo > l.preco ? l.preco_antigo : null,
    desconto_pct: l.desconto_pct || null,
    cupom: l.cupom || "",
    nichos: (l.nichos || "").split(",").map((n) => n.trim()).filter(Boolean),
    postado_em: l.postado_em,
    link: encurtarSeLigado(l.id, canal, l.url_afiliado),
    imagem: fotoDoFeed(l),
  }));
  const corpo = { atualizado_em: new Date(agora).toISOString(), janela_horas: JANELA_HORAS, ofertas };
  cache.set(canal, { em: agora, corpo });
  return corpo;
}

/** Para testes. */
export function limparCacheFeed() {
  cache.clear();
}

/** Foto confiavel do produto (a mesma que os posts usam); so https. */
function fotoDoFeed(l: { id: string; titulo: string; imagem_url: string }): string {
  try {
    const url = fotoConfiavel(l as Parameters<typeof fotoConfiavel>[0]) || "";
    return /^https:\/\//i.test(url) ? url : "";
  } catch {
    return "";
  }
}
