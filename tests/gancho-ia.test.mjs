import test from "node:test";
import assert from "node:assert/strict";
import { validarGancho, corpoGemini, chaveDoGancho, montarPromptGancho, contextoDaMarca } from "../src/lib/gancho-ia.ts";
import { totalDeGanchos, GANCHOS_GERAIS, CATEGORIAS_GANCHO } from "../src/lib/ganchos.ts";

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
  assert.deepEqual(corpoGemini("x", "gemini-3.5-flash-lite").generationConfig.thinkingConfig, { thinkingLevel: "minimal" });
});

test("contexto leva o banco inteiro de ganchos e o prompt junta produto e regras", () => {
  const ctx = contextoDaMarca();
  for (const c of CATEGORIAS_GANCHO) for (const f of c.frases) assert.ok(ctx.includes(f), f);
  for (const f of GANCHOS_GERAIS) assert.ok(ctx.includes(f));
  assert.ok(totalDeGanchos() > 500);
  assert.equal(chaveDoGancho("Fone JBL Tune 520!", 199.9), "fone jbl tune 520|200");
  const p = montarPromptGancho("Fone JBL Tune 520", ["achado do dia 🔎"]);
  assert.ok(p.startsWith(ctx));
  assert.match(p, /produto: Fone JBL/);
  assert.match(p, /gancho que o banco escolheria hoje/);
  assert.match(p, /achado do dia/);
});
