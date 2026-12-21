/**
 * Preco de referencia de um produto e o desconto VERIFICADO de uma oferta.
 *
 * O "de R$ X" que a loja informa nao serve de base: na auditoria de 13/12/2026 o desconto
 * informado tinha mediana de 43% em perfumes e o 212 VIP Black saiu como "-49%" sendo vendido
 * pelo mesmo preco na Amazon. A referencia vem de duas fontes nossas, em ordem de confianca:
 *
 * 1. alta: historico do preco de pagina/anuncio do produto (4+ leituras em 3+ dias, 90 dias).
 *    Como na regra europeia de anuncio de desconto (Diretiva Omnibus, art. 6a), o preco anterior
 *    e o MENOR preco dos ultimos 30 dias (sem as ultimas horas, que sao a propria promocao); sem
 *    leitura em 30 dias, a mediana de 90 dias.
 * 2. media: mercado agora, mediana do preco dos vendedores do mesmo produto de catalogo do
 *    Mercado Livre (2+ vendedores, leitura de ate 48 h).
 *
 * Sem nenhuma das duas a confianca e "baixa" (so o "de" da loja) ou "nenhuma".
 *
 * Modulo puro, sem banco (testado em tests/historico-robusto.test.mjs).
 */

export type TipoObs = "oferta" | "pagina" | "mercado";

export interface ObsPreco {
  preco: number;
  tipo: TipoObs | string;
  criado_em: string;
}

export interface SnapMercado {
  vendedores: number;
  menor: number | null;
  mediana: number | null;
  checado_em: string;
}

export type Confianca = "alta" | "media" | "baixa" | "nenhuma";

export interface AvaliacaoPreco {
  pior_recorrente?: boolean;
  confianca: Confianca;
  /** Preco normal do produto (base do desconto verificado). */
  referencia: number | null;
  /** Desconto contra a referencia (null sem referencia). */
  desconto_verificado: number | null;
  /** Desconto contra o "de" da loja (o que a fonte diz). */
  desconto_informado: number;
  /** O "de" da loja passa da referencia em mais de 15%. */
  de_inflado: boolean;
  /** "De" inflado e o preco nao esta abaixo do normal: promocao falsa. */
  maquiado: boolean;
  /** Menor preco que vimos em 30 dias (3+ leituras). */
  menor_preco_30d: boolean;
  /** Mais barato que todos os vendedores do catalogo agora. */
  abaixo_do_mercado: boolean;
  /** Acima do preco normal: nao e promocao. */
  acima_do_normal: boolean;
  /** "De" para mostrar no post: o da loja se for plausivel, a referencia se for menor, ou nada. */
  de_exibir: number | null;
  leituras: number;
}

export const JANELA_HIST_DIAS = 90;
export const MIN_LEITURAS_ALTA = 4;
export const MIN_DIAS_ALTA = 3;
export const VALIDADE_MERCADO_H = 48;
/** O "de" pode passar da referencia em ate 15% (arredondamento, variacao de vendedor). */
export const FOLGA_DE = 1.15;
/** Com "de" inflado, abaixo deste desconto verificado a oferta e maquiada. */
export const DESCONTO_MINIMO_REAL = 10;
/** Leituras das ultimas horas sao a propria oferta: nao entram no "menor preco". */
export const IGNORAR_ULTIMAS_H = 6;

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function descontoInformado(preco: number, de: number | null | undefined, pct?: number | null): number {
  if (de && preco > 0 && de > preco) return Math.round((1 - preco / de) * 100);
  return Math.max(0, Math.min(99, Math.round(Number(pct) || 0)));
}

