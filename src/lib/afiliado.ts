import { encurtarLinkShopee } from "./link-shopee";
import crypto from "node:crypto";
import { EnderecoBloqueado, fetchSeguro, lerTextoTruncadoComLimite } from "./rede-segura";
import type { Marca } from "./db";

export type LojaDetectada =
  | "amazon"
  | "mercadolivre"
  | "shopee"
  | "aliexpress"
  | "awin"
  | "kabum"
  | "acer"
  | "outra";

export const NOMES_LOJAS: Record<LojaDetectada, string> = {
  amazon: "Amazon",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  aliexpress: "AliExpress",
  awin: "Awin",
  kabum: "KaBuM!",
  acer: "Acer Store",
  outra: "Loja",
};

/** Lojas com link oficial de afiliado. So esses links vao para os grupos. */
export const LOJAS_OFICIAIS = ["amazon", "mercadolivre", "shopee", "aliexpress", "kabum", "acer"] as const;

/**
 * Fork: KaBuM! paga comissao pela Awin (loja 17729). O link que vai pro grupo e o deep link
 * da Awin com o SEU Publisher ID (awinaffid) apontando para a pagina da KaBuM!.
 */
export const AWIN_MID_KABUM = "17729";

/**
 * Fork (09/12/2026): lojas que pagam pela Awin. Cada uma tem o ID dela na Awin (awinmid) e o
 * link vai como deep link com o SEU Publisher ID (awinaffid, campo awin_id da marca).
 * Acer Store: aprovada em 09/12/2026 (awinmid 18878).
 * KaBuM! (Kabum BR, 17729) e AliExpress (Aliexpress BR & LATAM, 18879): aprovadas em 18/12/2026.
 */
export const AWIN_MID_ALIEXPRESS = "18879";
export const LOJAS_AWIN = {
  kabum: { mid: AWIN_MID_KABUM, inicio: "https://www.kabum.com.br/", dominio: /(^|\.)kabum\.com\.br$/i },
  acer: { mid: "18878", inicio: "https://store.acer.com/pt-br/", dominio: /(^|\.)acer\.com$/i },
  aliexpress: {
    mid: AWIN_MID_ALIEXPRESS,
    inicio: "https://pt.aliexpress.com/",
    dominio: /(^|\.)aliexpress\.(com|us|ru)$/i,
  },
} as const;
export type LojaAwin = keyof typeof LOJAS_AWIN;

function ehLojaAwin(loja: string): loja is LojaAwin {
  return loja in LOJAS_AWIN;
}

/** Deep link da Awin para uma das LOJAS_AWIN? Devolve a loja e a URL de destino (ued). */
export function destinoAwin(urlStr: string): { loja: LojaAwin; destino: string } | null {
  try {
    const u = new URL(urlStr);
    if (!/(^|\.)awin1\.com$/i.test(u.hostname)) return null;
    const mid = u.searchParams.get("awinmid") || u.searchParams.get("mid");
    for (const loja of Object.keys(LOJAS_AWIN) as LojaAwin[]) {
      const cfg = LOJAS_AWIN[loja];
      if (mid !== cfg.mid) continue;
      const destino = u.searchParams.get("ued") || u.searchParams.get("p") || cfg.inicio;
      return cfg.dominio.test(new URL(destino).hostname) ? { loja, destino } : null;
    }
    return null;
  } catch {
    return null;
  }
}
export type LojaOficial = (typeof LOJAS_OFICIAIS)[number];

export function ehLojaOficial(loja: string): loja is LojaOficial {
  return (LOJAS_OFICIAIS as readonly string[]).includes(loja);
}

