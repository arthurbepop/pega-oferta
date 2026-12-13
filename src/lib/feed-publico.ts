/**
 * Feed publico das ofertas que ja sairam nos canais do dois pila (para a operacao de respostas no X).
 * - So oferta postada com sucesso nas ultimas JANELA_HORAS (preco ainda recente).
 * - Link rastreado no canal "x-respostas" (os cliques aparecem separados no rastreamento).
 * - Cache de 60 s em memoria: a rota e publica e nao pode virar carga no SQLite.
 */
import { getDb } from "./db";
import { encurtarSeLigado } from "./link-proprio";

export const JANELA_HORAS = 6;
export const CANAL_FEED = "x-respostas";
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
}

let cache: { em: number; corpo: { atualizado_em: string; janela_horas: number; ofertas: OfertaFeed[] } } | null = null;

export function ofertasDoFeed(agora = Date.now()): { atualizado_em: string; janela_horas: number; ofertas: OfertaFeed[] } {
  if (cache && agora - cache.em < 60_000) return cache.corpo;
  const desde = new Date(agora - JANELA_HORAS * 3600_000).toISOString();
  const linhas = getDb()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.nichos, o.url_afiliado, MAX(e.criado_em) AS postado_em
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
    link: encurtarSeLigado(l.id, CANAL_FEED, l.url_afiliado),
  }));
  const corpo = { atualizado_em: new Date(agora).toISOString(), janela_horas: JANELA_HORAS, ofertas };
  cache = { em: agora, corpo };
  return corpo;
}

/** Para testes. */
export function limparCacheFeed() {
  cache = null;
}
