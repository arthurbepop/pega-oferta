/**
 * Fork: escolhe a linha que e o NOME DO PRODUTO numa mensagem de oferta de outro grupo.
 * Grupos de oferta costumam abrir com uma chamada ("O YARA TROPICAL DE MANGA 🥭") e so depois
 * trazer o produto ("Lattafa Yara Tous EDP Feminino 100ml"). Sem dependencias para ser testado direto.
 */

const LINHA_DE_PRECO = /r\$\s*\d/i;
const NAO_E_TITULO = /^(de\s+r\$|por\s+r\$|r\$|cupom|use\s+o\s+cupom|compre\s+aqui|link|loja|frete|resgate|ative|clique|acesse|convite|grupo)/i;
const LOJA_NA_LINHA = /\bloja oficial\b|\bno (ml|mercado livre|amazon|shopee)\b|\bvendido (por|pela)\b/i;
const MEDIDA = /\d+\s?(ml|l|g|kg|gb|tb|mah|w|v|hz|pol|polegadas|cm|mm|m|un|unidades|pcs|pecas|peças|x)\b|\b\d{3,}\b/i;

function maiusculas(l: string): boolean {
  const letras = l.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (letras.length < 8) return false;
  const altas = letras.replace(/[^A-ZÀ-Þ]/g, "").length;
  return altas / letras.length > 0.85;
}

/** So palavras que nunca sao o produto: "tela", "led", "ssd" e "memoria" ficam fora porque abrem nome de produto. */
const PALAVRA_DE_FICHA = new Set(
  "cor cores preto preta branco branca cinza prata azul vermelho vermelha verde rosa dourado dourada grafite full ultra hd fhd uhd qhd wqhd 4k ips va oled hdr taxa atualizacao tempo resposta de do da com e em bivolt voltagem garantia mes meses ano anos novo nova lacrado original tamanho capacidade destaque destaques especificacoes ficha tecnica caracteristicas detalhes".split(" "),
);
const MEDIDA_SOLTA = /^\d+(ms|hz|w|v|kg|g|l|ml|cm|mm|m|pol|polegadas|gb|tb|mah)?$/;

/** Linha feita so de ficha tecnica ("Full Hd", "120hz", "1ms Cor Preto"), com ou sem marcador. */
function soFicha(l: string): boolean {
  return norm(l).trim().split(" ").every((p) => PALAVRA_DE_FICHA.has(p) || MEDIDA_SOLTA.test(p));
}

/**
 * linhas: as linhas da mensagem ja limpas (sem emoji, sem marcacao, sem link).
 * Devolve o indice da melhor candidata, ou -1 se nenhuma serve.
 */
export function indiceDoTitulo(linhas: string[]): number {
  const iPreco = linhas.findIndex((l) => LINHA_DE_PRECO.test(l));
  const possiveis = linhas
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.length >= 6 && !NAO_E_TITULO.test(l) && !LINHA_DE_PRECO.test(l));
  if (!possiveis.length) return -1;
  // Ficha tecnica logo antes do preco nao toma o lugar do nome; se so ha ficha, tudo segue como antes
  const comNome = possiveis.filter(({ l }) => !soFicha(l));
  const candidatas = comNome.length ? comNome : possiveis;
  // A ultima candidata antes do preco costuma ser o produto
  const antesDoPreco = iPreco >= 0 ? candidatas.filter((c) => c.i < iPreco).pop() : undefined;
  let melhor = candidatas[0];
  let melhorNota = -Infinity;
  for (const c of candidatas) {
    let nota = 0;
    if (antesDoPreco && c.i === antesDoPreco.i) nota += 3;
    if (MEDIDA.test(c.l)) nota += 2;
    if (maiusculas(c.l)) nota -= 2;
    if (LOJA_NA_LINHA.test(c.l)) nota -= 4;
    if (c.l.split(/\s+/).length >= 4) nota += 1;
    if (nota > melhorNota) {
      melhor = c;
      melhorNota = nota;
    }
  }
  return melhor.i;
}

/** Palavras de categoria: aparecem em qualquer perfume, entao nao provam que e o mesmo produto. */
const GENERICAS = new Set(
  "perfume perfumes body splash colonia deo parfum eau toilette parfum edp edt kit kits masculino masculina feminino feminina unissex original importado presente luxo intense intenso desodorante fragrancia spray caixa itens smartphone celular".split(" "),
);

