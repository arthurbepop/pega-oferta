// DP2112-1504/D: story do Instagram com timeout no createPost do Buffer (21/12/2026 12h02)
// ficava como erro e a mesma oferta voltou ao story as 14h02 (possivel duplicado).
// Revisao do engenheiro-qa: aceite incerto NAO pode virar entrega confirmada (metricas).
// Agora: status 'incerto', fora das metricas, mas trava repetir a mesma oferta no mesmo destino.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resultadoInstagram } from "../src/lib/buffer.ts";
import { statusDoBuffer } from "../src/lib/disparador.ts";

const TIMEOUT = { ok: false, detalhe: "The operation was aborted due to timeout", incerto: true };
const RECUSA = { ok: false, detalhe: "O Buffer não aceitou o story." };
const ARTE = { ok: false, detalhe: "Falha na arte do story." };
const OK = { ok: true, detalhe: "" };

test("story com timeout fica incerto, nao entregue", () => {
  const r = resultadoInstagram(null, TIMEOUT);
  assert.equal(r.ok, false, "incerto nao conta como entrega");
  assert.equal(r.incerto, true);
  assert.match(r.detalhe, /não confirmou/);
  assert.equal(statusDoBuffer(r), "incerto");
});

test("feed incerto sem story tambem fica incerto", () => {
  const r = resultadoInstagram(TIMEOUT, null);
  assert.equal(r.ok, false);
  assert.equal(r.incerto, true);
});

test("falha definitiva (recusa, arte ou upload) continua erro", () => {
  for (const falha of [RECUSA, ARTE]) {
    const r = resultadoInstagram(null, falha);
    assert.equal(r.ok, false);
    assert.equal(r.incerto, undefined);
    assert.equal(statusDoBuffer(r), "erro");
  }
});

test("feed recusado e story incerto: incerto vence (nao repetir)", () => {
  assert.equal(statusDoBuffer(resultadoInstagram(RECUSA, TIMEOUT)), "incerto");
});

test("sucesso nao muda e e o unico que vira 'enviado'", () => {
  const r = resultadoInstagram(null, OK);
  assert.deepEqual(r, { ok: true, detalhe: "Publicado pelo Buffer (Instagram: story)." });
  assert.equal(statusDoBuffer(r), "enviado");
  assert.equal(resultadoInstagram(OK, TIMEOUT).ok, true, "feed confirmado continua entrega");
  assert.equal(resultadoInstagram(null, null).ok, false);
});

test("trava de repeticao: mesma oferta+destino com 'incerto' nao volta; metricas seguem so 'enviado'", () => {
  const grupos = fs.readFileSync(path.resolve("src/lib/grupos.ts"), "utf8");
  assert.match(grupos, /oferta_id = \? AND destino = \? AND status IN \('enviado', 'simulado', 'incerto'\)/);
  assert.match(grupos, /\.incerto\) \{\s*marcar\("descartada", MOTIVO_INCERTO\)/);
  const rel = fs.readFileSync(path.resolve("src/lib/relatorio-diario.ts"), "utf8");
  assert.doesNotMatch(rel, /incerto/, "relatorio conta so 'enviado'");
});
