// Fase 5 (Item 2): Backup diario com rotacao (7 diarios + 4 semanais) sem tocar backups manuais
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("Fase 5.2: rotacionarBackupsLocais mantem 7 diarios + 4 semanais e preserva backups manuais e logs", async () => {
  const mod = await import("../scripts/backup-diario.mjs");
  assert.equal(typeof mod.rotacionarBackupsLocais, "function");
  assert.equal(typeof mod.precisaCriarSemanal, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-bkp-"));
  try {
    // Cria 10 diarios, 6 semanais e 2 pastas/arquivos que NAO devem ser tocados
    for (let d = 1; d <= 10; d++) {
      const dd = String(d).padStart(2, "0");
      fs.mkdirSync(path.join(tmp, `diario-2026-12-${dd}_03-00-00`), { recursive: true });
    }
    for (let s = 1; s <= 6; s++) {
      const dd = String(s * 3).padStart(2, "0");
      fs.mkdirSync(path.join(tmp, `semanal-2026-11-${dd}`), { recursive: true });
    }
    fs.mkdirSync(path.join(tmp, "pre-fase3"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "pre-reinicio-2026-12-01_00-00-00"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "bot-runtime.log"), "ok", "utf8");

    const res = mod.rotacionarBackupsLocais(tmp, { manterDiarios: 7, manterSemanais: 4 });
    assert.equal(res.diariosRemovidos.length, 3);
    assert.equal(res.semanaisRemovidos.length, 2);

    const restantes = fs.readdirSync(tmp);
    const diarios = restantes.filter((n) => n.startsWith("diario-")).sort();
    const semanais = restantes.filter((n) => n.startsWith("semanal-")).sort();
    assert.equal(diarios.length, 7);
    assert.equal(diarios[0], "diario-2026-12-04_03-00-00");
    assert.equal(diarios[6], "diario-2026-12-10_03-00-00");
    assert.equal(semanais.length, 4);
    assert.equal(semanais[0], "semanal-2026-11-09");
    assert.equal(semanais[3], "semanal-2026-11-18");

    // Backups manuais e logs intactos
    assert.ok(restantes.includes("pre-fase3"), "backup manual pre-fase3 nunca pode ser removido");
    assert.ok(restantes.includes("pre-reinicio-2026-12-01_00-00-00"), "pre-reinicio nunca pode ser removido");
    assert.ok(restantes.includes("bot-runtime.log"), "log nunca pode ser removido");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.2: precisaCriarSemanal cria no domingo ou se o ultimo semanal tem >= 7 dias", async () => {
  const mod = await import("../scripts/backup-diario.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-sem-"));
  try {
    // Sem nenhum semanal ainda: precisa criar mesmo em dia de semana
    const terca = new Date("2026-12-15T06:00:00.000Z"); // 03:00 BRT terca
    assert.equal(mod.precisaCriarSemanal(tmp, terca), true);

    // Com semanal de 2 dias atras (domingo 2026-12-13): terca NAO precisa criar
    fs.mkdirSync(path.join(tmp, "semanal-2026-12-13"), { recursive: true });
    assert.equal(mod.precisaCriarSemanal(tmp, terca), false);

    // Domingo 2026-12-20: precisa criar (e domingo e ainda nao existe semanal-2026-12-20)
    const domingo = new Date("2026-12-20T06:00:00.000Z"); // 03:00 BRT domingo
    assert.equal(mod.precisaCriarSemanal(tmp, domingo), true);

    // Se ja existe semanal-2026-12-20: nao duplica no mesmo dia
    fs.mkdirSync(path.join(tmp, "semanal-2026-12-20"), { recursive: true });
    assert.equal(mod.precisaCriarSemanal(tmp, domingo), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
