/**
 * Fork: o Instagram do dois pila leva so as melhores ofertas do dia. Cada oferta sai num post do
 * feed com a arte da marca (4:5) e no story. Limite por dia e nota minima proprios, mais apertados
 * que os das outras redes: no Instagram, poucas e boas rendem mais que muitas.
 * Puro, sem banco: testado em tests/instagram.test.mjs.
 */

export interface RegrasInstagram {
  /** Posts por dia no Instagram (feed + story contam como 1). */
  limite_dia: number;
  /** Nota minima da oferta (0 a 100; "boas" = 60, "bombas" = 80). */
  nota_min: number;
  /** Tambem posta o story junto com o feed. */
  story: boolean;
}

export const INSTAGRAM_PADRAO: RegrasInstagram = { limite_dia: 4, nota_min: 75, story: true };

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

/** Limite do dia de um canal das redes: no Instagram, o menor entre o geral e o do Instagram. */
export function limiteDoDiaDaRede(instancia: string, limiteGeral: number, ig: RegrasInstagram): number {
  if (instancia !== "instagram") return limiteGeral;
  return limiteGeral > 0 ? Math.min(limiteGeral, ig.limite_dia) : ig.limite_dia;
}

/** null = a oferta serve para o Instagram. Texto = motivo do descarte. */
export function motivoForaDoInstagram(nota: number, ig: RegrasInstagram): string | null {
  return nota < ig.nota_min ? `Instagram leva só as melhores: nota ${nota} (mínimo ${ig.nota_min})` : null;
}
