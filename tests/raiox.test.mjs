import test from "node:test";
import assert from "node:assert/strict";
import { serieDiaria } from "../src/lib/raiox.ts";
import { cabeRaioX, montarRoteiroRaioX } from "../src/lib/reel-roteiro.ts";
import { legendaRaioX } from "../src/lib/reel-texto.ts";
import { modeloDoReel } from "../src/lib/posts-especiais.ts";

const agora = Date.parse("2026-12-14T12:00:00Z");
const dia = (n, h = 10) => new Date(agora - n * 86_400_000 + (h - 12) * 3_600_000).toISOString();

test("serie diaria: mediana por dia, 30 dias, sem as ultimas 6h", () => {
  const obs = [
    { preco: 100, tipo: "pagina", criado_em: dia(3) },
    { preco: 120, tipo: "pagina", criado_em: dia(3, 11) },
    { preco: 110, tipo: "pagina", criado_em: dia(3, 9) },
    { preco: 90, tipo: "pagina", criado_em: dia(2) },
    { preco: 50, tipo: "pagina", criado_em: new Date(agora - 3_600_000).toISOString() },
    { preco: 999, tipo: "pagina", criado_em: dia(40) },
  ];
  assert.deepEqual(serieDiaria(obs, agora), [110, 90]);
});

test("raio-x so roda com final verdadeiro: menor preco do mes e abaixo do normal", () => {
  const prova = { serie: [500, 510, 495, 505, 499, 502, 498], referencia: 499, inflado: true, menor30: true, dias: 7, leituras: 40 };
  assert.equal(cabeRaioX({ preco: 430 }, prova), true);
  assert.equal(cabeRaioX({ preco: 495 }, prova), false); // nao esta abaixo do normal
  assert.equal(cabeRaioX({ preco: 430 }, { ...prova, menor30: false }), false);
  assert.equal(cabeRaioX({ preco: 430 }, { ...prova, serie: [500, 499] }), false); // historico curto
  assert.equal(cabeRaioX({ preco: 430 }, null), false);
});

test("roteiro e legenda do raio-x usam o desconto real, nao o da loja", () => {
  const o = { titulo: "Echo Show 5", loja: "amazon", preco: 430, preco_antigo: 730, desconto_pct: 41, cupom: null };
  const prova = { serie: [500, 510, 495, 505, 499, 502, 498], referencia: 500, inflado: true, menor30: true, dias: 7, leituras: 40 };
  const r = montarRoteiroRaioX(o, prova);
  assert.equal(r.modelo, "raiox");
  assert.equal(r.pctReal, 14);
  assert.equal(r.pctLoja, 41);
  const l = legendaRaioX(o, prova, 1);
  assert.match(l, /raio-x do preço/);
  assert.match(l, /14% abaixo do normal/);
  assert.doesNotMatch(l, /—/);
});

test("modelo do dia: top 3 qua/dom, raio-x quando ha prova, senao adivinha", () => {
  assert.equal(modeloDoReel(3, 5, true), "top3");
  assert.equal(modeloDoReel(1, 5, true), "raiox");
  assert.equal(modeloDoReel(1, 5, false), "adivinha");
  assert.equal(modeloDoReel(0, 2, true), "raiox");
});
