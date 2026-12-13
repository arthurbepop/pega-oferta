// Testes unitarios do script de reinicio agendado (sem tocar servicos ou banco real)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { VERSAO_SCHEMA } from "../src/lib/migrations.ts";
import {
  TAREFA_BOT_PADRAO,
  criarSanitizador,
  detectarErrosCriticosNoLog,
  inspecionarSqlite,
  montarComandoSchtasks,
  parseArgs,
  restaurarBancoDeBackup,
  versaoSchemaAtual,
} from "../scripts/reinicio-agendado.mjs";

test("reinicio-agendado: sanitizador remove segredos literais, tokens Telegram, Bearer e po_live_", () => {
  const segredoFalso = "segredo_interno_super_secreto_123456";
  const tokenBotFalso = "123456789:AAFakeTokenValueForTestingOnly999";
  const sanitizar = criarSanitizador([segredoFalso, tokenBotFalso]);

  const bruto = [
    `header=${segredoFalso}`,
    `url=https://api.telegram.org/bot${tokenBotFalso}/sendMessage`,
    "Authorization: Bearer abc.def.ghi",
    "chave=po_live_999888777",
    "token=meu_segredo_extra",
  ].join(" | ");

  const limpo = sanitizar(bruto);
  assert.ok(!limpo.includes(segredoFalso), "segredo literal nao pode aparecer no log");
  assert.ok(!limpo.includes(tokenBotFalso), "token do bot nao pode aparecer no log");
  assert.ok(!limpo.includes("abc.def.ghi"), "Bearer nao pode aparecer no log");
  assert.ok(!limpo.includes("po_live_999888777"), "po_live_ nao pode aparecer no log");
  assert.ok(!limpo.includes("meu_segredo_extra"), "token= nao pode aparecer no log");
  assert.match(limpo, /<redacted>/);
});

test("reinicio-agendado: detector de log sinaliza SQLITE_BUSY e EnderecoBloqueado em loja legitima, mas ignora ruido", () => {
  const logLimpo = [
    " ✓ Ready in 2.3s",
    "[coletor-20s] +3 novas ofertas (12 duplicadas barradas)",
    "EnderecoBloqueado: Endereco local/privado bloqueado: http://127.0.0.1/spam",
  ].join("\n");
  assert.deepEqual(detectarErrosCriticosNoLog(logLimpo), []);

  const logComErro = [
    " ✓ Ready in 2.3s",
    "Error: SQLITE_BUSY: database is locked",
    "EnderecoBloqueado: Endereco local/privado bloqueado: https://www.amazon.com.br/dp/B0001",
  ].join("\n");
  const achados = detectarErrosCriticosNoLog(logComErro);
  assert.equal(achados.length, 2);
  assert.match(achados[0], /SQLITE_BUSY/);
  assert.match(achados[1], /amazon\.com\.br/);
});

test("reinicio-agendado: restaurarBancoDeBackup limpa -wal/-shm, restaura banco integro e recusa backup corrompido", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-reinicio-test-"));
  try {
    const backupDir = path.join(tmp, "bkp");
    const dadosDir = path.join(tmp, "dados");
    fs.mkdirSync(path.join(backupDir, "dados"), { recursive: true });
    fs.mkdirSync(dadosDir, { recursive: true });

    // Cria banco de backup valido (user_version = 2, tabela fontes)
    const dbBkp = new DatabaseSync(path.join(backupDir, "dados", "pega-oferta.db"));
    dbBkp.exec("PRAGMA user_version = 2; CREATE TABLE fontes (id TEXT, ativa INTEGER, ultima_coleta TEXT);");
    dbBkp.exec("INSERT INTO fontes VALUES ('f1', 1, '2026-12-13T12:00:00.000Z');");
    dbBkp.close();

    // Simula banco ativo com user_version = 3 e arquivos -wal/-shm residuais
    const dbAtivo = new DatabaseSync(path.join(dadosDir, "pega-oferta.db"));
    dbAtivo.exec("PRAGMA user_version = 3; CREATE TABLE x (a INT);");
    dbAtivo.close();
    fs.writeFileSync(path.join(dadosDir, "pega-oferta.db-wal"), "lixo-wal");
    fs.writeFileSync(path.join(dadosDir, "pega-oferta.db-shm"), "lixo-shm");

    const info = restaurarBancoDeBackup(backupDir, dadosDir);
    assert.equal(info.integridadeOk, true);
    assert.equal(info.userVersion, 2);
    assert.equal(info.ultimaColeta, "2026-12-13T12:00:00.000Z");
    assert.equal(fs.existsSync(path.join(dadosDir, "pega-oferta.db-wal")), false, "-wal deve ser removido");
    assert.equal(fs.existsSync(path.join(dadosDir, "pega-oferta.db-shm")), false, "-shm deve ser removido");

    // Backup corrompido deve falhar sem sobrescrever o banco atual
    const bkpRuim = path.join(tmp, "bkp-ruim");
    fs.mkdirSync(path.join(bkpRuim, "dados"), { recursive: true });
    fs.writeFileSync(path.join(bkpRuim, "dados", "pega-oferta.db"), "nao-e-sqlite-valido");
    assert.throws(() => restaurarBancoDeBackup(bkpRuim, dadosDir));
    assert.equal(inspecionarSqlite(path.join(dadosDir, "pega-oferta.db")).integridadeOk, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("reinicio-agendado: usa VERSAO_SCHEMA de migrations.ts, controla bot via schtasks (sem spawn filho) e faz git pull da main", () => {
  assert.equal(versaoSchemaAtual(), VERSAO_SCHEMA);
  assert.ok(VERSAO_SCHEMA >= 3);

  const padrao = parseArgs([]);
  assert.equal(padrao.dryRun, false);
  assert.equal(padrao.branchEsperada, "main");
  assert.equal(padrao.tarefaBot, TAREFA_BOT_PADRAO);
  assert.equal(padrao.semPull, false);
  assert.equal(padrao.permitirParado, false);

  assert.deepEqual(montarComandoSchtasks("end"), { cmd: "schtasks.exe", args: ["/End", "/TN", "PegaOferta-Bot"] });
  assert.deepEqual(montarComandoSchtasks("run"), { cmd: "schtasks.exe", args: ["/Run", "/TN", "PegaOferta-Bot"] });
  assert.deepEqual(montarComandoSchtasks("query"), { cmd: "schtasks.exe", args: ["/Query", "/TN", "PegaOferta-Bot"] });

  const src = fs.readFileSync(path.join(process.cwd(), "scripts/reinicio-agendado.mjs"), "utf8");
  assert.match(src, /from "\.\.\/src\/lib\/migrations\.ts"/, "deve importar VERSAO_SCHEMA de migrations.ts");
  assert.match(src, /infoDb\.userVersion < versaoSchemaEsperada/, "deve validar user_version >= VERSAO_SCHEMA");
  assert.match(src, /"pull", "--ff-only", "origin"/, "deve fazer git pull da main antes de reiniciar");
  assert.doesNotMatch(src, /spawn\(/, "nao deve subir o bot como processo filho com spawn()");
});
