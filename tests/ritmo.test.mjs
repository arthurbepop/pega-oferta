// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { foraDoRitmo } from "../src/lib/ritmo.ts";

const h = (hh, mm = 0) => hh * 60 + mm;

test("ritmo: 80 espalhados entre 07h e meia-noite", () => {
  // 07h: ainda nada liberado alem da folga de 4
  assert.equal(foraDoRitmo(80, "07:00", "00:00", 3, h(7)), false);
  assert.equal(foraDoRitmo(80, "07:00", "00:00", 4, h(7)), true);
  // 15h30 (metade da janela): ate 40 + 4
  assert.equal(foraDoRitmo(80, "07:00", "00:00", 43, h(15, 30)), false);
  assert.equal(foraDoRitmo(80, "07:00", "00:00", 47, h(15, 30)), true);
  // 23h50: quase tudo liberado
  assert.equal(foraDoRitmo(80, "07:00", "00:00", 79, h(23, 50)), false);
});

test("ritmo: janela no mesmo dia e limite zero", () => {
  assert.equal(foraDoRitmo(80, "08:00", "23:00", 41, h(15, 30)), false);
  assert.equal(foraDoRitmo(0, "08:00", "23:00", 500, h(9)), false);
});
