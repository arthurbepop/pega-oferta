// Teste (Fase 2 — AUD-04 parte 2): helper withTransaction com BEGIN IMMEDIATE, ROLLBACK e SAVEPOINT aninhado
// Usa PEGA_DADOS_DIR temporario — nunca toca dados/pega-oferta.db.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud04-txn-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const dbMod = await import("../src/lib/db.ts");
const { getDb } = dbMod;

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-04: withTransaction persiste em sucesso e faz rollback integral em caso de erro", () => {
  assert.equal(typeof dbMod.withTransaction, "function", "db.ts deve exportar withTransaction(db, fn)");
  const db = getDb();

  // Sucesso: grava duas chaves atomicamente e devolve o retorno
  const ret = dbMod.withTransaction(db, () => {
    db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_a', '1')").run();
    db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_b', '2')").run();
    return "ok_commit";
  });
  assert.equal(ret, "ok_commit");
  assert.equal(db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_a'").get()?.valor, "1");
  assert.equal(db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_b'").get()?.valor, "2");

  // Erro no meio: rollback completo (nenhuma chave parcial pode sobrar)
  assert.throws(() => {
    dbMod.withTransaction(db, () => {
      db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_parcial', 'nao_pode_ficar')").run();
      throw new Error("falha simulada no meio da transacao");
    });
  }, /falha simulada/);

  assert.equal(
    db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_parcial'").get(),
    undefined,
    "escrita anterior ao erro deve ter sido desfeita pelo ROLLBACK"
  );
});

test("AUD-04: withTransaction aninhado usa SAVEPOINT (falha interna tratada nao perde a transacao externa)", () => {
  const db = getDb();
  dbMod.withTransaction(db, () => {
    db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_externa', 'ok')").run();
    try {
      dbMod.withTransaction(db, () => {
        db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_interna_falha', 'desfazer')").run();
        throw new Error("erro interno");
      });
    } catch {
      /* erro interno tratado: transacao externa segue */
    }
    dbMod.withTransaction(db, () => {
      db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('txn_interna_ok', 'sim')").run();
    });
  });

  assert.equal(db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_externa'").get()?.valor, "ok");
  assert.equal(db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_interna_falha'").get(), undefined);
  assert.equal(db.prepare("SELECT valor FROM configuracoes WHERE chave = 'txn_interna_ok'").get()?.valor, "sim");
});
