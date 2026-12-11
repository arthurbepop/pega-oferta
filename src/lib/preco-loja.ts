/**
 * Fork: preco "de" (riscado) lido na propria loja, para quando a fonte so manda o preco final
 * ("Preço: R$ 287"). Sem isso o desconto ficava desconhecido: a oferta boa caia por "desconto 0%"
 * e a cara (RTX 5060 a R$ 3.055) passaria.
 *
 * Modulo puro, sem import (testado em tests/preco-loja.test.mjs).
 */

/** "1.234,56" / "1234.56" / "562" -> numero. */
function numeroBR(v: string): number {
  const t = v.trim();
  if (/,\d{1,2}$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ""));
  return Number(t);
}

/** O preco anterior so vale se for maior que o atual e o desconto for plausivel (1% a 90%). */
export function precoAnteriorPlausivel(anterior: number | null | undefined, atual: number): number | null {
  if (!anterior || !(atual > 0) || !Number.isFinite(anterior)) return null;
  if (anterior <= atual * 1.01) return null;
  if (atual < anterior * 0.1) return null;
  return Math.round(anterior * 100) / 100;
}

/** ASIN do link da Amazon (/dp/B0..., /gp/product/B0...). */
export function asinDaUrl(url: string): string | null {
  const m = (url || "").match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
  return m ? m[1].toUpperCase() : null;
}

/** A Amazon mostrou captcha/verificacao no lugar da pagina? */
export function paginaBloqueada(html: string): boolean {
  // Pagina de produto de verdade tem o titulo; a de verificacao nao (a palavra "captcha" aparece
  // em script de pagina normal, entao nao basta)
  if (/id=["']productTitle["']/i.test(html)) return false;
  return /\/errors\/validateCaptcha|Digite os caracteres|Type the characters you see|api-services-support@amazon/i.test(html.slice(0, 200_000));
}

/**
 * Preco riscado na pagina de produto da Amazon:
 * - bloco riscado: data-a-strike="true" ... <span class="a-offscreen">R$ 562,00</span>
 * - rotulos "De:", "Preço recomendado:", "Preço anterior:", "Preço de tabela:"
 * - JSON "basisPrice" / "listPrice"
 * So considera a regiao do preco principal (evita pegar o riscado de produto "compre junto").
 */
export function precoAnteriorAmazon(html: string, atual: number): number | null {
  if (!html) return null;
  // Regiao do preco principal: do primeiro bloco de preco ate ~15k caracteres depois
  const inicio = html.search(/id=["'](?:corePriceDisplay_desktop_feature_div|corePrice_feature_div|apex_desktop|price)["']/i);
  const regiao = inicio >= 0 ? html.slice(inicio, inicio + 15_000) : html.slice(0, 400_000);
  const candidatos: RegExp[] = [
    /data-a-strike=["']true["'][^>]*>\s*<span[^>]*class=["'][^"']*a-offscreen[^"']*["'][^>]*>\s*R\$\s*([\d.]+,\d{2})/i,
    /(?:De|Preço recomendado|Preço anterior|Preço de tabela|Preço original)\s*:\s*(?:<[^>]+>\s*)*R\$\s*(?:&nbsp;|\s)*([\d.]+,\d{2})/i,
    /"basisPrice"\s*:\s*\{[^}]{0,200}?"amount"\s*:\s*([\d.]+)/i,
    /"listPrice"\s*:\s*\{[^}]{0,200}?"amount"\s*:\s*([\d.]+)/i,
  ];
  for (const re of candidatos) {
    const m = regiao.match(re);
    if (!m) continue;
    const ok = precoAnteriorPlausivel(numeroBR(m[1]), atual);
    if (ok) return ok;
  }
  return null;
}

/**
 * Preco anterior na resposta da API do Mercado Livre (/items/{id} ou o buy_box_winner de
 * /products/{id}): campo original_price quando ha desconto direto, ou o price cheio do anuncio
 * quando a oferta da fonte ja veio com cupom (price pelo menos 5% acima do valor final).
 */
export function precoAnteriorML(dados: Record<string, unknown> | null | undefined, atual: number): number | null {
  if (!dados) return null;
  const caixa = (dados.buy_box_winner as Record<string, unknown> | undefined) || dados;
  const original = Number(caixa.original_price ?? caixa.regular_amount ?? 0);
  const direto = precoAnteriorPlausivel(original, atual);
  if (direto) return direto;
  const cheio = Number(caixa.price ?? 0);
  if (cheio > atual * 1.05) return precoAnteriorPlausivel(cheio, atual);
  return null;
}

/**
 * Preco anterior na Open API da Shopee (productOfferV2):
 * - se priceDiscountRate vier (1..89), calcula o valor cheio a partir da taxa real da loja;
 * - senao, se priceMin (menor preco cheio do anuncio) estiver 5%+ acima do valor com cupom, usa priceMin.
 * Nunca usa priceMax sozinho porque pode ser outra variacao mais cara do anuncio.
 */
export function precoAnteriorShopee(
  dados: { priceMin?: number | string | null; priceMax?: number | string | null; priceDiscountRate?: number | string | null } | null | undefined,
  atual: number
): number | null {
  if (!dados || !(atual > 0)) return null;
  const taxa = Number(dados.priceDiscountRate ?? 0);
  const minLoja = Number(dados.priceMin ?? 0);
  if (Number.isFinite(taxa) && taxa >= 1 && taxa <= 89) {
    const base = minLoja > atual ? minLoja : atual;
    return precoAnteriorPlausivel(base / (1 - taxa / 100), atual);
  }
  if (Number.isFinite(minLoja) && minLoja > atual * 1.05) {
    return precoAnteriorPlausivel(minLoja, atual);
  }
  return null;
}

/**
 * Fallback pelo proprio historico de 90 dias do bot: quando ha amostras suficientes e a mediana
 * historica esta pelo menos 5% acima do preco atual, usa a mediana real como preco anterior.
 */
export function precoAnteriorDoHistorico(
  analise: { suficiente: boolean; mediana: number | null } | null | undefined,
  atual: number
): number | null {
  if (!analise?.suficiente || !analise.mediana || !(atual > 0)) return null;
  if (analise.mediana <= atual * 1.05) return null;
  return precoAnteriorPlausivel(analise.mediana, atual);
}
