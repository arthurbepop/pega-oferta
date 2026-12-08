// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { conviteLegivel, descontoDoAchado, ehAchadoAbsurdo, linhaDoAchado, MARCA_ACHADO } from "../src/lib/achado-criterio.ts";

const semHist = null;
const hist = (o) => ({ suficiente: true, desconto_real: 0, maquiado: false, antigo_inflado: false, acima_do_normal: false, ...o });

test("sem historico: vale o desconto informado", () => {
  assert.ok(ehAchadoAbsurdo({ preco: 150, preco_antigo: 430, desconto_pct: 65 }, semHist));
  assert.ok(!ehAchadoAbsurdo({ preco: 150, preco_antigo: 300, desconto_pct: 50 }, semHist));
  assert.equal(descontoDoAchado({ preco: 100, preco_antigo: 400, desconto_pct: null }, semHist), 75);
});

test("com historico: manda o desconto real, nao o da loja", () => {
  const o = { preco: 150, preco_antigo: 430, desconto_pct: 65 };
  assert.ok(!ehAchadoAbsurdo(o, hist({ desconto_real: 20 })), "loja diz 65%, historico diz 20%");
  assert.ok(ehAchadoAbsurdo({ preco: 150, preco_antigo: null, desconto_pct: null }, hist({ desconto_real: 62 })));
});

test("promocao maquiada ou acima do normal nunca e achado", () => {
  const o = { preco: 150, preco_antigo: 900, desconto_pct: 83 };
  assert.ok(!ehAchadoAbsurdo(o, hist({ maquiado: true, desconto_real: 70 })));
  assert.ok(!ehAchadoAbsurdo(o, hist({ acima_do_normal: true })));
  assert.ok(!ehAchadoAbsurdo(o, { suficiente: false, desconto_real: null, maquiado: false, antigo_inflado: true, acima_do_normal: false }));
});

test("produto barato demais nao vira achado", () => {
  assert.ok(!ehAchadoAbsurdo({ preco: 9.9, preco_antigo: 49.9, desconto_pct: 80 }, semHist));
  assert.ok(ehAchadoAbsurdo({ preco: 9.9, preco_antigo: 49.9, desconto_pct: 80 }, semHist, { desconto_min: 60, preco_min: 0 }));
});

test("linha da legenda tem a marca usada para contar e o convite fica legivel", () => {
  assert.ok(linhaDoAchado().includes(MARCA_ACHADO));
  assert.ok(!linhaDoAchado().includes("—"));
  assert.equal(conviteLegivel("https://www.bit.ly/doispila-whats/"), "bit.ly/doispila-whats");
  assert.equal(conviteLegivel("https://t.me/doispila"), "t.me/doispila");
});
