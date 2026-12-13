// Teste (Fase 2 — AUD-16): migracoes versionadas centralizadas (PRAGMA user_version) em banco novo e em copia do banco real
// NUNCA altera dados/pega-oferta.db — trabalha apenas em copias dentro de os.tmpdir().
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud16-"));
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

const TODAS_25_TABELAS = [
  "api_tokens",
  "automacao_log",
  "cliques",
  "cliques_cascata",
  "comentarios_ia",
  "conexoes",
  "configuracoes",
  "crm_contatos",
  "cupons",
  "cupons_auto",
  "envios",
  "fontes",
  "grupo_esteira",
  "grupos_auto",
  "grupos_cascata",
  "historico_precos",
  "links_curtos",
  "marcas",
  "monitores_preco",
  "ofertas",
  "preco_loja",
  "rastreio_destinos",
  "telegram_publico",
  "usuarios",
  "vendas",
];

test("AUD-16: chamar apenas getDb() em banco novo cria todas as 25 tabelas, colunas historicas e avanca PRAGMA user_version", () => {
  const db = getDb();
  const tabelas = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);

  for (const t of TODAS_25_TABELAS) {
    assert.ok(tabelas.includes(t), `Tabela ausente apos getDb(): ${t}`);
  }
  assert.ok(tabelas.length >= TODAS_25_TABELAS.length);

  const colsOfertas = new Set(db.prepare("PRAGMA table_info('ofertas')").all().map((r) => r.name));
  assert.ok(colsOfertas.has("origem_label"), "ofertas.origem_label deve existir desde getDb()");
  assert.ok(colsOfertas.has("nichos"), "ofertas.nichos deve existir desde getDb()");

  const colsFontes = new Set(db.prepare("PRAGMA table_info('fontes')").all().map((r) => r.name));
  assert.ok(colsFontes.has("nicho"), "fontes.nicho deve existir desde getDb()");

  const colsGrupos = new Set(db.prepare("PRAGMA table_info('grupos_auto')").all().map((r) => r.name));
  for (const c of ["lojas", "preco_min", "preco_max", "intervalo_envio_min", "ultimo_envio", "espelhos", "por_ciclo"]) {
    assert.ok(colsGrupos.has(c), `grupos_auto.${c} deve existir desde getDb()`);
  }

  const ver = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(ver >= 1, `PRAGMA user_version deve ser >= 1, recebido ${ver}`);
});

test("AUD-16: ensaio das migracoes versionadas em copia isolada do backup real preserva 100% dos registros e e idempotente", async () => {
  const migrationsMod = await import("../src/lib/migrations.ts");
  assert.equal(typeof migrationsMod.aplicarMigracoes, "function");

  // Encontra o backup mais recente em dados/backups (sem tocar no banco ativo)
  const backupsDir = path.join(process.cwd(), "dados", "backups");
  const pastas = fs.existsSync(backupsDir)
    ? fs
        .readdirSync(backupsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(backupsDir, d.name, "dados", "pega-oferta.db")))
        .map((d) => d.name)
        .sort()
    : [];
  assert.ok(pastas.length > 0, "Backup real necessario para ensaio de migracao em copia");

  const origemBackup = path.join(backupsDir, pastas[pastas.length - 1], "dados", "pega-oferta.db");
  const copiaPath = path.join(tmpDir, "ensaio-copia-real.db");
  fs.copyFileSync(origemBackup, copiaPath);

  const dbCopia = new DatabaseSync(copiaPath);
  try {
    dbCopia.exec("PRAGMA busy_timeout = 5000;");
    const contarTudo = () => {
      const res = {};
      for (const t of TODAS_25_TABELAS) {
        res[t] = dbCopia.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
      }
      return res;
    };

    const antes = contarTudo();
    const aplicadas1 = migrationsMod.aplicarMigracoes(dbCopia);
    assert.ok(aplicadas1.length >= 1, "primeira execucao deve aplicar migracoes pendentes");
    const depois1 = contarTudo();
    assert.deepEqual(depois1, antes, "migracao jamais pode apagar ou alterar contagem de registros existentes");

    // Idempotencia: segunda execucao nao aplica nada
    const aplicadas2 = migrationsMod.aplicarMigracoes(dbCopia);
    assert.deepEqual(aplicadas2, [], "segunda execucao deve ser no-op (idempotente)");
    assert.equal(dbCopia.prepare("PRAGMA user_version").get().user_version, migrationsMod.VERSAO_SCHEMA);

    const ic = dbCopia.prepare("PRAGMA integrity_check").all();
    assert.equal(ic.length, 1);
    assert.equal(ic[0].integrity_check, "ok");
  } finally {
    dbCopia.close();
  }
});

test("AUD-16: falha dentro de uma migracao faz rollback completo e nao avanca PRAGMA user_version", async () => {
  const migrationsMod = await import("../src/lib/migrations.ts");
  const dbFalha = new DatabaseSync(path.join(tmpDir, "ensaio-rollback.db"));
  try {
    dbFalha.exec("CREATE TABLE t_ok (id TEXT PRIMARY KEY);");
    assert.throws(() => {
      migrationsMod.executarMigracoes(dbFalha, [
        {
          versao: 1,
          nome: "mig_com_falha",
          aplicar: (d) => {
            d.exec("INSERT INTO t_ok (id) VALUES ('parcial');");
            throw new Error("erro forjado na migracao");
          },
        },
      ]);
    }, /erro forjado/);

    assert.equal(dbFalha.prepare("PRAGMA user_version").get().user_version, 0, "user_version nao pode avancar em falha");
    assert.equal(dbFalha.prepare("SELECT COUNT(*) AS n FROM t_ok").get().n, 0, "escritas da migracao com erro devem sofrer rollback");
  } finally {
    dbFalha.close();
  }
});
