import test from "node:test";
import assert from "node:assert/strict";
import { validarGancho, corpoGemini, chaveDoGancho, montarPromptGancho } from "../src/lib/gancho-ia.ts";

test("trava do gancho: barra preco, loja, numero inventado, aspas e travessao", () => {
  const t = "Console PlayStation 5 Slim Digital";
  assert.equal(validarGancho("Teu PS5 Chegou Mais Cedo 🎮", t), "teu ps5 chegou mais cedo 🎮");
  assert.equal(validarGancho("por menos de r$ 300 🎮", t), null);
  assert.equal(validarGancho("40% off hoje 🎮", t), null);
  assert.equal(validarGancho("na amazon tá voando 🎮", t), null);
  assert.equal(validarGancho("só 3 unidades 🎮", t), null); // numero que nao esta no titulo
  assert.equal(validarGancho('o "achado" do dia 🎮', t), null);
  assert.equal(validarGancho("bah — que preço 🎮", t), null);
  assert.equal(validarGancho("x".repeat(80), t), null);
  assert.equal(validarGancho("teu ps5 chegou mais cedo 🎮", t, new Set(["teu ps5 chegou mais cedo 🎮"])), null);
});

test("pro nao recebe thinkingBudget 0 (dava erro 400); flash recebe", () => {
  assert.equal(corpoGemini("x", "gemini-2.5-pro").generationConfig.thinkingConfig, undefined);
  assert.deepEqual(corpoGemini("x", "gemini-2.5-flash").generationConfig.thinkingConfig, { thinkingBudget: 0 });
});

test("chave e prompt", () => {
  assert.equal(chaveDoGancho("Fone JBL Tune 520!", 199.9), "fone jbl tune 520|200");
  const p = montarPromptGancho("Fone JBL", ["som que abafa o ônibus 🎧"], ["achado do dia 🔎"]);
  assert.match(p, /primeira linha/i);
  assert.match(p, /som que abafa/);
  assert.match(p, /achado do dia/);
});
