/**
 * Fork: textos da "operacao respostas" no X. Para cada oferta boa do dia, monta links de busca no X
 * (quem pede indicacao daquele tipo de produto e quem fala do produto) e duas respostas prontas
 * (com link de afiliado e sem link, chamando para o perfil). Quem responde e o Arthur, a mao:
 * resposta automatica em post dos outros e contra as regras do X.
 * Puro, sem banco nem rede: testado em tests/operacao-respostas.test.mjs.
 */

export interface ItemKit {
  titulo: string;
  preco: number;
  desconto_pct: number | null;
  loja: string;
  link: string;
}

interface Categoria {
  nome: string;
  palavras: RegExp;
  /** Termos da busca no X (ja com OR e aspas). */
  termos: string;
}

const CATEGORIAS: Categoria[] = [
  { nome: "fone", palavras: /\b(fone|headphone|headset|earbuds?|airpods|buds)\b/, termos: '(fone OR headset OR "fone de ouvido")' },
  { nome: "mouse", palavras: /\bmouse\b/, termos: '("mouse gamer" OR mouse)' },
  { nome: "teclado", palavras: /\bteclado\b/, termos: '("teclado mecanico" OR "teclado mecânico" OR teclado)' },
  { nome: "monitor", palavras: /\bmonitor\b/, termos: '(monitor OR "monitor gamer")' },
  { nome: "placa de vídeo", palavras: /\b(placa de video|rtx|radeon|rx ?\d{4}|gtx)\b/, termos: '("placa de video" OR "placa de vídeo" OR rtx OR gpu)' },
  { nome: "ssd", palavras: /\b(ssd|nvme|hd externo)\b/, termos: '(ssd OR nvme OR "hd externo")' },
  { nome: "notebook", palavras: /\b(notebook|laptop|macbook|chromebook)\b/, termos: "(notebook OR laptop)" },
  { nome: "celular", palavras: /\b(celular|smartphone|iphone|galaxy|redmi|poco|motorola|moto g)\b/, termos: "(celular OR smartphone)" },
  { nome: "tv", palavras: /\b(smart tv|televis\w*|tv)\b/, termos: '(tv OR "smart tv" OR televisão)' },
  { nome: "smartwatch", palavras: /\b(smartwatch|relogio inteligente|smartband|mi band|galaxy watch|apple watch|amazfit)\b/, termos: '(smartwatch OR "relógio inteligente")' },
  { nome: "perfume", palavras: /\b(perfume|eau de|edp|edt|parfum|colonia|body splash)\b/, termos: "(perfume OR perfumes)" },
  { nome: "air fryer", palavras: /\b(air ?fryer|fritadeira)\b/, termos: '("air fryer" OR airfryer OR fritadeira)' },
  { nome: "cadeira", palavras: /\bcadeira\b/, termos: '("cadeira gamer" OR "cadeira de escritorio" OR "cadeira de escritório")' },
  { nome: "console", palavras: /\b(ps5|playstation|xbox|nintendo|switch|dualsense|controle)\b/, termos: "(ps5 OR xbox OR switch OR controle)" },
  { nome: "suplemento", palavras: /\b(whey|creatina|pre.?treino|suplemento)\b/, termos: "(whey OR creatina OR suplemento)" },
  { nome: "tênis", palavras: /\b(tenis|sneaker)\b/, termos: "(tênis OR tenis)" },
];

const INTENCAO = '(indica OR recomenda OR "qual comprar" OR "vale a pena" OR "alguém sabe" OR "alguem sabe" OR procurando OR "preciso de um" OR "preciso de uma")';

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function categoriaDoTitulo(titulo: string): Categoria | null {
  const t = semAcento(titulo);
  return CATEGORIAS.find((c) => c.palavras.test(t)) || null;
}

