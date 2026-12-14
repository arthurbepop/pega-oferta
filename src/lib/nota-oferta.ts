/**
 * Nota de 0 a 100 de uma oferta, para as outras redes publicarem so as boas.
 * Modulo puro (sem banco): a tela de regras e a esteira usam a mesma conta.
 *
 * Sem contexto, a conta e a original do projeto. Com contexto (historico de precos e nichos,
 * ver lib/contexto-nota), a nota passa a medir o desconto REAL e quanto a oferta rende de comissao.
 */
import type { AnalisePreco } from "./historico-preco";
import type { Comissao } from "./comissao";
import type { AvaliacaoPreco } from "./referencia-preco";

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
  /** Avaliacao do preco com referencia verificada (lib/referencia-preco). Com ela, vale a nota v2. */
  avaliacao?: AvaliacaoPreco;
  /** Regra de transicao enquanto o monitor de precos nao tem leitura de mercado (ver notaV2). */
  transicao?: { ativa: boolean; teto: number };
  /** La Promotion / EconoMister: curadoria humana, o desconto informado vale (ver lib/contexto-nota). */
  fonteConfiavel?: boolean;
}

export interface Nota {
  nota: number;
  /** De onde veio cada ponto, para a tela explicar a nota. */
  partes: Array<{ nome: string; pontos: number; max: number }>;
}

