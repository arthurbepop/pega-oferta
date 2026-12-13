/**
 * Confere o preco na loja antes de postar (ideia do PromoGen): oferta que veio de outro canal
 * pode ter subido de preco ou esgotado nesse meio tempo.
 *
 * - Preco subiu mais que a tolerancia: nao posta.
 * - Pagina diz que esgotou: nao posta.
 * - Nao deu para ler a pagina: posta (a loja as vezes bloqueia robo). Com
 *   PEGA_CONFERIR_PRECO_ESTRITO=1 passa a nao postar, como o PromoGen.
 * - Toda leitura boa vira amostra do historico de precos.
 *
 * Desligue com PEGA_CONFERIR_PRECO=0.
 */

export interface Leitura {
  precoAtual: number;
  esgotado?: boolean;
}

export type Conferencia =
  | { acao: "segue"; motivo: string; precoLoja: number }
  | { acao: "barra"; motivo: string; precoLoja: number };

/** Preco na loja ate 10% acima do anunciado ainda passa (arredondamento, frete embutido etc.). */
export const TOLERANCIA_ALTA = 0.1;
/**
 * Oferta com cupom, Pix ou preco de app: a pagina mostra o preco cheio, sem a condicao.
 * Nesses casos so barra alta acima de 35%.
 */
export const TOLERANCIA_COM_CONDICAO = 0.35;
const RE_CONDICAO = /cupom|pix|resgate|no app|\bapp\b|recorr[eê]ncia|cart[aã]o/i;

/** A oferta depende de cupom, Pix, app ou cartao (o preco da pagina nao vai bater)? */
export function temCondicao(o: { cupom?: string | null; texto_original?: string | null }): boolean {
  return Boolean((o.cupom || "").trim()) || RE_CONDICAO.test(o.texto_original || "");
}
/** Leitura mais de 3x acima do anunciado e tratada como erro de leitura, nao como alta. */
export const LIMITE_LEITURA = 3;
/** Leitura abaixo de 25% do anunciado costuma ser frete/banner e nao deve poluir o historico. */
export const PISO_LEITURA = 0.25;

export function leituraPlausivelParaHistorico(precoOferta: number, precoLoja: number): boolean {
  if (!(precoLoja > 0)) return false;
  if (!(precoOferta > 0)) return true;
  return precoLoja >= precoOferta * PISO_LEITURA && precoLoja < precoOferta * LIMITE_LEITURA;
}

function moeda(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Decisao pura (testada em tests/melhorias-fork.test.mjs). */
export function decidirConferencia(
  precoOferta: number,
  leitura: Leitura | null,
  opcoes: { estrito?: boolean; comCondicao?: boolean } = {}
): Conferencia {
  const { estrito = false, comCondicao = false } = opcoes;
  const tolerancia = comCondicao ? TOLERANCIA_COM_CONDICAO : TOLERANCIA_ALTA;
  if (!leitura || !(leitura.precoAtual > 0)) {
    if (leitura?.esgotado) return { acao: "barra", motivo: "Esgotado na loja", precoLoja: 0 };
    return estrito
      ? { acao: "barra", motivo: "Não deu para conferir o preço na loja", precoLoja: 0 }
      : { acao: "segue", motivo: "Preço não conferido (loja não deixou ler)", precoLoja: 0 };
  }
  if (leitura.esgotado) return { acao: "barra", motivo: "Esgotado na loja", precoLoja: leitura.precoAtual };
  if (!(precoOferta > 0)) return { acao: "segue", motivo: "Oferta sem preço para comparar", precoLoja: leitura.precoAtual };
  const p = leitura.precoAtual;
  if (p > precoOferta * (1 + tolerancia) && p < precoOferta * LIMITE_LEITURA) {
    return { acao: "barra", motivo: `Preço subiu na loja: ${moeda(p)} (anunciado ${moeda(precoOferta)})`, precoLoja: p };
  }
  return { acao: "segue", motivo: "Preço conferido na loja", precoLoja: p };
}

export function conferenciaLigada(): boolean {
  return process.env.PEGA_CONFERIR_PRECO !== "0";
}

import { CacheLimitado } from "./cache-limitado";

/** Mesma oferta nao e relida a cada volta do piloto: guarda a ultima conferencia por 10 minutos. */
const VALIDADE_CACHE_MS = 10 * 60_000;
const cache = new CacheLimitado<string, Conferencia>(1_000, VALIDADE_CACHE_MS);

export async function conferirPrecoNaLoja(oferta: {
  id: string;
  preco: number;
  url_original?: string | null;
  url_afiliado: string;
  hash_dedup?: string | null;
  cupom?: string | null;
  texto_original?: string | null;
}): Promise<Conferencia> {
  const guardado = cache.get(oferta.id);
  if (guardado) return guardado;

  // Imports aqui dentro: o modulo continua puro para os testes (sem banco e sem rede)
  const { extrairMetadadosUrl } = await import("./scraper-og");
  const { registrarPrecoHistorico } = await import("./db-v3");

  let leitura: Leitura | null = null;
  try {
    const meta = await extrairMetadadosUrl(oferta.url_original || oferta.url_afiliado);
    leitura = { precoAtual: meta.precoAtual, esgotado: meta.esgotado };
  } catch {
    leitura = null;
  }
  // A pagina do ML bloqueia robo: sem leitura da pagina, pergunta para a API do ML (lib/monitor-precos)
  if (!leitura || !(leitura.precoAtual > 0)) {
    try {
      const { chaveDoProduto } = await import("./produto-chave");
      const { leituraNaApiDoML } = await import("./monitor-precos");
      const daApi = await leituraNaApiDoML(chaveDoProduto(oferta));
      if (daApi && (daApi.precoAtual > 0 || daApi.esgotado)) leitura = daApi;
    } catch {
      /* segue com a leitura da pagina */
    }
  }
  const resultado = decidirConferencia(oferta.preco, leitura, {
    estrito: process.env.PEGA_CONFERIR_PRECO_ESTRITO === "1",
    comCondicao: temCondicao(oferta),
  });
  // Leitura plausivel entra no historico (alimenta a nota e o comentario)
  if (oferta.hash_dedup && leituraPlausivelParaHistorico(oferta.preco, resultado.precoLoja)) {
    registrarPrecoHistorico(oferta.hash_dedup, resultado.precoLoja);
  }
  // Historico robusto (lib/monitor-precos): leitura da pagina na chave estavel do produto
  if (leituraPlausivelParaHistorico(oferta.preco, resultado.precoLoja)) {
    try {
      const { chaveDoProduto } = await import("./produto-chave");
      const { registrarObs, chaveCanonica } = await import("./monitor-precos");
      registrarObs(chaveCanonica(chaveDoProduto(oferta)), resultado.precoLoja, "pagina", "conferencia");
    } catch {
      /* historico e um extra */
    }
  }
  cache.set(oferta.id, resultado);
  return resultado;
}
