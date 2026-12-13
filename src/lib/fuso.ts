/**
 * Modulo unico de fuso horario do Pega-Oferta.
 * Usa PEGA_FUSO (padrao America/Sao_Paulo) via Intl.DateTimeFormat para evitar divergencias
 * entre containers UTC, maquinas locais e offsets fixos (-03:00).
 */

export function fusoHorario(): string {
  return (process.env.PEGA_FUSO || "America/Sao_Paulo").trim() || "America/Sao_Paulo";
}

export interface RelogioNoFuso {
  dia: string;
  diaCurto: string;
  ano: number;
  mes: number;
  diaMes: number;
  h: number;
  m: number;
  s: number;
  minuto: number;
  semana: number;
  diaDoAno: number;
}

const SEMANAS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function relogioNoFuso(agora = new Date(), fuso = fusoHorario()): RelogioNoFuso {
  try {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: fuso,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    }).formatToParts(agora);
    const v = (t: string) => partes.find((p) => p.type === t)?.value || "";
    const ano = Number(v("year")) || agora.getUTCFullYear();
    const mes = Number(v("month")) || agora.getUTCMonth() + 1;
    const diaMes = Number(v("day")) || agora.getUTCDate();
    const h = (Number(v("hour")) || 0) % 24;
    const m = Number(v("minute")) || 0;
    const s = Number(v("second")) || 0;
    const dia = `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(diaMes).padStart(2, "0")}`;
    const diaCurto = `${String(diaMes).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;
    const semanaIdx = SEMANAS.indexOf(v("weekday"));
    const semana = semanaIdx >= 0 ? semanaIdx : agora.getDay();
    const diaDoAno = Math.floor((Date.UTC(ano, mes - 1, diaMes) - Date.UTC(ano, 0, 1)) / 86_400_000);
    return { dia, diaCurto, ano, mes, diaMes, h, m, s, minuto: h * 60 + m, semana, diaDoAno };
  } catch {
    const ano = agora.getFullYear();
    const mes = agora.getMonth() + 1;
    const diaMes = agora.getDate();
    const h = agora.getHours();
    const m = agora.getMinutes();
    const s = agora.getSeconds();
    const dia = `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(diaMes).padStart(2, "0")}`;
    const diaCurto = `${String(diaMes).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;
    const diaDoAno = Math.floor((Date.UTC(ano, mes - 1, diaMes) - Date.UTC(ano, 0, 1)) / 86_400_000);
    return { dia, diaCurto, ano, mes, diaMes, h, m, s, minuto: h * 60 + m, semana: agora.getDay(), diaDoAno };
  }
}

export function diaNoFuso(agora = new Date(), fuso = fusoHorario()): string {
  return relogioNoFuso(agora, fuso).dia;
}

/** Meia-noite (00:00:00.000) do dia de `agora` no fuso especificado, em ISO UTC. */
export function inicioDoDiaNoFusoISO(agora = new Date(), fuso = fusoHorario()): string {
  const { h, m, s } = relogioNoFuso(agora, fuso);
  const msDesdeMeiaNoite = ((h * 60 + m) * 60 + s) * 1000 + agora.getUTCMilliseconds();
  const aprox = new Date(agora.getTime() - msDesdeMeiaNoite);
  const check = relogioNoFuso(aprox, fuso);
  if (check.h === 0 && check.m === 0 && check.s === 0) return aprox.toISOString();
  const desvioMin = check.h >= 12 ? 24 * 60 - (check.h * 60 + check.m) : -(check.h * 60 + check.m);
  return new Date(aprox.getTime() + desvioMin * 60_000).toISOString();
}

const RE_DATA_SEM_OFFSET = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/;

/**
 * Converte uma data vinda de fonte externa para ISO UTC.
 * - Se ja trouxer timezone (Z, +HH:MM, -HH:MM, GMT, UTC), preserva o instante exato.
 * - Se vier sem offset (ex.: "2026-12-13 10:30:00" de Promobit/Pechinchou), interpreta no fuso configurado.
 */
export function parseDataNoFuso(raw: string | null | undefined, fuso = fusoHorario(), fallback = new Date()): string {
  const s = (raw || "").trim();
  if (!s) return fallback.toISOString();

  const semOffset = RE_DATA_SEM_OFFSET.exec(s);
  if (semOffset) {
    const ano = Number(semOffset[1]);
    const mes = Number(semOffset[2]);
    const dia = Number(semOffset[3]);
    const h = Number(semOffset[4] || 0);
    const m = Number(semOffset[5] || 0);
    const seg = Number(semOffset[6] || 0);
    const ms = Number((semOffset[7] || "0").padEnd(3, "0"));
    const alvoLocalComoUtc = Date.UTC(ano, mes - 1, dia, h, m, seg, ms);
    const r1 = relogioNoFuso(new Date(alvoLocalComoUtc), fuso);
    const visto1 = Date.UTC(r1.ano, r1.mes - 1, r1.diaMes, r1.h, r1.m, r1.s, ms);
    let corrigido = alvoLocalComoUtc - (visto1 - alvoLocalComoUtc);
    const r2 = relogioNoFuso(new Date(corrigido), fuso);
    const visto2 = Date.UTC(r2.ano, r2.mes - 1, r2.diaMes, r2.h, r2.m, r2.s, ms);
    if (visto2 !== alvoLocalComoUtc) {
      corrigido -= visto2 - alvoLocalComoUtc;
    }
    return new Date(corrigido).toISOString();
  }

  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? fallback.toISOString() : new Date(parsed).toISOString();
}
