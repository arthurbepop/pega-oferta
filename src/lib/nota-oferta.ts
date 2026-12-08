/**
 * Nota de 0 a 100 de uma oferta, para as outras redes publicarem so as boas.
 * Modulo puro (sem banco): a tela de regras e a esteira usam a mesma conta.
 *
 * Sem contexto, a conta e a original do projeto. Com contexto (historico de precos e nichos,
 * ver lib/contexto-nota), a nota passa a medir o desconto REAL e quanto a oferta rende de comissao.
 */
import type { AnalisePreco } from "./historico-preco";
import type { Comissao } from "./comissao";

/** A partir deste valor por venda (R$) a oferta ganha todos os pontos de comissao da nota. */
export const COMISSAO_TETO_NOTA = 30;

export interface DadosNota {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string;
  imagem_url: string;
}

export interface ContextoNota {
  historico: AnalisePreco;
  comissao: Comissao;
}

export interface Nota {
  nota: number;
  /** De onde veio cada ponto, para a tela explicar a nota. */
  partes: Array<{ nome: string; pontos: number; max: number }>;
}

const LOJAS_GRANDES = new Set(["amazon", "mercadolivre", "magalu", "kabum"]);
const LOJAS_MEDIAS = new Set(["shopee", "aliexpress"]);

/** Desconto da oferta: o informado ou o calculado pelo preco antigo. */
export function descontoDaOferta(o: Pick<DadosNota, "preco" | "preco_antigo" | "desconto_pct">): number {
  const informado = Number(o.desconto_pct) || 0;
  if (informado > 0) return Math.min(99, Math.round(informado));
  if (o.preco_antigo && o.preco > 0 && o.preco_antigo > o.preco) return Math.round((1 - o.preco / o.preco_antigo) * 100);
  return 0;
}

/**
 * Fork: a fonte nao deu o preco "de" (so "Preço: R$ 287") e nao ha historico: o desconto e
 * DESCONHECIDO, nao zero. Decisao do dono (08/12/2026): melhor passar uma oferta cara de vez em
 * quando do que perder uma boa. Desconhecido conta como neutro (metade dos pontos de desconto).
 */
export function descontoDesconhecido(o: Pick<DadosNota, "preco" | "preco_antigo" | "desconto_pct">): boolean {
  return !(Number(o.desconto_pct) > 0) && !(o.preco_antigo && o.preco > 0 && o.preco_antigo > o.preco);
}

function pontosLoja(loja: string, max: number): number {
  return LOJAS_GRANDES.has(loja) ? max : LOJAS_MEDIAS.has(loja) ? Math.round(max / 2) : 0;
}

function tituloClaro(titulo: string): boolean {
  const t = (titulo || "").trim();
  return t.length >= 15 && t.length <= 140;
}

export function notaOferta(o: DadosNota, contexto?: ContextoNota): Nota {
  if (contexto) return notaComContexto(o, contexto);
  const desconto = descontoDaOferta(o);
  const neutro = descontoDesconhecido(o);
  const partes = [
    // 60% ou mais de desconto ja vale os 50 pontos; desconhecido fica no meio
    { nome: neutro ? "Desconto (fonte não informou)" : "Desconto", pontos: neutro ? 25 : Math.round((Math.min(desconto, 60) / 60) * 50), max: 50 },
    { nome: "Preço antigo confirmado", pontos: o.preco_antigo && o.preco > 0 && o.preco_antigo > o.preco ? 10 : 0, max: 10 },
    { nome: "Cupom", pontos: (o.cupom || "").trim() ? 10 : 0, max: 10 },
    { nome: "Foto", pontos: /^https:\/\//i.test(o.imagem_url || "") ? 10 : 0, max: 10 },
    { nome: "Loja", pontos: pontosLoja(o.loja, 10), max: 10 },
    { nome: "Título claro", pontos: tituloClaro(o.titulo) ? 10 : 0, max: 10 },
  ];
  return { nota: Math.min(100, partes.reduce((t, p) => t + p.pontos, 0)), partes };
}

/** Penalidade de quando o "de R$ X" e inventado e o preco nao esta abaixo do normal. */
export const PENALIDADE_MAQUIADO = 20;

/**
 * Nota com historico e comissao (total 100):
 * desconto 35 (real, quando ha historico) + historico 10 + comissao 15 + cupom 10 + foto 10 + loja 10 + titulo 10,
 * menos a penalidade de desconto maquiado.
 */
function notaComContexto(o: DadosNota, { historico, comissao }: ContextoNota): Nota {
  const comHistorico = historico.suficiente && historico.desconto_real !== null;
  const desconto = comHistorico ? historico.desconto_real! : descontoDaOferta(o);
  const neutro = !comHistorico && descontoDesconhecido(o);
  // Sem historico ainda, o produto fica no meio da escala: nem premia nem pune
  const pontosHistorico = !historico.suficiente ? 5 : historico.menor_preco ? 10 : historico.acima_do_normal ? 0 : 5;
  const partes = [
    {
      nome: historico.suficiente ? "Desconto real (90 dias)" : neutro ? "Desconto (fonte não informou)" : "Desconto",
      pontos: neutro ? 18 : Math.round((Math.min(desconto, 50) / 50) * 35),
      max: 35,
    },
    { nome: historico.menor_preco ? "Menor preço em 90 dias" : "Histórico de preço", pontos: pontosHistorico, max: 10 },
    { nome: "Comissão estimada", pontos: Math.round((Math.min(comissao.valor, COMISSAO_TETO_NOTA) / COMISSAO_TETO_NOTA) * 15), max: 15 },
    { nome: "Cupom", pontos: (o.cupom || "").trim() ? 10 : 0, max: 10 },
    { nome: "Foto", pontos: /^https:\/\//i.test(o.imagem_url || "") ? 10 : 0, max: 10 },
    { nome: "Loja", pontos: pontosLoja(o.loja, 10), max: 10 },
    { nome: "Título claro", pontos: tituloClaro(o.titulo) ? 10 : 0, max: 10 },
  ];
  if (historico.maquiado) partes.push({ nome: "Desconto maquiado", pontos: -PENALIDADE_MAQUIADO, max: 0 });
  const total = partes.reduce((t, p) => t + p.pontos, 0);
  return { nota: Math.max(0, Math.min(100, total)), partes };
}
