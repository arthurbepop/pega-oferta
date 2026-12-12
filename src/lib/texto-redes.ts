/**
 * Texto da oferta para cada rede do Buffer. Sem dependencias para poder ser testado
 * direto (tests/texto-redes.test.mjs).
 */

export interface OfertaTexto {
  titulo: string;
  preco: number;
  desconto_pct: number | null;
  cupom: string;
  url_afiliado: string;
  /** Fork: gancho do dois pila ("sua coluna agradece 🪑"). Com ele, o post sai na voz da marca. */
  gancho?: string;
  /** Fork: preco "de" (sai "de R$ 399 por R$ 189", como no WhatsApp). */
  preco_antigo?: number | null;
  /** Fork: nome da loja em minusculas ("mercado livre", "amazon") para mostrar na linha do preco. */
  loja?: string;
  /**
   * Fork: linhas extras do post com gancho, ja prontas (montadas em lib/buffer):
   * unidade "R$ 22 cada", condicoes "pra chegar no valor: cupom X + pix", selo "✅ loja oficial".
   * Se o titulo ficar apertado, saem nesta ordem: selo, condicoes, preco "de", unidade/loja.
   */
  extras?: { unidade?: string; condicoes?: string; selo?: string };
}

/**
 * Tira a marcacao do WhatsApp (*negrito*, _italico_, ~riscado~) para as outras redes.
 * Os links ficam intactos: "matt_word=x&matt_tool=y" tem "_" e e a tag de afiliado.
 */
export function semMarcacao(texto: string): string {
  return texto
    .split(/(https?:\/\/\S+)/i)
    .map((parte, i) => (i % 2 === 1 ? parte : parte.replace(/([*_~])(\S(?:[^\n]*?\S)?)\1/g, "$2")))
    .join("");
}

/** Fork: como no WhatsApp, sem centavos a partir de R$ 100 ou em valor redondo. */
function reaisCurto(v: number) {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: semCentavos ? 0 : 2, maximumFractionDigits: semCentavos ? 0 : 2 })
    .format(v)
    .replace(/\u00a0/g, " ");
}

function reais(v: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v).replace(/ /g, " ");
}

/**
 * Fork: "negrito" para redes sem formatacao (X, Bluesky, Threads): troca letras e numeros
 * pelos equivalentes em negrito do Unicode. Acento vira letra em negrito + acento combinado.
 */
export function negrito(texto: string): string {
  return [...texto.normalize("NFD")]
    .map((c) => {
      const n = c.codePointAt(0)!;
      if (n >= 65 && n <= 90) return String.fromCodePoint(0x1d5d4 + n - 65);
      if (n >= 97 && n <= 122) return String.fromCodePoint(0x1d5ee + n - 97);
      if (n >= 48 && n <= 57) return String.fromCodePoint(0x1d7ec + n - 48);
      return c;
    })
    .join("");
}

/**
 * Fork: no X o emoji do fim do gancho nao pode cair sozinho na linha de baixo quando a frase
 * quebra no celular. Troca o espaco antes dele por espaco que nao quebra (conta 1 no X).
 */
export function colarEmojiFinal(texto: string): string {
  return texto.replace(/[ \t]+((?:\p{Extended_Pictographic}|\p{Regional_Indicator})[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u{FE0F}\u{200D}]*)$/u, "\u00a0$1");
}

/** Como o X conta: ate U+10FF e pontuacao comum valem 1; o resto (emoji, letra em negrito) vale 2. */
export function pesoX(texto: string): number {
  let total = 0;
  for (const c of texto) {
    const n = c.codePointAt(0)!;
    const leve = n <= 0x10ff || (n >= 0x2000 && n <= 0x200d) || (n >= 0x2010 && n <= 0x201f) || (n >= 0x2032 && n <= 0x2037);
    total += leve ? 1 : 2;
  }
  return total;
}

/**
 * Titulo que cabe em `espaco` (contando como a rede conta), com "…" se cortar.
 * `formatar` = negrito nas redes que usam; no X sai em texto normal.
 */
function tituloQueCabe(titulo: string, espaco: number, medir: (t: string) => number, formatar: (t: string) => string): string {
  const inteiro = formatar(titulo);
  if (medir(inteiro) <= espaco) return inteiro;
  const letras = [...titulo];
  let fim = letras.length;
  while (fim > 10 && medir(`${formatar(letras.slice(0, fim).join("").trim())}…`) > espaco) fim--;
  return `${formatar(letras.slice(0, fim).join("").trim())}…`;
}

