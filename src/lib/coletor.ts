import { receberPostDeCupom } from "./cupons-auto";
import {
  getConfigOperacao,
  getDb,
  gerarId,
  withTransaction,
  type Fonte,
  type Marca,
} from "./db";
import {
  converterLinkAfiliado,
  desencurtarUrl,
  ehVitrineML,
  produtoDaVitrineML,
  linkCurtoShopee,
  detectarLoja,
  ehLojaOficial,
  extrairHashDedup,
  type LojaDetectada,
} from "./afiliado";
import { extrairCupom, extrairPrecos, limparTituloOferta, parsearTextoOferta } from "./parser";
import { extrairMetadadosUrl, registrarCupomAutomatico } from "./scraper-og";
import { registrarPrecoHistorico } from "./db-v3";
import { fetchSeguro, lerTextoTruncadoComLimite } from "./rede-segura";
import { parseDataNoFuso } from "./fuso";
import { ConjuntoLimitado } from "./cache-limitado";
import { finalizarLinkAfiliado } from "./shopee-api";
import { ehFonteDeTerceiro, fontesTerceirosLiberadas } from "./termos";
import { canalTelegramDaUrl, lerPostsDaPrevia, urlPreviaTelegram, type PostTelegram } from "./telegram-publico";
import {
  bugImplicito,
  esperaLeitura,
  canalDeBug,
  ehSoMarcaDeBug,
  linhaDoAlerta,
  mensagemAlertaDeLoja,
  postsDeBug,
  tituloSemBug,
} from "./bug-alerta";

export interface ResultadoColeta {
  fonte_id: string;
  fonte_nome: string;
  lidas: number;
  novas: number;
  duplicadas: number;
  filtradas: number;
  cupons?: number;
  erro?: string;
}

function limparHtml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function extrairTagXml(bloco: string, tag: string): string {
  const m = bloco.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? limparHtml(m[1]) : "";
}

function extrairImagemXml(bloco: string): string {
  const m =
    bloco.match(/<enclosure[^>]+url=["']([^"']+)["']/i) ||
    bloco.match(/<media:content[^>]+url=["']([^"']+)["']/i) ||
    bloco.match(/<img[^>]+src=["']([^"']+)["']/i);
  return m ? m[1] : "";
}

function mapearLojaPorDominio(dominio?: string | null, nome?: string | null): LojaDetectada {
  const s = `${dominio || ""} ${nome || ""}`.toLowerCase();
  if (s.includes("amazon")) return "amazon";
  if (s.includes("mercadolivre") || s.includes("mercadolibre") || s.includes("mercado livre"))
    return "mercadolivre";
  if (s.includes("shopee")) return "shopee";
  if (s.includes("aliexpress")) return "aliexpress";
  if (s.includes("kabum")) return "kabum";
  if (s.includes("magalu") || s.includes("magazineluiza") || s.includes("nike") || s.includes("netshoes"))
    return "awin";
  return "outra";
}

function passaNosFiltros(
  titulo: string,
  preco: number,
  marca: Marca
): boolean {
  const lower = titulo.toLowerCase();
  const bloqueadas = marca.palavras_bloqueadas
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (bloqueadas.some((b) => lower.includes(b))) {
    return false;
  }
  if (preco > 0) {
    if (marca.preco_min > 0 && preco < marca.preco_min) return false;
    if (marca.preco_max > 0 && preco > marca.preco_max) return false;
  }
  return true;
}

const hashesEmVoo = new ConjuntoLimitado<string>(2_000, 10 * 60_000);

