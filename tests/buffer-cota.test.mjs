// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { custoDoPost, lerCabecalhoRateLimit, registrarLeitura, situacaoCota, RESERVA_MES } from "../src/lib/buffer-cota.ts";

const CAB = '"15m";r=149;t=900, "24h";r=571;t=67061, "30d";r=2825;t=2312637';

const invalidos = ["", " ", '""', "-1", "1.5", "1e2", "0x1", "+1", "9007199254740992", "1=2", '"1', '1"', '" 1 "', "NaN", "Infinity"];
for (const valor of invalidos) {
  test(`cota: r invalido ${JSON.stringify(valor)} descarta apenas a janela afetada`, () => {
    assert.deepEqual(lerCabecalhoRateLimit(`a;r=${valor};t=0, b;r=2;t=3`), [{ nome: "b", r: 2, t: 3 }]);
  });
  test(`cota: rejeita t invalido ${JSON.stringify(valor)}`, () => {
    assert.deepEqual(lerCabecalhoRateLimit(`a;r=1;t=${valor}`), []);
  });
}

for (const parametro of ["r", "t", "r=1", "t=0", "r=x", "t=x"]) {
  test(`cota: rejeita parametro repetido ${parametro}`, () => {
    assert.deepEqual(lerCabecalhoRateLimit(`a;r=1;t=0;${parametro}`), []);
  });
}

for (const politica of [...invalidos.map((v) => "w=" + v), "w=0", "w=1;w=2", "w;w=1", "w=1;w=x"]) {
  test(`cota: ignora tamanho invalido ${JSON.stringify(politica)} sem perder a leitura`, () => {
    assert.deepEqual(lerCabecalhoRateLimit("a;r=1;t=0", "a;" + politica), [{ nome: "a", r: 1, t: 0 }]);
  });
}

for (const nome of ["", '""', '"a', 'a"', '"  "']) {
  test(`cota: rejeita nome invalido ${JSON.stringify(nome)}`, () => {
    assert.deepEqual(lerCabecalhoRateLimit(`${nome};r=1;t=0`), []);
  });
}

test("cota: preserva zeros reais, decimais entre aspas e ordem das janelas", () => {
  assert.deepEqual(lerCabecalhoRateLimit(' "a" ; r = "01" ; t=0;extra=foo, b;r=0;t=9007199254740991', 'a;w="60"'), [
    { nome: "a", r: 1, t: 0, w: 60 },
    { nome: "b", r: 0, t: Number.MAX_SAFE_INTEGER },
  ]);
});

test("cota: le o cabecalho RateLimit do Buffer", () => {
  assert.deepEqual(lerCabecalhoRateLimit(CAB), [
    { nome: "15m", r: 149, t: 900 },
    { nome: "24h", r: 571, t: 67061 },
    { nome: "30d", r: 2825, t: 2312637 },
  ]);
  assert.deepEqual(lerCabecalhoRateLimit(null), []);
  assert.deepEqual(lerCabecalhoRateLimit("lixo"), []);
});

test("cota: divide a sobra do mes pelos dias que faltam", () => {
  const agora = new Date("2026-12-11T12:00:00Z");
  const cota = registrarLeitura(null, lerCabecalhoRateLimit(CAB), agora, "2026-12-11");
  const s = situacaoCota(cota, 1, agora, "2026-12-11");
  // 2.312.637 s = 26,8 dias -> 27; (2825 - 100) / 27 = 100
  assert.equal(s.ok, true);
  assert.deepEqual(s.hoje, { usado: 0, orcamento: Math.floor((2825 - RESERVA_MES) / 27) });
  assert.deepEqual(s.mes, { sobra: 2825, dias_para_zerar: 27 });
});

test("cota: segura quando a parte de hoje acabou e libera no dia seguinte", () => {
  const manha = new Date("2026-12-11T12:00:00Z");
  let cota = registrarLeitura(null, lerCabecalhoRateLimit(CAB), manha, "2026-12-11");
  const tarde = new Date("2026-12-11T20:00:00Z");
  cota = registrarLeitura(cota, lerCabecalhoRateLimit('"15m";r=140;t=600, "24h";r=470;t=40000, "30d";r=2725;t=2283837'), tarde, "2026-12-11");
  const s = situacaoCota(cota, 1, tarde, "2026-12-11");
  assert.equal(s.ok, false);
  assert.equal(s.hoje.usado, 100);
  assert.match(s.motivo, /Parte de hoje/);
  // Dia seguinte: a base passa a ser a sobra atual
  const amanha = new Date("2026-12-12T12:00:00Z");
  assert.equal(situacaoCota(cota, 1, amanha, "2026-12-12").ok, true);
});

test("cota: janela de 15 min ou do dia sem pedidos segura ate zerar", () => {
  const agora = new Date("2026-12-11T12:00:00Z");
  const cota = registrarLeitura(null, lerCabecalhoRateLimit('"15m";r=0;t=300, "24h";r=500;t=40000'), agora, "2026-12-11");
  const s = situacaoCota(cota, 1, agora, "2026-12-11");
  assert.equal(s.ok, false);
  assert.match(s.motivo, /15m: volta em 5 min/);
  assert.equal(situacaoCota(cota, 1, new Date("2026-12-11T12:06:00Z"), "2026-12-11").ok, true);
});

test("cota: perto do fim do mes respeita a reserva", () => {
  const agora = new Date("2026-12-11T12:00:00Z");
  const cota = registrarLeitura(null, lerCabecalhoRateLimit('"30d";r=101;t=86400'), agora, "2026-12-11");
  assert.equal(situacaoCota(cota, 2, agora, "2026-12-11").ok, false);
  assert.equal(situacaoCota(null, 2, agora, "2026-12-11").ok, true);
});

test("cota: Instagram com story gasta dois pedidos", () => {
  assert.equal(custoDoPost("instagram", true), 2);
  assert.equal(custoDoPost("instagram", false), 1);
  assert.equal(custoDoPost("twitter", true), 1);
});

test("cota: o RateLimit-Policy diz qual e a janela do mes, qualquer que seja o nome", () => {
  const janelas = lerCabecalhoRateLimit('"a";r=10;t=60, "b";r=900;t=864000', '"a";q=150;w=900, "b";q=1000;w=2592000');
  assert.deepEqual(janelas[1], { nome: "b", r: 900, t: 864000, w: 2592000 });
  const agora = new Date("2026-12-11T12:00:00Z");
  const s = situacaoCota(registrarLeitura(null, janelas, agora, "2026-12-11"), 1, agora, "2026-12-11");
  assert.deepEqual(s.mes, { sobra: 900, dias_para_zerar: 10 });
});
