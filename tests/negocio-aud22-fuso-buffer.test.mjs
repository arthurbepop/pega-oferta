// Regressao AUD-22:
// 1) src/lib/fuso.ts unico (diaNoFuso, inicioDoDiaNoFusoISO, parseDataNoFuso, proximaVezAs respeitando agora)
// 2) Fallback thread->simples no Buffer SOMENTE em erro de validacao (nunca em timeout/429/5xx)
// 3) Cota multi-conta do Buffer persistida no SQLite para funcionar no cold-start
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud22-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const cuponsAuto = await import("../src/lib/cupons-auto.ts");
const bufferMod = await import("../src/lib/buffer.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-22: src/lib/fuso.ts existe e calcula dia, inicioDoDia e parseDataNoFuso sem hardcode -03:00", async () => {
  const fuso = await import("../src/lib/fuso.ts");

  // 01:30 UTC de 14/12 ainda e 13/12 22:30 em Sao Paulo
  assert.equal(fuso.diaNoFuso(new Date("2026-12-14T01:30:00.000Z"), "America/Sao_Paulo"), "2026-12-13");
  assert.equal(fuso.diaNoFuso(new Date("2026-12-14T01:30:00.000Z"), "UTC"), "2026-12-14");

  // Meia-noite em Sao Paulo (UTC-3) vs Manaus (UTC-4)
  assert.equal(
    fuso.inicioDoDiaNoFusoISO(new Date("2026-12-13T15:00:00.000Z"), "America/Sao_Paulo"),
    "2026-12-13T03:00:00.000Z"
  );
  assert.equal(
    fuso.inicioDoDiaNoFusoISO(new Date("2026-12-13T15:00:00.000Z"), "America/Manaus"),
    "2026-12-13T04:00:00.000Z"
  );

  // Data sem offset (Promobit/Pechinchou) interpretada no fuso configurado
  assert.equal(fuso.parseDataNoFuso("2026-12-13 10:30:00", "America/Sao_Paulo"), "2026-12-13T13:30:00.000Z");
  // Data ja com offset preservada exatamente
  assert.equal(fuso.parseDataNoFuso("2026-12-13T10:30:00.000Z", "America/Sao_Paulo"), "2026-12-13T10:30:00.000Z");

  // proximaVezAs deve respeitar o parametro `agora` (15:00 UTC = 12:00 BRT -> 14:00 BRT = 17:00 UTC)
  const prox = cuponsAuto.proximaVezAs("14:00", new Date("2026-12-13T15:00:00.000Z"));
  assert.equal(prox, "2026-12-13T17:00:00.000Z");

  // cupons-auto.ts nao deve ter -03:00 hardcoded e buffer.ts nao deve usar toLocaleDateString("sv-SE") sem timeZone
  const srcCupons = fs.readFileSync(path.resolve("src/lib/cupons-auto.ts"), "utf8");
  assert.doesNotMatch(srcCupons, /T00:00:00-03:00/, "cupons-auto.ts nao deve ter offset -03:00 hardcoded");
  const srcBuffer = fs.readFileSync(path.resolve("src/lib/buffer.ts"), "utf8");
  assert.doesNotMatch(srcBuffer, /toLocaleDateString\("sv-SE"\)/, "buffer.ts deve usar diaNoFuso em vez de toLocaleDateString sem timeZone");
});

