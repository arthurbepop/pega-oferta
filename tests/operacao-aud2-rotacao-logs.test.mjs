// Segunda auditoria (Item 4): Rotacao semanal de bot-runtime.log, vigia.log e backup-diario.log, mantendo 4
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("Auditoria 2.4: rotacao semanal arquiva bot-runtime.log, vigia.log e backup-diario.log, trunca original e mantem 4", async () => {
  const mod = await import("../scripts/rotacao-logs.mjs");
  assert.equal(typeof mod.rotacionarLogsSemanais, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud2-logs-"));
  try {
    // Cria 5 arquivos antigos de bot-runtime + logs atuais + 1 log de reinicio (nao deve ser tocado)
    for (const d of ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"]) {
      fs.writeFileSync(path.join(tmp, `bot-runtime-${d}.log`), `velho-${d}`);
    }
    fs.writeFileSync(path.join(tmp, "bot-runtime.log"), "linha-runtime-atual\n");
    fs.writeFileSync(path.join(tmp, "vigia.log"), "linha-vigia-atual\n");
    fs.writeFileSync(path.join(tmp, "backup-diario.log"), "linha-backup-atual\n");
    fs.writeFileSync(path.join(tmp, "reinicio-real-2026-12-13_11-32-42.log"), "nao-remover");

    const domingo = new Date("2026-12-13T06:00:00.000Z"); // 03:00 BRT domingo
    const res = mod.rotacionarLogsSemanais(tmp, { agora: domingo, manter: 4 });

    assert.equal(res.rotacionados.length, 3);
    assert.ok(fs.existsSync(path.join(tmp, "bot-runtime-2026-12-13.log")));
    assert.equal(fs.readFileSync(path.join(tmp, "bot-runtime-2026-12-13.log"), "utf8"), "linha-runtime-atual\n");
    assert.equal(fs.statSync(path.join(tmp, "bot-runtime.log")).size, 0, "log ativo deve ser truncado apos copia");
    assert.equal(fs.statSync(path.join(tmp, "vigia.log")).size, 0);
    assert.equal(fs.statSync(path.join(tmp, "backup-diario.log")).size, 0);

    // Deve manter exatamente 4 arquivados de bot-runtime (os 4 mais recentes: 11-15, 11-22, 11-29, 12-13)
    const arquivadosBot = fs.readdirSync(tmp).filter((n) => /^bot-runtime-\d{4}-\d{2}-\d{2}\.log$/.test(n)).sort();
    assert.deepEqual(arquivadosBot, [
      "bot-runtime-2026-11-15.log",
      "bot-runtime-2026-11-22.log",
      "bot-runtime-2026-11-29.log",
      "bot-runtime-2026-12-13.log",
    ]);
    assert.ok(fs.existsSync(path.join(tmp, "reinicio-real-2026-12-13_11-32-42.log")), "log de reinicio nao pode ser tocado");

    // Na terca-feira seguinte (2 dias depois), NAO rotaciona de novo
    fs.writeFileSync(path.join(tmp, "vigia.log"), "nova-linha-terca\n");
    const terca = new Date("2026-12-15T06:00:00.000Z");
    const resTerca = mod.rotacionarLogsSemanais(tmp, { agora: terca, manter: 4 });
    assert.equal(resTerca.rotacionados.length, 0);
    assert.equal(fs.readFileSync(path.join(tmp, "vigia.log"), "utf8"), "nova-linha-terca\n");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
