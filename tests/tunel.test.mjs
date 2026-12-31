// Link curto fora do ar de 25 a 31/12/2026: o bot subia com o Windows, o tunel nao.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { checarTunel, manterTunel } from "../scripts/tunel.mjs";
import { avaliarSaude } from "../scripts/vigia.mjs";

const resposta = (status, texto) => async () => new Response(texto, { status });
const fora = async () => ({ ok: false, conectado: false, detalhe: "túnel desligado" });

test("so o 530 e a falta de resposta contam como tunel desligado", async () => {
  assert.deepEqual(await checarTunel({ buscar: resposta(200, "pega-ok") }), { ok: true, conectado: true, detalhe: "OK" });
  assert.equal((await checarTunel({ buscar: resposta(530, "error code: 1033") })).conectado, false);
  const subindo = await checarTunel({ buscar: resposta(502, "bad gateway") });
  assert.deepEqual([subindo.ok, subindo.conectado], [false, true]);
  assert.equal((await checarTunel({ buscar: async () => { throw new Error("fetch failed"); } })).conectado, false);
});

test("liga o tunel que falta, uma vez so, e religa depois de cair", async () => {
  const abertos = [];
  const iniciar = (_cmd, args) => { const p = new EventEmitter(); p.args = args; abertos.push(p); return p; };
  const t = manterTunel({ nome: "doispila", checar: fora, iniciar, log: () => {} });
  await new Promise((r) => setImmediate(r));
  await t.conferir();
  assert.equal(abertos.length, 1);
  assert.deepEqual(abertos[0].args.slice(-2), ["run", "doispila"]);
  abertos[0].emit("exit", 1);
  await t.conferir();
  assert.equal(abertos.length, 2);
  assert.equal(t.parar(), abertos[1]);
  abertos[1].emit("exit", 0);
  await t.conferir();
  assert.equal(abertos.length, 2, "encerrado de proposito nao volta");
});

test("com outro tunel ja ligado, ou desligado por configuracao, nao abre nenhum", async () => {
  let abriu = 0;
  const iniciar = () => { abriu++; return new EventEmitter(); };
  const a = manterTunel({ nome: "doispila", checar: async () => ({ ok: true, conectado: true }), iniciar, log: () => {} });
  const b = manterTunel({ nome: "desligado", checar: fora, iniciar, log: () => {} });
  await a.conferir();
  await b.conferir();
  a.parar();
  b.parar();
  assert.equal(abriu, 0);
});

test("vigia avisa quando o link curto nao abre, mas nao repete o alerta do painel", () => {
  const base = { whatsapp: { ok: true, conectado: true }, ultimaColetaIso: new Date().toISOString(), ultimoEnvioIso: new Date().toISOString(), tunel: { ok: false, detalhe: "túnel desligado" } };
  assert.equal(avaliarSaude({ ...base, painel: { ok: true } }).assinatura, "link_curto");
  assert.equal(avaliarSaude({ ...base, painel: { ok: false } }).assinatura, "painel_3000");
});
