/**
 * Comentario escrito por IA (ideia do PromoGen), com a sua chave gratis do Gemini.
 *
 * - So roda nas ofertas que se destacam (mesma regra das frases prontas, lib/frases).
 * - A IA nunca escreve preco, numero, link ou loja: texto com qualquer numero e descartado
 *   e a oferta usa a frase pronta. Preco e link sempre vem dos dados conferidos.
 * - Sem GEMINI_API_KEY no .env, nada muda: as frases prontas continuam.
 *
 * Chave gratis: https://aistudio.google.com/apikey  (modelo: GEMINI_MODEL, padrao gemini-2.5-flash)
 */
import type { Situacao, Tom } from "./frases";

const DESCRICAO_SITUACAO: Record<Situacao, string> = {
  menor_preco: "é o menor preço dos últimos 90 dias",
  desconto_real: "está bem abaixo do preço que costuma ter",
  achadinho: "está com um preço absurdamente baixo, tipo achadinho",
};

const DESCRICAO_TOM: Record<Tom, string> = {
  tecnico: "técnico e direto: diga para quem vale a pena ou por que é boa compra, como quem entende de hardware",
  parceiro: "de amigo indicando, com um toque de sotaque gaúcho (bah, tri, tchê) sem exagerar",
  zoeiro: "zoeiro, com humor de internet e referência de videogame",
};

export function montarPrompt(titulo: string, situacao: Situacao, tom: Tom): string {
  return [
    "Você escreve UMA linha de comentário pessoal para um canal de ofertas no Telegram.",
    "Quem escreve é um jovem gaúcho, gamer, que fala como gente de verdade, não como propaganda.",
    `Produto: ${titulo}`,
    `Por que se destaca: ${DESCRICAO_SITUACAO[situacao]}.`,
    `Tom: ${DESCRICAO_TOM[tom]}.`,
    "Regras obrigatórias:",
    "- No máximo 110 caracteres, em português do Brasil informal.",
    "- NÃO escreva números, preços, porcentagens, datas, links nem nome de loja.",
    "- NÃO repita o nome completo do produto.",
    "- NÃO use travessão nem aspas. No máximo 1 emoji.",
    "Responda só com a linha, sem explicação.",
  ].join("\n");
}

/** Trava anti-invencao: devolve a linha limpa ou null se a IA desobedeceu alguma regra. */
export function validarTextoIA(bruto: string | null | undefined): string | null {
  if (!bruto) return null;
  const linha = bruto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!linha) return null;
  const texto = linha.replace(/^["'“”‘’*_`]+|["'“”‘’*_`]+$/g, "").trim();
  if (texto.length < 8 || texto.length > 140) return null;
  if (/\d/.test(texto)) return null; // nenhum numero: preco/porcentagem/data inventados
  if (/r\$|%|https?:|www\.|\.com|\.br/i.test(texto)) return null;
  if (/—|–/.test(texto)) return null;
  if (/amazon|mercado\s*livre|shopee|aliexpress|magalu|kabum/i.test(texto)) return null;
  return texto;
}

export function iaConfigurada(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** Chama o Gemini. Devolve a linha validada ou null (sem chave, erro, demora ou texto reprovado). */
export async function gerarComentarioIA(titulo: string, situacao: Situacao, tom: Tom): Promise<string | null> {
  const chave = process.env.GEMINI_API_KEY?.trim();
  if (!chave) return null;
  const modelo = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: montarPrompt(titulo, situacao, tom) }] }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 300, thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const texto = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    return validarTextoIA(texto);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
