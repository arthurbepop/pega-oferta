import test from "node:test";
import assert from "node:assert/strict";
import { porExtenso, valorFalado, nomeFalado, escolherTexto, segundosEstimados, vozDoDia } from "../src/lib/reel-narracao.ts";
import { montarRoteiro } from "../src/lib/reel-roteiro.ts";

test("números por extenso", () => {
  assert.equal(porExtenso(100), "cem");
  assert.equal(porExtenso(101), "cento e um");
  assert.equal(porExtenso(1100), "mil e cem");
  assert.equal(porExtenso(2499), "dois mil quatrocentos e noventa e nove");
  assert.equal(valorFalado(799.9), "setecentos e noventa e nove e noventa");
  assert.equal(valorFalado(800), "oitocentos reais");
});

test("nome falado sem código de modelo", () => {
  assert.equal(nomeFalado("monitor gamer lg ultragear 27gs60f 27"), "monitor gamer lg ultragear");
  assert.equal(nomeFalado("placa de vídeo rtx 4060 8gb"), "placa de vídeo rtx 4060");
});

test("narração do achado cabe nos 12s", () => {
  const r = montarRoteiro({ titulo: "Monitor Gamer LG UltraGear 27GS60F 27 Polegadas", loja: "mercadolivre", preco: 799.9, preco_antigo: 1299, desconto_pct: 38, cupom: null }, 3);
  const e = escolherTexto(r);
  assert.ok(e);
  assert.ok(segundosEstimados(e.texto, e.velocidade) < 12);
  assert.match(e.texto, /grupo do whats/);
});

test("A/B alterna a voz por dia", () => {
  const d = new Date("2026-12-15T15:00:00Z");
  const amanha = new Date(d.getTime() + 86400_000);
  assert.notEqual(vozDoDia(d), vozDoDia(amanha));
});

test("no TikTok a voz chama para o doispila.me", async () => {
  const { paraRede } = await import("../src/lib/reel-narracao.ts");
  assert.equal(paraRede("[friendly] link no grupo do whats.", "tiktok"), "[friendly] digita aí doispila.me.");
  assert.equal(paraRede("[friendly] link no grupo do whats.", "instagram"), "[friendly] link no grupo do whats.");
});
