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

test("AUD-09: lerTextoTruncadoComLimite le pagina HTML de 5 MB ate o limite, corta sem erro e cancela o restante", async () => {
  assert.equal(
    typeof redeSegura.lerTextoTruncadoComLimite,
    "function",
    "rede-segura.ts deve expor lerTextoTruncadoComLimite para HTML"
  );

  const TOTAL_5MB = 5 * 1024 * 1024;
  const CHUNK_SIZE = 256 * 1024;
  const LIMITE_2MB = 2 * 1024 * 1024;

  // 1. HTML de 5 MB com Content-Length declarado: NAO deve lancar PayloadMuitoGrande
  let enviados1 = 0;
  let cancelado1 = false;
  const html5mb = new ReadableStream({
    pull(controller) {
      if (enviados1 >= TOTAL_5MB) {
        controller.close();
        return;
      }
      const bloco = new Uint8Array(CHUNK_SIZE).fill(enviados1 === 0 ? 60 /* '<' */ : 97 /* 'a' */);
      enviados1 += bloco.byteLength;
      controller.enqueue(bloco);
    },
    cancel() {
      cancelado1 = true;
    },
  });
  const res5mb = new Response(html5mb, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Length": String(TOTAL_5MB) },
  });
  const truncado = await redeSegura.lerTextoTruncadoComLimite(res5mb, LIMITE_2MB);
  assert.equal(Buffer.byteLength(truncado, "utf8"), LIMITE_2MB, "deve retornar exatamente 2 MB truncados");
  assert.ok(truncado.startsWith("<"), "deve preservar o inicio do HTML");
  assert.equal(cancelado1, true, "deve cancelar o restante do stream apos atingir o teto");
  assert.ok(enviados1 < TOTAL_5MB, `nao deveria ler os 5 MB inteiros (leu ${enviados1} bytes)`);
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
  assert.match(scraperSrc, /lerTextoTruncadoComLimite\(/, "scraper-og.ts deve usar lerTextoTruncadoComLimite para HTML");

  const enriqSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/enriquecer-preco.ts"), "utf8");
  assert.match(enriqSrc, /lerTextoTruncadoComLimite\(/, "enriquecer-preco.ts deve usar lerTextoTruncadoComLimite para HTML");

  const afiSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/afiliado.ts"), "utf8");
  assert.match(afiSrc, /lerTextoTruncadoComLimite\(/, "afiliado.ts deve usar lerTextoTruncadoComLimite para HTML");

  const coletorSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/coletor.ts"), "utf8");
  assert.match(coletorSrc, /lerTextoTruncadoComLimite\(/, "coletor.ts deve usar lerTextoTruncadoComLimite para HTML/XML");

  const mwSrc = fs.readFileSync(path.join(process.cwd(), "src/middleware.ts"), "utf8");
  assert.match(mwSrc, /413/, "middleware.ts deve rejeitar Content-Length excessivo com HTTP 413");

  const waSrc = fs.readFileSync(path.join(process.cwd(), "servicos/whatsapp/src/index.ts"), "utf8");
  assert.match(waSrc, /async function lerJson\([^)]*maxBytes/, "lerJson no WhatsApp deve aceitar e impor maxBytes");
  assert.match(waSrc, /413/, "servico WhatsApp deve retornar HTTP 413 em payload excessivo");
  assert.match(waSrc, /server\.requestTimeout\s*=/, "servico WhatsApp deve configurar server.requestTimeout");
});
