/**
 * Comentario pessoal de uma linha nas ofertas que se destacam (variavel {{comentario}} da mensagem).
 * Modulo puro (sem banco), testado em tests/melhorias-fork.test.mjs.
 *
 * Tom misturado conforme a oferta:
 * - tecnico em hardware (diz se vale e por que);
 * - parceiro, com sotaque do Sul, em perfumes, acessorios, beleza e moda;
 * - zoeira nos achadinhos (preco muito baixo ou desconto absurdo).
 * Oferta comum sai sem comentario: o comentario e o sinal de que a oferta e boa.
 */
import type { AnalisePreco } from "./historico-preco";

export type Tom = "tecnico" | "parceiro" | "zoeiro";

export type Situacao = "menor_preco" | "desconto_real" | "achadinho";

export interface DadosComentario {
  titulo: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  loja: string;
  nichos?: string | null;
  historico?: AnalisePreco | null;
}

/** Desconto real (com historico) a partir do qual a oferta ganha comentario. */
export const DESCONTO_REAL_DESTAQUE = 25;
/** Sem historico, so desconto informado muito alto conta como achadinho. */
export const DESCONTO_INFORMADO_ACHADINHO = 60;
/** Queda minima (%) sobre o preco normal para o "menor preco" virar comentario. */
export const MENOR_PRECO_QUEDA_MINIMA = 5;
/** Ate este preco, com bom desconto, e achadinho. */
export const PRECO_ACHADINHO = 30;

const NICHOS_TECNICOS = new Set(["tech", "placas-video", "notebooks", "tvs", "monitores", "perifericos", "celulares", "games"]);
const NICHOS_PARCEIRO = new Set(["perfumes", "acessorios", "beleza", "moda"]);

// {pct} = desconto real, {normal} = preco normal (mediana de 90 dias)
// Fork (dois pila): tudo em minusculas, sem exagero no sotaque e sem piada forcada.
const FRASES: Record<Tom, Record<Situacao, string[]>> = {
  tecnico: {
    menor_preco: [
      "menor preço em 3 meses. se tava esperando baixar, é agora.",
      "o mais barato que ele ficou nos últimos 90 dias.",
      "menor preço em 90 dias. difícil ver mais barato tão cedo.",
      "nunca esteve tão barato nos últimos 3 meses.",
      "preço mais baixo dos últimos 90 dias. vale o upgrade.",
    ],
    desconto_real: [
      "{pct}% abaixo do que costuma custar. desconto de verdade.",
      "normalmente sai por {normal}. hoje tá {pct}% mais barato.",
      "comparei com o histórico: {pct}% abaixo do normal.",
      "{pct}% mais barato que o preço de sempre.",
    ],
    achadinho: [
      "preço fora da curva. confere no carrinho antes que corrijam.",
      "bem abaixo do normal pra esse tipo de produto.",
      "esse preço parece erro. se for, aproveita antes de corrigirem.",
    ],
  },
  parceiro: {
    menor_preco: [
      "menor preço em 3 meses. esse eu pegaria.",
      "o mais barato dos últimos 90 dias.",
      "nunca esteve tão em conta nos últimos 3 meses.",
      "bah, menor preço em 90 dias.",
      "menor preço em 3 meses. pode ir sem medo.",
    ],
    desconto_real: [
      "{pct}% abaixo do que costuma custar. esse eu pegaria.",
      "normalmente sai por {normal}, hoje tá bem mais em conta.",
      "{pct}% mais barato que o de costume.",
      "tá {pct}% abaixo do normal. boa hora pra garantir.",
    ],
    achadinho: [
      "preço muito abaixo do normal. corre que acaba.",
      "esse preço não costuma aparecer.",
      "barato demais pra deixar passar.",
    ],
  },
  zoeiro: {
    menor_preco: [
      "menor preço em 90 dias. a loja deve ter esquecido de cobrar.",
      "o mais barato dos últimos 3 meses.",
      "menor preço em 90 dias. acontece pouco.",
    ],
    desconto_real: [
      "{pct}% abaixo do normal. a loja tá de bom humor hoje.",
      "costuma sair por {normal}. hoje veio com desconto de verdade.",
    ],
    achadinho: [
      "mais barato que o lanche da tarde.",
      "esse preço parece erro. se for, aproveita antes de corrigirem.",
      "preço de bala de mercadinho.",
      "baratinho demais pra pensar muito.",
    ],
  },
};

function moeda(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v >= 100 ? 0 : 2 });
}

/** Escolha estavel pelo titulo: a previa mostra exatamente a frase que vai ser enviada. */
function escolher<T>(lista: T[], chave: string): T {
  let h = 0;
  for (let i = 0; i < chave.length; i++) h = (h * 31 + chave.charCodeAt(i)) >>> 0;
  return lista[h % lista.length];
}

function descontoInformado(o: DadosComentario): number {
  const informado = Number(o.desconto_pct) || 0;
  if (informado > 0) return informado;
  if (o.preco_antigo && o.preco > 0 && o.preco_antigo > o.preco) return Math.round((1 - o.preco / o.preco_antigo) * 100);
  return 0;
}

/** Em que situacao de destaque a oferta esta (null = oferta comum, sem comentario). */
export function situacaoDaOferta(o: DadosComentario): Situacao | null {
  if (!(o.preco > 0)) return null;
  const h = o.historico;
  if (h?.maquiado) return null;
  const desconto = descontoInformado(o);
  if (h?.suficiente) {
    // Menor preco que caiu so 1 ou 2% nao e destaque
    if (h.menor_preco && (h.desconto_real || 0) >= MENOR_PRECO_QUEDA_MINIMA) return "menor_preco";
    if ((h.desconto_real || 0) >= DESCONTO_REAL_DESTAQUE) return "desconto_real";
    if (h.acima_do_normal) return null;
  }
  if (o.preco <= PRECO_ACHADINHO && desconto >= 40) return "achadinho";
  if (!h?.suficiente && desconto >= DESCONTO_INFORMADO_ACHADINHO) return "achadinho";
  return null;
}

export function tomDaOferta(o: DadosComentario, situacao: Situacao): Tom {
  if (situacao === "achadinho" && o.preco <= PRECO_ACHADINHO) return "zoeiro";
  const nichos = (o.nichos || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (nichos.some((n) => NICHOS_TECNICOS.has(n))) return "tecnico";
  if (nichos.some((n) => NICHOS_PARCEIRO.has(n))) return "parceiro";
  return "zoeiro";
}

/** Linha de comentario, ou "" quando a oferta nao se destaca. */
export function gerarComentario(o: DadosComentario): string {
  const situacao = situacaoDaOferta(o);
  if (!situacao) return "";
  const tom = tomDaOferta(o, situacao);
  let frases = FRASES[tom][situacao];
  // Frase com {normal} so faz sentido quando ha historico
  if (!o.historico?.mediana) frases = frases.filter((f) => !f.includes("{normal}"));
  const frase = escolher(frases, o.titulo || "");
  return frase
    .replaceAll("{pct}", String(o.historico?.desconto_real ?? descontoInformado(o)))
    .replaceAll("{normal}", o.historico?.mediana ? moeda(o.historico.mediana) : "");
}
