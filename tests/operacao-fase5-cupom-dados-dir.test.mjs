// Fase 5 (Item 7): cupom-padrao-server.ts respeitando PEGA_DADOS_DIR
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("Fase 5.7: caminhoPadraoCupom, lerPadraoCupom e salvarPadraoCupom respeitam PEGA_DADOS_DIR", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-cupom-dir-"));
  const anterior = process.env.PEGA_DADOS_DIR;
  process.env.PEGA_DADOS_DIR = tmp;

  try {
    const mod = await import("../src/lib/cupom-padrao-server.ts");
    const caminho = mod.caminhoPadraoCupom();
    assert.equal(path.resolve(caminho), path.resolve(tmp, "padrao-cupom.json"));

    const custom = { ...mod.PADRAO_CUPOM_DEFAULT, titulo: "CUPOM ISOLADO" };
    mod.salvarPadraoCupom(custom);
    assert.ok(fs.existsSync(path.join(tmp, "padrao-cupom.json")));
    assert.equal(mod.lerPadraoCupom().titulo, "CUPOM ISOLADO");
  } finally {
    if (anterior === undefined) delete process.env.PEGA_DADOS_DIR;
    else process.env.PEGA_DADOS_DIR = anterior;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