function normalizarTituloDedup(titulo: string): string {
  return titulo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function limiteJanelaDedupIso(): string {
  const cfg = getConfigOperacao();
  const horas = Math.max(1, Number(cfg.janela_dedup_horas) || 24);
  return new Date(Date.now() - horas * 3600 * 1000).toISOString();
}

function quedaDePrecoLibera(precoAnterior: number | null | undefined, precoNovo?: number): boolean {
  if (!precoNovo || precoNovo <= 0) return false;
  if (!precoAnterior || precoAnterior <= 0) return false;
  return precoNovo <= precoAnterior * 0.9;
}

export function jaExisteRecente(
  hashDedup: string,
  titulo?: string,
  urlOriginal?: string,
  precoNovo?: number
): boolean {
  if (hashesEmVoo.has(hashDedup)) return true;

  const db = getDb();
  const limiteIso = limiteJanelaDedupIso();

  // 1. Mesmo hash_dedup dentro da janela de deduplicacao (re-entra se o preco cair >= 10%)
  const porHash = db
    .prepare("SELECT id, preco FROM ofertas WHERE hash_dedup = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 1")
    .get(hashDedup, limiteIso) as { id: string; preco: number } | undefined;
  if (porHash && !quedaDePrecoLibera(porHash.preco, precoNovo)) return true;

  // 2. Mesma URL original dentro da janela de deduplicacao (re-entra se o preco cair >= 10%)
  if (urlOriginal && urlOriginal.length > 15 && urlOriginal !== "https://www.promobit.com.br/") {
    const porUrl = db
      .prepare("SELECT id, preco FROM ofertas WHERE url_original = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 1")
      .get(urlOriginal, limiteIso) as { id: string; preco: number } | undefined;
    if (porUrl && !quedaDePrecoLibera(porUrl.preco, precoNovo)) return true;
  }

  // 3. Mesmo titulo entre fontes diferentes dentro da janela de deduplicacao
  if (titulo) {
    const norm = normalizarTituloDedup(titulo);
    if (norm.length >= 12) {
      const chaveTitulo = `t:${norm}`;
      if (hashesEmVoo.has(chaveTitulo)) return true;
      const porTitulo = db
        .prepare("SELECT id, preco FROM ofertas WHERE LOWER(TRIM(titulo)) = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 1")
        .get(titulo.trim().toLowerCase(), limiteIso) as { id: string; preco: number } | undefined;
      if (porTitulo && !quedaDePrecoLibera(porTitulo.preco, precoNovo)) return true;
    }
  }

  return false;
}

function reservarDedup(hashDedup: string, titulo?: string): () => void {
  const chaves = [hashDedup];
  if (titulo) {
    const norm = normalizarTituloDedup(titulo);
    if (norm.length >= 12) chaves.push(`t:${norm}`);
  }
  for (const c of chaves) hashesEmVoo.add(c);
  return () => {
    for (const c of chaves) hashesEmVoo.delete(c);
  };
}

function fonteJaTemItensVistos(fonteId: string): boolean {
  return Boolean(
    getDb().prepare("SELECT 1 FROM fonte_itens_vistos WHERE fonte_id = ? LIMIT 1").get(fonteId)
  );
}

function itemJaVistoNaFonte(fonteId: string, itemId: string): boolean {
  if (!itemId) return false;
  return Boolean(
    getDb()
      .prepare("SELECT 1 FROM fonte_itens_vistos WHERE fonte_id = ? AND item_id = ? LIMIT 1")
      .get(fonteId, itemId)
  );
}

function marcarItemVistoNaFonte(fonteId: string, itemId: string, vistoEm = new Date().toISOString()) {
  if (!itemId) return;
  getDb()
    .prepare("INSERT OR IGNORE INTO fonte_itens_vistos (fonte_id, item_id, visto_em) VALUES (?, ?, ?)")
    .run(fonteId, itemId, vistoEm);
}

function semearItensVistosDaFonte(fonteId: string, itemIds: string[], vistoEm = new Date().toISOString()): number {
  const validos = Array.from(new Set(itemIds.map((id) => id.trim()).filter(Boolean)));
  if (validos.length === 0) return 0;
  const db = getDb();
  return withTransaction(db, () => {
    const stmt = db.prepare(
      "INSERT OR IGNORE INTO fonte_itens_vistos (fonte_id, item_id, visto_em) VALUES (?, ?, ?)"
    );
    for (const id of validos) stmt.run(fonteId, id, vistoEm);
    return validos.length;
  });
}

interface PromobitOffer {
  offerId?: number;
  offerTitle?: string;
  offerPrice?: number;
  offerOldPrice?: number;
  offerDiscontPercentage?: number;
  offerCoupon?: string | null;
  offerPhoto?: string;
  offerSlug?: string;
  storeName?: string;
  storeDomain?: string;
  offerPublished?: string;
}

interface PromobitCoupon {
  couponCode?: string | null;
  couponDiscount?: string | null;
  couponTitle?: string | null;
  couponInstructions?: string | null;
  storeName?: string | null;
  storeDomain?: string | null;
}

// ---------- Link real da loja (agregadores escondem atras de redirecionamento) ----------

const UA_NAVEGADOR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

function hostDe(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

async function seguirAteALoja(url: string): Promise<string> {
  // Agregador e resolvido pela API dele; o resto (qualquer encurtador/redirecionador) segue ate a loja
  if (/(^|\.)(promobit|pechinchou)\.com\.br$/.test(hostDe(url))) return url;
  return desencurtarUrl(url);
}

// O Promobit bloqueia (HTTP 429) quem abre muitos links seguidos: uma consulta por vez,
// com pausa curta; se ele bloquear, espera antes de tentar de novo.
const PAUSA_ENTRE_LINKS_MS = 1200;
const DESCANSO_SE_BLOQUEAR_MS = 15 * 60_000;
let promobitBloqueadoAte = 0;
let filaLinksPromobit: Promise<unknown> = Promise.resolve();

export const PROMOBIT_BLOQUEADO = "bloqueado" as const;
/** Ofertas que ja sabemos que nao tem link de loja (ex.: vitrine do ML): nao consulta de novo. */
const promobitSemLinkDeLoja = new ConjuntoLimitado<number>(5_000, 24 * 3600_000);

/** Le o destino real da oferta no Promobit (/Redirect/to/<id>/). */
async function destinoDaOfertaPromobit(offerId: number): Promise<string | null | typeof PROMOBIT_BLOQUEADO> {
  const vez = filaLinksPromobit.then(async () => {
    if (Date.now() < promobitBloqueadoAte) return PROMOBIT_BLOQUEADO;
    try {
      const res = await fetchSeguro(`https://www.promobit.com.br/Redirect/to/${offerId}/`, {
        signal: AbortSignal.timeout(8_000),
        headers: { "User-Agent": UA_NAVEGADOR, "Accept-Language": "pt-BR,pt;q=0.9" },
      });
      if (res.status === 429 || res.status === 403) {
        promobitBloqueadoAte = Date.now() + DESCANSO_SE_BLOQUEAR_MS;
        return PROMOBIT_BLOQUEADO;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      const html = await lerTextoTruncadoComLimite(res, 1024 * 1024);
      const destino =
        html.match(/\bl\s*=\s*'(https?:\/\/[^']+)'/)?.[1] ||
        html.match(/<a href="(https?:\/\/[^"]+)"[^>]*>\s*clique aqui/i)?.[1] ||
        null;
      return destino ? destino.replace(/&amp;/g, "&") : null;
    } catch {
      return null;
    } finally {
      await new Promise((r) => setTimeout(r, PAUSA_ENTRE_LINKS_MS));
    }
  });
  filaLinksPromobit = vez.catch(() => null);
  return vez;
}

export interface LinkDaLoja {
  urlLoja: string;
  urlAfiliado: string;
  loja: LojaDetectada;
}

/**
 * Do link que o agregador entrega (com a tag DELE) ate o link da loja com a tag do usuario.
 * null = nao ha link de loja que de comissao pro usuario (ex.: vitrine /social/ do ML).
 */
export async function linkDaLojaComTag(destino: string, marca: Marca): Promise<LinkDaLoja | null> {
  let final = await seguirAteALoja(destino);
  // Vitrine de afiliado de terceiros no ML: abre a vitrine e pega o produto em destaque (sem a tag dele)
  if (ehVitrineML(final)) {
    const produto = await produtoDaVitrineML(final);
    if (!produto) return null;
    final = produto;
  }
  const host = hostDe(final);
  if (!host || /(^|\.)promobit\.com\.br$/.test(host) || /(^|\.)pechinchou\.com\.br$/.test(host)) return null;

  // So loja oficial (Amazon, Mercado Livre, Shopee, AliExpress). Site qualquer nao entra.
  const loja = detectarLoja(final);
  if (!ehLojaOficial(loja)) return null;
  // Link curto da Shopee que nao abriu ate o produto: e o link do agregador (comissao dele). Descarta.
  if (linkCurtoShopee(final)) return null;
  const conv = await finalizarLinkAfiliado(converterLinkAfiliado(final, marca), final);
  return { urlLoja: final, urlAfiliado: conv.urlAfiliado, loja: conv.loja };
}

async function coletarPromobit(fonte: Fonte, marca: Marca): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: 0,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
    cupons: 0,
  };

  if (Date.now() < promobitBloqueadoAte) {
    res.erro = "Promobit em descanso após bloqueio recente.";
    return res;
  }

  try {
    const response = await fetchSeguro(fonte.url || "https://www.promobit.com.br/", {
      signal: AbortSignal.timeout(15_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });

    if (response.status === 429 || response.status === 403) {
      await response.body?.cancel().catch(() => {});
      promobitBloqueadoAte = Date.now() + DESCANSO_SE_BLOQUEAR_MS;
      res.erro = `Promobit retornou HTTP ${response.status} (bloqueio temporário).`;
      return res;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      res.erro = `Promobit retornou HTTP ${response.status}.`;
      return res;
    }

    const html = await lerTextoTruncadoComLimite(response, 4 * 1024 * 1024);
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match?.[1]) {
      res.erro = "Estrutura de dados do Promobit nao encontrada.";
      return res;
    }

    const json = JSON.parse(match[1]) as {
      props?: {
        pageProps?: {
          serverOffers?: { offers?: PromobitOffer[] };
          serverFeaturedOffers?: PromobitOffer[];
          serverCoupons?: PromobitCoupon[];
          coupons?: PromobitCoupon[];
          initialCoupons?: PromobitCoupon[];
        };
      };
    };

    const pp = json.props?.pageProps || {};
    const cuponsPromobit: PromobitCoupon[] = [
      ...(pp.serverCoupons || []),
      ...(pp.coupons || []),
      ...(pp.initialCoupons || []),
    ];
    const brutas: PromobitOffer[] = [
      ...(pp.serverOffers?.offers || []),
      ...(pp.serverFeaturedOffers || []),
    ];

    // Deduplica por offerId dentro da mesma coleta
    const vistas = new Set<number>();
    const lista = brutas
      .filter((o) => {
        if (!o.offerTitle || !o.offerId || vistas.has(o.offerId)) return false;
        vistas.add(o.offerId);
        return true;
      })
      .slice(0, 24);

    const resLista = await processarListaPromobit(fonte, marca, lista);
    Object.assign(res, resLista);

    // Importa tambem os cupons reais do Promobit direto no Radar de Cupons
    for (const c of cuponsPromobit) {
      const cod = (c.couponCode || "").trim().toUpperCase();
      if (!cod || cod.length < 3) continue;
      const lojaCup = mapearLojaPorDominio(c.storeDomain, c.storeName);
      const desc =
        c.couponDiscount || c.couponTitle || c.couponInstructions || `Cupom ${c.storeName || ""}`;
      registrarCupomAutomatico(cod, lojaCup, `${c.storeName ? `${c.storeName} · ` : ""}${desc}`);
      res.cupons = (res.cupons || 0) + 1;
    }

    return res;
  } catch (err) {
    res.erro = err instanceof Error ? err.message : "Erro ao coletar Promobit.";
    return res;
  }
}