test("AUD-22: fallback thread->simples no Buffer NAO dispara segundo post em timeout/429/5xx, mas dispara em erro de validacao", async () => {
  const db = getDb();
  const up = db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
  up.run(
    "buffer_contas",
    JSON.stringify([{ id: "conta_1", nome: "Conta 1", chave: "tok_test_buffer_123456789012345", org: "org_1", criado_em: new Date().toISOString() }])
  );
  up.run("x_link_na_resposta", "1");

  const oferta = {
    id: "ofr_buf_1",
    marca_id: "m1",
    fonte_id: null,
    titulo: "Fone Bluetooth JBL Tune 520BT",
    loja: "amazon",
    preco: 199.9,
    preco_antigo: 299.9,
    desconto_pct: 33,
    cupom: "",
    url_original: "https://www.amazon.com.br/dp/B0TESTBUF1",
    url_afiliado: "https://www.amazon.com.br/dp/B0TESTBUF1?tag=teste-20",
    imagem_url: "",
    hash_dedup: "amazon:B0TESTBUF1",
    status: "aprovada",
    cliques: 0,
    exemplo: 0,
    origem_label: "",
    texto_original: "",
    criado_em: new Date().toISOString(),
    enviada_em: null,
  };

  const oldFetch = globalThis.fetch;
  try {
    // Caso 1: Timeout (AbortError) na tentativa de thread -> NAO deve fazer 2a requisicao
    let chamadas = 0;
    globalThis.fetch = async () => {
      chamadas++;
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    };
    const rTimeout = await bufferMod.publicarOfertaNoBuffer("ch_x_1", "twitter", oferta, "msg");
    assert.equal(rTimeout.ok, false);
    assert.equal(chamadas, 1, "Timeout na thread nao pode disparar post simples duplicado");

    // Caso 2: HTTP 500 na tentativa de thread -> NAO deve fazer 2a requisicao
    chamadas = 0;
    globalThis.fetch = async () => {
      chamadas++;
      return new Response("Internal Server Error", { status: 500 });
    };
    const r500 = await bufferMod.publicarOfertaNoBuffer("ch_x_1", "twitter", oferta, "msg");
    assert.equal(r500.ok, false);
    assert.equal(chamadas, 1, "HTTP 500 na thread nao pode disparar post simples duplicado");

    // Caso 3: HTTP 429 na tentativa de thread -> NAO deve fazer 2a requisicao
    chamadas = 0;
    globalThis.fetch = async () => {
      chamadas++;
      return new Response("Too Many Requests", { status: 429 });
    };
    const r429 = await bufferMod.publicarOfertaNoBuffer("ch_x_1", "twitter", oferta, "msg");
    assert.equal(r429.ok, false);
    assert.equal(chamadas, 1, "HTTP 429 na thread nao pode disparar post simples duplicado");

    // Caso 4: Erro explicito de validacao GraphQL na thread -> DEVE fazer fallback para post simples
    chamadas = 0;
    globalThis.fetch = async () => {
      chamadas++;
      if (chamadas === 1) {
        return new Response(
          JSON.stringify({
            errors: [{ message: "Field 'thread' is not defined", extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ data: { createPost: { post: { id: "post_ok", status: "sent" } } } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const rVal = await bufferMod.publicarOfertaNoBuffer("ch_x_1", "twitter", oferta, "msg");
    assert.equal(rVal.ok, true);
    assert.equal(chamadas, 2, "Erro de validacao GraphQL deve acionar fallback para post simples");
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("AUD-22: cota multi-conta do Buffer respeita cota esgotada no cold-start (cacheCanais limpo)", async () => {
  const db = getDb();
  const up = db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
  const agora = new Date().toISOString();
  up.run(
    "buffer_contas",
    JSON.stringify([
      { id: "conta_1", nome: "Conta 1", chave: "tok_conta_1_12345678901234567890", org: "org_1", criado_em: agora },
      { id: "conta_2", nome: "Conta 2", chave: "tok_conta_2_12345678901234567890", org: "org_2", criado_em: agora },
    ])
  );

  const oldFetch = globalThis.fetch;
  try {
    // listarCanaisBuffer descobre ch_c2 -> conta_2, grava cota esgotada pelo header RateLimit real e persiste o mapa no SQLite
    globalThis.fetch = async (_url, init) => {
      const auth = String((init?.headers && init.headers.Authorization) || "");
      const ehConta1 = auth.includes("tok_conta_1");
      const canais = ehConta1
        ? [{ id: "ch_c1", name: "X1", service: "twitter", type: "profile", isLocked: false, isDisconnected: false }]
        : [{ id: "ch_c2", name: "X2", service: "twitter", type: "profile", isLocked: false, isDisconnected: false }];
      const headers = { "Content-Type": "application/json" };
      if (!ehConta1) {
        headers.RateLimit = '"15m";r=0;t=900, "30d";r=0;t=86400';
      }
      return new Response(JSON.stringify({ data: { channels: canais } }), { status: 200, headers });
    };
    await bufferMod.listarCanaisBuffer(true);

    // Simula cold-start limpando o cache em memoria
    assert.equal(typeof bufferMod.limparCacheCanaisBufferParaTeste, "function", "helper de limpeza de cache deve existir");
    bufferMod.limparCacheCanaisBufferParaTeste();

    // Mesmo sem cacheCanais em memoria, cotaLiberaCanal deve encontrar conta_2 pelo mapa persistido e bloquear!
    const sit = bufferMod.cotaLiberaCanal("ch_c2", "twitter");
    assert.equal(sit.ok, false, "No cold-start com 2 contas, cotaLiberaCanal deve bloquear canal cuja conta esgotou cota");
  } finally {
    globalThis.fetch = oldFetch;
  }
});