const MASC = /\b(man|men|homme|homem|masculino|masculina|male|pour homme|him)\b/;
const FEM = /\b(woman|women|femme|mulher|feminino|feminina|female|pour femme|her)\b/;

function norm(t: string): string {
  return ` ${t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ")} `;
}

/**
 * Fork: o produto do link (slug do Mercado Livre) bate com o titulo da mensagem?
 * A vitrine de outro afiliado as vezes destaca outro produto ("Coffee Man" virou "Coffee Woman").
 * false so quando ha contradicao clara: masculino x feminino, ou nenhuma palavra forte em comum.
 */
export function linkBateComTitulo(titulo: string, url: string): boolean {
  let slug = "";
  try {
    const caminho = new URL(url).pathname;
    const m = caminho.match(/^\/([^/]+)\/(?:p\/MLB\d+|up\/)/i) || caminho.match(/MLB-?\d+-([^/_]+)/i);
    slug = m ? m[1] : "";
  } catch {
    return true;
  }
  if (!slug) return true;
  const t = norm(titulo);
  const s = norm(slug.replace(/-/g, " "));
  if ((MASC.test(t) && FEM.test(s) && !MASC.test(s)) || (FEM.test(t) && MASC.test(s) && !FEM.test(s))) return false;
  const fortes = t.split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !GENERICAS.has(w));
  if (!fortes.length) return true;
  return fortes.some((w) => s.includes(` ${w} `));
}

const SIGLAS: Array<[RegExp, string | ((m: string) => string)]> = [
  [/\b(\d+)\s*gb\b/gi, "$1GB"],
  [/\b(\d+)\s*tb\b/gi, "$1TB"],
  [/\b(\d+)\s*mb\b/gi, "$1MB"],
  [/\b(\d+)\s*mp\b/gi, "$1MP"],
  [/\b(\d+)\s*mah\b/gi, "$1mAh"],
  [/\b(\d+(?:[.,]\d+)?)\s*ghz\b/gi, "$1GHz"],
  [/\b(\d+)\s*mhz\b/gi, "$1MHz"],
  [/\b(\d+)\s*hz\b/gi, "$1Hz"],
  [/\b(\d+)\s*ml\b/gi, "$1ml"],
  [/\b(ram|ssd|nvme|ips|fhd|qhd|uhd|qled|oled|led|amd|rtx|gtx|hdr|hdmi|usb|rgb|argb|edp|edt|tv|pc|ps5|ps4|oem|va|tws|nfc)\b/gi, (m) => m.toUpperCase()],
  [/\busb-?c\b/gi, "USB-C"],
  [/\bwi-?fi\b/gi, "Wi-Fi"],
  [/\bfull\s+hd\b/gi, "Full HD"],
  [/\bw11\b/gi, "Windows 11"],
];

/**
 * Fork: deixa o titulo limpo e escaneavel para exibicao nos posts (corrige siglas quebradas de
 * scraping como "128Gb", remove parenteses burocraticos em titulos longos e corta sem partir palavras).
 */
export function formatarTituloExibicao(raw: string, max = 92): string {
  let t = (raw || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.length > 75) {
    t = t
      .replace(/\s*\((?:não\s+expansível|nao\s+expansivel|expansível|expansivel|sem\s+cooler|modelo\s+[^)]+)\)/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  for (const [re, sub] of SIGLAS) {
    t = typeof sub === "function" ? t.replace(re, sub) : t.replace(re, sub);
  }
  if ([...t].length <= max) return t;
  const corte = [...t].slice(0, max).join("");
  const ultimaVirgula = corte.lastIndexOf(",");
  if (ultimaVirgula >= Math.floor(max * 0.62)) {
    return corte.slice(0, ultimaVirgula).replace(/[\s,.;:\-–—]+$/, "").trim();
  }
  const ultimoEspaco = corte.lastIndexOf(" ");
  const limpo = (ultimoEspaco >= 25 ? corte.slice(0, ultimoEspaco) : corte)
    .replace(/(?:\s+(?:de|da|do|das|dos|com|para|pra|em|e|ou|no|na|por|a|o))+$/i, "")
    .replace(/[\s,.;:\-–—/|+]+$/, "")
    .trim();
  return limpo || corte.trim();
}
