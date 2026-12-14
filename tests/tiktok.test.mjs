import test from "node:test";
import assert from "node:assert/strict";
import { legendaParaTikTok } from "../src/lib/buffer.ts";

test("legenda do tiktok: um paragrafo so, sem linhas vazias", () => {
  assert.equal(legendaParaTikTok("linha 1\n\nlinha 2\n  #achadinhos #promo  "), "linha 1 linha 2 #achadinhos #promo");
  assert.equal(legendaParaTikTok("x".repeat(3000)).length, 2200);
});