const GENERICAS = new Set([
  "de", "da", "do", "com", "para", "e", "o", "a", "kit", "original", "novo", "nova", "preto", "branco", "azul",
  "sem", "fio", "bluetooth", "gamer", "masculino", "feminino", "unissex", "perfume", "fone", "mouse", "teclado",
  "monitor", "notebook", "celular", "smartphone", "smartwatch", "tv", "smart", "cadeira", "tenis", "eau", "parfum",
  "ouvido", "headset", "placa", "video", "ssd", "air", "fryer", "controle", "sem", "fio", "ml", "gb", "tb",
]);

/** Marca e modelo para buscar quem fala do produto: as 2 primeiras palavras fortes ("jbl" "520bt"). */
export function termosDoProduto(titulo: string): string[] {
  return semAcento(titulo)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !GENERICAS.has(p) && !/^\d+(ml|gb|tb|w|hz|mm)?$/.test(p))
    .slice(0, 2);
}

/** Nome curto e em minusculas para a resposta ("fone jbl tune 520bt"). */
export function produtoCurto(titulo: string): string {
  const palavras = titulo.replace(/\s+/g, " ").trim().toLowerCase().split(" ");
  let saida = "";
  for (const p of palavras) {
    if ((saida + " " + p).trim().length > 34) break;
    saida = (saida + " " + p).trim();
  }
  // Nao termina em palavra solta ("perfume lattafa khamrah eau de")
  const cortado = saida.replace(/[,;:.\-]+$/, "").replace(/(\s+(de|da|do|das|dos|com|para|e|eau|edp|edt|\+))+$/i, "");
  return cortado || palavras.slice(0, 3).join(" ");
}

export function urlBuscaX(consulta: string): string {
  return `https://x.com/search?q=${encodeURIComponent(consulta)}&src=typed_query&f=live`;
}

/** Buscas no X para a oferta: quem pede indicacao da categoria e quem fala do produto. */
export function buscasDaOferta(titulo: string): Array<{ rotulo: string; url: string }> {
  const buscas: Array<{ rotulo: string; url: string }> = [];
  const cat = categoriaDoTitulo(titulo);
  if (cat) buscas.push({ rotulo: `quem pede indicação de ${cat.nome}`, url: urlBuscaX(`${cat.termos} ${INTENCAO} lang:pt -filter:links`) });
  const termos = termosDoProduto(titulo);
  if (termos.length) {
    buscas.push({ rotulo: `quem fala de ${termos.join(" ")}`, url: urlBuscaX(`${termos.map((t) => `"${t}"`).join(" ")} lang:pt -filter:links`) });
  }
  return buscas;
}

/** Loja ja com a preposicao certa ("no mercado livre", "na amazon"). */
const NA_LOJA: Record<string, string> = {
  amazon: "na amazon",
  mercadolivre: "no mercado livre",
  shopee: "na shopee",
  aliexpress: "no aliexpress",
  kabum: "na kabum",
  acer: "na acer store",
};

