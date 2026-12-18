// Teste de caracterizacao (Fase 0): registra o comportamento atual de src/lib/afiliado.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AWIN_MID_KABUM,
  LOJAS_AWIN,
  chegouNaLoja,
  converterLinkAfiliado,
  detectarLoja,
  ehLojaOficial,
  ehPaginaDeProduto,
  extrairHashDedup,
  linkComTagDoUsuario,
  linkDeLojaOficial,
} from "../src/lib/afiliado.ts";

const TAGS = {
  amazon_tag: "minhatag-20",
  mercadolivre_tag: "meuword:12345678",
  shopee_id: "183123456",
  aliexpress_id: "ali_meu_id",
  awin_id: "999888",
};

test("afiliado: detecta lojas oficiais e bloqueia paginas nao-produto", () => {
  assert.equal(detectarLoja("https://www.amazon.com.br/dp/B0BSHF7WHW"), "amazon");
  assert.equal(detectarLoja("https://produto.mercadolivre.com.br/MLB-1234567890-mouse"), "mercadolivre");
  assert.equal(detectarLoja("https://shopee.com.br/Fone-i.12345.67890"), "shopee");
  assert.equal(detectarLoja("https://pt.aliexpress.com/item/1005001234567.html"), "aliexpress");
  assert.equal(detectarLoja("https://www.kabum.com.br/produto/123456/placa-de-video"), "kabum");
  assert.equal(detectarLoja("https://br-store.acer.com/notebook-nitro/p"), "acer");
  assert.equal(detectarLoja("https://www.promobit.com.br/oferta/123"), "outra");

  assert.equal(ehLojaOficial("amazon"), true);
  assert.equal(ehLojaOficial("outra"), false);
  assert.equal(linkDeLojaOficial("https://www.amazon.com.br/dp/B0BSHF7WHW"), true);
  assert.equal(linkDeLojaOficial("https://www.promobit.com.br/oferta/123"), false);

  assert.equal(ehPaginaDeProduto("https://www.amazon.com.br/dp/B0BSHF7WHW"), true);
  assert.equal(ehPaginaDeProduto("https://www.mercadolivre.com.br/social/fulano"), false);
  assert.equal(chegouNaLoja("https://shopee.com.br/unsupported.html"), false);
  assert.equal(chegouNaLoja("https://shopee.com.br/verify/captcha"), false);
  assert.equal(chegouNaLoja("https://shopee.com.br/Fone-i.12345.67890"), true);
});

