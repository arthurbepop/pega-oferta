// Segunda auditoria (Item 2): Vigia externo no GitHub Actions a cada 30 min checando ir.doispila.me/l/ping
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("Auditoria 2.2: .github/workflows/vigia-externo.yml agenda a cada 30 min e exige resposta pega-ok", () => {
  const arq = path.resolve(".github/workflows/vigia-externo.yml");
  assert.ok(fs.existsSync(arq), "vigia-externo.yml deve existir");
  const yml = fs.readFileSync(arq, "utf8");

  assert.match(yml, /cron:\s*["']\*\/30 \* \* \* \*["']/, "deve rodar a cada 30 minutos");
  assert.match(yml, /https:\/\/ir\.doispila\.me\/l\/ping/, "deve consultar https://ir.doispila.me/l/ping");
  assert.match(yml, /pega-ok/, "deve validar que o corpo retornado e pega-ok");
});