export async function processarListaPromobit(
  fonte: Fonte,
  marca: Marca,
  lista: PromobitOffer[],
  deps: {
    resolverDestino?: (offerId: number) => Promise<string | null | typeof PROMOBIT_BLOQUEADO>;
    resolverLink?: (destino: string, marca: Marca) => Promise<LinkDaLoja | null>;
  } = {}
): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: lista.length,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
    cupons: 0,
  };

  // Na primeira execucao com fonte_itens_vistos vazia, semeia a listagem atual sem reimportar posts antigos
  if (!fonteJaTemItensVistos(fonte.id)) {
    const semeados = semearItensVistosDaFonte(
      fonte.id,
      lista.map((o) => (o.offerId ? String(o.offerId) : ""))
    );
    res.duplicadas = semeados;
    db.prepare("UPDATE fontes SET ultima_coleta = ? WHERE id = ?").run(new Date().toISOString(), fonte.id);
    return res;
  }

  const resolverDestino = deps.resolverDestino || destinoDaOfertaPromobit;
  const resolverLink = deps.resolverLink || linkDaLojaComTag;

  const insertStmt = db.prepare(`
    INSERT INTO ofertas (
      id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
      cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
      cliques, exemplo, origem_label, texto_original, criado_em, enviada_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', 0, 0, ?, ?, ?, NULL)
  `);

  for (const o of lista) {
    const itemId = o.offerId ? String(o.offerId) : "";
    if (itemId && itemJaVistoNaFonte(fonte.id, itemId)) {
      res.duplicadas++;
      continue;
    }

    const titulo = limparTituloOferta(o.offerTitle || "").slice(0, 140);
    const preco = Number(o.offerPrice) || 0;
    const oldRaw = Number(o.offerOldPrice) || 0;
    const precoAntigo = oldRaw > preco && preco > 0 ? oldRaw : null;
    const descontoPct =
      o.offerDiscontPercentage && o.offerDiscontPercentage > 0
        ? Math.round(o.offerDiscontPercentage)
        : precoAntigo && preco > 0
        ? Math.round(((precoAntigo - preco) / precoAntigo) * 100)
        : null;

    if (!passaNosFiltros(titulo, preco, marca)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.filtradas++;
      continue;
    }

    const urlOriginal = o.offerSlug
      ? `https://www.promobit.com.br/oferta/${o.offerSlug}/`
      : "https://www.promobit.com.br/";
    const hashDedup = `promobit:${o.offerId}`;

    if (jaExisteRecente(hashDedup, titulo, urlOriginal, preco)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.duplicadas++;
      continue;
    }
    const liberarPromobit = reservarDedup(hashDedup, titulo);
    try {
      // Link da loja de verdade (nunca a pagina do Promobit)
      if (
        !o.offerId ||
        promobitSemLinkDeLoja.has(o.offerId) ||
        /(^|\.)promobit\.com\.br$/i.test(o.storeDomain || "")
      ) {
        marcarItemVistoNaFonte(fonte.id, itemId);
        res.filtradas++;
        continue;
      }
      const destino = o.offerId ? await resolverDestino(o.offerId) : null;
      if (destino === PROMOBIT_BLOQUEADO) {
        res.erro = "Promobit limitou os acessos. As ofertas que faltaram entram na proxima coleta.";
        break;
      }
      const link = destino ? await resolverLink(destino, marca) : null;
      if (!link) {
        if (destino) {
          promobitSemLinkDeLoja.add(o.offerId);
          marcarItemVistoNaFonte(fonte.id, itemId);
        }
        res.filtradas++;
        continue;
      }
      const hashFinal = extrairHashDedup(link.urlLoja, titulo);
      // titulo ja foi checado e reservado em hashesEmVoo antes da expansao; aqui valida apenas hashFinal e urlLoja
      if (jaExisteRecente(hashFinal, undefined, link.urlLoja, preco)) {
        marcarItemVistoNaFonte(fonte.id, itemId);
        res.duplicadas++;
        continue;
      }

      const lojaFinal = mapearLojaPorDominio(o.storeDomain, o.storeName);
      const imagem = o.offerPhoto
        ? o.offerPhoto.startsWith("http")
          ? o.offerPhoto
          : `https://i.promobit.com.br${o.offerPhoto}`
        : "";
      const cupom = (o.offerCoupon || "").trim().toUpperCase();
      const criadoEm = parseDataNoFuso(o.offerPublished);
      const origemLabel = o.storeName ? `Promobit · ${o.storeName}` : "Promobit";

      insertStmt.run(
        gerarId("ofr"),
        marca.id,
        fonte.id,
        titulo,
        lojaFinal,
        preco,
        precoAntigo,
        descontoPct,
        cupom,
        link.urlLoja,
        link.urlAfiliado,
        imagem,
        hashFinal,
        origemLabel,
        `${titulo} — ${o.storeName || ""}`.slice(0, 300),
        criadoEm
      );
      marcarItemVistoNaFonte(fonte.id, itemId);

      if (cupom) {
        registrarCupomAutomatico(cupom, lojaFinal, titulo);
        res.cupons = (res.cupons || 0) + 1;
      }
      if (preco > 0) registrarPrecoHistorico(hashFinal, preco);
      res.novas++;
    } finally {
      liberarPromobit();
    }
  }

  db.prepare(
    "UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?"
  ).run(new Date().toISOString(), res.novas, fonte.id);

  return res;
}

