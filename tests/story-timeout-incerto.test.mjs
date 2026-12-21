// DP2112-1504/D: story do Instagram com timeout no createPost do Buffer (21/12/2026 12h02)
// ficava como erro e a mesma oferta voltou ao story as 14h02 (possivel duplicado).
// Aceite incerto conta como feito; falha definitiva e outras ofertas seguem como antes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resultadoInstagram } from "../src/lib/buffer.ts";

const TIMEOUT = { ok: false, detalhe: "The operation was aborted due to timeout", incerto: true };
const RECUSA = { ok: false, detalhe: "O Buffer não aceitou o story." };
const OK = { ok: true, detalhe: "" };

test("story com timeout (aceite incerto) conta como feito e nao repete", () => {
  const r = resultadoInstagram(null, TIMEOUT);
  assert.equal(r.ok, true);
  assert.match(r.detalhe, /não repito/);
});

test("feed incerto sem story tambem nao repete", () => {
  assert.equal(resultadoInstagram(TIMEOUT, null).ok, true);
});

test("falha definitiva continua erro (pode tentar de novo)", () => {
  const r = resultadoInstagram(null, RECUSA);
  assert.equal(r.ok, false);
  assert.equal(r.detalhe, RECUSA.detalhe);
});

test("feed recusado e story incerto: nao repete", () => {
  assert.equal(resultadoInstagram(RECUSA, TIMEOUT).ok, true);
});

test("sucesso e combinacoes antigas nao mudam", () => {
  assert.deepEqual(resultadoInstagram(null, OK), { ok: true, detalhe: "Publicado pelo Buffer (Instagram: story)." });
  assert.deepEqual(resultadoInstagram(OK, OK), { ok: true, detalhe: "Publicado pelo Buffer (Instagram: story e feed, é bomba)." });
  assert.equal(resultadoInstagram(null, null).ok, false);
});