const LOJAS_GRANDES = new Set(["amazon", "mercadolivre", "magalu", "kabum", "acer"]);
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
  if (contexto?.avaliacao) return notaV2(o, contexto.avaliacao, contexto.comissao, contexto.transicao, contexto.fonteConfiavel);
  if (contexto) return notaComContexto(o, contexto);
  const desconto = descontoDaOferta(o);
  const neutro = descontoDesconhecido(o);
  const partes = [
    // 60% ou mais de desconto ja vale os 50 pontos; desconhecido fica no meio
    { nome: "Desconto", pontos: neutro ? 25 : Math.round((Math.min(desconto, 60) / 60) * 50), max: 50 },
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
      nome: historico.suficiente ? "Desconto real (90 dias)" : "Desconto",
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

/**
 * Nota v2 (auditoria de 13/12/2026). A v1 dava ~34 pontos de graca (foto, loja, titulo e historico
 * neutro) e 35 pelo "de" da loja sem conferir: 71% das ofertas passavam do corte 60, e o
 * 212 VIP Black com desconto inventado tirou 94. Na v2 a nota mede o valor REAL da oferta:
 *
 * - Desconto (50): contra a referencia verificada; cheio a partir de 40%. Confianca media vale 90%.
 *   So com o "de" da loja (sem referencia) vale no maximo 20 pontos.
 * - Posicao do preco (25): menor preco em 30 dias (25), mais barato que todos os vendedores (20),
 *   abaixo da mediana do mercado (10).
 * - Loja (10), comissao (10), cupom (5).
 * - Foto e titulo sao requisitos, nao pontos: sem eles a nota trava em 30.
 * - Maquiado ("de" inflado e preco nao abaixo do normal): nota trava em 20.
 * - Acima do preco normal: sem pontos de desconto.
 *
 * Resultado: oferta so com desconto declarado nao passa do corte 60 das redes; precisa de
 * desconto verificado (ou do menor preco visto).
 */
export const DESCONTO_CHEIO_V2 = 40;
export const TETO_SEM_VERIFICACAO = 20;
export const TETO_SEM_REQUISITO = 30;
export const TETO_MAQUIADO = 20;

/**
 * Regra de transicao (decisao do dono em 13/12/2026, opcao B): enquanto o monitor de precos nao
 * consegue ler o mercado (app do ML em revisao), oferta sem verificacao pode passar nas redes se a
 * loja for grande e o desconto informado estiver dentro do normal do nicho (teto). Desconto acima
 * do teto e justamente o suspeito de "de" inflado: continua limitado. Desliga sozinha quando o
 * monitor volta a ter leitura de mercado.
 */
export const PESO_TRANSICAO = 0.9;
/** Nota minima de oferta de fonte confiavel (o corte das redes e 60). */
export const PISO_CONFIAVEL = 60;
const LOJAS_TRANSICAO = new Set(["amazon", "mercadolivre", "magalu", "kabum"]);

export function notaV2(
  o: DadosNota,
  a: AvaliacaoPreco,
  comissao: Comissao,
  transicao?: { ativa: boolean; teto: number },
  confiavel = false
): Nota {
  const verificado = a.confianca === "alta" || a.confianca === "media";
  let pontosDesconto = 0;
  let nomeDesconto = "Desconto (só o informado pela loja)";
  const emTransicao =
    !verificado && transicao?.ativa && LOJAS_TRANSICAO.has(o.loja) && a.desconto_informado > 0 && a.desconto_informado <= transicao.teto;
  if (confiavel && !verificado && a.desconto_informado > 0) {
    // Curadoria humana (La Promotion / EconoMister): vale o desconto informado, sem teto
    pontosDesconto = Math.round((Math.min(a.desconto_informado, DESCONTO_CHEIO_V2) / DESCONTO_CHEIO_V2) * 50);
    nomeDesconto = "Desconto informado (fonte confiável)";
  } else if (a.acima_do_normal && !confiavel) {
    nomeDesconto = "Acima do preço normal";
  } else if (emTransicao) {
    // Dentro da faixa plausivel do nicho, a escala vai ate o teto (perto do teto = desconto forte)
    pontosDesconto = Math.round((Math.min(a.desconto_informado, transicao!.teto) / transicao!.teto) * 50 * PESO_TRANSICAO);
    nomeDesconto = `Desconto informado plausível (transição, até ${transicao!.teto}%)`;
  } else if (verificado && a.desconto_verificado !== null) {
    const peso = a.confianca === "alta" ? 1 : 0.9;
    pontosDesconto = Math.round((Math.min(a.desconto_verificado, DESCONTO_CHEIO_V2) / DESCONTO_CHEIO_V2) * 50 * peso);
    nomeDesconto = a.confianca === "alta" ? "Desconto verificado (histórico)" : "Desconto verificado (mercado)";
  } else if (a.desconto_informado > 0) {
    pontosDesconto = Math.round((Math.min(a.desconto_informado, DESCONTO_CHEIO_V2) / DESCONTO_CHEIO_V2) * TETO_SEM_VERIFICACAO);
  }
  const posicao = a.menor_preco_30d ? 25 : a.abaixo_do_mercado ? 20 : verificado && a.desconto_verificado !== null && a.desconto_verificado >= 5 ? 10 : 0;
  const partes = [
    { nome: nomeDesconto, pontos: pontosDesconto, max: 50 },
    { nome: a.menor_preco_30d ? "Menor preço em 30 dias" : a.abaixo_do_mercado ? "Mais barato que o mercado" : "Posição do preço", pontos: posicao, max: 25 },
    { nome: "Loja", pontos: pontosLoja(o.loja, 10), max: 10 },
    { nome: "Comissão estimada", pontos: Math.round((Math.min(comissao.valor, COMISSAO_TETO_NOTA) / COMISSAO_TETO_NOTA) * 10), max: 10 },
    { nome: "Cupom", pontos: (o.cupom || "").trim() ? 5 : 0, max: 5 },
  ];
  let nota = Math.min(100, partes.reduce((t, p) => t + p.pontos, 0));
  if (!/^https:\/\//i.test(o.imagem_url || "") || !tituloClaro(o.titulo)) {
    partes.push({ nome: "Sem foto ou título claro", pontos: 0, max: 0 });
    nota = Math.min(nota, TETO_SEM_REQUISITO);
  }
  if (a.maquiado && !confiavel) {
    partes.push({ nome: "Desconto maquiado", pontos: 0, max: 0 });
    nota = Math.min(nota, TETO_MAQUIADO);
  }
  // Fonte confiavel: nunca abaixo do corte das redes so por falta de verificacao
  if (confiavel && /^https:\/\//i.test(o.imagem_url || "")) nota = Math.max(nota, PISO_CONFIAVEL);
  return { nota, partes };
}
