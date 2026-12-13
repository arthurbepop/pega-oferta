// Teste (Fase 2 — AUD-05): comprova via EXPLAIN QUERY PLAN em copia isolada do banco real que as consultas quentes usam indices
// NUNCA toca dados/pega-oferta.db — trabalha exclusivamente sobre copia temporaria do backup.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud05-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { aplicarMigracoes, VERSAO_SCHEMA } = await import("../src/lib/migrations.ts");

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function abrirCopiaBackup() {
  const backupsDir = path.join(process.cwd(), "dados", "backups");
  const pastas = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(backupsDir, d.name, "dados", "pega-oferta.db")))
    .map((d) => d.name)
    .sort();
  const origem = path.join(backupsDir, pastas[pastas.length - 1], "dados", "pega-oferta.db");
  const destino = path.join(tmpDir, `copia-planos-${Date.now()}.db`);
  fs.copyFileSync(origem, destino);
  const db = new DatabaseSync(destino);
  db.exec("PRAGMA busy_timeout = 5000;");
  return db;
}

function plano(db, sql, ...params) {
  return db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...params)
    .map((r) => String(r.detail))
    .join(" | ");
}

test("AUD-05: migracao v2 cria indices justificados e elimina full-table scans nas consultas reais", () => {
  const db = abrirCopiaBackup();
  try {
    aplicarMigracoes(db);
    assert.ok(VERSAO_SCHEMA >= 2, `VERSAO_SCHEMA deve ser >= 2 com a migracao de indices, recebido ${VERSAO_SCHEMA}`);

    const consultas = [
      {
        nome: "envios por oferta+destino+status (grupos.ts:632)",
        sql: "SELECT status, detalhe, criado_em FROM envios WHERE oferta_id = ? AND destino = ? AND status IN ('enviado','simulado','erro') ORDER BY criado_em DESC LIMIT 1",
        args: ["ofr_x", "120363414930467207@g.us"],
        espera: /USING INDEX idx_envios_oferta_destino_status/,
        semTempSort: true,
      },
      {
        nome: "envios por canal+status+data (disparador.ts:156)",
        sql: "SELECT MAX(criado_em) FROM envios WHERE status IN ('enviado','simulado') AND canal = ?",
        args: ["whatsapp_baileys"],
        espera: /USING COVERING INDEX idx_envios_canal_status_criado/,
      },
      {
        nome: "envios recentes /api/fila (api/fila/route.ts:12)",
        sql: "SELECT id FROM envios ORDER BY criado_em DESC LIMIT 100",
        args: [],
        espera: /USING (?:COVERING )?INDEX idx_envios_criado/,
        semTempSort: true,
      },
      {
        nome: "ofertas por url_original (coletor.ts:137)",
        sql: "SELECT id FROM ofertas WHERE url_original = ? LIMIT 1",
        args: ["https://www.amazon.com.br/dp/B0TEST"],
        espera: /USING (?:COVERING )?INDEX idx_ofertas_url_original/,
      },
      {
        nome: "ofertas pendentes de nicho (grupos.ts:427)",
        sql: "SELECT id FROM ofertas WHERE nichos IS NULL LIMIT 2000",
        args: [],
        espera: /USING (?:COVERING )?INDEX idx_ofertas_nichos_null/,
      },
      {
        nome: "ofertas por titulo normalizado (coletor.ts:153)",
        sql: "SELECT id FROM ofertas WHERE LOWER(TRIM(titulo)) = ? AND criado_em >= ? LIMIT 1",
        args: ["mouse teste", "2026-12-12T00:00:00.000Z"],
        espera: /USING (?:COVERING )?INDEX idx_ofertas_titulo_lower/,
      },
      {
        nome: "historico_precos cobrindo preco+data (contexto-nota.ts:22)",
        sql: "SELECT preco, criado_em FROM historico_precos WHERE hash_dedup = ? AND criado_em >= ? ORDER BY criado_em DESC LIMIT 500",
        args: ["amazon:B0TEST", "2026-09-01T00:00:00.000Z"],
        espera: /USING COVERING INDEX idx_hist_hash_criado_preco/,
        semTempSort: true,
      },
      {
        nome: "grupo_esteira por jid+status ordenado por atualizado_em (grupos.ts:689)",
        sql: "SELECT oferta_id FROM grupo_esteira WHERE jid = ? AND status = ? ORDER BY atualizado_em DESC LIMIT 60",
        args: ["120363414930467207@g.us", "enviada"],
        espera: /USING (?:COVERING )?INDEX idx_esteira_jid_status_att/,
        semTempSort: true,
      },
      {
        nome: "grupo_esteira por oferta_id (grupos.ts:1104 / enriquecer-preco.ts:114)",
        sql: "SELECT jid, status FROM grupo_esteira WHERE oferta_id = ?",
        args: ["ofr_x"],
        espera: /USING (?:COVERING )?INDEX idx_esteira_oferta/,
      },
      {
        nome: "cupons_auto agendados (cupons-auto.ts:289)",
        sql: "SELECT * FROM cupons_auto WHERE status = 'agendado' AND libera_em <= ? ORDER BY libera_em LIMIT 1",
        args: ["2026-12-13T05:00:00.000Z"],
        espera: /USING INDEX idx_cupons_auto_agendado/,
        semTempSort: true,
      },
      {
        nome: "cliques dedup 30s (link-proprio.ts:189)",
        sql: "SELECT 1 FROM cliques WHERE codigo = ? AND visitante = ? AND criado_em >= ? LIMIT 1",
        args: ["abc123", "vis1", "2026-12-13T00:00:00.000Z"],
        espera: /USING COVERING INDEX idx_cliques_codigo_vis_data/,
      },
      {
        nome: "automacao_log recentes (api/automacao/route.ts:16)",
        sql: "SELECT id FROM automacao_log ORDER BY criado_em DESC LIMIT 15",
        args: [],
        espera: /USING (?:COVERING )?INDEX idx_automacao_log_criado/,
        semTempSort: true,
      },
    ];

    for (const c of consultas) {
      const p = plano(db, c.sql, ...c.args);
      assert.match(p, c.espera, `Consulta "${c.nome}" nao usou o indice esperado. Plano: ${p}`);
      if (c.semTempSort) {
        assert.doesNotMatch(p, /USE TEMP B-TREE FOR ORDER BY/, `Consulta "${c.nome}" ainda faz temp sort. Plano: ${p}`);
      }
    }

    const ic = db.prepare("PRAGMA integrity_check").all();
    assert.equal(ic.length, 1);
    assert.equal(ic[0].integrity_check, "ok");
  } finally {
    db.close();
  }
});
