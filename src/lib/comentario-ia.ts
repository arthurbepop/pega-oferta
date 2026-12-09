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

/** Fork: contexto da nossa base que a IA recebe alem do titulo (todos opcionais). */
export interface ContextoIA {
  /** Nichos da oferta (tech, perfumes, casa...). */
  nichos?: string[];
  /** Perfume: referencia famosa ("aventus da creed") e perfil ("doce e marcante"). */
  vibe?: string;
  perfil?: string;
  /** Gancho que ja abre o post: o comentario completa, nao repete. */
  gancho?: string;
}

export function montarPrompt(titulo: string, situacao: Situacao, tom: Tom, ctx: ContextoIA = {}): string {
  const contexto: string[] = [];
  if (ctx.nichos?.length) contexto.push(`Categoria: ${ctx.nichos.join(", ")}.`);
  if (ctx.vibe) contexto.push(`É um perfume inspirado em ${ctx.vibe}: pode citar a referência de leve.`);
  if (ctx.perfil) contexto.push(`Perfil do cheiro: ${ctx.perfil}.`);
  if (ctx.gancho) contexto.push(`A primeira linha do post já é: ${ctx.gancho}. Complete a ideia, não repita essa frase nem as palavras dela.`);
  return [
    "Você escreve uma linha de comentário pessoal para o dois pila, um canal de ofertas no Telegram e no WhatsApp.",
    "Quem escreve é um jovem gaúcho, gamer, que fala como gente de verdade, não como propaganda.",
    "Voz do dois pila: tudo em letra minúscula, frase curta, gíria leve, como quem manda no grupo dos amigos.",
    "Exemplos da voz: \"se teu pc engasga em jogo pesado, essa resolve\" / \"cheiro de quem chega e todo mundo pergunta qual é\".",
    `Produto: ${titulo}`,
    ...contexto,
    `Por que se destaca: ${DESCRICAO_SITUACAO[situacao]}.`,
    `Tom: ${DESCRICAO_TOM[tom]}.`,
    "Fale de quem vai usar ou do que o produto resolve, não só do preço.",
    "Limites da linha:",
    "- Até 110 caracteres, em português do Brasil informal, tudo minúsculo: ela entra no meio do post, abaixo do gancho.",
    "- Não escreva números, preços, porcentagens, datas, links nem nome de loja. Esses dados já vêm conferidos no post, e uma linha que os traga é descartada automaticamente.",
    "- Não repita o nome completo do produto, que já aparece no título do post.",
    "- Sem travessão nem aspas, e no máximo 1 emoji, para combinar com o resto do canal.",
    "Responda só com a linha, sem explicação.",
  ].join("\n");
}

/** O comentario repete o gancho? (mesmas palavras principais) */
export function repeteGancho(texto: string, gancho: string | undefined): boolean {
  if (!gancho) return false;
  const palavras = (t: string) =>
    t
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z ]/g, " ")
      .split(/\s+/)
      .filter((p) => p.length >= 4);
  const doGancho = new Set(palavras(gancho));
  if (doGancho.size < 2) return false;
  const iguais = palavras(texto).filter((p) => doGancho.has(p)).length;
  return iguais >= Math.min(3, doGancho.size);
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
export async function gerarComentarioIA(titulo: string, situacao: Situacao, tom: Tom, ctx: ContextoIA = {}): Promise<string | null> {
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
        contents: [{ role: "user", parts: [{ text: montarPrompt(titulo, situacao, tom, ctx) }] }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 300, thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const texto = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const linha = validarTextoIA(texto);
    // Repetiu o gancho que ja abre o post: descarta (sai a frase pronta)
    if (!linha || repeteGancho(linha, ctx.gancho)) return null;
    // Voz do dois pila: tudo minusculo
    return linha.toLowerCase();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
