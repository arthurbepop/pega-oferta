import test from "node:test";
import assert from "node:assert/strict";
import { pedeRepost, textoGanchoQueda, quandoFoi } from "../src/lib/repost-queda.ts";

test("repost: so com queda de 5% ou mais e leitura plausivel", () => {
  assert.equal(pedeRepost(264, { precoAtual: 264 }), false);
  assert.equal(pedeRepost(264, { precoAtual: 255 }), false);
  assert.equal(pedeRepost(264, { precoAtual: 250 }), true);
  assert.equal(pedeRepost(264, { precoAtual: 100 }), false);
  assert.equal(pedeRepost(264, { precoAtual: 240, esgotado: true }), false);
  assert.equal(pedeRepost(264, null), false);
});

test("gancho do repost cita o preco anterior", () => {
  const agora = new Date("2026-12-17T15:00:00Z");
  assert.equal(quandoFoi("2026-12-16T13:00:00Z", agora), "ontem");
  assert.equal(quandoFoi("2026-12-17T12:00:00Z", agora), "mais cedo");
  assert.equal(textoGanchoQueda(264, "2026-12-16T13:00:00Z", agora), "baixou mais ainda 👀 era R$ 264 ontem");
});
