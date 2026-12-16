import test from "node:test";
import assert from "node:assert/strict";
import { porExtenso, valorFalado, nomeFalado, escolherTexto, segundosEstimados, vozDoDia, planejarFalas, falasDoRoteiro, agendar } from "../src/lib/reel-narracao.ts";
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

test("narração do achado cabe no vídeo", () => {
  const r = montarRoteiro({ titulo: "Monitor Gamer LG UltraGear 27GS60F 27 Polegadas", loja: "mercadolivre", preco: 799.9, preco_antigo: 1299, desconto_pct: 38, cupom: null }, 3);
  const e = escolherTexto(r);
  assert.ok(e);
  assert.ok(segundosEstimados(e.texto, e.velocidade) < 19);
  assert.equal(e.velocidade, 1);
  assert.match(e.texto, /grupo do whats/);
});

test("cada fala fica dentro da sua cena e nunca invade a seguinte", () => {
  const r = montarRoteiro({ titulo: "Monitor Gamer LG UltraGear 27GS60F 27 Polegadas", loja: "mercadolivre", preco: 799.9, preco_antigo: 1299, desconto_pct: 38, cupom: null }, 3);
  const marcas = { gancho: 0, preco: 1.72, chamada: 15.229 };
  const plano = planejarFalas(r, marcas, 19.114, "instagram");
  assert.equal(plano.map((p) => p.marca).join(","), "gancho,preco,chamada");
  const agenda = agendar(plano.map((p) => ({ inicio: p.inicio, fim: p.fim, dur: segundosEstimados(p.texto, 1) })), 1);
  const tempos = Object.values(marcas).sort((a, b) => a - b);
  plano.forEach((p, i) => {
    const a = agenda[i];
    assert.ok(a, `${p.marca} não coube`);
    assert.ok(a.comeca >= marcas[p.marca], `${p.marca} começa antes da cena`);
    if (p.marca !== "gancho") {
      const fimCena = tempos.find((t) => t > marcas[p.marca]) ?? 19.114;
      assert.ok(a.termina < fimCena, `${p.marca} invade a cena seguinte`);
    }
    if (i > 0) assert.ok(a.comeca > agenda[i - 1].termina, "falas encavaladas");
  });
  assert.match(plano.find((p) => p.marca === "preco").texto, /reais|noventa/);
});

test("fala longa demais é recusada pelo agendador (vira versão curta ou sai)", () => {
  const ag = agendar([{ inicio: 0.25, fim: 1.5, dur: 3 }], 1);
  assert.equal(ag[0], null);
});

test("sem as marcas do vídeo, raio-x e show da nota não narram (melhor sem voz do que fora de sincronia)", () => {
  const r = { modelo: "shownota", segundos: 20.9, itens: [{ titulo: "a", nota: 90, preco: 10 }, { titulo: "b", nota: 80, preco: 10 }, { titulo: "c", nota: 70, preco: 10 }] };
  assert.equal(escolherTexto(r), null);
  assert.ok(falasDoRoteiro(r).every((f) => f.marca));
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
