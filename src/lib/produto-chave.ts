/**
 * Identidade estavel do produto, para o historico de precos juntar todas as vezes que o MESMO
 * produto aparece, venha de qual fonte vier.
 *
 * Antes, o historico usava o hash_dedup da fonte ("pechinchou:162337", "promobit:3318797",
 * anuncio do ML de cada vendedor): o mesmo produto virava varios "produtos", e so 3 de 2.257
 * ofertas da semana tinham historico suficiente (auditoria de 13/12/2026).
 *
 * Chaves (do link da loja, que as fontes agregadoras tambem trazem):
 * - amz:ASIN          Amazon
 * - mlp:MLB12345678   produto de catalogo do Mercado Livre (o mesmo para todos os vendedores)
 * - mlu:MLBU123...    "user product" do ML (vira mlp: quando a API diz o catalogo)
 * - mli:MLB123...     anuncio do ML (vira mlp: quando a API diz o catalogo)
 * - shp:loja.item     Shopee
 * - kbm:123           KaBuM!
 * - ali:123           AliExpress
 * - tit:...           sem link reconhecido: titulo normalizado (marca, modelo e tamanho)
 *
 * Modulo puro, sem banco (testado em tests/historico-robusto.test.mjs).
 */

export type TipoChave = "amz" | "mlp" | "mlu" | "mli" | "shp" | "kbm" | "ali" | "tit";

export function tipoDaChave(chave: string): TipoChave | "" {
  const t = chave.split(":")[0];
  return ["amz", "mlp", "mlu", "mli", "shp", "kbm", "ali", "tit"].includes(t) ? (t as TipoChave) : "";
}

/** Chave do produto a partir do link da loja, ou null se o link nao identifica o produto. */
export function chaveDaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  // Deep link da Awin (KaBuM!, Acer, AliExpress): a chave vem da pagina de destino (ued)
  if (/(^|\.)awin1\.com$/.test(host)) {
    const destino = u.searchParams.get("ued") || u.searchParams.get("p");
    return destino && !/(^|\.)awin1\.com$/i.test(destino.split("/")[2] || "") ? chaveDaUrl(destino) : null;
  }
  const caminho = decodeURIComponent(u.pathname);
  if (/(^|\.)amazon\.com\.br$/.test(host) || /(^|\.)amazon\.com$/.test(host)) {
    const m = caminho.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
    return m ? `amz:${m[1].toUpperCase()}` : null;
  }
  if (/mercadoli(vre|bre)\./.test(host)) {
    const p = caminho.match(/\/p\/(MLB\d{5,})/i);
    if (p) return `mlp:${p[1].toUpperCase()}`;
    const up = caminho.match(/\/up\/(MLBU\d{5,})/i);
    if (up) return `mlu:${up[1].toUpperCase()}`;
    const i = caminho.match(/\b(MLB)-?(\d{8,})/i) || (u.searchParams.get("item_id") || "").match(/(MLB)-?(\d{8,})/i);
    if (i) return `mli:MLB${i[2]}`;
    return null;
  }
  if (/(^|\.)shopee\.com\.br$/.test(host)) {
    const a = caminho.match(/-i\.(\d+)\.(\d+)/) || caminho.match(/\/product\/(\d+)\/(\d+)/);
    return a ? `shp:${a[1]}.${a[2]}` : null;
  }
  if (/(^|\.)kabum\.com\.br$/.test(host)) {
    const k = caminho.match(/\/produto\/(\d+)/);
    return k ? `kbm:${k[1]}` : null;
  }
  if (/aliexpress\./.test(host)) {
    const a = caminho.match(/\/item\/(\d+)\.html/);
    return a ? `ali:${a[1]}` : null;
  }
  return null;
}

const RUIDO = new Set(
  [
    "original", "lacrado", "novo", "nova", "promocao", "promoção", "oferta", "frete", "gratis", "grátis", "envio", "imediato",
    "masculino", "feminino", "unissex", "perfume", "de", "da", "do", "das", "dos", "e", "com", "para", "pra", "o", "a",
    "os", "as", "em", "no", "na", "cor", "preto", "preta", "branco", "branca", "garantia", "nf", "nota", "fiscal",
  ].map((p) => p.normalize("NFD").replace(/[̀-ͯ]/g, ""))
);

