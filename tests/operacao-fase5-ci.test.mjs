// Fase 5 (Item 6): CI GitHub Actions rodando npm run verificar e npm audit --omit=dev (raiz + whatsapp)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("Fase 5.6: .github/workflows/ci.yml roda npm run verificar e npm audit --omit=dev na raiz e em servicos/whatsapp", () => {
  const ciPath = path.resolve(".github/workflows/ci.yml");
  assert.ok(fs.existsSync(ciPath), ".github/workflows/ci.yml deve existir");
  const yml = fs.readFileSync(ciPath, "utf8");

  assert.match(yml, /\bpush:/, "CI deve disparar em push");
  assert.match(yml, /npm run verificar/, "CI deve executar npm run verificar");
  assert.match(yml, /npm audit --omit=dev/, "CI deve executar npm audit --omit=dev");
  assert.match(yml, /working-directory:\s*servicos\/whatsapp/, "CI deve incluir servicos/whatsapp");

  const ocorrenciasAudit = (yml.match(/npm audit --omit=dev/g) || []).length;
  assert.ok(ocorrenciasAudit >= 2, "CI deve auditar raiz e servicos/whatsapp separadamente");
});
