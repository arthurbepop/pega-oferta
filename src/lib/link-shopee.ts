/** Fork: modulo puro (sem imports) para os testes rodarem direto no node. */
/**
 * Fork: link da Shopee curto. O link do produto vinha com o nome inteiro na URL e parametros de
 * anuncio (gads_t_sig com ~600 caracteres), e o post virava um paredao de link. Fica so o produto
 * (shopee.com.br/product/<loja>/<item>) e a sua identificacao de afiliado (utm_source=an_<id>,
 * utm_medium=affiliates, utm_content/utm_campaign do sub-ID quando houver).
 * Link que nao e de produto da Shopee volta como veio.
 */
export function encurtarLinkShopee(url: string): string {
  try {
    const u = new URL(url);
    if (!/(^|\.)shopee\.com\.br$/i.test(u.hostname)) return url;
    const m = u.pathname.match(/-i\.(\d+)\.(\d+)/) || u.pathname.match(/\/product\/(\d+)\/(\d+)/);
    if (!m) return url;
    const curto = new URL(`https://shopee.com.br/product/${m[1]}/${m[2]}`);
    for (const p of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
      const v = u.searchParams.get(p);
      if (v) curto.searchParams.set(p, v);
    }
    return curto.toString();
  } catch {
    return url;
  }
}