/** Texto curto para redes com limite apertado. tamanhoLink: quanto o link conta (no X, sempre 23). */
/** Fork: menor espaco para o titulo antes de comecar a tirar as linhas extras. */
const TITULO_MINIMO = 40;

/**
 * Linhas do post com gancho, depois do titulo. `nivel` 0 = tudo; cada nivel tira uma coisa.
 * `separar`: linha em branco entre o titulo e as infos (no X, onde o titulo nao vai em negrito).
 */
function restoComGancho(oferta: OfertaTexto, nivel: number, separar = false): string {
  const ex = oferta.extras ?? {};
  const desconto = oferta.desconto_pct ? ` (-${oferta.desconto_pct}%)` : "";
  const selo = nivel < 1 && ex.selo ? ex.selo : "";
  const condicoes = nivel < 2 && ex.condicoes ? ex.condicoes : "";
  const antigo =
    nivel < 3 && oferta.preco_antigo && oferta.preco_antigo > oferta.preco ? `de ${reaisCurto(oferta.preco_antigo)} por ` : "";
  const unidade = nivel < 4 && ex.unidade ? ` · ${ex.unidade}` : "";
  const loja = nivel < 4 && oferta.loja ? ` · ${oferta.loja}` : "";
  // Com a linha de condicoes, o cupom ja aparece nela
  const cupom = oferta.cupom && !condicoes ? ` · cupom ${oferta.cupom}` : "";
  const linhas = [`${antigo}${reaisCurto(oferta.preco)}${desconto}${unidade}${loja}${cupom}`, condicoes, selo].filter(Boolean);
  return `${separar ? "\n\n" : "\n"}${linhas.join("\n")}\n👉 `;
}

export function textoCurto(oferta: OfertaTexto, limite: number, tamanhoLink: number, contaComoX = false, textoSimples = contaComoX): string {
  const cupom = oferta.cupom ? ` · cupom ${oferta.cupom}` : "";
  const desconto = oferta.desconto_pct ? ` (-${oferta.desconto_pct}%)` : "";
  // Fork: com gancho, a voz do dois pila (gancho, produto, preco, link); sem ele, o formato original.
  // No X e no Threads (textoSimples) o produto sai em texto normal (letra em negrito do Unicode
  // nao aparece na busca e leitor de tela soletra) e uma linha em branco separa o produto das infos.
  // Nas outras redes curtas (Bluesky) o produto continua em negrito.
  const noX = textoSimples;
  const ganchoLimpo = oferta.gancho?.trim();
  const gancho = ganchoLimpo && noX ? colarEmojiFinal(ganchoLimpo) : ganchoLimpo;
  const inicio = gancho ? `${gancho}\n\n` : "🔥 ";
  const medir = contaComoX ? pesoX : (t: string) => [...t].length;
  // emoji conta 2 em algumas redes, entao sobra folga
  const espacoPara = (resto: string) => limite - tamanhoLink - medir(resto) - medir(inicio) - 4;
  let resto = gancho ? restoComGancho(oferta, 0, noX) : `\n💰 ${reais(oferta.preco)}${desconto}${cupom}\n🛒 `;
  for (let nivel = 1; gancho && nivel <= 4 && espacoPara(resto) < TITULO_MINIMO; nivel++) resto = restoComGancho(oferta, nivel, noX);
  const espacoTitulo = espacoPara(resto);
  let titulo: string;
  if (gancho) titulo = tituloQueCabe(oferta.titulo, espacoTitulo, medir, noX ? (t) => t : negrito);
  else
    titulo =
      [...oferta.titulo].length > espacoTitulo
        ? `${[...oferta.titulo].slice(0, Math.max(10, espacoTitulo - 1)).join("").trim()}…`
        : oferta.titulo;
  return `${inicio}${titulo}${resto}${oferta.url_afiliado}`;
}

/**
 * Fork: no X, link no post derruba o alcance. O post principal sai sem link (gancho, produto,
 * preco) e o link vai numa resposta logo embaixo.
 */
export function threadX(oferta: OfertaTexto): { post: string; resposta: string } {
  const aviso = "\n👇 link na resposta";
  // "link" de tamanho 0: textoCurto reserva espaco para o aviso no lugar dele
  const corpo = textoCurto({ ...oferta, url_afiliado: "" }, 280 - pesoX(aviso), 0, true).replace(/\n(👉|🛒) $/, "");
  return { post: `${corpo}${aviso}`, resposta: `👉 pega aqui: ${oferta.url_afiliado}` };
}

