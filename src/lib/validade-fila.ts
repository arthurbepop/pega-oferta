/**
 * Fork (09/12/2026): validade da oferta na fila. As fontes (La Promotion, Fraguas84, Rei da Promo)
 * postam quando o preco esta bom, e esse preco costuma durar poucas horas. O bot nao consegue
 * reler o preco na Amazon (captcha) nem na Shopee, entao o que protege o canal de postar preco
 * vencido e o tempo: oferta que chegou ha mais de HORAS_VALIDADE_FILA sai da fila.
 * Modulo puro (sem banco): tests/validade-fila.test.mjs.
 */

export const HORAS_VALIDADE_FILA = 3;

export const MOTIVO_VENCIDA = `Chegou há mais de ${HORAS_VALIDADE_FILA}h`;

/** Horario (ISO) antes do qual a oferta ja nao vale para a fila. */
export function limiteValidadeISO(agora = Date.now()): string {
  return new Date(agora - HORAS_VALIDADE_FILA * 3600_000).toISOString();
}

/** A oferta chegou (hora do post na fonte) ha mais tempo que a validade da fila? */
export function ofertaVencida(criadoEm: string | null | undefined, agora = Date.now()): boolean {
  const t = Date.parse(criadoEm || "");
  return Number.isFinite(t) && t < agora - HORAS_VALIDADE_FILA * 3600_000;
}
