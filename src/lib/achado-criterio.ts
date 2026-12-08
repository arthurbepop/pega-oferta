/**
 * Fork: quando uma oferta vira "achado absurdo" (sai com a arte para compartilhar).
 * Puro, sem banco: testado em tests/achado.test.mjs.
 */

export interface DadosAchado {
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
}

/** O que o historico de precos diz (ver lib/historico-preco). */
export interface HistoricoAchado {
  suficiente: boolean;
  desconto_real: number | null;
  maquiado: boolean;
  antigo_inflado: boolean;
  acima_do_normal: boolean;
}

export interface RegraAchado {
  desconto_min: number;
  /** Abaixo disso nao vale arte (cabo de R$ 9 com 70% off nao e achado). */
  preco_min: number;
}

export const REGRA_ACHADO_PADRAO: RegraAchado = { desconto_min: 60, preco_min: 30 };

function descontoInformado(o: DadosAchado): number {
  const d = Number(o.desconto_pct) || 0;
  if (d > 0) return Math.round(d);
  if (o.preco_antigo && o.preco > 0 && o.preco_antigo > o.preco) return Math.round((1 - o.preco / o.preco_antigo) * 100);
  return 0;
}

/**
 * Desconto que vale para o achado: com historico suficiente, o desconto real (contra a mediana de 90 dias);
 * sem historico, o informado pela loja, desde que o "de" nao pareca inflado. 0 = nao e achado.
 */
export function descontoDoAchado(o: DadosAchado, h: HistoricoAchado | null): number {
  if (h?.maquiado || h?.acima_do_normal) return 0;
  if (h?.suficiente && h.desconto_real !== null) return Math.round(h.desconto_real);
  if (h?.antigo_inflado) return 0;
  return descontoInformado(o);
}

export function ehAchadoAbsurdo(o: DadosAchado, h: HistoricoAchado | null, regra: RegraAchado = REGRA_ACHADO_PADRAO): boolean {
  if (!(o.preco >= regra.preco_min)) return false;
  return descontoDoAchado(o, h) >= regra.desconto_min;
}

/** Marca da legenda: tambem serve para contar quantos achados o grupo ja recebeu no dia. */
export const MARCA_ACHADO = "🚨 *achado absurdo*";

/** Linha que vai no fim da legenda do achado. */
export function linhaDoAchado(): string {
  return `\n\n${MARCA_ACHADO}: encaminha pra quem ia gostar 📲`;
}

/** Texto do convite na arte: curto e legivel (sem https://, sem www.). */
export function conviteLegivel(link: string): string {
  return link.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}
