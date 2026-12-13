// Teste de seguranca (Fase 1 — AUD-12): /api/fila mascara awin_api_token e Telegram admin exige codigo de pareamento
// Usa PEGA_DADOS_DIR temporario e mock de globalThis.fetch — zero chamadas externas reais.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud12-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { GET: getFila } = await import("../src/app/api/fila/route.ts");
const operacaoMod = await import("../src/lib/operacao-respostas.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-12: GET /api/fila nunca retorna awin_api_token em texto claro", async () => {
  const tokenFicticio = "awin_token_secreto_teste_987654321";
  salvarConfigOperacao({ awin_api_token: tokenFicticio });

  const res = await getFila();
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.notEqual(json.config.awin_api_token, tokenFicticio, "awin_api_token nao pode vazar em texto claro em /api/fila");
  assert.ok(
    json.config.awin_api_token === "" || json.config.awin_api_token.startsWith("••••"),
    "awin_api_token deve vir mascarado ou omitido"
  );
  assert.equal(JSON.stringify(json).includes(tokenFicticio), false);
});

test("AUD-12: tickOperacaoRespostas nao vincula chat_id sozinho e vincularTelegram rejeita /start sem codigo de pareamento", async () => {
  const db = getDb();
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  db.prepare(`
    INSERT INTO conexoes (id, tipo, nome, marca_id, destino, endpoint, token, instancia, ativa, ultimo_status, criado_em)
    VALUES (?, 'telegram', 'Bot Teste', ?, '@canal', '', '123456:token_ficticio_telegram_teste', '', 1, 'conectada', ?)
  `).run(gerarId("cnx"), marca.id, new Date().toISOString());

  let chamadasFetch = 0;
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    chamadasFetch++;
    const u = String(url);
    if (u.includes("/getUpdates")) {
      return new Response(
        JSON.stringify({
          ok: true,
          result: [
            {
              message: {
                text: "/start",
                chat: { id: 9999999, type: "private", first_name: "Desconhecido" },
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    // 1. tickOperacaoRespostas nunca pode auto-vincular em background
    await operacaoMod.tickOperacaoRespostas();
    assert.equal(chamadasFetch, 0, "tickOperacaoRespostas nao pode chamar getUpdates para auto-vincular chat_id");
    assert.equal(operacaoMod.lerConfigOperacao().chat_id, "", "chat_id nao pode ser preenchido automaticamente");

    // 2. vincularTelegram com apenas '/start' de desconhecido deve recusar e exigir codigo
    assert.equal(typeof operacaoMod.gerarCodigoVinculoTelegram, "function", "deve existir gerador de codigo de pareamento");
    const { codigo } = operacaoMod.gerarCodigoVinculoTelegram();
    assert.ok(codigo && codigo.length >= 12);

    const rSemCodigo = await operacaoMod.vincularTelegram();
    assert.equal(rSemCodigo.ok, false, "estranho mandando /start sem codigo nao pode vincular");
    assert.equal(operacaoMod.lerConfigOperacao().chat_id, "");

    // 3. Apenas a mensagem com '/start <codigo>' vincula o chat do dono
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/getUpdates")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: [
              { message: { text: "/start", chat: { id: 9999999, type: "private", first_name: "Desconhecido" } } },
              { message: { text: `/start ${codigo}`, chat: { id: 1234567, type: "private", first_name: "Dono" } } },
              { message: { text: "/start", chat: { id: 8888888, type: "private", first_name: "OutroEstranho" } } },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const rComCodigo = await operacaoMod.vincularTelegram();
    assert.equal(rComCodigo.ok, true);
    assert.equal(operacaoMod.lerConfigOperacao().chat_id, "1234567");
    assert.equal(operacaoMod.lerConfigOperacao().nome_chat, "Dono");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
