// Teste (Fase 2 — AUD-04 parte 1): PRAGMAs do SQLite (busy_timeout=5000, synchronous=NORMAL) e escrita concorrente entre processos
// Usa PEGA_DADOS_DIR temporario — nunca toca dados/pega-oferta.db.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud04-pragmas-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-04: getDb configura busy_timeout=5000, WAL, synchronous=NORMAL, foreign_keys=ON, temp_store=MEMORY e cache_size=-16000", () => {
  const db = getDb();
  const busy = db.prepare("PRAGMA busy_timeout").get();
  const wal = db.prepare("PRAGMA journal_mode").get();
  const sync = db.prepare("PRAGMA synchronous").get();
  const fk = db.prepare("PRAGMA foreign_keys").get();
  const temp = db.prepare("PRAGMA temp_store").get();
  const cache = db.prepare("PRAGMA cache_size").get();

  assert.equal(busy.timeout, 5000, "busy_timeout deve ser 5000ms");
  assert.equal(String(wal.journal_mode).toLowerCase(), "wal");
  assert.equal(sync.synchronous, 1, "synchronous deve ser 1 (NORMAL)");
  assert.equal(fk.foreign_keys, 1);
  assert.equal(temp.temp_store, 2, "temp_store deve ser 2 (MEMORY)");
  assert.equal(cache.cache_size, -16000);
});

test("AUD-04: escrita concorrente com outro processo segurando lock por 200ms aguarda sem SQLITE_BUSY e preserva integridade", async () => {
  const db = getDb();
  const dbPath = path.join(tmpDir, "pega-oferta.db");

  // Processo filho abre segunda conexao, segura BEGIN IMMEDIATE por 200ms, grava uma chave e commita
  const scriptFilho = `
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(${JSON.stringify(dbPath)});
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec("BEGIN IMMEDIATE;");
    process.stdout.write("LOCKED\\n");
    const fim = Date.now() + 200;
    while (Date.now() < fim) {}
    db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('teste_filho', 'ok_filho') ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run();
    db.exec("COMMIT;");
    db.close();
  `;

  const filho = spawn(process.execPath, ["-e", scriptFilho], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise((resolve, reject) => {
      filho.stdout.once("data", (chunk) => {
        if (String(chunk).includes("LOCKED")) resolve();
      });
      filho.once("error", reject);
      filho.once("exit", (code) => {
        if (code !== 0) reject(new Error(`Filho saiu cedo com codigo ${code}`));
      });
    });

    // Enquanto o filho segura o write lock, o processo principal escreve usando getDb()
    // Sem busy_timeout=5000, isso falha imediatamente com SQLITE_BUSY!
    db.prepare(
      "INSERT INTO configuracoes (chave, valor) VALUES ('teste_pai', 'ok_pai') ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor"
    ).run();
  } finally {
    if (filho.exitCode === null) {
      await new Promise((resolve) => filho.once("close", resolve));
    }
  }

  assert.equal(filho.exitCode, 0);

  const rFilho = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'teste_filho'").get();
  const rPai = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'teste_pai'").get();
  assert.equal(rFilho?.valor, "ok_filho");
  assert.equal(rPai?.valor, "ok_pai");
  const ic = db.prepare("PRAGMA integrity_check").all();
  assert.equal(ic.length, 1);
  assert.equal(ic[0].integrity_check, "ok");
});
