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
  /** Foto da oferta (o corre do X usa a da primeira). */
  imagem_url?: string;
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

/** Como o X conta: ate U+10FF e pontuacao comum valem 1; o resto (emoji) vale 2. Copia de lib/texto-redes. */
export function pesoX(texto: string): number {
  let total = 0;
  for (const c of texto) {
    const n = c.codePointAt(0)!;
    const leve = n <= 0x10ff || (n >= 0x2000 && n <= 0x200d) || (n >= 0x2010 && n <= 0x201f) || (n >= 0x2032 && n <= 0x2037);
    total += leve ? 1 : 2;
  }
  return total;
}

const ABERTURAS_CORRE_X = [
  "🏃 corre do dia: as melhores de hoje",
  "🏃 corre do dia: se você perdeu, ainda dá tempo",
  "🏃 corre do dia: o resumo pra quem tava ocupado",
];

/**
 * Fork: corre do dia no X. O post principal vai SEM link (o X distribui mais) e cabe em 280;
 * cada oferta vira uma resposta logo embaixo, com o link dela.
 */
export function textoCorreDoDiaX(itens: ItemCorre[], semente = 0): { post: string; respostas: string[] } {
  const lista = itens.slice(0, 5);
  const abertura = ABERTURAS_CORRE_X[Math.abs(semente) % ABERTURAS_CORRE_X.length];
  const fim = "link de cada uma aqui embaixo 👇";
  // Corta numa palavra inteira (tituloCurto so faz isso acima de 30 caracteres)
  const curto = (titulo: string, max: number) => {
    const t = titulo.replace(/\s+/g, " ").trim();
    if (t.length <= max) return t;
    const corte = t.slice(0, max);
    const espaco = corte.lastIndexOf(" ");
    return `${(espaco >= max * 0.45 ? corte.slice(0, espaco) : corte).replace(/[\s,.;:+-]+$/, "")}…`;
  };
  const montar = (max: number) =>
    `${abertura}\n\n${lista.map((o, i) => `${i + 1}. ${curto(o.titulo, max)} · ${reaisCurto(o.preco)}`).join("\n")}\n\n${fim}`;
  let max = 48;
  let post = montar(max);
  while (pesoX(post) > 280 && max > 16) post = montar(--max);
  const respostas = lista.map((o, i) => {
    const desconto = o.desconto_pct ? ` (-${o.desconto_pct}%)` : "";
    return `${i + 1}. ${tituloCurto(o.titulo, 90)}\n${reaisCurto(o.preco)}${desconto}\n👉 ${o.link}`;
  });
  return { post, respostas };
}

/**
 * Fork: plano B do corre no X, quando o Buffer recusa a sequencia: um post so, com a arte,
 * mandando para o grupo (o link fica na bio do perfil).
 */
export function textoCorreDoDiaXSemRespostas(post: string): string {
  return post.replace(/\n\nlink de cada uma aqui embaixo 👇$/, "\n\nos links de todas tão no grupo, link na bio 👆");
}