async function coletarAwinPromotions(fonte: Fonte, marca: Marca): Promise<ResultadoColeta> {
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: 0,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
    cupons: 0,
  };
  if (!ehUrlAwinPromotions(fonte.url)) {
    res.erro = "URL da Awin invalida (exige https://api.awin.com/publisher/<id>/...).";
    return res;
  }
  const cfg = getConfigOperacao();
  const token = (cfg.awin_api_token || process.env.AWIN_API_TOKEN || "").trim();
  if (!token) {
    res.erro = "Informe seu Awin API Token na Biblioteca de Fontes para sincronizar a Awin.";
    return res;
  }
  try {
    const response = await fetchSeguro(fonte.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ filters: { status: "active" }, pagination: { page: 1, pageSize: 50 } }),
    });
    if (!response.ok) {
      res.erro = `Awin API retornou HTTP ${response.status}.`;
      return res;
    }
    const json = (await response.json()) as {
      data?: Array<{
        title?: string;
        description?: string;
        voucher?: { code?: string };
        advertiser?: { name?: string };
        urlTracking?: string;
      }>;
    };
    const itens = json.data || [];
    res.lidas = itens.length;
    for (const it of itens) {
      const code = (it.voucher?.code || "").trim().toUpperCase();
      if (code) {
        registrarCupomAutomatico(
          code,
          "awin",
          `${it.advertiser?.name ? `${it.advertiser.name} · ` : ""}${it.title || it.description || "Cupom Awin"}`
        );
        res.cupons = (res.cupons || 0) + 1;
      }
    }
    const db = getDb();
    db.prepare(
      "UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?"
    ).run(new Date().toISOString(), res.cupons || 0, fonte.id);
    return res;
  } catch (err) {
    res.erro = err instanceof Error ? err.message : "Erro ao consultar Awin API.";
    return res;
  }
}

interface PechinchouPromo {
  id: number;
  title?: string;
  price?: string | number | null;
  old_price?: string | number | null;
  image?: string | null;
  long_url?: string | null;
  short_url?: string | null;
  status?: string | null;
  created_at?: string | null;
  store?: { name?: string | null; slug?: string | null } | null;
  subcategory?: { name?: string | null } | null;
  coupons?: Array<{ coupon?: string | null } | string> | null;
}

/** Pechinchou: a lista de ofertas vem embutida na pagina (como no Promobit), com link direto da loja. */
async function coletarPechinchou(fonte: Fonte, marca: Marca): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: 0,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
    cupons: 0,
  };

  try {
    const response = await fetchSeguro(fonte.url || "https://www.pechinchou.com.br/", {
      signal: AbortSignal.timeout(15_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      res.erro = `Pechinchou retornou HTTP ${response.status}.`;
      return res;
    }

    const html = await lerTextoTruncadoComLimite(response, 4 * 1024 * 1024);
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match?.[1]) {
      res.erro = "Estrutura de dados do Pechinchou nao encontrada.";
      return res;
    }
    const json = JSON.parse(match[1]) as {
      props?: { pageProps?: { promos?: { results?: PechinchouPromo[] } } };
    };
    const lista = (json.props?.pageProps?.promos?.results || []).slice(0, 30);
    return await processarListaPechinchou(fonte, marca, lista);
  } catch (err) {
    res.erro = err instanceof Error ? err.message : "Erro ao coletar Pechinchou.";
    return res;
  }
}

