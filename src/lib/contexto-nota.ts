/**
 * Monta o contexto da nota de uma oferta: avaliacao do preco (referencia verificada, ver
 * lib/referencia-preco e lib/monitor-precos) + comissao estimada.
 * Fica separado da nota (que e pura) para a nota continuar testavel sem banco.
 *
 * `historico` (formato antigo, AnalisePreco) continua sendo entregue, agora derivado da
 * avaliacao nova: quem ja usava (grupos, comentario, achado, frases) passa a ver o desconto
 * verificado sem mudar nada.
 */
import { getDb } from "./db";
import { comissaoEstimada } from "./comissao";
import type { AnalisePreco } from "./historico-preco";
import { chaveDoProduto } from "./produto-chave";
import { avaliarPreco, type AvaliacaoPreco } from "./referencia-preco";
import { chaveCanonica, lerMercado, lerObs } from "./monitor-precos";
import type { ContextoNota } from "./nota-oferta";

export interface OfertaComContexto {
  hash_dedup?: string | null;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct?: number | null;
  nichos?: string | null;
  titulo?: string | null;
  url_original?: string | null;
  url_afiliado?: string | null;
}

/** Chave canonica do produto da oferta (busca o link pelo hash quando o chamador nao mandou). */
export function chaveDaOferta(o: OfertaComContexto): string {
  let fonte: { url_original?: string | null; url_afiliado?: string | null; titulo?: string | null } = o;
  if (!o.url_original && !o.url_afiliado && o.hash_dedup) {
    try {
      const r = getDb()
        .prepare("SELECT titulo, url_original, url_afiliado FROM ofertas WHERE hash_dedup = ? ORDER BY criado_em DESC LIMIT 1")
        .get(o.hash_dedup) as { titulo: string; url_original: string; url_afiliado: string } | undefined;
      if (r) fonte = r;
    } catch {
      /* sem banco (teste) */
    }
  }
  return chaveCanonica(chaveDoProduto(fonte));
}

export function avaliacaoDaOferta(o: OfertaComContexto): AvaliacaoPreco {
  let chave = "";
  try {
    chave = chaveDaOferta(o);
  } catch {
    chave = "";
  }
  let obs: ReturnType<typeof lerObs> = [];
  let mercado: ReturnType<typeof lerMercado> = null;
  try {
    obs = lerObs(chave);
    mercado = lerMercado(chave);
  } catch {
    /* tabelas ainda nao migradas */
  }
  return avaliarPreco({ preco: o.preco, de: o.preco_antigo, desconto_pct: o.desconto_pct, obs, mercado });
}

/** A avaliacao nova no formato antigo (AnalisePreco). */
export function historicoDaAvaliacao(a: AvaliacaoPreco): AnalisePreco {
  const suficiente = a.confianca === "alta" || a.confianca === "media";
  return {
    suficiente,
    amostras: a.leituras,
    mediana: a.referencia,
    menor: null,
    desconto_real: suficiente ? a.desconto_verificado : null,
    menor_preco: a.menor_preco_30d,
    acima_do_normal: a.acima_do_normal,
    antigo_inflado: a.de_inflado,
    maquiado: a.maquiado,
  };
}

export function contextoDaNota(o: OfertaComContexto): ContextoNota {
  const avaliacao = avaliacaoDaOferta(o);
  return {
    avaliacao,
    historico: historicoDaAvaliacao(avaliacao),
    comissao: comissaoEstimada(o),
  };
}
