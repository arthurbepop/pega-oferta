import test from "node:test";
import assert from "node:assert/strict";
import { motivoRepetido, penalidadeDeIdade, QUEDA_PARA_REPETIR } from "../src/lib/grupos.ts";

test("mesmo produto no mesmo destino: bloqueia, a nao ser que o preco tenha caido 5%", () => {
  assert.equal(motivoRepetido(undefined, 100, 2), null);
  assert.match(motivoRepetido({ preco: 100 }, 100, 2), /Mesmo produto/);
  assert.match(motivoRepetido({ preco: 100 }, 97, 2), /Mesmo produto/);
  assert.equal(motivoRepetido({ preco: 100 }, 100 * QUEDA_PARA_REPETIR, 2), null);
  assert.equal(motivoRepetido({ preco: 100 }, 80, 2), null);
});

test("fila: oferta velha perde 5 pontos por hora", () => {
  const agora = Date.parse("2026-12-13T20:00:00Z");
  assert.equal(penalidadeDeIdade("2026-12-13T20:00:00Z", agora), 0);
  assert.equal(penalidadeDeIdade("2026-12-13T18:00:00Z", agora), 10);
  assert.equal(penalidadeDeIdade(undefined, agora), 0);
});
