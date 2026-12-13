/**
 * Divulgacao cruzada (puro, sem banco): uma vez por dia o X, o Threads e o Instagram chamam
 * para o grupo do WhatsApp, onde sai tudo e antes. Textos na voz do dois pila, em minusculas,
 * sem travessao, girando por dia para nao repetir o mesmo post.
 */

export const LINK_GRUPO = "bit.ly/doispila-whats";

const CHAMADAS_POST = [
  "aqui sai o melhor do dia.\nno grupo do whats sai tudo, e sai antes 🏃",
  "oferta boa dura pouco.\nquem tá no grupo do whats vê primeiro 👀",
  "bug de preço não espera ninguém.\nno grupo do whats eles chegam na hora 🐛",
  "cansou de ver a oferta quando já acabou?\nno grupo do whats ela chega antes ⏱️",
  "o dois pila no whats é só oferta conferida.\nsem spam, sem corrente, sem bom dia 🏷️",
  "cupom relâmpago some em minutos.\nno grupo do whats ele chega na hora 🎟️",
  "quer receber antes de todo mundo?\no grupo do whats é onde sai tudo 📲",
];

/** Escolhe a chamada do dia (semente = dia do ano). */
export function chamadaDoDia(semente: number): string {
  return CHAMADAS_POST[Math.abs(semente) % CHAMADAS_POST.length];
}

/** X e Threads: post sem link (distribui mais) e o link do grupo na resposta. */
export function textoChamadaComResposta(semente: number): { post: string; resposta: string } {
  return {
    post: `${chamadaDoDia(semente)}\n\n👇 link na resposta`,
    resposta: `👉 grupo do whats: ${LINK_GRUPO}\nativa as notificações, as boas somem rápido.`,
  };
}

/** X sem link na resposta: tudo num post so. */
export function textoChamadaUmPost(semente: number): string {
  return `${chamadaDoDia(semente)}\n\n👉 ${LINK_GRUPO}`;
}

/** Instagram (story): link clicavel so na bio. */
export function textoChamadaInstagram(semente: number): string {
  return `${chamadaDoDia(semente)}\n\nlink do grupo na bio 📲`;
}