export async function processarListaPechinchou(
  fonte: Fonte,
  marca: Marca,
  lista: PechinchouPromo[],
  deps: {
    resolverLink?: (destino: string, marca: Marca) => Promise<LinkDaLoja | null>;
  } = {}
): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: lista.length,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
    cupons: 0,
  };

  if (!fonteJaTemItensVistos(fonte.id)) {
    const semeados = semearItensVistosDaFonte(
      fonte.id,
      lista.map((p) => (p.id !== undefined && p.id !== null ? String(p.id) : ""))
    );
    res.duplicadas = semeados;
    db.prepare("UPDATE fontes SET ultima_coleta = ? WHERE id = ?").run(new Date().toISOString(), fonte.id);
    return res;
  }

  const resolverLink = deps.resolverLink || linkDaLojaComTag;

  const insertStmt = db.prepare(`
    INSERT INTO ofertas (
      id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
      cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
      cliques, exemplo, origem_label, texto_original, criado_em, enviada_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', 0, 0, ?, ?, ?, NULL)
  `);

  for (const p of lista) {
    const itemId = p.id !== undefined && p.id !== null ? String(p.id).trim() : "";
    if (itemId && itemJaVistoNaFonte(fonte.id, itemId)) {
      res.duplicadas++;
      continue;
    }

    const titulo = limparTituloOferta(p.title || "").slice(0, 140);
    const preco = Number(p.price) || 0;
    const antigo = Number(p.old_price) || 0;
    const link = (p.long_url || p.short_url || "").trim();
    // Encerrada, sem preco (brinde/sorteio) ou sem link: nao e oferta para postar
    if (!titulo || !link || preco <= 0 || (p.status && p.status !== "ACTIVE")) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.filtradas++;
      continue;
    }
    if (!passaNosFiltros(titulo, preco, marca)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.filtradas++;
      continue;
    }

    const hashDedup = `pechinchou:${p.id}`;
    if (jaExisteRecente(hashDedup, titulo, undefined, preco)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.duplicadas++;
      continue;
    }
    const liberar = reservarDedup(hashDedup, titulo);
    try {
      const lojaLink = await resolverLink(link, marca);
      // Sem link de loja que credite o usuario (ex.: vitrine /social/ do ML de terceiros)
      if (!lojaLink) {
        marcarItemVistoNaFonte(fonte.id, itemId);
        res.filtradas++;
        continue;
      }
      const urlLoja = lojaLink.urlLoja;
      // Mesmo produto que ja chegou por outra fonte (hash da loja ou URL dentro da janela; titulo ja reservado acima)
      const hashFinal = extrairHashDedup(urlLoja, titulo);
      if (jaExisteRecente(hashFinal, undefined, urlLoja, preco)) {
        marcarItemVistoNaFonte(fonte.id, itemId);
        res.duplicadas++;
        continue;
      }
      const conv = { urlAfiliado: lojaLink.urlAfiliado, loja: lojaLink.loja };
      const precoAntigo = antigo > preco ? antigo : null;
      const desconto = precoAntigo ? Math.round(((precoAntigo - preco) / precoAntigo) * 100) : null;
      const cupom =
        (p.coupons || [])
          .map((c) => (typeof c === "string" ? c : c?.coupon || ""))
          .find((c) => c && c.trim().length >= 3)
          ?.trim()
          .toUpperCase() || "";
      const loja = conv.loja !== "outra" ? conv.loja : mapearLojaPorDominio(null, p.store?.name);
      const criadoEm = parseDataNoFuso(p.created_at);

      insertStmt.run(
        gerarId("ofr"),
        marca.id,
        fonte.id,
        titulo,
        loja,
        preco,
        precoAntigo,
        desconto,
        cupom,
        urlLoja,
        conv.urlAfiliado,
        p.image || "",
        hashFinal,
        p.store?.name ? `Pechinchou · ${p.store.name}` : "Pechinchou",
        `${titulo} — ${p.subcategory?.name || ""}`.slice(0, 300),
        criadoEm
      );
      marcarItemVistoNaFonte(fonte.id, itemId);
      if (cupom) {
        registrarCupomAutomatico(cupom, loja, titulo);
        res.cupons = (res.cupons || 0) + 1;
      }
      registrarPrecoHistorico(hashFinal, preco);
      res.novas++;
    } finally {
      liberar();
    }
  }

  db.prepare(
    "UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?"
  ).run(new Date().toISOString(), res.novas, fonte.id);
  return res;
}

/** Ultima leitura de cada canal do Telegram: no maximo uma por minuto, mesmo com o coletor de 20s. */
const ultimaLeituraTelegram = new Map<string, number>();
const emLeitura = new Set<string>();
const falhasTelegram = new Map<string, number>();
const retomarEm = new Map<string, number>();
const INTERVALO_TELEGRAM_MS = 60_000;
/** Na primeira leitura de um canal, so entra o que saiu nessa janela (nao enche a fila de post velho). */
const JANELA_PRIMEIRA_LEITURA_MS = 30 * 60_000;

function bancoTelegramPublico() {
  return getDb();
}

