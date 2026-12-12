// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { quantidadeDoKit, precoPorUnidade, condicoesDaOferta, blocoChegarNoValor, linhaChegarNoValor } from "../src/lib/oferta-extras.ts";

test("quantidade do kit em titulos reais", () => {
  assert.equal(quantidadeDoKit("Kit Com 5 Cuecas Boxer Microfibra"), 5);
  assert.equal(quantidadeDoKit("Kit com 3 Camisetas Polo Wear"), 3);
  assert.equal(quantidadeDoKit("Kit com 6 Pares Meias Soquete Invisível Lupo Algodão"), 6);
  assert.equal(quantidadeDoKit("Kit com 2 Chinelos Antiderrapantes Polo Wear"), 2);
  assert.equal(quantidadeDoKit("2x Gel De Limpeza Facial Principia Gl-01"), 2);
  assert.equal(quantidadeDoKit("Kit com 10 Sachês Athletica Nutrition Go! Energy Now Gel 30g"), 10);
  assert.equal(quantidadeDoKit("Papel Higiênico Folha Dupla 12 rolos"), 12);
  assert.equal(quantidadeDoKit("Conjunto com 3 Bowls Tigelas de Inox c/ Tampa Electrolux"), 3);
});

test("nao inventa quantidade", () => {
  assert.equal(quantidadeDoKit("Shampoo 2 em 1 Clear Men"), null);
  assert.equal(quantidadeDoKit("Kit 300ml Shampoo e Condicionador"), null);
  assert.equal(quantidadeDoKit("Kit Teclado e Mouse Sem Fio Logitech"), null);
  assert.equal(quantidadeDoKit("Monitor Gamer LG 24\" Ips 144Hz 1ms"), null);
  assert.equal(quantidadeDoKit("Testo Essencial - Precursor da Testosterona 60 caps"), null);
  assert.equal(quantidadeDoKit("Perfume Lattafa Khamrah EDP 100ml"), null);
});

test("preco por unidade", () => {
  assert.equal(precoPorUnidade("Kit com 2 Chinelos Antiderrapantes", 44), "R$ 22 cada");
  assert.equal(precoPorUnidade("Kit com 10 Sachês Gel 30g", 16.2), "R$ 1,62 cada");
  assert.equal(precoPorUnidade("Mouse Logitech G203", 99), "");
});

const XET = `MOTO G86 DE 512GIBAS
De R$ 2.799 por R$ 1.609 no Pix
PRA CHEGAR NO VALOR:
- oferta exclusivo no APP
- resgate o cupom: ELETRONATAL
- selecione Pix como forma de pagamento
- desconto na finalização`;

test("pra chegar no valor: le cupom, pix, app e carrinho", () => {
  const c = condicoesDaOferta(XET, "ELETRONATAL", true);
  assert.deepEqual(c.map((x) => x.id), ["cupom", "pix", "app", "carrinho"]);
  assert.equal(linhaChegarNoValor(c), "pra chegar no valor: cupom ELETRONATAL + pix + app + desconto no carrinho");
  assert.match(blocoChegarNoValor(c), /^📋 pra chegar no valor:\n• use o cupom `ELETRONATAL`\n• pague no pix\n/);
});

test("programe e poupe, cupom do anuncio, prime e cartao mercado pago", () => {
  const t = "Selecione a opção de compra: Programe e Poupe\nAplique o Cupom de 10% OFF no Anúncio\noferta exclusiva Prime\npagamento com Cartão Mercado Pago";
  assert.deepEqual(condicoesDaOferta(t, "", false).map((x) => x.id), ["cupom_anuncio", "programe", "cartao_mp", "prime"]);
});

test("so cupom nao vira lista (a linha do cupom ja basta)", () => {
  const c = condicoesDaOferta("Use o cupom LOOKDODIA", "LOOKDODIA", false);
  assert.equal(c.length, 1);
  assert.equal(blocoChegarNoValor(c), "");
  assert.equal(linhaChegarNoValor(c), "");
});

test("cupom + pix vira 1 linha enxuta no bloco (sem repetir no pix)", () => {
  const c = condicoesDaOferta("De R$ 959 por R$ 452 no Pix\nCupom SEMPREOFF", "SEMPREOFF", true);
  assert.equal(blocoChegarNoValor(c), "🎟️ cupom `SEMPREOFF` + pix");
});