function hostDoLink(urlStr: string): string {
  const t = (urlStr || "").trim();
  try {
    return new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Dominios reais de cada loja (lista fixa). Nada de "amazon.<qualquer coisa>": amazon.zz ou
 * shopee.xyz podem ser registrados por qualquer um e nao sao loja oficial.
 */
const DOMINIOS_LOJA: Record<LojaOficial, readonly string[]> = {
  amazon: [
    "amazon.com", "amazon.com.br", "amazon.ca", "amazon.com.mx", "amazon.co.uk", "amazon.de",
    "amazon.fr", "amazon.it", "amazon.es", "amazon.nl", "amazon.se", "amazon.pl", "amazon.com.be",
    "amazon.com.tr", "amazon.ae", "amazon.sa", "amazon.eg", "amazon.in", "amazon.co.jp",
    "amazon.sg", "amazon.com.au", "amazon.cn", "amazon.ie",
  ],
  mercadolivre: [
    "mercadolivre.com.br", "mercadolivre.com", "mercadolibre.com", "mercadolibre.com.ar",
    "mercadolibre.com.mx", "mercadolibre.cl", "mercadolibre.com.co", "mercadolibre.com.pe",
    "mercadolibre.com.uy", "mercadolibre.com.ve", "mercadolibre.com.ec", "mercadolibre.com.bo",
    "mercadolibre.com.py", "mercadolibre.co.cr", "mercadolibre.com.do", "mercadolibre.com.pa",
    "mercadolibre.com.gt", "mercadolibre.com.hn", "mercadolibre.com.ni", "mercadolibre.com.sv",
  ],
  shopee: [
    "shopee.com.br", "shopee.com", "shopee.com.mx", "shopee.com.co", "shopee.cl", "shopee.co.id",
    "shopee.com.my", "shopee.ph", "shopee.sg", "shopee.co.th", "shopee.tw", "shopee.vn",
  ],
  aliexpress: ["aliexpress.com", "aliexpress.us", "aliexpress.ru"],
  kabum: ["kabum.com.br"],
  acer: ["acer.com"],
};

/** Site da loja de verdade (onde fica a pagina do produto): o dominio oficial ou um subdominio dele. */
function hostDeLoja(host: string): LojaOficial | null {
  const h = host.replace(/\.$/, "");
  for (const loja of LOJAS_OFICIAIS) {
    if (DOMINIOS_LOJA[loja].some((d) => h === d || h.endsWith(`.${d}`))) return loja;
  }
  return null;
}

/**
 * Detecta a loja pelo DOMINIO do link (nao por pedaco de texto: "loja.com" nao e "a.co").
 * Sem lista fixa de encurtador: qualquer dominio com o nome da loja (amazon.*, *.amazon, amzn.*,
 * mercadolivre/mercadolibre, meli.la, shopee/shope.ee/shp.ee, aliexpress) conta.
 */
export function detectarLoja(urlStr: string): LojaDetectada {
  const host = hostDoLink(urlStr);
  if (!host) return "outra";
  const loja = hostDeLoja(host);
  if (loja) return loja;
  if (/(^|\.)(amzn\.[a-z.]+|a\.co)$|(^|\.)amazon$|\.amazon\.[a-z.]+$/.test(host)) return "amazon";
  if (/(^|\.)(meli\.la|mercadoli[vb]re\.[a-z.]+)$/.test(host)) return "mercadolivre";
  if (/(^|\.)(shope\.ee|shp\.ee|shopee\.[a-z.]+)$/.test(host)) return "shopee";
  if (/(^|\.)aliexpress\.[a-z.]+$/.test(host)) return "aliexpress";
  const awinLoja = destinoAwin(urlStr);
  if (awinLoja) return awinLoja.loja;
  if (/(^|\.)(awin1\.com|tidd\.ly)$/.test(host)) return "awin";
  return "outra";
}

/**
 * Ja e a pagina da loja (e nao um encurtador/redirecionador/vitrine)? So esses vao pro grupo.
 * Excecoes que sao link oficial gerado com a SUA conta: s.shopee.com.br (API da Shopee) e o
 * deep link s.click.aliexpress.com/deep_link.htm (montado com a sua aff_short_key).
 */
export function linkDeLojaOficial(url: string | null | undefined): boolean {
  const u = (url || "").trim();
  const host = hostDoLink(u);
  if (!host) return false;
  if (/^s\.shopee\.com\.br$/.test(host)) return true;
  if (/^s\.click\.aliexpress\.com$/.test(host)) return /\/deep_link\.htm/i.test(u);
  if (destinoAwin(u)) return true;
  if (!hostDeLoja(host)) return false;
  if (/mercadoli[vb]re\.com(\.[a-z]{2})?\/(sec|social)\//i.test(u)) return false;
  return true;
}

const UA_EXPANDIR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

export function ehVitrineML(url: string): boolean {
  return /mercadoli[vb]re\.com(\.[a-z]{2})?\/social\//i.test(url || "");
}

/** Pagina que e o produto em si (nao busca, nao vitrine). */
export function ehPaginaDeProduto(url: string): boolean {
  const loja = hostDeLoja(hostDoLink(url));
  if (!loja) return false;
  if (loja === "amazon") return /\/(dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}/i.test(url);
  if (loja === "mercadolivre") return /\/p\/MLB\d+|\/up\/MLBU\d+|MLB-?\d{7,}/i.test(url) && !ehVitrineML(url);
  if (loja === "shopee") return /-i\.\d+\.\d+|\/product\/\d+\/\d+/.test(url);
  if (loja === "kabum") return /\/produto\/\d+/.test(url);
  if (loja === "acer") return /\.html(\?|$)|\/p\//.test(url);
  return /\/item\/\d+\.html/.test(url);
}

/**
 * Chegou na loja de verdade? (pagina da loja que nao e encurtador/vitrine). Daqui pra frente nao
 * segue mais: a loja as vezes joga robo pra pagina de erro (ex.: shopee.com.br/unsupported.html).
 */
export function chegouNaLoja(url: string): boolean {
  const host = hostDoLink(url);
  if (!hostDeLoja(host)) return false;
  if (/^(s\.shopee\.|shope\.ee|shp\.ee|s\.click\.aliexpress\.)/.test(host)) return false;
  if (/mercadoli[vb]re\.com(\.[a-z]{2})?\/(sec|social)\//i.test(url)) return false;
  let caminho = "";
  try {
    caminho = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).pathname;
  } catch {
    return false;
  }
  if (/\/(unsupported|error|captcha|login|signin)(\.html)?([/?#]|$)/i.test(caminho)) return false;
  return true;
}

async function abrir(url: string): Promise<{ status: number; local: string; html: string } | null> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const res = await fetchSeguro(url, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: { "User-Agent": UA_EXPANDIR, "Accept-Language": "pt-BR,pt;q=0.9", Accept: "text/html,*/*" },
      });
      let html = "";
      if (res.status < 300 && (res.headers.get("content-type") || "").includes("html")) {
        html = (await lerTextoTruncadoComLimite(res, 2 * 1024 * 1024)).slice(0, 1_500_000);
      } else {
        await res.body?.cancel().catch(() => {});
      }
      return { status: res.status, local: res.headers.get("location") || "", html };
    } catch (e) {
      if (e instanceof EnderecoBloqueado) return null;
      /* tenta mais uma vez */
    }
  }
  return null;
}

/** Proximo pulo escondido no HTML: meta refresh, location.href em JS, ou canonical/og:url da loja. */
function proximoPuloNoHtml(html: string, base: string): string | null {
  const absoluto = (v: string) => {
    try {
      return new URL(v.replace(/&amp;/g, "&").replace(/\\\//g, "/"), base).toString();
    } catch {
      return null;
    }
  };
  const refresh = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>\s]+)/i);
  if (refresh) return absoluto(refresh[1]);
  const js = html.match(/(?:window\.|document\.)?location(?:\.href)?\s*(?:=|\.replace\(|\.assign\()\s*["']([^"']+)["']/i);
  if (js && /^https?:|^\//i.test(js[1])) return absoluto(js[1]);
  for (const re of [
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
  ]) {
    const m = html.match(re);
    const u = m && absoluto(m[1]);
    if (u && hostDeLoja(hostDoLink(u))) return u;
  }
  return null;
}

/** Pagina intermediaria (agregador, encurtador com botao) com UM produto de loja dentro: pega ele. */
function produtoUnicoNoHtml(html: string): string | null {
  const texto = html.replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const achados = new Map<string, string>();
  const padroes: Array<[RegExp, (m: RegExpMatchArray) => [string, string]]> = [
    [/https?:\/\/(?:www\.)?amazon\.com\.br\/(?:[^"'\s<>]*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/gi, (m) => [`amz:${m[1].toUpperCase()}`, `https://www.amazon.com.br/dp/${m[1].toUpperCase()}`]],
    [/https?:\/\/(?:www\.)?mercadolivre\.com\.br\/[^"'\s<>?#]*\/p\/(MLB\d+)/gi, (m) => [`ml:${m[1]}`, m[0]]],
    [/https?:\/\/produto\.mercadolivre\.com\.br\/(MLB-\d+)[^"'\s<>?#]*/gi, (m) => [`ml:${m[1]}`, m[0]]],
    [/https?:\/\/(?:www\.)?shopee\.com\.br\/[^"'\s<>?#]*-i\.(\d+)\.(\d+)/gi, (m) => [`shp:${m[2]}`, m[0]]],
    [/https?:\/\/(?:[a-z]{2,3}\.)?aliexpress\.com\/item\/(\d+)\.html/gi, (m) => [`ali:${m[1]}`, m[0]]],
  ];
  for (const [re, f] of padroes) {
    for (const m of texto.matchAll(re)) {
      const [chave, url] = f(m);
      if (!achados.has(chave)) achados.set(chave, url);
    }
  }
  return achados.size === 1 ? Array.from(achados.values())[0] : null;
}

/**
 * Link de afiliado do ML (meli.la, mercadolivre.com/sec) de outra pessoa abre a VITRINE dela
 * (/social/<perfil>?matt_tool=<tag dela>), nao o produto. A vitrine traz o produto em destaque
 * no card "card-featured": pega o link limpo do produto, sem a tag de ninguem.
 */
export function produtoDoHtmlDaVitrineML(htmlBruto: string): string | null {
  const html = htmlBruto.replace(/\\u002F/gi, "/");
  // So o card "card-featured" diz qual produto o link divulga. Sem ele (produto acabou, link
  // de vitrine geral), NAO chuta: o carrossel da vitrine muda a cada acesso e mandaria o produto errado.
  const inicio = html.indexOf('"id":"card-featured"');
  if (inicio < 0) return null;
  const trecho = html.slice(inicio, inicio + 40000);
  // Fork: so o PRIMEIRO link do cartao em destaque (ate o proximo card). Antes o bot procurava em
  // 40 mil caracteres e, quando o destaque usava o formato novo /up/MLBU, pegava um produto do carrossel.
  const fimDoCard = trecho.indexOf('"id":"card-', 20);
  const cardDestaque = fimDoCard > 0 ? trecho.slice(0, fimDoCard) : trecho.slice(0, 20000);
  const m = cardDestaque.match(
    /"url":"(?:https?:\/\/)?((?:www\.)?mercadolivre\.com\.br\/[^"?#]*\/(?:p\/MLB\d+|up\/MLBU\d+)|(?:produto|www)\.mercadolivre\.com\.br\/MLB-\d+[^"?#]*)/i,
  );
  if (!m) return null;
  const produto = `https://${m[1]}`;
  // Fork: a foto oficial do anuncio vem no mesmo cartao (servidor de imagens do ML, sem marca de ninguem).
  // So dentro do cartao em destaque (ate o proximo card), como link completo ou so o codigo da foto.
  const card = cardDestaque;
  const fotoUrl = card.match(/https?:\/\/http2\.mlstatic\.com\/D_[A-Za-z0-9_\-]+\.(?:webp|jpg|jpeg|png)/i);
  const fotoId = card.match(/(\d{5,7}-ML[A-Z]{1,3}\d{6,}_\d{6})/);
  // Fork: maior resolucao do ML (D_NQ_NP_2X_ + -F); a marca d'agua cai para -O se nao existir
  const idDaFoto = fotoId?.[1] || fotoUrl?.[0].match(/(\d{5,7}-ML[A-Z]{1,3}\d{6,}_\d{6})/)?.[1] || "";
  const grande = idDaFoto
    ? `https://http2.mlstatic.com/D_NQ_NP_2X_${idDaFoto}-F.webp`
    : fotoUrl
      ? fotoUrl[0].replace(/^http:/, "https:").replace(/-[A-Z]{1,2}\.(webp|jpg|jpeg|png)$/i, "-O.$1")
      : "";
  if (grande) {
    if (FOTOS_VITRINE.size > 500) FOTOS_VITRINE.delete(FOTOS_VITRINE.keys().next().value as string);
    FOTOS_VITRINE.set(chaveProdutoML(produto), grande);
  }
  return produto;
}

const FOTOS_VITRINE = new Map<string, string>();

function chaveProdutoML(url: string): string {
  const m = url.match(/MLBU?-?\d+/i);
  return m ? m[0].replace("-", "").toUpperCase() : url.split("?")[0];
}

/** Fork: diagnostico, o comeco do cartao em destaque da vitrine. */
export function cartaoDaVitrineML(htmlBruto: string): string {
  const html = htmlBruto.replace(/\\u002F/gi, "/");
  const i = html.indexOf('"id":"card-featured"');
  return i < 0 ? "" : html.slice(i, i + 4000);
}

/** Fork: foto do produto que veio no cartao da vitrine de afiliado, se o bot ja passou por ela. */
export function fotoDaVitrineML(urlProduto: string): string {
  return FOTOS_VITRINE.get(chaveProdutoML(urlProduto)) || "";
}

export async function produtoDaVitrineML(urlVitrine: string): Promise<string | null> {
  if (!ehVitrineML(urlVitrine)) return null;
  const r = await abrir(urlVitrine);
  return r?.html ? produtoDoHtmlDaVitrineML(r.html) : null;
}

/**
 * Do link que chegou (encurtador de qualquer tipo, redirecionador, vitrine, link de afiliado de
 * outra pessoa) ate a pagina da loja. Nao depende de lista de encurtadores: segue pulo a pulo
 * qualquer link que ainda nao seja a loja (ate 10 pulos) e para assim que chega nela.
 * Se nao chegar na loja, devolve o ultimo endereco (e a oferta cai em "Sem link oficial de loja").
 */
export async function desencurtarUrl(urlInicial: string): Promise<string> {
  let atual = urlInicial.trim();
  if (!/^https?:\/\//i.test(atual)) return atual;
  const vistos = new Set<string>();
  for (let pulo = 0; pulo < 10; pulo++) {
    if (chegouNaLoja(atual)) return atual;
    if (vistos.has(atual)) return atual;
    vistos.add(atual);
    const r = await abrir(atual);
    if (!r) return atual;
    if (r.status >= 300 && r.status < 400 && r.local) {
      try {
        atual = new URL(r.local, atual).toString();
      } catch {
        return atual;
      }
      continue;
    }
    if (ehVitrineML(atual)) return produtoDoHtmlDaVitrineML(r.html) || atual;
    if (!r.html) return atual;
    const proximo = proximoPuloNoHtml(r.html, atual) || produtoUnicoNoHtml(r.html);
    if (!proximo || proximo === atual) return atual;
    atual = proximo;
  }
  return atual;
}

export function extrairHashDedup(urlStr: string, tituloFallback = ""): string {
  const loja = detectarLoja(urlStr);

  // Amazon ASIN (inclui formato mobile /gp/aw/d/<ASIN>)
  if (loja === "amazon") {
    const m = urlStr.match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/product\/)([A-Z0-9]{10})/i);
    if (m) return `amazon:${m[1].toUpperCase()}`;
  }

  // Mercado Livre MLB ID
  if (loja === "mercadolivre") {
    const m = urlStr.match(/(MLBU?-?\d{7,14})/i);
    if (m) return `mercadolivre:${m[1].replace("-", "").toUpperCase()}`;
  }

  // Shopee item ID
  if (loja === "shopee") {
    const m =
      urlStr.match(/-i\.(\d+)\.(\d+)/) ||
      urlStr.match(/\/product\/(\d+)\/(\d+)/);
    if (m) return `shopee:${m[2]}`;
  }

  // KaBuM! codigo do produto (link direto ou deep link da Awin)
  if (loja === "kabum") {
    const m = (destinoAwin(urlStr)?.destino || urlStr).match(/\/produto\/(\d+)/);
    if (m) return `kabum:${m[1]}`;
  }

  // AliExpress item ID
  if (loja === "aliexpress") {
    const m = (destinoAwin(urlStr)?.destino || urlStr).match(/\/item\/(\d+)\.html/);
    if (m) return `aliexpress:${m[1]}`;
  }

  // Fallback por URL limpa (sem query) ou titulo normalizado
  try {
    const u = new URL(urlStr);
    const base = `${u.hostname}${u.pathname}`.toLowerCase().replace(/\/+$/, "");
    const digest = crypto.createHash("sha1").update(base).digest("hex").slice(0, 12);
    return `${loja}:${digest}`;
  } catch {
    const norm = tituloFallback
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .slice(0, 60);
    const digest = crypto.createHash("sha1").update(norm || urlStr).digest("hex").slice(0, 12);
    return `${loja}:${digest}`;
  }
}

const TAGS_PLACEHOLDER = new Set([
  "suatag-20",
  "sua_tag_ml",
  "seu_id_shopee",
  "seu_id_aliexpress",
  "seu_id_awin",
  "pegaoferta-20",
]);

export function tagValida(valor?: string | null): string {
  const limpa = (valor || "").trim();
  if (!limpa || TAGS_PLACEHOLDER.has(limpa.toLowerCase())) return "";
  return limpa;
}

/**
 * Tag do Mercado Livre. O link oficial do Gerador de Links leva DOIS parametros:
 * matt_word (seu usuario de afiliado) e matt_tool (o ID da ferramenta/conta).
 * So o matt_tool nao identifica a conta. Aceita:
 *  - "usuario:12345678" (formato salvo)
 *  - "matt:usuario:12345678"
 *  - o link longo inteiro gerado pelo ML (com matt_word= e matt_tool=)
 *  - so um dos dois (fica marcado como incompleto)
 */
export function lerTagMercadoLivre(valor?: string | null): {
  word: string;
  tool: string;
  completa: boolean;
} {
  const limpa = tagValida(valor);
  let word = "";
  let tool = "";
  if (/matt_(word|tool)=/i.test(limpa)) {
    try {
      const u = new URL(limpa.startsWith("http") ? limpa : `https://x.com/?${limpa.replace(/^.*\?/, "")}`);
      word = (u.searchParams.get("matt_word") || "").trim();
      tool = (u.searchParams.get("matt_tool") || "").trim();
    } catch {
      /* segue vazio */
    }
  } else if (limpa.includes(":")) {
    const partes = limpa.split(":").map((x) => x.trim()).filter(Boolean);
    if (partes[0]?.toLowerCase() === "matt") partes.shift();
    word = partes[0] || "";
    tool = partes[1] || "";
  } else if (/^\d+$/.test(limpa)) {
    tool = limpa;
  } else {
    word = limpa;
  }
  // Link colado no lugar da tag (ex.: a vitrine .../social/perfil) virava matt_word=https:
  // so vale usuario de afiliado de verdade e ID numerico.
  if (!/^[A-Za-z0-9._-]{2,60}$/.test(word)) word = "";
  if (!/^\d{3,20}$/.test(tool)) tool = "";
  return { word, tool, completa: Boolean(word && tool) };
}

/** Mensagem pro usuario quando o que ele colou nao serve como tag do Mercado Livre (null = ok). */
export function erroTagMercadoLivre(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto)) return null;
  if (lerTagMercadoLivre(bruto).completa) return null;
  if (/\/social\//i.test(bruto) && !/matt_(word|tool)=/i.test(bruto)) {
    return "Esse é o link da sua vitrine do Mercado Livre, não a sua tag. No Gerador de Links do ML, gere o link de um produto, abra e cole aqui a URL longa (com matt_word= e matt_tool=), ou digite usuario:ID.";
  }
  return "Tag do Mercado Livre incompleta ou inválida. Precisa do usuário (matt_word) e do ID numérico (matt_tool): cole a URL longa do Gerador de Links ou digite usuario:ID.";
}

/** Formato salvo no banco: "usuario:id". */
export function normalizarTagMercadoLivre(valor?: string | null): string {
  const t = lerTagMercadoLivre(valor);
  if (t.word && t.tool) return `${t.word}:${t.tool}`;
  return t.word || t.tool;
}

/** Remove parametros de query comparando nomes sem diferenciar maiusculas/minusculas. */
export function removerParametrosCaseInsensitive(u: URL, nomes: readonly string[]) {
  const alvo = new Set(nomes.map((n) => n.toLowerCase()));
  for (const chave of Array.from(u.searchParams.keys())) {
    if (alvo.has(chave.toLowerCase())) u.searchParams.delete(chave);
  }
}

/**
 * Pagina limpa do produto do AliExpress, venha o link direto, de um deep link da Awin ou de um
 * deep link do Portals de outra pessoa (dl_target_url).
 */
function alvoAliExpress(urlStr: string): string {
  let alvo = destinoAwin(urlStr)?.destino || urlStr;
  try {
    const u = new URL(alvo);
    const dl = u.searchParams.get("dl_target_url");
    if (/^s\.click\.aliexpress\.com$/i.test(u.hostname) && dl && /(^|\.)aliexpress\.(com|us|ru)$/i.test(new URL(dl).hostname)) alvo = dl;
  } catch {
    return urlStr;
  }
  const m = alvo.match(/\/item\/(\d+)\.html/);
  return m ? `https://pt.aliexpress.com/item/${m[1]}.html` : alvo;
}

export function converterLinkAfiliado(
  urlExpandida: string,
  marca: Pick<
    Marca,
    "amazon_tag" | "shopee_id" | "mercadolivre_tag" | "aliexpress_id" | "awin_id"
  >
): { urlAfiliado: string; loja: LojaDetectada; convertido: boolean } {
  const loja = detectarLoja(urlExpandida);

  try {
    const u = new URL(urlExpandida);

    // Limpa parametros de rastreio de terceiros (case-insensitive)
    const remover = [
      "tag",
      "ref",
      "ref_",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_content",
      "utm_term",
      "fbclid",
      "gclid",
      "matt_tool",
      "matt_word",
      "af_siteid",
      "aff_fcid",
      "aff_fsk",
      "aff_platform",
      "sk",
      // Amazon (link de outro afiliado)
      "linkCode",
      "linkId",
      "ascsubtag",
      "btn_type",
      "btn_ref",
      "creative",
      "creativeASIN",
      "camp",
      // Shopee (link de outro afiliado)
      "mmp_pid",
      "uls_trackid",
      "sp_atk",
      "xptdk",
      "af_sub_siteid",
      "af_click_lookback",
      "gads_t_sig",
      // Mercado Livre
      "forceInApp",
      "matt_event_ts",
      "matt_d2id",
    ];
    removerParametrosCaseInsensitive(u, remover);

    const amz = tagValida(marca.amazon_tag);
    const ml = tagValida(marca.mercadolivre_tag);
    const shp = tagValida(marca.shopee_id);
    const ali = tagValida(marca.aliexpress_id);
    const awin = tagValida(marca.awin_id);

    if (loja === "amazon" && amz) {
      const m = urlExpandida.match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/product\/)([A-Z0-9]{10})/i);
      const hostNorm = u.hostname.toLowerCase().replace(/^m\./, "www.");
      const hostAmazon = /^amazon\./i.test(hostNorm) ? `www.${hostNorm}` : hostNorm;
      const urlLimpa = m
        ? `https://${hostAmazon}/dp/${m[1].toUpperCase()}?tag=${encodeURIComponent(amz)}`
        : (() => {
            u.searchParams.set("tag", amz);
            return u.toString();
          })();
      return { urlAfiliado: urlLimpa, loja, convertido: true };
    }

    if (loja === "mercadolivre" && ml) {
      const t = lerTagMercadoLivre(ml);
      if (t.word) u.searchParams.set("matt_word", t.word);
      if (t.tool) u.searchParams.set("matt_tool", t.tool);
      return { urlAfiliado: u.toString(), loja, convertido: t.completa };
    }

    if (loja === "shopee" && shp) {
      u.searchParams.set("utm_source", `an_${shp}`);
      u.searchParams.set("utm_medium", "affiliates");
      return { urlAfiliado: encurtarLinkShopee(u.toString()), loja, convertido: true };
    }

    // KaBuM!, Acer e AliExpress (fork): pagina da loja ou deep link Awin/Portals de outra pessoa
    // vira deep link da Awin com o SEU Publisher ID. AliExpress sem Awin cai no Portals abaixo.
    if (ehLojaAwin(loja) && (awin || loja !== "aliexpress")) {
      const destino = loja === "aliexpress" ? alvoAliExpress(urlExpandida) : destinoAwin(urlExpandida)?.destino || urlExpandida;
      const limpo = new URL(destino);
      removerParametrosCaseInsensitive(limpo, [...remover, "awc", "source", "sv1", "sv_campaign_id"]);
      if (loja === "aliexpress") limpo.search = "";
      if (!awin) return { urlAfiliado: limpo.toString(), loja, convertido: false };
      return {
        urlAfiliado: `https://www.awin1.com/cread.php?awinmid=${LOJAS_AWIN[loja].mid}&awinaffid=${encodeURIComponent(
          awin
        )}&ued=${encodeURIComponent(limpo.toString())}`,
        loja,
        convertido: true,
      };
    }

    // AliExpress Portals (so quando nao ha Publisher ID da Awin): a chave da conta (aff_short_key)
    // vai no deep link oficial s.click.aliexpress.com/deep_link.htm apontando pro produto limpo.
    if (loja === "aliexpress" && ali) {
      const m = alvoAliExpress(urlExpandida).match(/\/item\/(\d+)\.html/);
      const alvo = m ? `https://pt.aliexpress.com/item/${m[1]}.html` : `${u.origin}${u.pathname}`;
      return {
        urlAfiliado: `https://s.click.aliexpress.com/deep_link.htm?aff_short_key=${encodeURIComponent(
          ali
        )}&dl_target_url=${encodeURIComponent(alvo)}`,
        loja,
        convertido: true,
      };
    }

    // Awin: o link ja traz o ID da loja (awinmid). Mantem a loja e troca so o
    // afiliado (awinaffid) pelo seu Publisher ID.
    if (awin && loja === "awin") {
      const awinOriginal = new URL(urlExpandida);
      const mid = awinOriginal.searchParams.get("awinmid") || awinOriginal.searchParams.get("mid");
      const destino = awinOriginal.searchParams.get("ued") || awinOriginal.searchParams.get("p");
      if (mid && destino && /awin1\.com$/i.test(awinOriginal.hostname)) {
        return {
          urlAfiliado: `https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(
            mid
          )}&awinaffid=${encodeURIComponent(awin)}&ued=${encodeURIComponent(destino)}`,
          loja,
          convertido: true,
        };
      }
      return { urlAfiliado: urlExpandida, loja, convertido: false };
    }

    return { urlAfiliado: u.toString(), loja, convertido: false };
  } catch {
    return { urlAfiliado: urlExpandida, loja, convertido: false };
  }
}

/** Links curtos da Shopee: a comissao vai para quem GEROU o link, e nao da pra saber quem foi so pelo endereco. */
export function linkCurtoShopee(url: string): boolean {
  try {
    return /(^|\.)(s\.shopee\.com\.br|shope\.ee|shp\.ee)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * O link carrega a SUA tag? Confere o parametro de cada loja contra o que esta salvo na marca.
 * Link curto s.shopee.com.br so conta quando a API oficial da Shopee esta ligada e o link original
 * da oferta e o produto (expandido): ai foi a sua API que gerou o link curto, com a sua conta.
 */
export function linkComTagDoUsuario(
  url: string | null | undefined,
  marca: (Pick<Marca, "amazon_tag" | "shopee_id" | "mercadolivre_tag" | "aliexpress_id"> & { awin_id?: string | null }) | null | undefined,
  opcoes: { shopeeApiAtiva: boolean; urlOriginal?: string | null }
): boolean {
  if (!url || !marca) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const loja = detectarLoja(url);

  if (loja === "amazon") {
    const tag = tagValida(marca.amazon_tag);
    return Boolean(tag) && u.searchParams.get("tag") === tag;
  }
  if (loja === "mercadolivre") {
    const t = lerTagMercadoLivre(marca.mercadolivre_tag);
    return t.completa && u.searchParams.get("matt_word") === t.word && u.searchParams.get("matt_tool") === t.tool;
  }
  if (loja === "shopee") {
    if (linkCurtoShopee(url)) {
      // Aceito so se a API oficial esta ligada E o produto original foi aberto (nao e o link curto de terceiro)
      const original = (opcoes.urlOriginal || "").trim();
      return (
        opcoes.shopeeApiAtiva &&
        /^s\.shopee\.com\.br$/i.test(u.hostname) &&
        detectarLoja(original) === "shopee" &&
        !linkCurtoShopee(original)
      );
    }
    const id = tagValida(marca.shopee_id);
    return Boolean(id) && u.searchParams.get("utm_source") === `an_${id}`;
  }
  if (ehLojaAwin(loja) && destinoAwin(url)) {
    const id = tagValida(marca.awin_id);
    return Boolean(id) && destinoAwin(url)?.loja === loja && u.searchParams.get("awinaffid") === id;
  }
  if (ehLojaAwin(loja) && loja !== "aliexpress") return false;
  if (loja === "aliexpress") {
    const id = tagValida(marca.aliexpress_id);
    return (
      Boolean(id) &&
      u.hostname === "s.click.aliexpress.com" &&
      u.searchParams.get("aff_short_key") === id
    );
  }
  return false;
}

export function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(valor);
}