async function coletarTelegramPublico(fonte: Fonte, marca: Marca, canal: string): Promise<ResultadoColeta> {
  const res: ResultadoColeta = { fonte_id: fonte.id, fonte_nome: fonte.nome, lidas: 0, novas: 0, duplicadas: 0, filtradas: 0 };
  const agora = Date.now();
  // Uma consulta em andamento por fonte, inclusive quando o piloto normal concorre com o timer.
  const canalBug = canalDeBug(canal);
  const intervalo = canalBug ? esperaLeitura(0) - 100 : INTERVALO_TELEGRAM_MS;
  if (emLeitura.has(fonte.id) || agora < (retomarEm.get(fonte.id) || 0) ||
      agora - (ultimaLeituraTelegram.get(fonte.id) || 0) < intervalo) return res;
  emLeitura.add(fonte.id);
  let retryAfter: string | null = null;
  ultimaLeituraTelegram.set(fonte.id, agora);

  try {
    const resposta = await fetchSeguro(urlPreviaTelegram(canal), {
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; pega-oferta)", Accept: "text/html" },
    });
    if (!resposta.ok) {
      await resposta.body?.cancel().catch(() => {});
      retryAfter = resposta.headers.get("retry-after");
      res.erro = `HTTP ${resposta.status} ao ler o canal do Telegram.`;
      return res;
    }
    const posts = lerPostsDaPrevia(await lerTextoTruncadoComLimite(resposta, 4 * 1024 * 1024));
    if (posts.length === 0) {
      res.erro = "Canal sem prévia pública. Use o link de um canal público (t.me/nome); grupo e canal privado não funcionam.";
      return res;
    }

    const db = bancoTelegramPublico();
    const cursor = db.prepare("SELECT ultimo_post FROM telegram_publico WHERE fonte_id = ?").get(fonte.id) as
      | { ultimo_post: number }
      | undefined;
    const novos = posts.filter((p) =>
      cursor ? p.id > cursor.ultimo_post : Boolean(p.data) && Date.parse(p.data) >= agora - JANELA_PRIMEIRA_LEITURA_MS
    );
    res.lidas = novos.length;

    const insertStmt = db.prepare(`
      INSERT INTO ofertas (
        id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
        cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
        cliques, exemplo, origem_label, texto_original, criado_em, enviada_em
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', 0, 0, ?, ?, ?, NULL)
    `);

    // Fork (BUG): quais posts novos sao BUG (inclusive o anterior a um "BUG" sozinho)
    const { bug: idsBug, anterioresJaLidos } = canalBug
      ? postsDeBug(posts, new Set(novos.map((p) => p.id)))
      : { bug: new Set<number>(), anterioresJaLidos: [] as number[] };
    const recebido = Date.now();
    const disparar = (id: string, post: PostTelegram, mensagemCustom?: string) => {
      const pronto = Date.now();
      void import("./grupos").then(({ dispararBug }) => dispararBug(id, { mensagemCustom }))
        .then(r => console.log("[bug]", JSON.stringify({ canal, post: post.id, id, enviadas: r.enviadas,
          origem_ate_leitura_ms: recebido - Date.parse(post.data || ""), preparo_ms: pronto - recebido,
          disparo_ms: Date.now() - pronto })))
        .catch(() => console.error("[bug] falha ao disparar", canal, post.id, id));
    };
    // Detectar antes da busca de foto ou do processamento de cupons comuns.
    if (canalBug) for (const post of novos) {
      if (bugImplicito(canal, post.texto, extrairPrecos(post.texto).preco)) idsBug.add(post.id);
    }

    const processar = async (post: PostTelegram, ehBug: boolean) => {
      // Fork: cupom geral ou aviso de cupom ("cupom 40% no ML as 17h") vai para os cupons automaticos
      if (!ehBug && (await receberPostDeCupom(post.texto, fonte.nome))) {
        res.cupons = (res.cupons || 0) + 1;
        return;
      }
      const priorizarQueda = async (url: string) => {
        const { preco } = extrairPrecos(post.texto);
        if (!(preco > 0)) return false;
        const { chaveDaUrl } = await import("./produto-chave");
        const chave = chaveDaUrl(url);
        if (chave) {
          const { lerObs, chaveCanonica } = await import("./monitor-precos");
          const dias = new Map<string, number>();
          for (const o of lerObs(chaveCanonica(chave))) {
            const idade = agora - Date.parse(o.criado_em);
            if (idade < 6 * 3600_000 || idade > 30 * 86400_000 || !(o.preco > 0) || o.tipo === "mercado") continue;
            const dia = o.criado_em.slice(0, 10);
            dias.set(dia, Math.min(dias.get(dia) ?? Infinity, o.preco));
          }
          ehBug = bugImplicito(canal, post.texto, preco, [...dias.values()]);
        }
        return ehBug;
      };
      const oferta = await parsearTextoOferta(post.texto, marca, true, ehBug || (canalBug ? priorizarQueda : false));
      // Fork (BUG): BUG de loja inteira ("Loja com BUG em Bikes") nao tem preco, mas sai
      const alertaDeLoja = ehBug && oferta.preco <= 0 && !oferta.cupom;
      // Recado, enquete, sorteio: sem preco e sem cupom nao e oferta
      if (oferta.preco <= 0 && !oferta.cupom && !alertaDeLoja) {
        res.filtradas++;
        return;
      }
      // So link oficial de loja (Amazon, Mercado Livre, Shopee, AliExpress). BUG nao passa pela faixa de preco.
      if (!ehLojaOficial(oferta.loja) || !oferta.url_afiliado || !passaNosFiltros(oferta.titulo, ehBug ? 0 : oferta.preco, marca)) {
        res.filtradas++;
        return;
      }
      if (jaExisteRecente(oferta.hash_dedup, oferta.titulo, oferta.url_original, oferta.preco)) {
        if (ehBug && oferta.preco > 0) {
          const anterior = db.prepare(`SELECT id FROM ofertas WHERE marca_id = ? AND fonte_id = ?
            AND hash_dedup = ? AND url_original = ? AND preco = ? AND COALESCE(cupom,'') = ?
            AND criado_em >= ? ORDER BY criado_em DESC LIMIT 1`).get(marca.id, fonte.id, oferta.hash_dedup,
            oferta.url_original, oferta.preco, oferta.cupom || "", new Date(Date.now() - 300000).toISOString()) as { id: string } | undefined;
          if (anterior) disparar(anterior.id, post);
        }
        res.duplicadas++;
        return;
      }
      const titulo = ehBug ? (alertaDeLoja ? linhaDoAlerta(post.texto) : tituloSemBug(oferta.titulo)) : oferta.titulo;
      const id = gerarId("ofr");
      const liberar = reservarDedup(oferta.hash_dedup, oferta.titulo);
      try {
        insertStmt.run(
          id,
          marca.id,
          fonte.id,
          titulo.slice(0, 140),
          oferta.loja,
          oferta.preco,
          oferta.preco_antigo,
          oferta.desconto_pct,
          oferta.cupom,
          oferta.url_original,
          oferta.url_afiliado,
          // So a foto da pagina do produto: a foto do post costuma ser a arte/logo do canal
          oferta.imagem_url,
          oferta.hash_dedup,
          fonte.nome,
          post.texto.slice(0, 2000),
          post.data ? new Date(post.data).toISOString() : new Date().toISOString()
        );
        if (oferta.cupom) registrarCupomAutomatico(oferta.cupom, oferta.loja, oferta.titulo);
        if (oferta.preco > 0 && !ehBug) registrarPrecoHistorico(oferta.hash_dedup, oferta.preco);
        res.novas++;
        if (ehBug) {
          disparar(id, post, alertaDeLoja ? mensagemAlertaDeLoja(post.texto, oferta.url_afiliado) : undefined);
        }
      } finally {
        liberar();
      }
    };

    // "BUG" sozinho de um post lido na volta anterior: dispara a oferta que ja foi gravada
    // (ou grava agora, se ela tinha ficado de fora pela faixa de preco)
    for (const idAnterior of anterioresJaLidos) {
      const post = posts.find((p) => p.id === idAnterior);
      if (!post) continue;
      const criado = post.data ? new Date(post.data).toISOString() : "";
      const existente = criado
        ? (db.prepare("SELECT id FROM ofertas WHERE fonte_id = ? AND criado_em = ? AND texto_original = ? LIMIT 1").get(fonte.id, criado, post.texto.slice(0, 2000)) as
            | { id: string }
            | undefined)
        : undefined;
      if (existente) disparar(existente.id, post);
      else await processar(post, true);
    }
    for (const post of [...novos].sort((a,b) => Number(idsBug.has(b.id)) - Number(idsBug.has(a.id)))) {
      // "BUG" sozinho nao e oferta: so marca o post anterior (postsDeBug)
      if (canalBug && ehSoMarcaDeBug(post.texto)) {
        res.filtradas++;
        continue;
      }
      await processar(post, idsBug.has(post.id));
    }
    db.prepare(
      "INSERT INTO telegram_publico (fonte_id, ultimo_post) VALUES (?, ?) ON CONFLICT(fonte_id) DO UPDATE SET ultimo_post = MAX(ultimo_post, excluded.ultimo_post)"
    ).run(fonte.id, posts[posts.length - 1].id);
    db.prepare(
      "UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?"
    ).run(new Date().toISOString(), res.novas, fonte.id);
    return res;
  } catch (err) {
    res.erro = err instanceof Error ? err.message : "Erro ao ler o canal do Telegram.";
    return res;
  } finally {
    emLeitura.delete(fonte.id);
    if (canalBug && res.erro) {
      const falhas = (falhasTelegram.get(fonte.id) || 0) + 1;
      falhasTelegram.set(fonte.id, falhas);
      retomarEm.set(fonte.id, Date.now() + esperaLeitura(falhas, retryAfter));
    } else {
      falhasTelegram.delete(fonte.id);
      retomarEm.delete(fonte.id);
    }
  }
}

