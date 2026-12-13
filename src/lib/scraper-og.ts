import { ehPaginaDeProduto } from "./afiliado";
import { gerarId } from "./db";
import { fetchSeguro, lerTextoTruncadoComLimite } from "./rede-segura";
import { getDbV3 } from "./db-v3";
import { dadosDePrecoML, fotoDoML } from "./ml-api";
import { fotoDaVitrineML } from "./afiliado";

export interface MetadadosProduto {
  imagemUrl: string;
  tituloPagina: string;
  precoAtual: number;
  precoAntigo: number;
  /** Fork: a pagina marca o produto como esgotado (schema.org OutOfStock/SoldOut). */
  esgotado?: boolean;
}

export function parseNumeroPreco(raw: string): number {
  const limpo = raw.trim().replace(/[^\d.,]/g, "");
  if (!limpo) return 0;
  // Se tem virgula como decimal (BR: 1.299,90 ou 15,9)
  if (/,\d{1,2}$/.test(limpo)) {
    const n = Number(limpo.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  // Milhar BR sem centavos (ex.: "12.500", "1.299", "1.299.000")
  if (/^\d{1,3}(?:\.\d{3})+$/.test(limpo)) {
    const n = Number(limpo.replace(/\./g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(limpo.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/** Foto principal da Amazon (landingImage): a og:image de la costuma ser o logo da loja. */
function fotoOficialAmazon(html: string): string {
  const imagem = html.match(/<img\b[^>]*\bid\s*=\s*["']landingImage["'][^>]*>/i)?.[0] || "";
  const atributo = (nome: string) => imagem.match(new RegExp(`(?:^|\\s)${nome}\\s*=\\s*(["'])(.*?)\\1`, "is"))?.[2] || "";
  const decodificar = (valor: string) =>
    valor.replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&").replace(/\\\//g, "/");
  const candidata = (valor: string) => {
    try {
      const url = new URL(decodificar(valor));
      return url.protocol === "https:" &&
        /(^|\.)(media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com)$/i.test(url.hostname) &&
        !url.username && !url.password && !url.port
        ? url.href
        : "";
    } catch {
      return "";
    }
  };
  const alta = candidata(atributo("data-old-hires"));
  if (alta) return alta;
  const dados = atributo("data-a-dynamic-image");
  if (dados) {
    try {
      const tamanhos = Object.entries(JSON.parse(decodificar(dados)) as Record<string, [number, number]>).filter(
        ([, tamanho]) => Array.isArray(tamanho) && tamanho.every(Number.isFinite)
      );
      tamanhos.sort((a, b) => b[1][0] * b[1][1] - a[1][0] * a[1][1]);
      const maior = tamanhos.map(([url]) => candidata(url)).find(Boolean);
      if (maior) return maior;
    } catch {
      /* a pagina pode omitir ou variar o formato da galeria */
    }
  }
  return (
    candidata(atributo("src")) ||
    candidata(html.match(/["']hiRes["']\s*:\s*["']([^"']+)/i)?.[1] || "") ||
    candidata(html.match(/["']large["']\s*:\s*["']([^"']+)/i)?.[1] || "")
  );
}

/** Pagina de um produto (e nao home, busca, vitrine ou pagina de erro da loja). */
export function ehPaginaComFotoDeProduto(valor: string): boolean {
  if (ehPaginaDeProduto(valor)) return true;
  try {
    const { hostname, pathname } = new URL(valor);
    return (
      /(^|\.)(magazineluiza\.com\.br|magalu\.com|magalu\.com\.br|magazinevoce\.com\.br)$/i.test(hostname) &&
      /\/p\/[a-z0-9]+(?:\/|$)/i.test(pathname)
    );
  } catch {
    return false;
  }
}

function extrairPrecosDoJsonLd(html: string): { precoAtual: number; precoAntigo: number } {
  const lerValor = (v: unknown): number => {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    if (typeof v === "string") return parseNumeroPreco(v);
    return 0;
  };
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const documento = JSON.parse(script[1]);
      const nos = Array.isArray(documento) ? documento : documento?.["@graph"] || [documento];
      if (!Array.isArray(nos)) continue;
      const produto = nos.find((no) => [no?.["@type"]].flat().includes("Product"));
      if (!produto?.offers) continue;
      const ofertas = [produto.offers].flat().filter((o) => o && typeof o === "object") as Array<Record<string, unknown>>;
      const validas = ofertas.filter((o) => {
        const disp = String(o.availability || "");
        return !/OutOfStock|SoldOut/i.test(disp);
      });
      const candidatas = validas.length ? validas : ofertas;
      let precoAtual = 0;
      let precoAntigo = 0;
      for (const ofr of candidatas) {
        const spec = (ofr.priceSpecification && typeof ofr.priceSpecification === "object"
          ? (ofr.priceSpecification as Record<string, unknown>)
          : null);
        const atual = lerValor(ofr.lowPrice) || lerValor(ofr.price) || lerValor(spec?.price);
        if (atual >= 5 && atual <= 100_000) {
          if (precoAtual === 0 || atual < precoAtual) precoAtual = atual;
        }
        const antigo =
          lerValor(ofr.highPrice) || lerValor(ofr.originalPrice) || lerValor(ofr.listPrice);
        if (antigo > precoAntigo && antigo <= 150_000) precoAntigo = antigo;
      }
      if (precoAtual > 0) {
        return { precoAtual, precoAntigo: precoAntigo > precoAtual ? precoAntigo : 0 };
      }
    } catch {
      /* blocos JSON-LD invalidos sao ignorados */
    }
  }
  return { precoAtual: 0, precoAntigo: 0 };
}

/**
 * Extrai preco atual e antigo de forma estruturada (JSON-LD Product -> meta tags -> campos JSON),
 * sem varrer texto solto por `R$` (evita confundir frete gratis ou assinatura Prime com preco).
 */
export function extrairPrecosDoHtml(html: string): { precoAtual: number; precoAntigo: number } {
  const doJsonLd = extrairPrecosDoJsonLd(html);
  let precoAtual = doJsonLd.precoAtual;
  let precoAntigo = doJsonLd.precoAntigo;

  if (precoAtual === 0) {
    const metaPatterns = [
      /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']product:price:amount["']/i,
      /<meta[^>]+itemprop=["']price["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']price["']/i,
      /"(?:lowPrice|price)"\s*:\s*"?(\d{1,3}(?:\.\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)"?/i,
    ];
    for (const r of metaPatterns) {
      const m = html.match(r);
      if (m && m[1]) {
        const val = parseNumeroPreco(m[1]);
        if (val >= 5 && val <= 100_000) {
          precoAtual = val;
          break;
        }
      }
    }
  }

  if (precoAntigo === 0) {
    const oldMatch = html.match(
      /"(?:highPrice|originalPrice|listPrice)"\s*:\s*"?(\d{1,3}(?:\.\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)"?/i
    );
    if (oldMatch && oldMatch[1]) {
      const val = parseNumeroPreco(oldMatch[1]);
      if (val > precoAtual && val <= 150_000) precoAntigo = val;
    }
  }

  return { precoAtual, precoAntigo };
}

/** Foto do bloco JSON-LD do tipo Product. */
function fotoDoJsonLd(html: string): string {
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const documento = JSON.parse(script[1]);
      const nos = Array.isArray(documento) ? documento : documento?.["@graph"] || [documento];
      if (!Array.isArray(nos)) continue;
      const produto = nos.find((no) => [no?.["@type"]].flat().includes("Product"));
      const imagens = [produto?.image].flat();
      const candidata = imagens
        .map((i) => (typeof i === "string" ? i : i?.contentUrl || i?.url))
        .find((url) => typeof url === "string" && /^(https?:)?\/\//i.test(url));
      if (candidata) return candidata;
    } catch {
      /* paginas podem ter blocos JSON-LD invalidos alem do produto */
    }
  }
  return "";
}

/**
 * Foto do produto na pagina da loja. Amazon: landingImage > JSON-LD > og:image.
 * Mercado Livre: og:image > JSON-LD. Demais: JSON-LD > og:image / twitter:image.
 */
export function fotoDaPagina(html: string, pagina: string): string {
  let host = "";
  try {
    host = new URL(pagina).hostname;
  } catch {
    return "";
  }
  const amazon = /(^|\.)amazon\.com(?:\.br)?$/i.test(host);
  const mercadoLivre = /(^|\.)mercadoli[vb]re\.com(\.br)?$/i.test(host);
  const principal = amazon ? fotoOficialAmazon(html) : "";
  const estruturada = fotoDoJsonLd(html);
  const meta =
    html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i)?.[1] ||
    html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const valor = mercadoLivre ? meta || estruturada : principal || estruturada || meta;
  if (!valor) return "";
  try {
    const url = new URL(valor.replace(/&amp;/gi, "&"), pagina);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

/**
 * Link do AliExpress que cai numa pagina de campanha (moedas, "coin-index") com o produto em
 * `productIds`: le a pagina do proprio produto, que tem a foto.
 */
function paginaDoProdutoAliExpress(urlStr: string): string {
  try {
    const url = new URL(urlStr);
    if (!/(^|\.)aliexpress\.[a-z.]+$/i.test(url.hostname) || /\/item\/\d+\.html/.test(url.pathname)) return urlStr;
    const id = url.searchParams.get("productIds") || url.searchParams.get("productId") || "";
    return /^\d{6,20}$/.test(id) ? `https://pt.aliexpress.com/item/${id}.html` : urlStr;
  } catch {
    return urlStr;
  }
}

function extrairMetadadosObjetoML(d: Record<string, unknown>, fotoFallback: string): MetadadosProduto {
  const buyBox = (d.buy_box_winner && typeof d.buy_box_winner === "object"
    ? (d.buy_box_winner as { price?: unknown; original_price?: unknown })
    : null);
  const numPositivo = (v: unknown): number => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const precoAtual = numPositivo(buyBox?.price) || numPositivo(d.price);
  const antigoBruto = numPositivo(buyBox?.original_price) || numPositivo(d.original_price);
  const precoAntigo = antigoBruto > precoAtual ? antigoBruto : 0;
  const tituloPagina = String(d.title || d.name || "").trim();

  const fotos = (d.pictures as Array<{ secure_url?: string; url?: string }> | undefined) || [];
  const fotoApi = (fotos[0]?.secure_url || fotos[0]?.url || (typeof d.thumbnail === "string" ? d.thumbnail : "") || "").replace(
    /^http:/i,
    "https:"
  );
  const imagemUrl = fotoApi || fotoFallback;

  const status = typeof d.status === "string" ? d.status.toLowerCase() : "";
  const qtd = typeof d.available_quantity === "number" ? d.available_quantity : null;
  const semBuyBox = "buy_box_winner" in d && d.buy_box_winner === null && !(precoAtual > 0);
  const esgotado =
    status === "paused" ||
    status === "closed" ||
    status === "inactive" ||
    (qtd !== null && qtd <= 0) ||
    semBuyBox;

  return { imagemUrl, tituloPagina, precoAtual, precoAntigo, esgotado };
}

/**
 * Le foto, titulo e preco da pagina. Com `exigirProduto`, so aceita a foto se a pagina final
 * (depois dos redirecionamentos) for de um produto: home, busca ou erro da loja trazem logo/banner.
 */
export async function extrairMetadadosUrl(urlStr: string, exigirProduto = false): Promise<MetadadosProduto> {
  // Fork: Mercado Livre bloqueia robo na pagina; com o app do ML configurado, foto e preco vem da API
  let fotoFallbackML = "";
  if (/mercadoli(vre|bre)\./i.test(urlStr)) {
    fotoFallbackML = fotoDaVitrineML(urlStr);
    const dadosML = await dadosDePrecoML(urlStr).catch(() => null);
    if (dadosML) {
      const meta = extrairMetadadosObjetoML(dadosML, fotoFallbackML);
      if (!meta.imagemUrl) meta.imagemUrl = await fotoDoML(urlStr);
      return meta;
    }
    if (!fotoFallbackML) {
      fotoFallbackML = await fotoDoML(urlStr);
    }
  }
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) {
    return { imagemUrl: fotoFallbackML, tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
  }

  urlStr = paginaDoProdutoAliExpress(urlStr);
  const ehMercadoLivre = /mercadoli(vre|bre)\./i.test(urlStr);
  try {
    const res = await fetchSeguro(urlStr, {
      redirect: "follow",
      signal: AbortSignal.timeout(ehMercadoLivre ? 12_000 : 7_000), // Fork: pagina do ML e pesada; 7s nao dava tempo
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { imagemUrl: fotoFallbackML, tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
    }
    const pagina = res.url || urlStr;
    const documento = await lerTextoTruncadoComLimite(res, 4 * 1024 * 1024);
    // Fork: pagina do Mercado Livre e pesada; le mais do que os 180 KB do original
    const html = documento.slice(0, 600_000);

    // 1. Foto do produto (a pagina inteira: a landingImage da Amazon fica longe do topo)
    const imagemUrl =
      (exigirProduto && !ehPaginaComFotoDeProduto(pagina) ? "" : fotoDaPagina(documento, pagina)) ||
      fotoFallbackML;

    // 2. Titulo (og:title / <title>)
    const titlePatterns = [
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
      /<title[^>]*>([^<]+)<\/title>/i,
    ];

    let tituloPagina = "";
    for (const r of titlePatterns) {
      const m = html.match(r);
      if (m && m[1]) {
        tituloPagina = m[1]
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s*\|\s*Amazon.*$/i, "")
          .replace(/\s*\|\s*Mercado Livre.*$/i, "")
          .replace(/\s*\|\s*Shopee.*$/i, "")
          .trim();
        break;
      }
    }

    // 3. Preco atual e antigo (JSON-LD Product -> meta product:price:amount/itemprop -> JSON)
    const { precoAtual, precoAntigo } = extrairPrecosDoHtml(html);

    const esgotado = /schema\.org\/(OutOfStock|SoldOut)/i.test(html) && !/schema\.org\/InStock/i.test(html);
    return { imagemUrl, tituloPagina, precoAtual, precoAntigo, esgotado };
  } catch {
    return { imagemUrl: fotoFallbackML, tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
  }
}

export function registrarCupomAutomatico(
  codigo: string,
  loja: string,
  tituloOferta: string
) {
  const limpo = codigo.trim().toUpperCase();
  if (!limpo || limpo.length < 4) return;
  const db = getDbV3();

  const existe = db
    .prepare("SELECT id FROM cupons WHERE codigo = ? AND loja = ? LIMIT 1")
    .get(limpo, loja) as { id: string } | undefined;

  if (existe) {
    db.prepare("UPDATE cupons SET status = 'ativo', reportes_expirado = 0 WHERE id = ?").run(
      existe.id
    );
    return;
  }

  db.prepare(`
    INSERT INTO cupons (id, codigo, loja, descricao, valor_minimo, status, reportes_expirado, validade, criado_em)
    VALUES (?, ?, ?, ?, 0, 'ativo', 0, '', ?)
  `).run(
    gerarId("cup"),
    limpo,
    loja || "outra",
    tituloOferta.slice(0, 120),
    new Date().toISOString()
  );
}