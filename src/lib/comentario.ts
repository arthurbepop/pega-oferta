/**
 * Comentario pessoal de uma oferta ja salva no banco: junta historico de precos e nichos
 * e passa para o gerador de frases (lib/frases, puro).
 */
import { contextoDaNota } from "./contexto-nota";
import { classificarNichos } from "./nichos";
import { gerarComentario } from "./frases";

export function comentarioDaOferta(o: {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  hash_dedup?: string | null;
  nichos?: string | null;
}): string {
  try {
    const nichos = o.nichos ?? classificarNichos(o.titulo || "").join(",");
    const { historico } = contextoDaNota({ ...o, nichos });
    return gerarComentario({ ...o, nichos, historico });
  } catch {
    // Comentario e enfeite: se algo falhar, a oferta sai sem ele
    return "";
  }
}
