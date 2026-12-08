/**
 * Fork: textos dos posts especiais do dois pila (corre do dia e convite).
 * Sem dependencias para poder ser testado direto (tests/posts-especiais.test.mjs).
 * Marcacao do WhatsApp (*negrito*); o Telegram converte para HTML no envio.
 */

export interface ItemCorre {
  titulo: string;
  preco: number;
  desconto_pct: number | null;
  link: string;
}

const NUMEROS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];

/** Como no resto do dois pila: sem centavos a partir de R$ 100 ou em valor redondo. */
export function reaisCurto(v: number): string {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: semCentavos ? 0 : 2,
    maximumFractionDigits: semCentavos ? 0 : 2,
  })
    .format(v)
    .replace(/ /g, " ");
}

/** Titulo enxuto para lista: corta em ~60 caracteres numa palavra inteira. */
export function tituloCurto(titulo: string, max = 60): string {
  const t = titulo.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const espaco = corte.lastIndexOf(" ");
  return `${(espaco > 30 ? corte.slice(0, espaco) : corte).replace(/[\s,.;:-]+$/, "")}…`;
}

/** Ultimo link da mensagem que ja foi postada (e o link com o rastreio daquele grupo). */
export function linkDaMensagem(mensagem: string): string {
  const links = mensagem.match(/https?:\/\/\S+/g);
  // tira a marcacao/pontuacao que gruda no fim (*link*, _link_, "link.")
  return links ? links[links.length - 1].replace(/[*_~.,;:!?)\]]+$/, "") : "";
}

const ABERTURAS_CORRE = [
  "🏃 *corre do dia*: as melhores que passaram por aqui hoje",
  "🏃 *corre do dia*: se você perdeu, ainda dá tempo",
  "🏃 *corre do dia*: o resumo pra quem tava ocupado",
];

/** Resumo com as melhores do dia. `semente` varia a abertura (ex.: dia do ano). */
export function textoCorreDoDia(itens: ItemCorre[], convite: string, semente = 0): string {
  const abertura = ABERTURAS_CORRE[Math.abs(semente) % ABERTURAS_CORRE.length];
  const lista = itens
    .slice(0, NUMEROS.length)
    .map((o, i) => {
      const desconto = o.desconto_pct ? ` (-${o.desconto_pct}%)` : "";
      return `${NUMEROS[i]} *${tituloCurto(o.titulo)}*\n${reaisCurto(o.preco)}${desconto}\n👉 ${o.link}`;
    })
    .join("\n\n");
  const fim = convite ? `\n\n📲 manda o grupo pra quem ia gostar:\n${convite}` : "";
  return `${abertura}\n\n${lista}\n\n_preço pode mudar a qualquer momento_${fim}`;
}

const CONVITES = [
  "📣 *conhece alguém que vive caçando promoção?*\n\naqui no dois pila só entra oferta boa, com preço conferido na loja antes de postar. sem spam, sem corrente.\n\nmanda o link pra essa pessoa 👇",
  "📣 *o dois pila fica melhor com mais gente*\n\nquanto mais gente, mais oferta boa a gente consegue achar e negociar. se o grupo já te salvou uns pila, manda pra alguém 👇",
  "📣 *sabe aquele amigo que sempre pergunta \"onde você comprou?\"*\n\nmanda o dois pila pra ele. ele agradece, e o bolso dele também 👇",
];

/** Convite semanal para compartilhar o grupo (sem link de convite, nao ha o que postar). */
export function textoConvite(convite: string, semente = 0): string {
  return `${CONVITES[Math.abs(semente) % CONVITES.length]}\n${convite}`;
}
