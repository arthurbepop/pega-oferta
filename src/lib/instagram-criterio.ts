/**
 * Fork: regras do Instagram do dois pila. O story sai no mesmo ritmo do X (toda oferta que a
 * esteira manda, dentro do limite geral das redes). O post do feed, com a arte da marca (4:5),
 * fica so para as bombas (nota 80 ou mais, o mesmo "bombas" das Regras das redes), poucas por dia.
 * Puro, sem banco: testado em tests/instagram.test.mjs.
 */

export interface RegrasInstagram {
  /** Posts no feed por dia (so bombas). O story nao conta aqui: segue o limite geral das redes. */
  limite_dia: number;
  /** Nota minima para ir ao feed (0 a 100; "bombas" = 80). */
  nota_min: number;
  /** Posta o story de toda oferta que chega ao Instagram. */
  story: boolean;
}

/** Nota das "bombas" nas Regras das redes (lib/regras-redes, NOTA_DO_NIVEL.bombas). */
export const NOTA_BOMBA = 80;

export const INSTAGRAM_PADRAO: RegrasInstagram = { limite_dia: 4, nota_min: NOTA_BOMBA, story: true };

export function validarRegrasInstagram(bruto: unknown): RegrasInstagram {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Partial<Record<keyof RegrasInstagram, unknown>>;
  const num = (v: unknown, padrao: number, min: number, max: number) => {
    const n = Number(v);
    return v !== undefined && v !== null && v !== "" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : padrao;
  };
  return {
    limite_dia: num(b.limite_dia, INSTAGRAM_PADRAO.limite_dia, 1, 20),
    nota_min: num(b.nota_min, INSTAGRAM_PADRAO.nota_min, 0, 100),
    story: typeof b.story === "boolean" ? b.story : INSTAGRAM_PADRAO.story,
  };
}

/**
 * Limite do dia de um canal das redes. Com o story ligado, o Instagram segue o limite geral (como
 * o X). Sem story, so sai feed, entao vale o limite do feed.
 */
/**
 * Threads: teto proprio de ofertas por dia. Em 13/12/2026 o Threads removeu 6 posts em 24h por
 * "acoes em volume elevado" (spam) com ~24 ofertas por dia, cada uma com resposta de link.
 */
export const LIMITE_THREADS_DIA = 6;

export function limiteDoDiaDaRede(instancia: string, limiteGeral: number, ig: RegrasInstagram): number {
  if (instancia === "threads") return limiteGeral > 0 ? Math.min(limiteGeral, LIMITE_THREADS_DIA) : LIMITE_THREADS_DIA;
  if (instancia !== "instagram" || ig.story) return limiteGeral;
  return limiteGeral > 0 ? Math.min(limiteGeral, ig.limite_dia) : ig.limite_dia;
}

/**
 * A oferta vai tambem para o feed? So bomba, com o preco conferido (historico ou mercado; decisao
 * do dono em 15/12/2026: no feed so oferta validada e muito boa), e enquanto houver vaga no dia.
 * `conferido` omitido conta como conferido (chamadas antigas).
 */
export function vaiProFeed(nota: number, feedHoje: number, ig: RegrasInstagram, conferido = true): boolean {
  return conferido && nota >= ig.nota_min && feedHoje < ig.limite_dia;
}

/**
 * null = a oferta serve para o Instagram. Com story, toda oferta serve (o feed decide na hora).
 * Sem story, so as bombas.
 */
export function motivoForaDoInstagram(nota: number, ig: RegrasInstagram): string | null {
  if (ig.story) return null;
  return nota < ig.nota_min ? `Instagram sem story leva só bombas: nota ${nota} (mínimo ${ig.nota_min})` : null;
}
