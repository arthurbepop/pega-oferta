import test from "node:test";
import assert from "node:assert/strict";
import { lerPrecosDoTexto, consolidar } from "../src/lib/mercado-google.ts";

const R = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x";

test("lê o JSON do modelo, com ou sem bloco de código", () => {
  const t = '```json\n{"precos":[{"loja":"A","preco":100,"url":"' + R + '"},{"loja":"B","preco":0,"url":"' + R + '"}]}\n```';
  assert.equal(lerPrecosDoTexto(t).length, 1);
  assert.equal(lerPrecosDoTexto("sem json").length, 0);
});

test("consolida: um preço por site, sem usado, sem ponto fora da curva, mínimo 3", () => {
  const f = (loja, preco, destino, estado = "novo") => ({ loja, preco, url: R, destino, estado });
  const m = consolidar([
    f("a", 3000, "https://www.magazineluiza.com.br/x"),
    f("a2", 2900, "https://magazineluiza.com.br/y"),
    f("b", 3100, "https://www.kabum.com.br/x"),
    f("c", 3300, "https://lista.mercadolivre.com.br/x"),
    f("d", 2200, "https://www.olx.com.br/x", "usado"),
    f("e", 9000, "https://www.loja.com.br/x"),
  ]);
  assert.ok(m);
  assert.equal(m.fontes.length, 3);
  assert.equal(m.mediana, 3100);
  assert.equal(m.menor, 2900);
  assert.equal(consolidar([f("a", 1, "https://a.com/"), f("b", 1, "https://b.com/")]), null);
});