/**
 * Fork: no Threads o post sai como conversa, nao como anuncio: o gancho abre, o produto vem em
 * minusculas (como alguem falando), o preco numa linha e uma pergunta no fim para puxar resposta,
 * que e o que mais leva o post para quem nao segue a conta. O link vai numa resposta logo embaixo.
 * O Threads aceita 500 caracteres e conta cada caractere como 1.
 */
export const PERGUNTAS_THREADS = [
  "vale ou deixa passar?",
  "alguém aí já tem? conta se presta",
  "pagaria esse preço?",
  "quem tava esperando baixar?",
  "tu levaria?",
  "tá barato ou tô viajando?",
];

/** Pergunta do fim do post: sempre a mesma para o mesmo produto, variando entre produtos. */
export function perguntaThreads(titulo: string): string {
  let h = 0;
  for (const c of titulo) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return PERGUNTAS_THREADS[h % PERGUNTAS_THREADS.length];
}

/** Titulo em minusculas, cortado numa palavra inteira. */
function tituloConversa(titulo: string, max: number): string {
  const limpo = titulo.replace(/\s+/g, " ").trim().toLowerCase();
  if ([...limpo].length <= max) return limpo;
  const corte = [...limpo].slice(0, max).join("");
  return `${corte.slice(0, Math.max(20, corte.lastIndexOf(" "))).replace(/[\s,.;:-]+$/, "")}…`;
}

export function threadThreads(oferta: OfertaTexto): { post: string; resposta: string } {
  const ex = oferta.extras ?? {};
  const ganchoLimpo = oferta.gancho?.trim();
  const abertura = ganchoLimpo ? colarEmojiFinal(ganchoLimpo) : "olha isso aqui";
  const desconto = oferta.desconto_pct ? ` (-${oferta.desconto_pct}%)` : "";
  const antigo = oferta.preco_antigo && oferta.preco_antigo > oferta.preco ? `de ${reaisCurto(oferta.preco_antigo)} por ` : "";
  const unidade = ex.unidade ? ` · ${ex.unidade}` : "";
  const loja = oferta.loja ? ` · ${oferta.loja}` : "";
  const cupom = oferta.cupom && !ex.condicoes ? ` · cupom ${oferta.cupom}` : "";
  const fim = `${perguntaThreads(oferta.titulo)}\n👇 link na resposta`;
  const montar = (max: number, comExtras: boolean) =>
    [
      abertura,
      "",
      tituloConversa(oferta.titulo, max),
      `${antigo}${reaisCurto(oferta.preco)}${desconto}${unidade}${loja}${cupom}`,
      comExtras ? ex.condicoes : "",
      comExtras ? ex.selo : "",
      "",
      fim,
    ]
      .filter((l) => l !== undefined)
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
  let post = montar(90, true);
  if ([...post].length > 500) post = montar(60, false);
  return { post, resposta: `👉 pega aqui: ${oferta.url_afiliado}` };
}

/** Fork: topico do Threads em que os posts de oferta entram (ajuda quem segue o tema a achar). */
export const TOPICO_THREADS = "Promoções";

export function textoParaRede(rede: string, oferta: OfertaTexto, mensagem: string): string {
  if (rede === "twitter") return textoCurto(oferta, 280, 23, true);
  if (rede === "bluesky") return textoCurto(oferta, 300, oferta.url_afiliado.length);
  const limite = rede === "threads" || rede === "mastodon" ? 500 : 3000;
  const texto = semMarcacao(mensagem);
  return [...texto].length <= limite ? texto : textoCurto(oferta, limite, oferta.url_afiliado.length);
}

/** Fork: hashtags do Instagram (poucas e do tema; o Instagram recomenda de 3 a 5). */
export const HASHTAGS_INSTAGRAM = "#promoção #ofertas #achadinhos #descontos #doispila";

/**
 * Fork: legenda do post do feed no Instagram. Link na legenda nao e clicavel, entao o post manda
 * para o link da bio (o grupo do WhatsApp), onde sai o link de cada oferta.
 */
export function legendaInstagram(oferta: OfertaTexto): string {
  const corpo = textoCurto({ ...oferta, url_afiliado: "" }, 1800, 0, false, true).replace(/\n(👉|🛒) $/, "");
  return `${corpo}\n\n🔗 o link tá no grupo do whats, link na bio\n📌 salva pra não perder e manda pra quem tava procurando\n\n${HASHTAGS_INSTAGRAM}`;
}
