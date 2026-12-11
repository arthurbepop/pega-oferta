// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  asinDaUrl,
  paginaBloqueada,
  precoAnteriorAmazon,
  precoAnteriorDoHistorico,
  precoAnteriorML,
  precoAnteriorPlausivel,
  precoAnteriorShopee,
} from "../src/lib/preco-loja.ts";

test("ASIN do link da Amazon (com tag de terceiro e sem)", () => {
  assert.equal(asinDaUrl("https://www.amazon.com.br/dp/B07NKYM62D?tag=lapromotion0f-20&ascsubtag=x"), "B07NKYM62D");
  assert.equal(asinDaUrl("https://www.amazon.com.br/Controle-DualSense/dp/b0cqkls4zd/ref=sr_1_1"), "B0CQKLS4ZD");
  assert.equal(asinDaUrl("https://www.amazon.com.br/gp/product/B0FCYJ336S"), "B0FCYJ336S");
  assert.equal(asinDaUrl("https://meli.la/1HHB4to"), null);
});

test("preco riscado da Amazon: bloco data-a-strike", () => {
  const html = `<div id="corePriceDisplay_desktop_feature_div"><span class="a-price aok-align-center"><span class="a-offscreen">R$ 287,00</span></span>
    <span class="a-size-small a-color-secondary">De:</span> <span class="a-price a-text-price" data-a-size="s" data-a-strike="true" data-a-color="secondary"><span class="a-offscreen">R$ 562,00</span><span aria-hidden="true">R$ 562,00</span></span></div>`;
  assert.equal(precoAnteriorAmazon(html, 287), 562);
});

test("preco riscado da Amazon: rotulo 'Preço recomendado' e JSON basisPrice", () => {
  assert.equal(precoAnteriorAmazon(`<div id="apex_desktop">Preço recomendado: <span>R$&nbsp;1.299,90</span></div>`, 899), 1299.9);
  assert.equal(precoAnteriorAmazon(`<div id="price">x</div><script>{"basisPrice":{"currency":"BRL","amount":449.0}}</script>`, 159), 449);
});

test("sem preco riscado, ou riscado absurdo, nao inventa desconto", () => {
  assert.equal(precoAnteriorAmazon(`<div id="corePrice_feature_div"><span class="a-offscreen">R$ 287,00</span></div>`, 287), null);
  // riscado menor que o atual
  assert.equal(precoAnteriorAmazon(`<div id="price"><span data-a-strike="true"><span class="a-offscreen">R$ 200,00</span></span></div>`, 287), null);
  // mais de 90% de desconto e outra coisa
  assert.equal(precoAnteriorPlausivel(5000, 100), null);
});

test("pagina de captcha da Amazon e reconhecida", () => {
  assert.equal(paginaBloqueada("<html><form action='/errors/validateCaptcha'>Digite os caracteres</form></html>"), true);
  assert.equal(paginaBloqueada("<html><div id='corePrice_feature_div'></div></html>"), false);
  // script de pagina normal com a palavra captcha nao conta
  assert.equal(paginaBloqueada("<span id=\"productTitle\">Mouse</span><script>var captchaCfg={}</script>"), false);
});

test("Mercado Livre pela API: original_price do anuncio e do buy_box_winner", () => {
  assert.equal(precoAnteriorML({ id: "MLB1", price: 287, original_price: 562 }, 287), 562);
  assert.equal(precoAnteriorML({ id: "MLB2", buy_box_winner: { price: 2909, original_price: 3999 } }, 2909), 3999);
  assert.equal(precoAnteriorML({ id: "MLB3", price: 287, original_price: null }, 287), null);
  // oferta com cupom: anuncio sem original_price, mas price cheio na loja e maior que o valor com cupom
  assert.equal(precoAnteriorML({ id: "MLB4", price: 1499, original_price: null }, 1219), 1499);
  // diferenca menor que 5% (ex: arredondamento de Pix) nao vira preco riscado
  assert.equal(precoAnteriorML({ id: "MLB5", price: 103, original_price: null }, 100), null);
});

test("Shopee pela Open API: priceDiscountRate e priceMin com cupom", () => {
  // 50% de desconto informado pela Shopee sobre R$ 200 -> R$ 400
  assert.equal(precoAnteriorShopee({ priceMin: 200, priceMax: 250, priceDiscountRate: 50 }, 200), 400);
  // oferta com cupom: sem discountRate, mas priceMin da loja (350) > atual com cupom (280)
  assert.equal(precoAnteriorShopee({ priceMin: 350, priceMax: 420, priceDiscountRate: 0 }, 280), 350);
  // sem discountRate e priceMin igual ao atual: nao usa priceMax (pode ser variacao mais cara)
  assert.equal(precoAnteriorShopee({ priceMin: 200, priceMax: 500, priceDiscountRate: 0 }, 200), null);
  // taxa invalida ou nula
  assert.equal(precoAnteriorShopee(null, 200), null);
});

test("fallback pelo historico proprio de precos (mediana de 90 dias)", () => {
  assert.equal(precoAnteriorDoHistorico({ suficiente: true, mediana: 1499 }, 1199), 1499);
  assert.equal(precoAnteriorDoHistorico({ suficiente: false, mediana: 1499 }, 1199), null);
  assert.equal(precoAnteriorDoHistorico({ suficiente: true, mediana: 1220 }, 1199), null);
});
