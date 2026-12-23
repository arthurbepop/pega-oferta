// O rollback automatico volta o codigo e mantem os envios feitos depois do backup (23/12/2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { executarRollbackDeCodigo } from "../scripts/reinicio-agendado.mjs";

/** Backup com 1 envio e banco atual com 3 (2 depois do backup). */
function montar(t, { migrar = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-rollback-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const backupDir = path.join(tmp, "bkp");
  const dadosDir = path.join(tmp, "dados");
  fs.mkdirSync(path.join(backupDir, "dados"), { recursive: true });
  fs.mkdirSync(dadosDir);
  const banco = path.join(dadosDir, "pega-oferta.db");
  const comBanco = (fn) => { const db = new DatabaseSync(banco); try { return fn(db); } finally { db.close(); } };
  comBanco((db) => db.exec("PRAGMA journal_mode = WAL; PRAGMA user_version = 7; CREATE TABLE envios (id TEXT); INSERT INTO envios VALUES ('antes');"));
  fs.copyFileSync(banco, path.join(backupDir, "dados", "pega-oferta.db"));
  comBanco((db) => db.exec("INSERT INTO envios VALUES ('depois-1'), ('depois-2');"));
  const migra = () => comBanco((db) => db.exec("PRAGMA user_version = 8; ALTER TABLE envios ADD COLUMN nova TEXT;"));
  if (migrar) migra();
  const passos = [];
  return {
    passos, migra,
    envios: () => comBanco((db) => db.prepare("SELECT id FROM envios ORDER BY rowid").all().map((r) => r.id)),
    opcoes: { backupDir, dadosDir, parar: async () => { passos.push("parar"); }, reverterCodigo: () => passos.push("codigo"), subir: () => passos.push("subir") },
  };
}
const TODOS = ["antes", "depois-1", "depois-2"];

test("sem migracao: volta o codigo e preserva os envios posteriores ao backup", async (t) => {
  const c = montar(t);
  assert.equal((await executarRollbackDeCodigo(c.opcoes)).userVersion, 7);
  assert.deepEqual(c.passos, ["parar", "codigo", "subir"]);
  assert.deepEqual(c.envios(), TODOS);
});

test("com migracao: falha com aviso claro, sem parar o bot nem mexer em codigo ou banco", async (t) => {
  const c = montar(t, { migrar: true });
  await assert.rejects(executarRollbackDeCodigo(c.opcoes), /ROLLBACK PARADO: houve migracao do banco \(7 -> 8\)/);
  assert.deepEqual(c.passos, []);
  assert.deepEqual(c.envios(), TODOS);
});

test("migrou enquanto o bot parava: avisa e religa a versao nova", async (t) => {
  const c = montar(t);
  await assert.rejects(executarRollbackDeCodigo({ ...c.opcoes, parar: async () => { c.passos.push("parar"); c.migra(); } }), /houve migracao/);
  assert.deepEqual(c.passos, ["parar", "subir"]);
  assert.deepEqual(c.envios(), TODOS);
});

test("o fluxo automatico nao restaura mais o banco do backup", () => {
  const fonte = fs.readFileSync(path.join(process.cwd(), "scripts/reinicio-agendado.mjs"), "utf8");
  const fluxo = fonte.slice(fonte.indexOf("async function main()"));
  assert.match(fluxo, /executarRollbackDeCodigo\(/);
  assert.doesNotMatch(fluxo, /restaurarBancoDeBackup\(/);
});
