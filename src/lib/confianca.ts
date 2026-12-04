/**
 * Travas de confianca: ofertas que podem queimar o canal mesmo com preco bom.
 * Modulo puro, testado em tests/melhorias-fork.test.mjs.
 */
import type { AnalisePreco } from "./historico-preco";

/** Lojas onde perfume falsificado e comum: perfume dessas lojas nao vai para os grupos. */
export const LOJAS_SEM_PERFUME = new Set(["shopee", "aliexpress"]);

/** null = confiavel. Texto = motivo do descarte. */
export function motivoDesconfianca(o: { loja: string; nichos?: string | null }, historico?: AnalisePreco): string | null {
  const nichos = (o.nichos || "").split(",").map((s) => s.trim());
  if (nichos.includes("perfumes") && LOJAS_SEM_PERFUME.has((o.loja || "").toLowerCase())) {
    return "Perfume de loja com risco de falsificação";
  }
  if (historico?.maquiado) return "Desconto maquiado (preço normal no histórico)";
  return null;
}
