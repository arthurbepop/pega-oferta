// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertasDoDia, textoRelatorio } from "../src/lib/relatorio-diario-texto.ts";

const base = {
  dia: "08/12",
  canais: [
    { nome: "whatsapp", enviados: 78, limite: 80 },
    { nome: "telegram", enviados: 41, limite: 60 },
    { nome: "x", enviados: 30, limite: 30 },
  ],
  coletadas: 183,
  postadas: 72,
  cupons: 2,
  cuponsTexto: ["8% ML OFERTAS", "R$ 20 shopee"],
  erros: [{ canal: "telegram", total: 1, exemplo: "fetch failed" }],
  corre: [{ quando: "12:30", ok: true }, { quando: "20:30", ok: true }, { quando: "X 20:30", ok: true }],
  top: [{ titulo: "Controle Sem Fio Sony DualSense <PS5>", preco: 287, desconto_pct: 49 }],
  filas: [{ nome: "ofertas", total: 22 }],
};

test("resumo do dia: numeros, top e escape de HTML", () => {
  const t = textoRelatorio(base);
  assert.match(t, /^📊 <b>dois pila · resumo de 08\/12<\/b>/);
  assert.match(t, /whatsapp 78\/80 · telegram 41\/60 · x 30\/30/);
  assert.match(t, /183 coletadas · 72 postadas/);
  assert.match(t, /1\. Controle Sem Fio Sony DualSense &lt;PS5&gt; · R\$ 287 \(-49%\)/);
  assert.ok(!t.includes("—"));
});

test("alertas: limite batido, canal parado, erros e corre que nao saiu", () => {
  const a = alertasDoDia({
    ...base,
    canais: [{ nome: "whatsapp", enviados: 80, limite: 80 }, { nome: "x", enviados: 0, limite: 30 }],
    erros: [{ canal: "telegram", total: 5, exemplo: "fetch failed" }],
    corre: [{ quando: "20:30", ok: false }],
  });
  assert.deepEqual(a, ["whatsapp bateu o limite do dia (80)", "x não postou nada hoje", "telegram: 5 erros (fetch failed)", "corre do dia 20:30 não saiu"]);
  assert.match(textoRelatorio({ ...base, canais: [{ nome: "whatsapp", enviados: 10, limite: 80 }] }), /✅ nenhum alerta hoje/);
});

test("resumo: vendas por canal e canais sem rastreio", async () => {
  const { textoRelatorio } = await import("../src/lib/relatorio-diario-texto.ts");
  const t = textoRelatorio({ ...base, vendas: [{ canal: "ofertas", total: 2, comissao: 18.5 }], semRastreio: ["perfumes", "x"] });
  assert.match(t, /• ofertas: 2 · comissão R\$ 18,50/);
  assert.match(t, /falta a tag em perfumes, x \(painel › Rastreamento\)/);
});