function hostDaUrl(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Garante que o AWIN_API_TOKEN so seja enviado para https://api.awin.com/publisher/<id>/... */
export function ehUrlAwinPromotions(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return u.protocol === "https:" && u.hostname.toLowerCase() === "api.awin.com" && /^\/publisher\/\d+\//i.test(u.pathname);
  } catch {
    return false;
  }
}

export async function coletarFonteRss(fonte: Fonte): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: 0,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
  };

  if (!fonte.url) {
    res.erro = "Fonte sem URL configurada.";
    return res;
  }

  const marca = db
    .prepare("SELECT * FROM marcas WHERE id = ?")
    .get(fonte.marca_id) as Marca | undefined;
  if (!marca) {
    res.erro = "Marca vinculada nao encontrada.";
    return res;
  }

  // Site de terceiro (agregador): so coleta se o usuario ligou e assumiu a responsabilidade (TERMOS.md)
  if (ehFonteDeTerceiro(fonte.url) && !fontesTerceirosLiberadas()) {
    res.erro = "Fonte de site de terceiro desligada. Para usar, ligue em Fontes (voce assume a responsabilidade).";
    return res;
  }

  // Roteamento automatico por hostname exato para Promobit, Pechinchou e Awin Promotions API
  const host = hostDaUrl(fonte.url);
  if (/(^|\.)promobit\.com\.br$/i.test(host)) {
    return coletarPromobit(fonte, marca);
  }
  if (/(^|\.)pechinchou\.com\.br$/i.test(host)) {
    return coletarPechinchou(fonte, marca);
  }
  if (ehUrlAwinPromotions(fonte.url)) {
    return coletarAwinPromotions(fonte, marca);
  }
  // Canal publico do Telegram (t.me/canal): le a previa publica, sem login nem numero
  const canalTelegram = /^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i.test(fonte.url) ? canalTelegramDaUrl(fonte.url) : null;
  if (canalTelegram) {
    return coletarTelegramPublico(fonte, marca, canalTelegram);
  }

  if (fonte.tipo !== "rss") {
    res.erro = "Tipo de fonte nao suporta coleta HTTP.";
    return res;
  }

  try {
    const response = await fetchSeguro(fonte.url, {
      signal: AbortSignal.timeout(15_000),
      headers: {
        "User-Agent": "pega-oferta/1.0 (+https://github.com/pega-oferta)",
        Accept: "application/rss+xml, application/xml, text/xml, */*",
      },
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      res.erro = `HTTP ${response.status} ao ler o feed.`;
      return res;
    }

    const xml = await lerTextoTruncadoComLimite(response, 4 * 1024 * 1024);
    const itens = xml.match(/<(?:item|entry)[\s\S]*?<\/(?:item|entry)>/gi) || [];
    const limiteItens = itens.slice(0, 15);
    return await processarItensRss(fonte, marca, limiteItens);
  } catch (err) {
    res.erro = err instanceof Error ? err.message : "Erro ao coletar feed.";
    return res;
  }
}

function linkDoBlocoRss(bloco: string): string {
  let link = extrairTagXml(bloco, "link");
  if (!link) {
    const hrefMatch = bloco.match(/<link[^>]+href=["']([^"']+)["']/i);
    if (hrefMatch) link = hrefMatch[1];
  }
  return link.trim();
}

function itemIdDoBlocoRss(bloco: string, link: string): string {
  return (extrairTagXml(bloco, "guid") || extrairTagXml(bloco, "id") || link || "").trim();
}

