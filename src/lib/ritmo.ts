/**
 * Fork: ritmo do dia no WhatsApp. O limite diario e espalhado pela janela de envio: na metade da
 * janela, no maximo metade do limite (+ folga). Antes saia tudo de dia, o limite acabava por volta
 * das 20h e a noite (horario nobre) ficava sem post. Modulo puro (tests/ritmo.test.mjs).
 */
export const FOLGA_RITMO = 4;

function minutos(hhmm: string, padrao: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : padrao;
}

/** true = ja passou do ritmo agora (espera um pouco antes de mandar mais no WhatsApp). */
export function foraDoRitmo(limite: number, inicio: string, fim: string, enviadosHoje: number, minutoAgora: number): boolean {
  if (!(limite > 0)) return false;
  const ini = minutos(inicio, 0);
  let f = minutos(fim, 23 * 60 + 59);
  let agora = minutoAgora;
  if (f <= ini) {
    // janela que passa da meia-noite (07:00 as 00:00)
    f += 24 * 60;
    if (agora < ini) agora += 24 * 60;
  }
  const fracao = Math.min(1, Math.max(0, (agora - ini) / (f - ini)));
  return enviadosHoje >= Math.ceil(limite * fracao) + FOLGA_RITMO;
}
