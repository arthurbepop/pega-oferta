// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APRESENTACAO_THREADS,
  LEGENDA_APRESENTACAO_INSTAGRAM,
  LIMITE_TEXTO,
  precisaApresentacao,
  validarTextoApresentacao,
} from "../src/lib/apresentacao-redes.ts";

test("apresentacao: Threads e Instagram esperam, o X e as outras nao", () => {
  assert.equal(precisaApresentacao("threads", false), true);
  assert.equal(precisaApresentacao("instagram", false), true);
  assert.equal(precisaApresentacao("threads", true), false);
  assert.equal(precisaApresentacao("twitter", false), false);
  assert.equal(precisaApresentacao("bluesky", false), false);
});

test("apresentacao: textos cabem na rede, sem travessao e com o grupo", () => {
  assert.ok(APRESENTACAO_THREADS.post.length <= LIMITE_TEXTO.threads);
  assert.ok(LEGENDA_APRESENTACAO_INSTAGRAM.length <= LIMITE_TEXTO.instagram);
  for (const t of [APRESENTACAO_THREADS.post, APRESENTACAO_THREADS.resposta, LEGENDA_APRESENTACAO_INSTAGRAM]) assert.ok(!t.includes("—"));
  assert.match(APRESENTACAO_THREADS.post, /^chegou o dois pila/);
  assert.match(APRESENTACAO_THREADS.post, /\?\n👇 link do grupo na resposta$/);
  assert.match(APRESENTACAO_THREADS.resposta, /bit\.ly\/doispila-whats/);
  assert.match(LEGENDA_APRESENTACAO_INSTAGRAM, /link tá na bio/);
});

test("apresentacao: texto editado na tela", () => {
  assert.deepEqual(validarTextoApresentacao("  oi\r\ntudo  ", 500), { texto: "oi\ntudo" });
  assert.deepEqual(validarTextoApresentacao("", 500), { erro: "O texto da apresentação está vazio." });
  assert.match(validarTextoApresentacao("x".repeat(501), 500).erro, /501 caracteres/);
});
