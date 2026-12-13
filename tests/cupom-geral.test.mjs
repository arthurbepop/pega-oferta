// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { analisarCupomGeral, chaveDoCupom, ehCupomMuitoBom, resumoDoCupom, textoAvisoCupom, textoCupom } from "../src/lib/cupom-geral.ts";

test("cupom geral do ML com teto, minimo e codigo", () => {
  const c = analisarCupomGeral("🔥 Cupom Mercado Livre em Selecionados\n\n45% OFF acima de R$ 99, limitado a R$ 70 de desconto\n\nCupom: QUEIMADEESTOQUE\n\nhttps://mercadolivre.com/sec/2QQiu2B");
  assert.equal(c.loja, "mercadolivre");
  assert.equal(c.percentual, 45);
  assert.equal(c.teto, 70);
  assert.equal(c.minimo, 99);
  assert.equal(c.codigo, "QUEIMADEESTOQUE");
  assert.equal(c.hora, null);
  assert.equal(resumoDoCupom(c), "45% off (até R$ 70)");
});

test("aviso antecipado: horario e em minutos", () => {
  const a = analisarCupomGeral("⏰ Cupom 40% Mercado Livre às 17:00\nLimitado a R$ 40\nhttps://mercadolivre.com/sec/2QQiu2B");
  assert.equal(a.hora, "17:00");
  assert.equal(a.codigo, "");
  const b = analisarCupomGeral("Cupom 40% Mercado Livre em 5 minutos! prepara o carrinho");
  assert.equal(b.em_minutos, 5);
  const m = analisarCupomGeral("Cupom de R$ 30 OFF na Shopee à meia-noite, acima de R$ 150");
  assert.equal(m.hora, "00:00");
  assert.equal(m.valor_off, 30);
  assert.equal(m.loja, "shopee");
  assert.equal(chaveDoCupom(a), chaveDoCupom(analisarCupomGeral("CUPOM 40% MERCADO LIVRE liberado! limitado a R$ 40. codigo SITE40PORCENTO")));
});

test("oferta de produto com cupom nao e cupom geral", () => {
  assert.equal(analisarCupomGeral("Mouse Logitech G203 - R$ 99,90\nCupom: MELI10\nhttps://www.mercadolivre.com.br/mouse/p/MLB123456"), null);
  assert.equal(analisarCupomGeral("Telha Colonial PVC - R$ 85,37\ncupom 10% OFF na amazon\nhttps://link.amazon/B0gTHUIIx"), null);
});

test("recado, outra loja ou sem valor nao viram cupom", () => {
  assert.equal(analisarCupomGeral("Bom dia pessoal! hoje tem muita oferta"), null);
  assert.equal(analisarCupomGeral("Cupom 20% na Época Cosméticos acima de R$ 200"), null);
  assert.equal(analisarCupomGeral("Fiquem de olho nos cupons do Mercado Livre hoje"), null);
});

test("textos na voz do dois pila, sem travessao", () => {
  const c = analisarCupomGeral("Cupom 40% Mercado Livre às 17:00, limitado a R$ 40, acima de R$ 99");
  const aviso = textoAvisoCupom(c, "17:00");
  assert.match(aviso, /^⏰ \*às 17h: cupom de 40% off \(até R\$ 40\) no mercado livre\*/);
  assert.match(aviso, /a partir de R\$ 99/);
  const cup = textoCupom({ ...c, codigo: "SITE40" }, "https://meli.la/x");
  assert.match(cup, /código: \*SITE40\*\n👉 usa aqui: https:\/\/meli\.la\/x/);
  const pag = textoCupom(c, "https://meli.la/x");
  assert.match(pag, /ativa o cupom direto na página\n👉 ativa aqui/);
  for (const t of [aviso, cup, pag]) assert.ok(!t.includes("—"));
  assert.match(textoAvisoCupom(c, "00:00"), /à meia-noite/);
  assert.match(textoAvisoCupom(c, "09:30"), /às 09h30/);
  assert.match(textoAvisoCupom({ ...c, em_minutos: 5 }, "07:58"), /^⏰ \*em 5 minutos: cupom/);
});

test("porcentagem solta no post nao vira cupom de 99% (bug de 08/12)", () => {
  // a % precisa estar ligada a off/desconto/cupom
  assert.equal(analisarCupomGeral("CUPOM MERCADO LIVRE\nUse o cupom: OFERTAS\nválido em produtos selecionados\n99% das pessoas aprovam\nhttps://meli.la/2BNd5Ta"), null);
  // acima de 60% nao e cupom geral
  assert.equal(analisarCupomGeral("Cupom Mercado Livre: OFFPRATECHCASA\nAr condicionado com 75% OFF\nhttps://mercadolivre.com/sec/abc"), null);
  // o formato real continua valendo
  const c = analisarCupomGeral("CUPOM NO MERCADO LIVRE\nválido em produtos selecionados\n\nUse o Cupom: OFERTAS\n8% OFF acima de R$ 199, Limite R$ 200\n\nhttps://meli.la/2BNd5Ta");
  assert.equal(c.percentual, 8);
  assert.equal(c.minimo, 199);
  assert.equal(c.codigo, "OFERTAS");
  // cupom em reais absurdo tambem cai
  assert.equal(analisarCupomGeral("Cupom Shopee R$ 1500 OFF no celular https://s.shopee.com.br/x"), null);
});

test("cupom com categoria e minimo escrito de varios jeitos", () => {
  const a = analisarCupomGeral("🎟️ Cupom Shopee R$ 80 OFF\nCompra mínima: R$ 899\nVálido para: Eletrônicos\nhttps://s.shopee.com.br/abc");
  assert.equal(a.valor_off, 80);
  assert.equal(a.minimo, 899);
  assert.equal(a.categoria, "eletrônicos");
  const t = textoCupom(a, "https://x");
  assert.match(t, /R\$ 80 off/);
  assert.match(t, /em compras a partir de R\$ 899/);
  assert.match(t, /válido em eletrônicos/);
  const b = analisarCupomGeral("Cupom de R$ 80 off em R$ 899 na Shopee em celulares");
  assert.equal(b.minimo, 899);
  assert.equal(b.categoria, "celulares");
  const c = analisarCupomGeral("🔥 Cupom Mercado Livre em Selecionados\n\n45% OFF acima de R$ 99, limitado a R$ 70 de desconto");
  assert.equal(c.categoria, "produtos selecionados");
  const d = analisarCupomGeral("Cupom 40% Mercado Livre em 5 minutos! prepara o carrinho");
  assert.equal(d.categoria, null);
  assert.notEqual(chaveDoCupom(a), chaveDoCupom(analisarCupomGeral("Cupom Shopee R$ 80 OFF\nCompra mínima: R$ 899")));
});

test("ehCupomMuitoBom: so cupom realmente forte pode sair fora da janela", () => {
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom 30% OFF no Mercado Livre")), true);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom R$ 100 OFF acima de R$ 300 na Shopee")), true);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom R$ 50 OFF acima de R$ 150 no Mercado Livre")), true);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom R$ 100 OFF acima de R$ 999 na Shopee")), false);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom R$ 200 OFF acima de R$ 1200 na Shopee")), false);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom R$ 40 OFF acima de R$ 199 no Mercado Livre")), false);
  assert.equal(ehCupomMuitoBom(analisarCupomGeral("Cupom 15% OFF na Amazon")), false);
});
