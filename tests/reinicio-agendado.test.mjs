// Testes unitarios do script de reinicio agendado (sem tocar servicos ou banco real)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  criarSanitizador,
  detectarErrosCriticosNoLog,
  inspecionarSqlite,
  montarEnvComNode,
  parseArgs,
  restaurarBancoDeBackup,
  subirServicosDetached,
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

    // Cria banco de backup valido (user_version = 0, tabela fontes)
    const dbBkp = new DatabaseSync(path.join(backupDir, "dados", "pega-oferta.db"));
    dbBkp.exec("CREATE TABLE fontes (id TEXT, ativa INTEGER, ultima_coleta TEXT);");
    dbBkp.exec("INSERT INTO fontes VALUES ('f1', 1, '2026-12-13T12:00:00.000Z');");
    dbBkp.close();

    // Simula banco ativo com user_version = 2 e arquivos -wal/-shm residuais
    const dbAtivo = new DatabaseSync(path.join(dadosDir, "pega-oferta.db"));
    dbAtivo.exec("PRAGMA user_version = 2; CREATE TABLE x (a INT);");
    dbAtivo.close();
    fs.writeFileSync(path.join(dadosDir, "pega-oferta.db-wal"), "lixo-wal");
    fs.writeFileSync(path.join(dadosDir, "pega-oferta.db-shm"), "lixo-shm");

    const info = restaurarBancoDeBackup(backupDir, dadosDir);
    assert.equal(info.integridadeOk, true);
    assert.equal(info.userVersion, 0);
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

test("reinicio-agendado: parseArgs respeita padroes de seguranca e flags CLI", () => {
  const padrao = parseArgs([]);
  assert.equal(padrao.dryRun, false);
  assert.equal(padrao.branchEsperada, "estabilizacao");
  assert.equal(padrao.commitBase, "9223592");
  assert.equal(padrao.rollbackCommit, "58bce42");

  const custom = parseArgs(["--dry-run", "--esperado-commit", "abc1234", "--timeout-gracioso-ms", "15000"]);
  assert.equal(custom.dryRun, true);
  assert.equal(custom.esperadoCommit, "abc1234");
  assert.equal(custom.timeoutGraciosoMs, 15000);
});

test("reinicio-agendado: montarEnvComNode preserva chave Path do Windows sem duplicar PATH e mantem system32", () => {
  const baseWin = { Path: "C:\\Windows\\system32;C:\\Windows", SystemRoot: "C:\\Windows" };
  const env1 = montarEnvComNode(baseWin, "C:\\Program Files\\nodejs");
  const chavesPath = Object.keys(env1).filter((k) => k.toLowerCase() === "path");
  assert.deepEqual(chavesPath, ["Path"], "nao deve criar chave PATH duplicada quando Path ja existe");
  assert.ok(env1.Path.includes("C:\\Windows\\system32"), "deve preservar C:\\Windows\\system32");
  assert.ok(env1.Path.startsWith("C:\\Program Files\\nodejs" + path.delimiter), "deve incluir pasta do node");

  // Nao duplica se nodeDir ja estiver presente (case-insensitive)
  const env2 = montarEnvComNode({ Path: "c:\\program files\\nodejs;C:\\Windows\\system32" }, "C:\\Program Files\\nodejs");
  assert.equal(env2.Path, "c:\\program files\\nodejs;C:\\Windows\\system32");

  // Em ambiente com PATH maiusculo (Linux/CI), mantem PATH
  const envUnix = montarEnvComNode({ PATH: "/usr/bin:/bin" }, "/usr/local/bin");
  assert.deepEqual(Object.keys(envUnix).filter((k) => k.toLowerCase() === "path"), ["PATH"]);
  assert.ok(envUnix.PATH.includes("/usr/bin"));
});

test("reinicio-agendado: subirServicosDetached aguarda evento spawn, retorna PID valido e grava log", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-spawn-test-"));
  const logArq = path.join(tmp, "out.log");
  const logs = [];
  try {
    const pid = await subirServicosDetached(tmp, logArq, (m) => logs.push(m), "echo spawn-ok-teste");
    assert.ok(Number.isInteger(pid) && pid > 0, "deve retornar PID inteiro valido");
    assert.ok(logs.some((l) => l.includes(`PID=${pid}`)));
    // Aguarda breve escrita do echo
    for (let i = 0; i < 20; i++) {
      if (fs.existsSync(logArq) && fs.readFileSync(logArq, "utf8").includes("spawn-ok-teste")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(fs.readFileSync(logArq, "utf8"), /spawn-ok-teste/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
