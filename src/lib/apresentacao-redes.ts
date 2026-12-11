/**
 * Fork: post de apresentacao de cada rede nova (puro, sem banco).
 *
 * No X o primeiro post (fixado) apresentou o dois pila. Threads e Instagram ganham o mesmo,
 * na voz de cada rede, e o automatico so manda oferta para o canal depois que a apresentacao
 * saiu (ou foi pulada na tela Redes). Quem publica e o dono, no botao da tela.
 */

/** Redes que esperam a apresentacao antes das ofertas. O X ja tem a dele (fixada). */
export const REDES_COM_APRESENTACAO = ["threads", "instagram"];

export function precisaApresentacao(rede: string, feita: boolean): boolean {
  return REDES_COM_APRESENTACAO.includes(rede) && !feita;
}

/** Threads: conversa com pergunta no fim, link do grupo na resposta (como nas ofertas). */
export const APRESENTACAO_THREADS = {
  post: [
    "chegou o dois pila por aqui 🏷️",
    "",
    "a gente garimpa oferta o dia todo, confere o histórico de preço e posta só o que baixou de verdade. nada de promoção com preço inflado.",
    "",
    "aqui sai o melhor do dia. no grupo do whats sai tudo, antes.",
    "",
    "o que tu mais quer ver por aqui: tech, casa ou perfume?",
    "👇 link do grupo na resposta",
  ].join("\n"),
  resposta: "👉 grupo do whats: bit.ly/doispila-whats\nativa as notificações, as boas somem rápido.",
};

/** Instagram: legenda do post do feed (a arte vai junto). Link clicavel so na bio. */
export const LEGENDA_APRESENTACAO_INSTAGRAM = [
  "chegou o dois pila 🏷️",
  "",
  "a gente garimpa oferta o dia todo, confere o histórico de preço e posta só o que baixou de verdade.",
  "",
  "aqui no insta sai o melhor do dia. no grupo do whats sai tudo, antes. o link tá na bio.",
  "",
  "📌 salva e manda pra quem vive caçando promoção",
  "",
  "#promoção #ofertas #achadinhos #descontos #doispila",
].join("\n");

/** Limites de cada rede: Threads 500 por post, Instagram 2.200 na legenda. */
export const LIMITE_TEXTO = { threads: 500, instagram: 2200 } as const;

/** Texto editado na tela: tira espaco das pontas e confere o limite da rede. */
export function validarTextoApresentacao(texto: unknown, limite: number): { texto: string } | { erro: string } {
  const t = String(texto ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) return { erro: "O texto da apresentação está vazio." };
  if (t.length > limite) return { erro: `Texto com ${t.length} caracteres: o limite da rede é ${limite}.` };
  return { texto: t };
}