test("afiliado: converte links das 5 redes mantendo a tag do usuario", () => {
  // Amazon
  const amz = converterLinkAfiliado("https://www.amazon.com.br/Mouse-Logitech/dp/B0BSHF7WHW?tag=outro-20&utm_source=x", TAGS);
  assert.equal(amz.loja, "amazon");
  assert.equal(amz.convertido, true);
  assert.equal(new URL(amz.urlAfiliado).searchParams.get("tag"), "minhatag-20");
  assert.equal(new URL(amz.urlAfiliado).searchParams.get("utm_source"), null);
  assert.equal(linkComTagDoUsuario(amz.urlAfiliado, TAGS), true);
  assert.equal(linkComTagDoUsuario("https://www.amazon.com.br/dp/B0BSHF7WHW?tag=outro-20", TAGS), false);

  // Mercado Livre
  const ml = converterLinkAfiliado("https://produto.mercadolivre.com.br/MLB-1234567890-mouse?matt_word=outro&matt_tool=999", TAGS);
  assert.equal(ml.loja, "mercadolivre");
  assert.equal(ml.convertido, true);
  const mlUrl = new URL(ml.urlAfiliado);
  assert.equal(mlUrl.searchParams.get("matt_word"), "meuword");
  assert.equal(mlUrl.searchParams.get("matt_tool"), "12345678");
  assert.equal(linkComTagDoUsuario(ml.urlAfiliado, TAGS), true);

  // Shopee
  const shp = converterLinkAfiliado("https://shopee.com.br/Fone-i.12345.67890?mmp_pid=outro&gads_t_sig=abc", TAGS);
  assert.equal(shp.loja, "shopee");
  assert.equal(shp.convertido, true);
  const shpUrl = new URL(shp.urlAfiliado);
  assert.equal(shpUrl.searchParams.get("utm_source"), "an_183123456");
  assert.equal(shpUrl.searchParams.get("utm_medium"), "affiliates");
  assert.equal(shpUrl.searchParams.get("mmp_pid"), null);
  assert.equal(shpUrl.searchParams.get("gads_t_sig"), null);
  assert.equal(linkComTagDoUsuario(shp.urlAfiliado, TAGS), true);

  // AliExpress: com Publisher ID da Awin vai pela Awin (Aliexpress BR & LATAM, 18879)
  const ali = converterLinkAfiliado("https://pt.aliexpress.com/item/1005001234567.html?aff_fcid=outro", TAGS);
  assert.equal(ali.loja, "aliexpress");
  assert.equal(ali.convertido, true);
  const aliUrl = new URL(ali.urlAfiliado);
  assert.equal(aliUrl.hostname, "www.awin1.com");
  assert.equal(aliUrl.searchParams.get("awinmid"), "18879");
  assert.equal(aliUrl.searchParams.get("awinaffid"), "999888");
  assert.equal(aliUrl.searchParams.get("ued"), "https://pt.aliexpress.com/item/1005001234567.html");
  assert.equal(linkComTagDoUsuario(ali.urlAfiliado, TAGS), true);
  assert.equal(detectarLoja(ali.urlAfiliado), "aliexpress");
  assert.equal(linkDeLojaOficial(ali.urlAfiliado), true);
  assert.equal(extrairHashDedup(ali.urlAfiliado), "aliexpress:1005001234567");

  // Deep link do Portals de outra pessoa vira Awin com o seu ID
  const aliPortalsAlheio = converterLinkAfiliado(
    "https://s.click.aliexpress.com/deep_link.htm?aff_short_key=outro&dl_target_url=" +
      encodeURIComponent("https://pt.aliexpress.com/item/1005009999999.html?spm=x"),
    TAGS
  );
  assert.equal(new URL(aliPortalsAlheio.urlAfiliado).searchParams.get("ued"), "https://pt.aliexpress.com/item/1005009999999.html");
  assert.equal(new URL(aliPortalsAlheio.urlAfiliado).searchParams.get("awinaffid"), "999888");

  // Sem Awin, o AliExpress continua pelo Portals
  const aliPortals = converterLinkAfiliado("https://pt.aliexpress.com/item/1005001234567.html", { ...TAGS, awin_id: "" });
  assert.equal(aliPortals.convertido, true);
  assert.equal(new URL(aliPortals.urlAfiliado).searchParams.get("aff_short_key"), "ali_meu_id");
  assert.equal(linkComTagDoUsuario(aliPortals.urlAfiliado, { ...TAGS, awin_id: "" }), true);

  // KaBuM! e Acer via Awin
  const kbm = converterLinkAfiliado("https://www.kabum.com.br/produto/123456/placa-de-video", TAGS);
  assert.equal(kbm.loja, "kabum");
  assert.equal(kbm.convertido, true);
  const kbmUrl = new URL(kbm.urlAfiliado);
  assert.equal(kbmUrl.hostname, "www.awin1.com");
  assert.equal(kbmUrl.searchParams.get("awinmid"), AWIN_MID_KABUM);
  assert.equal(kbmUrl.searchParams.get("awinaffid"), "999888");
  assert.equal(linkComTagDoUsuario(kbm.urlAfiliado, TAGS), true);

  const acer = converterLinkAfiliado("https://br-store.acer.com/notebook-nitro/p", TAGS);
  assert.equal(acer.loja, "acer");
  assert.equal(acer.convertido, true);
  assert.equal(new URL(acer.urlAfiliado).searchParams.get("awinmid"), LOJAS_AWIN.acer.mid);
  assert.equal(linkComTagDoUsuario(acer.urlAfiliado, TAGS), true);
});

test("afiliado: gera hash de deduplicacao estavel por produto", () => {
  assert.equal(extrairHashDedup("https://www.amazon.com.br/Mouse-A/dp/B0BSHF7WHW?tag=x"), "amazon:B0BSHF7WHW");
  assert.equal(extrairHashDedup("https://www.amazon.com.br/Outro-Nome/dp/B0BSHF7WHW"), "amazon:B0BSHF7WHW");
  assert.equal(extrairHashDedup("https://produto.mercadolivre.com.br/MLB-1234567890-mouse"), "mercadolivre:MLB1234567890");
  assert.equal(extrairHashDedup("https://shopee.com.br/Fone-i.12345.67890?sp_atk=1"), "shopee:67890");
  assert.equal(extrairHashDedup("https://pt.aliexpress.com/item/1005001234567.html"), "aliexpress:1005001234567");
});