export async function processarItensRss(
  fonte: Fonte,
  marca: Marca,
  limiteItens: string[],
  deps: {
    desencurtar?: (url: string) => Promise<string>;
    extrairMeta?: typeof extrairMetadadosUrl;
  } = {}
): Promise<ResultadoColeta> {
  const db = getDb();
  const res: ResultadoColeta = {
    fonte_id: fonte.id,
    fonte_nome: fonte.nome,
    lidas: limiteItens.length,
    novas: 0,
    duplicadas: 0,
    filtradas: 0,
  };

  if (!fonteJaTemItensVistos(fonte.id)) {
    const ids = limiteItens.map((b) => itemIdDoBlocoRss(b, linkDoBlocoRss(b))).filter(Boolean);
    const semeados = semearItensVistosDaFonte(fonte.id, ids);
    res.duplicadas = semeados;
    db.prepare("UPDATE fontes SET ultima_coleta = ? WHERE id = ?").run(new Date().toISOString(), fonte.id);
    return res;
  }

  const desencurtar = deps.desencurtar || desencurtarUrl;
  const extrairMeta = deps.extrairMeta || extrairMetadadosUrl;

  const insertStmt = db.prepare(`
    INSERT INTO ofertas (
      id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
      cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
      cliques, exemplo, origem_label, texto_original, criado_em, enviada_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', 0, 0, ?, ?, ?, NULL)
  `);

  for (const bloco of limiteItens) {
    const link = linkDoBlocoRss(bloco);
    const itemId = itemIdDoBlocoRss(bloco, link);
    if (itemId && itemJaVistoNaFonte(fonte.id, itemId)) {
      res.duplicadas++;
      continue;
    }

    const titulo = limparTituloOferta(extrairTagXml(bloco, "title"));
    const descricao =
      extrairTagXml(bloco, "description") || extrairTagXml(bloco, "summary");
    if (!titulo || !link) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      continue;
    }

    const textoCombinado = `${titulo}\n${descricao}`;
    const { preco, precoAntigo, descontoPct } = extrairPrecos(textoCombinado);
    const cupom = extrairCupom(textoCombinado);
    let imagem = extrairImagemXml(bloco);

    // Noticia nao e oferta: sem preco e sem cupom nao entra na fila
    if (preco <= 0 && !cupom) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.filtradas++;
      continue;
    }

    if (!passaNosFiltros(titulo, preco, marca)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.filtradas++;
      continue;
    }

    const urlExpandida = await desencurtar(link);
    if (!imagem) {
      const meta = await extrairMeta(urlExpandida);
      imagem = meta.imagemUrl;
    }
    const hashDedup = extrairHashDedup(urlExpandida, titulo);

    if (jaExisteRecente(hashDedup, titulo, urlExpandida, preco)) {
      marcarItemVistoNaFonte(fonte.id, itemId);
      res.duplicadas++;
      continue;
    }
    const liberarRss = reservarDedup(hashDedup, titulo);
    try {
      const conv = await finalizarLinkAfiliado(converterLinkAfiliado(urlExpandida, marca), urlExpandida);
      // So link oficial de loja (Amazon, Mercado Livre, Shopee, AliExpress)
      if (!ehLojaOficial(conv.loja)) {
        marcarItemVistoNaFonte(fonte.id, itemId);
        res.filtradas++;
        continue;
      }
      const lojaFinal = conv.loja;

      const pubDate = extrairTagXml(bloco, "pubDate") || extrairTagXml(bloco, "updated");
      const criadoEm =
        pubDate && !Number.isNaN(Date.parse(pubDate))
          ? new Date(pubDate).toISOString()
          : new Date().toISOString();

      insertStmt.run(
        gerarId("ofr"),
        marca.id,
        fonte.id,
        titulo.slice(0, 140),
        lojaFinal,
        preco,
        precoAntigo,
        descontoPct,
        cupom,
        urlExpandida,
        conv.urlAfiliado,
        imagem,
        hashDedup,
        fonte.nome,
        textoCombinado.slice(0, 500),
        criadoEm
      );
      marcarItemVistoNaFonte(fonte.id, itemId);
      if (cupom) registrarCupomAutomatico(cupom, lojaFinal, titulo);
      if (preco > 0) registrarPrecoHistorico(hashDedup, preco);
      res.novas++;
    } finally {
      liberarRss();
    }
  }

  db.prepare(
    "UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?"
  ).run(new Date().toISOString(), res.novas, fonte.id);

  return res;
}

export interface ResultadoColetaLote {
  pulado?: boolean;
  motivo?: string;
  resultados: ResultadoColeta[];
  novas: number;
  duplicadas: number;
}

const gColeta = globalThis as typeof globalThis & {
  __pegaColetaLoteEmVoo?: Promise<ResultadoColetaLote> | null;
};

export function coletaEmAndamento(): boolean {
  return Boolean(gColeta.__pegaColetaLoteEmVoo);
}

/**
 * Coordenador single-flight compartilhado entre scripts/tudo.mjs, tickPilotoAutomatico
 * e disparo manual (POST /api/fontes/coletar e POST /api/automacao).
 * - Chamadas automaticas concorrentes pulam imediatamente sem empilhar scrapes.
 * - Chamadas manuais concorrentes aguardam a execucao ja em voo em vez de duplicar trabalho.
 */
export async function coletarFontesSingleFlight(
  fontes: Fonte[],
  opcoes: {
    automatico?: boolean;
    executor?: (lista: Fonte[]) => Promise<ResultadoColetaLote>;
  } = {}
): Promise<ResultadoColetaLote> {
  if (gColeta.__pegaColetaLoteEmVoo) {
    if (opcoes.automatico) {
      return {
        pulado: true,
        motivo: "Coleta anterior ainda em andamento.",
        resultados: [],
        novas: 0,
        duplicadas: 0,
      };
    }
    return gColeta.__pegaColetaLoteEmVoo;
  }

  const executar =
    opcoes.executor ||
    (async (lista: Fonte[]): Promise<ResultadoColetaLote> => {
      if (lista.length === 0) return { resultados: [], novas: 0, duplicadas: 0 };
      const settled = await Promise.allSettled(lista.map((f) => coletarFonteRss(f)));
      const resultados: ResultadoColeta[] = settled.map((item, i) => {
        if (item.status === "fulfilled") return item.value;
        return {
          fonte_id: lista[i].id,
          fonte_nome: lista[i].nome,
          lidas: 0,
          novas: 0,
          duplicadas: 0,
          filtradas: 0,
          erro: item.reason instanceof Error ? item.reason.message : "Erro inesperado na coleta.",
        };
      });
      const novas = resultados.reduce((acc, r) => acc + (r.novas || 0), 0);
      const duplicadas = resultados.reduce((acc, r) => acc + (r.duplicadas || 0), 0);
      return { resultados, novas, duplicadas };
    });

  const promessa = (async () => {
    try {
      return await executar(fontes);
    } finally {
      gColeta.__pegaColetaLoteEmVoo = null;
    }
  })();

  gColeta.__pegaColetaLoteEmVoo = promessa;
  return promessa;
}

/**
 * Timer dedicado por fonte apenas para canais publicos do Telegram de BUG (EconoMister, LaPromotion),
 * desacoplado do ciclo lento do piloto automatico para nao perder janelas rapidas de BUG de preco.
 */
export async function tickCanaisBugTelegram(opcoes: {
  coletor?: (fonte: Fonte) => Promise<ResultadoColeta>;
} = {}): Promise<ResultadoColeta[]> {
  const db = getDb();
  const fontes = db
    .prepare("SELECT * FROM fontes WHERE ativa = 1 AND tipo = 'rss'")
    .all() as unknown as Fonte[];
  const canaisBug = fontes.filter((f) => {
    const canal = canalTelegramDaUrl(f.url);
    return Boolean(canal && canalDeBug(canal));
  });
  if (canaisBug.length === 0) return [];
  const executar = opcoes.coletor || coletarFonteRss;
  const settled = await Promise.allSettled(canaisBug.map((f) => executar(f)));
  return settled.map((item, i) => {
    if (item.status === "fulfilled") return item.value;
    return {
      fonte_id: canaisBug[i].id,
      fonte_nome: canaisBug[i].nome,
      lidas: 0,
      novas: 0,
      duplicadas: 0,
      filtradas: 0,
      erro: item.reason instanceof Error ? item.reason.message : "Erro ao ler canal BUG.",
    };
  });
}
