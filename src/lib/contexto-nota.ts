/**
 * Monta o contexto da nota de uma oferta: historico de precos (banco) + comissao estimada.
 * Fica separado da nota (que e pura) para a nota continuar testavel sem banco.
 */
import { getDbV3 } from "./db-v3";
import { analisarHistorico, JANELA_DIAS, type AmostraPreco } from "./historico-preco";
import { comissaoEstimada } from "./comissao";
import type { ContextoNota } from "./nota-oferta";

export interface OfertaComContexto {
  hash_dedup?: string | null;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  nichos?: string | null;
}

export function amostrasDoHistorico(hashDedup: string): AmostraPreco[] {
  if (!hashDedup) return [];
  const desde = new Date(Date.now() - JANELA_DIAS * 86_400_000).toISOString();
  return getDbV3()
    .prepare("SELECT preco, criado_em FROM historico_precos WHERE hash_dedup = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 500")
    .all(hashDedup, desde) as unknown as AmostraPreco[];
}

export function contextoDaNota(o: OfertaComContexto): ContextoNota {
  return {
    historico: analisarHistorico(o.preco, o.preco_antigo, amostrasDoHistorico(o.hash_dedup || "")),
    comissao: comissaoEstimada(o),
  };
}
