import test from "node:test";
import assert from "node:assert/strict";
import { montarRoteiroShowNota, nomeDaParte } from "../src/lib/reel-roteiro.ts";
import { criticarReel } from "../src/lib/reel-critica.ts";
import { legendaShowNota } from "../src/lib/reel-texto.ts";
import { modeloDoReel } from "../src/lib/posts-especiais.ts";

const of = (titulo, nota) => ({ titulo, loja: "amazon", preco: 100, preco_antigo: 150, desconto_pct: 33, cupom: null, nota, partes: [
  { nome: "Desconto verificado", pontos: 40, max: 50 }, { nome: "Loja", pontos: 10, max: 10 }, { nome: "Cupom", pontos: 0, max: 5 }, { nome: "Posição do preço", pontos: 10, max: 25 } ] });

test("show da nota: campea primeiro, partes que mais pontuaram, nomes curtos", () => {
  const r = montarRoteiroShowNota([of("B", 60), of("A", 91), of("C", 45)]);
  assert.deepEqual(r.itens.map((i) => i.nota), [91, 60, 45]);
  assert.equal(r.itens[0].partes.length, 3);
  assert.equal(r.itens[0].partes[0].nome, "loja"); // 10/10 e a maior proporcao
  assert.ok(!r.itens[0].partes.some((p) => p.nome === "cupom")); // zero pontos nao aparece
  assert.equal(nomeDaParte("Desconto (só o informado pela loja)"), "desconto");
  assert.throws(() => montarRoteiroShowNota([of("A", 1)]));
});

test("legenda do show: placar com medalhas, sem travessao", () => {
  const l = legendaShowNota([of("Fone", 60), of("Echo", 91), of("Mouse", 45)], 1);
  assert.match(l, /🥇 Echo: nota 91/);
  assert.doesNotMatch(l, /—/);
});

test("critica: segura video sem som, incompleto ou com quadro vazio; texto cortado so avisa", () => {
  const base = { mp4: Buffer.alloc(2_000_000), roteiro: { segundos: 10 }, audio: "aac", quadrosTotal: 300, critica: { avisos: [], medidas: [{ t: 0, desvio: 50 }, { t: 2, desvio: 40 }] } };
  assert.equal(criticarReel(base).aprovado, true);
  assert.equal(criticarReel({ ...base, audio: "sem trilha" }).aprovado, false);
  assert.equal(criticarReel({ ...base, quadrosTotal: 200 }).aprovado, false);
  assert.match(criticarReel({ ...base, critica: { avisos: [], medidas: [{ t: 0, desvio: 50 }, { t: 4, desvio: 2 }] } }).graves[0], /vazio em 4s/);
  assert.match(criticarReel({ ...base, critica: { avisos: [], medidas: [{ t: 0, desvio: 5 }] } }).graves[0], /gancho/);
  const c = criticarReel({ ...base, critica: { avisos: ["texto cortado: abc"], medidas: [] } });
  assert.equal(c.aprovado, true);
  assert.deepEqual(c.leves, ["texto cortado: abc"]);
});

test("agenda: show da nota ter/qui/sab com 3 ofertas", () => {
  assert.equal(modeloDoReel(2, 3, false), "shownota");
  assert.equal(modeloDoReel(4, 2, false), "adivinha");
  assert.equal(modeloDoReel(6, 5, true), "raiox");
  assert.equal(modeloDoReel(1, 5, false), "adivinha");
  assert.equal(modeloDoReel(0, 5, false), "top3");
});
