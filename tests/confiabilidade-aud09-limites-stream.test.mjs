// Teste de confiabilidade (Fase 3 — AUD-09): teto rigido de bytes em streaming nos downloads e lerJson (Next.js e WhatsApp)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as redeSegura from "../src/lib/rede-segura.ts";

test("AUD-09: lerBufferComLimite e lerTextoComLimite abortam stream acima do teto sem ler o resto", async () => {
  assert.equal(typeof redeSegura.lerBufferComLimite, "function", "rede-segura.ts deve expor lerBufferComLimite");
  assert.equal(typeof redeSegura.lerTextoComLimite, "function", "rede-segura.ts deve expor lerTextoComLimite");
  assert.equal(typeof redeSegura.lerJsonComLimite, "function", "rede-segura.ts deve expor lerJsonComLimite");
  assert.equal(typeof redeSegura.PayloadMuitoGrande, "function", "rede-segura.ts deve expor PayloadMuitoGrande");

  // Caso 1: Content-Length acima do limite -> rejeita imediatamente sem puxar nenhum chunk
  let chunksLidos = 0;
  const streamGigante = new ReadableStream({
    pull(controller) {
      chunksLidos++;
      controller.enqueue(new Uint8Array(1024));
    },
  });
  const resComHeader = new Response(streamGigante, { headers: { "Content-Length": "50000" } });
  await assert.rejects(
    () => redeSegura.lerBufferComLimite(resComHeader, 1024),
    redeSegura.PayloadMuitoGrande
  );
  assert.equal(chunksLidos, 0, "com Content-Length excedido nao deve ler nenhum chunk");

  // Caso 2: stream chunked (sem Content-Length) que passa do teto -> aborta logo no 3o chunk
  let chunksStream = 0;
  let cancelado = false;
  const streamChunked = new ReadableStream({
    pull(controller) {
      chunksStream++;
      controller.enqueue(new Uint8Array(600).fill(65));
    },
    cancel() {
      cancelado = true;
    },
  });
  const resChunked = new Response(streamChunked);
  await assert.rejects(
    () => redeSegura.lerTextoComLimite(resChunked, 1000),
    redeSegura.PayloadMuitoGrande
  );
  assert.ok(chunksStream <= 2, `deveria abortar assim que passar de 1000 bytes (leu ${chunksStream} chunks)`);
  assert.equal(cancelado, true, "deve cancelar o reader ao exceder o limite");

  // Caso 3: resposta dentro do limite -> le normalmente
  const okRes = new Response("oferta valida R$ 99");
  assert.equal(await redeSegura.lerTextoComLimite(okRes, 1024), "oferta valida R$ 99");
});

test("AUD-09: lerJsonComLimite bloqueia JSON acima do limite e aceita JSON valido", async () => {
  const grande = new Request("http://127.0.0.1:3000/api/v1/ofertas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texto: "x".repeat(4000) }),
  });
  await assert.rejects(() => redeSegura.lerJsonComLimite(grande, 1024), redeSegura.PayloadMuitoGrande);

  const valido = new Request("http://127.0.0.1:3000/api/v1/ofertas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texto: "ok" }),
  });
  assert.deepEqual(await redeSegura.lerJsonComLimite(valido, 1024), { texto: "ok" });
});

test("AUD-09: downloads no Next.js e lerJson no servico WhatsApp aplicam limites em streaming", () => {
  const marcaSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/marca-dagua.ts"), "utf8");
  assert.match(marcaSrc, /lerBufferComLimite\(/, "marca-dagua.ts deve usar lerBufferComLimite");
  assert.doesNotMatch(marcaSrc, /await res\.arrayBuffer\(\)/, "marca-dagua.ts nao deve usar res.arrayBuffer() sem limite");

  const storySrc = fs.readFileSync(path.join(process.cwd(), "src/lib/arte-story.tsx"), "utf8");
  assert.match(storySrc, /lerBufferComLimite\(/, "arte-story.tsx deve usar lerBufferComLimite");
  assert.doesNotMatch(storySrc, /await res\.arrayBuffer\(\)/, "arte-story.tsx nao deve usar res.arrayBuffer() sem limite");

  const scraperSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/scraper-og.ts"), "utf8");
  assert.match(scraperSrc, /lerTextoComLimite\(/, "scraper-og.ts deve usar lerTextoComLimite");

  const enriqSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/enriquecer-preco.ts"), "utf8");
  assert.match(enriqSrc, /lerTextoComLimite\(/, "enriquecer-preco.ts deve usar lerTextoComLimite");

  const afiSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/afiliado.ts"), "utf8");
  assert.match(afiSrc, /lerTextoComLimite\(/, "afiliado.ts deve usar lerTextoComLimite");

  const coletorSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/coletor.ts"), "utf8");
  assert.match(coletorSrc, /lerTextoComLimite\(/, "coletor.ts deve usar lerTextoComLimite");

  const mwSrc = fs.readFileSync(path.join(process.cwd(), "src/middleware.ts"), "utf8");
  assert.match(mwSrc, /413/, "middleware.ts deve rejeitar Content-Length excessivo com HTTP 413");

  const waSrc = fs.readFileSync(path.join(process.cwd(), "servicos/whatsapp/src/index.ts"), "utf8");
  assert.match(waSrc, /async function lerJson\([^)]*maxBytes/, "lerJson no WhatsApp deve aceitar e impor maxBytes");
  assert.match(waSrc, /413/, "servico WhatsApp deve retornar HTTP 413 em payload excessivo");
  assert.match(waSrc, /server\.requestTimeout\s*=/, "servico WhatsApp deve configurar server.requestTimeout");
});