export function avaliarPreco(entrada: {
  preco: number;
  de: number | null | undefined;
  desconto_pct?: number | null;
  obs: ObsPreco[];
  mercado: SnapMercado | null;
  agora?: Date;
}): AvaliacaoPreco {
  const agora = (entrada.agora || new Date()).getTime();
  const preco = entrada.preco;
  const informado = descontoInformado(preco, entrada.de, entrada.desconto_pct);
  const base: AvaliacaoPreco = {
    confianca: informado > 0 ? "baixa" : "nenhuma",
    referencia: null,
    desconto_verificado: null,
    desconto_informado: informado,
    de_inflado: false,
    maquiado: false,
    menor_preco_30d: false,
    abaixo_do_mercado: false,
    acima_do_normal: false,
    de_exibir: entrada.de && entrada.de > preco ? entrada.de : null,
    leituras: 0,
  };
  if (!(preco > 0)) return base;

  const validas = entrada.obs.filter((o) => {
    const t = Date.parse(o.criado_em);
    return o.preco > 0 && Number.isFinite(t) && t >= agora - JANELA_HIST_DIAS * 86_400_000 && t <= agora;
  });
  base.leituras = validas.length;

  // 1. preco normal pelo historico de pagina/anuncio
  const paginas = validas.filter((o) => o.tipo === "pagina");
  const diasPagina = new Set(paginas.map((o) => o.criado_em.slice(0, 10)));
  let referencia: number | null = null;
  let confianca: Confianca = base.confianca;
  let normal: number | null = null;
  if (paginas.length >= MIN_LEITURAS_ALTA && diasPagina.size >= MIN_DIAS_ALTA) {
    normal = mediana(paginas.map((o) => o.preco));
    const corteRecente = agora - IGNORAR_ULTIMAS_H * 3_600_000;
    const ultimos30 = paginas.filter((o) => {
      const t = Date.parse(o.criado_em);
      return t >= agora - 30 * 86_400_000 && t <= corteRecente;
    });
    referencia = ultimos30.length ? Math.min(...ultimos30.map((o) => o.preco)) : normal;
    confianca = "alta";
  }

  // 2. mercado agora (catalogo do ML)
  const m = entrada.mercado;
  const mercadoValido =
    m && m.vendedores >= 2 && (m.mediana || 0) > 0 && agora - Date.parse(m.checado_em) <= VALIDADE_MERCADO_H * 3_600_000;
  if (!referencia && mercadoValido) {
    referencia = m!.mediana!;
    normal = referencia;
    confianca = "media";
  }

  // Menor preco em 30 dias: oferta + pagina, sem as ultimas horas (que sao esta mesma oferta)
  const corte = agora - IGNORAR_ULTIMAS_H * 3_600_000;
  const antigas30 = validas.filter((o) => {
    const t = Date.parse(o.criado_em);
    return t >= agora - 30 * 86_400_000 && t <= corte && o.tipo !== "mercado";
  });
  if (antigas30.length >= 3) {
    const menor = Math.min(...antigas30.map((o) => o.preco));
    base.menor_preco_30d = preco <= menor && (!referencia || preco < referencia * 0.98);
  }
  if (mercadoValido && (m!.menor || 0) > 0) base.abaixo_do_mercado = preco < m!.menor! * 0.99;

  // Sinal de veto, não evidência suficiente para anunciar economia.
  const diasMaisBaratos = new Set(antigas30
    .filter(o => o.tipo === "oferta" && preco > 1.02 * o.preco)
    .map(o => new Date(Date.parse(o.criado_em) - 3 * 3600_000).toISOString().slice(0, 10)));
  base.pior_recorrente = diasMaisBaratos.size >= 2;
  if (!referencia) {
    if ((entrada.de || 0) > 2 * preco || (!entrada.de && informado > 50)) {
      base.de_exibir = null;
      base.desconto_informado = 0;
      base.de_inflado = true;
    }
    return base;
  }

  const verificado = Math.max(0, Math.round((1 - preco / referencia) * 100));
  const de = entrada.de && entrada.de > preco ? entrada.de : null;
  const inflado = Boolean(de && de > referencia * FOLGA_DE);
  let deExibir: number | null = null;
  if (de && !inflado) deExibir = de;
  else if (referencia > preco * 1.05) deExibir = r2(referencia);

  return {
    ...base,
    confianca,
    referencia: r2(referencia),
    desconto_verificado: verificado,
    de_inflado: inflado,
    maquiado: inflado && verificado < DESCONTO_MINIMO_REAL,
    acima_do_normal: preco > (normal || referencia) * 1.02,
    de_exibir: deExibir,
  };
}
