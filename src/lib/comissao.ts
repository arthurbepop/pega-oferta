/**
 * Comissao estimada de uma oferta: quanto VOCE ganha se ela vender.
 * Modulo puro (sem banco), testado em tests/melhorias-fork.test.mjs.
 *
 * Os percentuais sao estimativas conservadoras levantadas em dez/2026 (tabelas publicas dos
 * programas Amazon Associados, Mercado Livre Afiliados e Shopee Afiliados). Mudam por campanha:
 * confira no painel de cada programa e ajuste aqui se precisar.
 */

type TabelaLoja = Record<string, number> & { _padrao: number };

export const COMISSAO_POR_LOJA: Record<string, TabelaLoja> = {
  amazon: {
    _padrao: 7,
    beleza: 13,
    perfumes: 13,
    bebes: 13,
    moda: 11,
    acessorios: 11,
    pet: 11,
    livros: 10,
    casa: 8,
    ferramentas: 8,
    fitness: 8,
    brinquedos: 8,
    tvs: 5,
    tech: 4,
    notebooks: 4,
    "placas-video": 4,
    monitores: 4,
    perifericos: 4,
    celulares: 4,
    games: 3,
  },
  mercadolivre: {
    _padrao: 6,
    beleza: 12,
    perfumes: 12,
    bebes: 12,
    moda: 8,
    acessorios: 8,
    casa: 8,
    ferramentas: 8,
    fitness: 8,
    pet: 8,
    brinquedos: 8,
    perifericos: 6,
    tvs: 6,
    tech: 5,
    notebooks: 5,
    "placas-video": 5,
    monitores: 5,
    celulares: 4,
    games: 4,
  },
  shopee: {
    _padrao: 6,
    moda: 12,
    acessorios: 12,
    beleza: 10,
    perfumes: 10,
    casa: 8,
    pet: 8,
    fitness: 8,
    brinquedos: 8,
    perifericos: 4,
    tech: 3,
    notebooks: 3,
    "placas-video": 3,
    monitores: 3,
    tvs: 3,
    celulares: 3,
    games: 3,
  },
  aliexpress: { _padrao: 5 },
  // KaBuM! pela Awin: programa informa de 5% a 10% conforme a categoria (estimativa conservadora)
  kabum: { _padrao: 5 },
  acer: { _padrao: 5 },
  awin: { _padrao: 5 },
};

export interface Comissao {
  /** Percentual estimado (0 quando a loja nao tem programa conhecido). */
  pct: number;
  /** Valor estimado em reais por venda. */
  valor: number;
}

/**
 * Oferta com mais de um nicho (ex.: "tech,placas-video") usa o MENOR percentual entre eles,
 * para a estimativa nunca prometer mais do que a loja paga.
 */
export function comissaoEstimada(o: { loja: string; preco: number; nichos?: string | null }): Comissao {
  const tabela = COMISSAO_POR_LOJA[(o.loja || "").toLowerCase()];
  if (!tabela || !(o.preco > 0)) return { pct: 0, valor: 0 };
  const nichos = (o.nichos || "").split(",").map((s) => s.trim()).filter(Boolean);
  const conhecidos = nichos.map((n) => tabela[n]).filter((v): v is number => typeof v === "number");
  const pct = conhecidos.length ? Math.min(...conhecidos) : tabela._padrao;
  return { pct, valor: Math.round(o.preco * pct) / 100 };
}

