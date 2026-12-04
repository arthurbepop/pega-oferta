/**
 * Leitura do historico de precos de um produto (tabela historico_precos, alimentada pelo coletor).
 * Modulo puro (sem banco): recebe as amostras e responde se o preco e bom de verdade.
 * Testado em tests/melhorias-fork.test.mjs.
 */

export interface AmostraPreco {
  preco: number;
  criado_em: string;
}

export interface AnalisePreco {
  /** Tem amostras suficientes (3+ em 2+ dias diferentes) para julgar o preco? */
  suficiente: boolean;
  amostras: number;
  /** Mediana dos ultimos 90 dias: o "preco normal" do produto. */
  mediana: number | null;
  menor: number | null;
  /** Desconto calculado contra a mediana, nao contra o "de" que a loja informa. */
  desconto_real: number | null;
  /** O preco atual e o menor dos ultimos 90 dias (e abaixo do normal). */
  menor_preco: boolean;
  /** O preco atual esta acima do normal (nao e promocao de verdade). */
  acima_do_normal: boolean;
  /** O "de R$ X" informado e bem maior que o preco normal: desconto maquiado. */
  antigo_inflado: boolean;
  /** "De" inflado e o preco nao esta abaixo do normal: promocao falsa. */
  maquiado: boolean;
}

export const JANELA_DIAS = 90;
/** Amostras das ultimas horas sao a propria oferta sendo coletada: nao entram na comparacao. */
export const IGNORAR_ULTIMAS_HORAS = 6;
/** "De" acima de 30% da mediana conta como inflado. */
export const FOLGA_ANTIGO = 1.3;
/** Com "de" inflado, abaixo deste desconto real (%) a oferta e tratada como maquiada. */
export const DESCONTO_REAL_MINIMO = 10;

const VAZIA: AnalisePreco = {
  suficiente: false,
  amostras: 0,
  mediana: null,
  menor: null,
  desconto_real: null,
  menor_preco: false,
  acima_do_normal: false,
  antigo_inflado: false,
  maquiado: false,
};

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

export function analisarHistorico(
  precoAtual: number,
  precoAntigo: number | null,
  historico: AmostraPreco[],
  agora: Date = new Date()
): AnalisePreco {
  if (!(precoAtual > 0)) return VAZIA;
  const inicio = agora.getTime() - JANELA_DIAS * 86_400_000;
  const fim = agora.getTime() - IGNORAR_ULTIMAS_HORAS * 3_600_000;
  const validas = historico.filter((a) => {
    const t = Date.parse(a.criado_em);
    return a.preco > 0 && Number.isFinite(t) && t >= inicio && t <= fim;
  });
  const dias = new Set(validas.map((a) => a.criado_em.slice(0, 10)));
  if (validas.length < 3 || dias.size < 2) return { ...VAZIA, amostras: validas.length };

  const precos = validas.map((a) => a.preco);
  const med = mediana(precos);
  const menor = Math.min(...precos);
  const descontoReal = Math.max(0, Math.round((1 - precoAtual / med) * 100));
  const inflado = Boolean(precoAntigo && precoAntigo > med * FOLGA_ANTIGO);
  return {
    suficiente: true,
    amostras: validas.length,
    mediana: Math.round(med * 100) / 100,
    menor,
    desconto_real: descontoReal,
    // Preco que nunca muda nao e "menor preco": precisa estar abaixo do normal tambem
    menor_preco: precoAtual <= menor && precoAtual < med * 0.98,
    acima_do_normal: precoAtual > med * 1.02,
    antigo_inflado: inflado,
    maquiado: inflado && descontoReal < DESCONTO_REAL_MINIMO,
  };
}