function reais(v: number): string {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: semCentavos ? 0 : 2, maximumFractionDigits: semCentavos ? 0 : 2 })}`;
}

const COM_LINK = [
  (p: string, preco: string, loja: string) => `se ajudar: o ${p} tá ${preco} hoje ${loja}. achei esse aqui 👇`,
  (p: string, preco: string, loja: string) => `olha esse: ${p} por ${preco} ${loja}, preço bom pra hoje`,
  (p: string, preco: string, loja: string) => `tá rolando ${p} por ${preco} ${loja} agora`,
];

const SEM_LINK = [
  (p: string, preco: string, loja: string) => `o ${p} tá ${preco} hoje ${loja}. postei o link no meu perfil 👆`,
  (p: string, preco: string, loja: string) => `se ainda tá procurando: ${p} saiu por ${preco} ${loja} hoje. tá no meu perfil`,
  (p: string, preco: string, loja: string) => `vi o ${p} por ${preco} ${loja} hoje, tá lá no meu perfil`,
];

/** As duas respostas prontas. `semente` varia o texto (nao colar igual em todo post: o X le como spam). */
export function respostasDaOferta(o: ItemKit, semente = 0): { comLink: string; semLink: string } {
  const p = produtoCurto(o.titulo);
  const desconto = o.desconto_pct ? ` (-${o.desconto_pct}%)` : "";
  const preco = `${reais(o.preco)}${desconto}`;
  const loja = NA_LOJA[o.loja] || (o.loja ? `na ${o.loja}` : "na loja");
  const i = Math.abs(semente);
  return {
    comLink: `${COM_LINK[i % COM_LINK.length](p, preco, loja)}\n${o.link}\n(link de afiliado)`,
    semLink: SEM_LINK[(i + 1) % SEM_LINK.length](p, preco, loja),
  };
}

/**
 * Respostas para quando o post pede algo que nao saiu hoje: sem link, chamando para seguir a pagina.
 * Sem link nao sofre penalidade no X e transforma quem pediu em seguidor.
 */
const SEM_OFERTA = [
  "ainda não vi um com preço bom de verdade hoje, mas tô de olho. me segue que eu posto assim que cair 👀",
  "esse tipo de produto eu acompanho todo dia. quando baixar de verdade sai aqui no perfil, ativa o sininho 🔔",
  "hoje não apareceu nada que valha, mas quase toda semana aparece. fica ligado aqui na página que logo sai",
  "segura a compra uns dias: tô monitorando o preço e posto aqui assim que aparecer uma boa",
];

/** Duas respostas "fica ligado" para a rodada, variando entre rodadas. */
export function respostasSemOferta(semente = 0): string[] {
  const i = Math.abs(semente) % SEM_OFERTA.length;
  return [SEM_OFERTA[i], SEM_OFERTA[(i + 2) % SEM_OFERTA.length]];
}

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const NUMEROS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣"];

/** Kit em HTML do Telegram: buscas clicaveis e respostas em <code> (toque para copiar). */
export function textoDoKit(itens: ItemKit[], hora: string, semente = 0): string[] {
  const topo =
    `🎯 <b>operação respostas · ${escapar(hora)}</b>\n\n` +
    `abre uma busca, acha um post <b>recente</b> (de hoje, com algumas curtidas) e responde. ` +
    `toque na resposta pra copiar. 3 a 5 respostas por rodada já rendem.\n` +
    `varia o texto e não manda link em toda resposta: o x lê como spam.`;
  const blocos = itens.slice(0, NUMEROS.length).map((o, i) => {
    const r = respostasDaOferta(o, semente + i);
    const buscas = buscasDaOferta(o.titulo)
      .map((b) => `<a href="${escapar(b.url)}">${escapar(b.rotulo)}</a>`)
      .join(" · ");
    const desconto = o.desconto_pct ? ` (-${o.desconto_pct}%)` : "";
    return (
      `${NUMEROS[i]} <b>${escapar(produtoCurto(o.titulo))}</b> · ${escapar(reais(o.preco) + desconto)}\n` +
      (buscas ? `🔎 ${buscas}\n` : "") +
      `com link:\n<code>${escapar(r.comLink)}</code>\n` +
      `sem link:\n<code>${escapar(r.semLink)}</code>`
    );
  });
  blocos.push(
    `🕐 <b>pediu algo que não saiu hoje?</b> responde sem link e chama pra seguir:\n` +
      respostasSemOferta(semente)
        .map((t) => `<code>${escapar(t)}</code>`)
        .join("\n")
  );
  // Telegram aceita ate 4096 caracteres por mensagem: quebra em blocos inteiros
  const mensagens: string[] = [];
  let atual = topo;
  for (const b of blocos) {
    if ((atual + "\n\n" + b).length > 3800) {
      mensagens.push(atual);
      atual = b;
    } else atual += "\n\n" + b;
  }
  mensagens.push(atual);
  return mensagens;
}
