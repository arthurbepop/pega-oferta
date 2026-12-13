// Fase 5 (Item 5): Retencao em modo relatorio (AUD-17, sem apagar nada) + parar de gravar envios 'bloqueado' repetidos
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-aud17-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { checarTravas } = await import("../src/lib/disparador.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("Fase 5.5 (AUD-17): checarTravas nao grava envios 'bloqueado' repetidos quando limite diario e atingido", () => {
  const db = getDb();
  salvarConfigOperacao({
    modo_teste: false,
    horario_inicio: "00:00",
    horario_fim: "23:59",
    limite_diario: 1,
    limite_telegram: 1,
    intervalo_segundos: 0,
  });

  // Simula 1 envio feito hoje no WhatsApp (atingindo limite_diario = 1)
  db.prepare(
    "INSERT INTO envios (id, oferta_id, canal, destino, mensagem, status, detalhe, criado_em) VALUES (?, 'ofr_x', 'whatsapp_baileys', '120363@g.us', 'm', 'enviado', 'ok', ?)"
  ).run(gerarId("env"), new Date().toISOString());

  // Chama checarTravas 10 vezes seguidas (como o loop de 20s faz)
  for (let i = 0; i < 10; i++) {
    const r = checarTravas(`ofr_${i}`, "msg", ["120363@g.us"]);
    assert.equal(r?.status, "bloqueado");
  }

  const totalBloqueados = db.prepare("SELECT COUNT(*) AS n FROM envios WHERE status = 'bloqueado'").get().n;
  assert.ok(
    totalBloqueados <= 1,
    `Nao deve gravar linhas 'bloqueado' repetidas no mesmo dia (gravou ${totalBloqueados})`
  );
});

test("Fase 5.5 (AUD-17): retencao-relatorio conta registros elegiveis sem apagar nenhum dado e formata resumo semanal", async () => {
  const ret = await import("../src/lib/retencao-relatorio.ts");
  assert.equal(typeof ret.gerarRelatorioRetencao, "function");
  assert.equal(typeof ret.formatarRelatorioRetencaoHtml, "function");
  assert.equal(typeof ret.tickRelatorioRetencaoSemanal, "function");

  const db = getDb();
  const ha120d = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const hoje = new Date().toISOString();

  // Insere registros antigos e recentes em automacao_log e envios
  db.prepare(
    "INSERT INTO automacao_log (id, ofertas_coletadas, monitores_checados, alertas_disparados, envios_feitos, detalhe, criado_em) VALUES (?, 0, 0, 0, 0, 'antigo', ?)"
  ).run(gerarId("log"), ha120d);
  db.prepare(
    "INSERT INTO automacao_log (id, ofertas_coletadas, monitores_checados, alertas_disparados, envios_feitos, detalhe, criado_em) VALUES (?, 0, 0, 0, 0, 'hoje', ?)"
  ).run(gerarId("log"), hoje);

  const antesLog = db.prepare("SELECT COUNT(*) AS n FROM automacao_log").get().n;
  const dados = ret.gerarRelatorioRetencao();
  const depoisLog = db.prepare("SELECT COUNT(*) AS n FROM automacao_log").get().n;

  // Modo relatorio puro: ZERO registros apagados!
  assert.equal(depoisLog, antesLog, "gerarRelatorioRetencao nunca pode apagar dados");
  const itemLog = dados.itens.find((i) => i.tabela === "automacao_log");
  assert.ok(itemLog && itemLog.elegiveis >= 1, "deve contabilizar automacao_log antigo como elegivel");

  const html = ret.formatarRelatorioRetencaoHtml(dados);
  assert.match(html, /nenhum dado foi apagado/i);
  assert.match(html, /automacao_log/);

  // Confirma que retencao-relatorio.ts nao contem nenhum DELETE/DROP/VACUUM
  const srcRet = fs.readFileSync(path.resolve("src/lib/retencao-relatorio.ts"), "utf8");
  assert.doesNotMatch(srcRet, /\b(DELETE\s+FROM|DROP\s+TABLE|VACUUM)\b/i, "modo relatorio nao pode conter DELETE/DROP/VACUUM");

  // Confirma registro semanal em instrumentation-node.ts
  const srcInstr = fs.readFileSync(path.resolve("src/instrumentation-node.ts"), "utf8");
  assert.match(srcInstr, /tickRelatorioRetencaoSemanal/);
});
