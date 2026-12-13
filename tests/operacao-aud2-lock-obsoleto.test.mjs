// Segunda auditoria (Item 5): reinicio-agendado.mjs ignora lock obsoleto (PID inexistente ou > 30 min)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as reinicio from "../scripts/reinicio-agendado.mjs";

test("Auditoria 2.5: avaliarLockReinicio bloqueia lock ativo recente, mas libera PID morto, expirado (>30 min) ou corrompido", () => {
  assert.equal(typeof reinicio.avaliarLockReinicio, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud2-lock-"));
  const lockPath = path.join(tmp, ".reinicio-agendado.lock");
  const agoraMs = Date.parse("2026-12-13T15:00:00.000Z");

  try {
    // 1) Sem arquivo de lock -> livre
    assert.equal(reinicio.avaliarLockReinicio(lockPath, { agoraMs }).ativo, false);

    // 2) Lock recente (5 min) com PID vivo -> ATIVO (bloqueia)
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: process.pid, inicio: new Date(agoraMs - 5 * 60_000).toISOString() }),
      "utf8"
    );
    const ativo = reinicio.avaliarLockReinicio(lockPath, { agoraMs, pidExiste: () => true });
    assert.equal(ativo.ativo, true);

    // 3) Lock recente (5 min) mas PID nao existe mais -> OBSOLETO (libera)
    const morto = reinicio.avaliarLockReinicio(lockPath, { agoraMs, pidExiste: () => false });
    assert.equal(morto.ativo, false);
    assert.equal(morto.obsoleto, true);
    assert.match(morto.motivo, /PID/i);

    // 4) Lock com mais de 30 min (mesmo que PID tenha sido reutilizado pelo SO) -> OBSOLETO (libera)
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: process.pid, inicio: new Date(agoraMs - 35 * 60_000).toISOString() }),
      "utf8"
    );
    const expirado = reinicio.avaliarLockReinicio(lockPath, { agoraMs, pidExiste: () => true });
    assert.equal(expirado.ativo, false);
    assert.equal(expirado.obsoleto, true);
    assert.match(expirado.motivo, /30\s*min|expirado/i);

    // 5) Lock corrompido (queda de luz no meio da gravacao) -> OBSOLETO (libera)
    fs.writeFileSync(lockPath, "{corrompido", "utf8");
    const corrompido = reinicio.avaliarLockReinicio(lockPath, { agoraMs });
    assert.equal(corrompido.ativo, false);
    assert.equal(corrompido.obsoleto, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