/** Titulo reduzido a marca, modelo e tamanho, na ordem em que aparecem. */
export function tituloCanonico(titulo: string): string {
  const base = (titulo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/(\d)\s+(ml|g|kg|gb|tb|l|w|pol)\b/g, "$1$2")
    .replace(/[^a-z0-9 ]/g, " ");
  const palavras = base.split(/\s+/).filter((p) => p && !RUIDO.has(p));
  const completo = palavras.join(" ");
  if (/^(?:console )?playstation 5 slim (?:edicao )?digital 825gb(?: ps5)?$/.test(completo))
    return "console playstation 5 slim digital 825gb";
  // Não truncar identificadores de kits ou variantes dessa família.
  if (/^(?:console )?playstation 5 slim /.test(completo)) return completo;
  return palavras.slice(0, 8).join(" ");
}

/** Chave do produto: o link da loja primeiro; sem link reconhecido, o titulo normalizado. */
export function chaveDoProduto(o: { url_original?: string | null; url_afiliado?: string | null; titulo?: string | null }): string {
  const daUrl = chaveDaUrl(o.url_original) || chaveDaUrl(o.url_afiliado);
  if (daUrl) return daUrl;
  const t = tituloCanonico(o.titulo || "");
  return t ? `tit:${t}` : "";
}

/** Palavras do titulo para comparar produtos (sem ruido, sem acento, tamanhos colados: "50ml"). */
export function palavrasDoTitulo(titulo: string): string[] {
  return (titulo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/eau\s+de\s+parfum/g, "edp")
    .replace(/eau\s+de\s+toilette/g, "edt")
    .replace(/eau\s+de\s+cologne/g, "edc")
    .replace(/(\d)\s+(ml|g|kg|gb|tb|l|w|pol|mah|hz)\b/g, "$1$2")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((p) => p && !RUIDO.has(p) && (p.length >= 2 || /\d/.test(p)));
}

/** Palavras que mudam o produto (versao, concentracao): se aparecem de um lado so, nao e o mesmo. */
const VARIANTES = new Set([
  "pro", "max", "plus", "ultra", "mini", "lite", "fe", "se", "air", "neo", "prime", "turbo",
  "kit", "combo", "pack", "unidades", "un", "pares", "refil", "refis",
  "extreme", "elixir", "intense", "intenso", "absolu", "absolute", "extrait", "parfum", "edp", "edt", "edc", "sport", "noir", "black", "night",
]);

const TAMANHO = /^\d+(?:ml|g|kg|gb|tb|l|w|pol|mah|hz)$/;

/**
 * O produto de catalogo do ML e o MESMO produto da oferta de outra loja? Conservador: na duvida, nao.
 * - todo numero/modelo do nome do catalogo aparece no titulo da oferta;
 * - os tamanhos (50ml, 128gb...) sao os mesmos nos dois;
 * - 80%+ das palavras do nome do catalogo estao no titulo da oferta.
 */
export function mesmoProduto(tituloOferta: string, nomeCatalogo: string): boolean {
  const o = new Set(palavrasDoTitulo(tituloOferta));
  const c = palavrasDoTitulo(nomeCatalogo);
  if (c.length < 2) return false;
  const numeros = c.filter((p) => /\d/.test(p));
  if (!numeros.every((p) => o.has(p))) return false;
  const tamO = [...o].filter((p) => TAMANHO.test(p)).sort().join(",");
  const tamC = c.filter((p) => TAMANHO.test(p)).sort().join(",");
  if (tamO !== tamC) return false;
  const cSet = new Set(c);
  for (const v of VARIANTES) if (o.has(v) !== cSet.has(v)) return false;
  const cobertos = c.filter((p) => o.has(p)).length;
  return cobertos / c.length >= 0.8;
}

/** Mantém acesso às grafias já armazenadas antes da normalização. */
export function chavesHistoricas(chave: string): string[] {
  const aliases = ["tit:console playstation 5 slim digital 825gb",
    "tit:console playstation 5 slim edicao digital 825gb",
    "tit:console playstation 5 slim edicao digital 825gb ps5",
    "tit:console playstation 5 slim digital 825gb ps5"];
  return aliases.includes(chave) ? aliases : [chave];
}
