// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { HORAS_VALIDADE_FILA, MOTIVO_VENCIDA, limiteValidadeISO, ofertaVencida } from "../src/lib/validade-fila.ts";

const agora = Date.parse("2026-12-09T20:40:00.000Z");

test("validade da fila e de 3h", () => {
  assert.equal(HORAS_VALIDADE_FILA, 3);
  assert.equal(MOTIVO_VENCIDA, "Chegou há mais de 3h");
  assert.equal(limiteValidadeISO(agora), "2026-12-09T17:40:00.000Z");
});

test("TCL que chegou ontem as 18h15 esta vencido", () => {
  assert.ok(ofertaVencida("2026-12-08T21:15:27.000Z", agora));
});

test("oferta de agora ha pouco segue valendo", () => {
  assert.ok(!ofertaVencida("2026-12-09T20:13:57.000Z", agora));
  assert.ok(!ofertaVencida("2026-12-09T17:40:01.000Z", agora));
  assert.ok(ofertaVencida("2026-12-09T17:39:59.000Z", agora));
});

test("data ilegivel nao vence (nao some da fila por erro de formato)", () => {
  assert.ok(!ofertaVencida("", agora));
  assert.ok(!ofertaVencida(null, agora));
  assert.ok(!ofertaVencida("ontem", agora));
});
