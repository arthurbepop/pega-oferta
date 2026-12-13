// Segunda auditoria (Item 6): AbortSignal.timeout nas rotas manuais v1/disparar, crm/avisar e conexoes/testar
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("Auditoria 2.6: v1/disparar, crm/avisar e conexoes/testar usam AbortSignal.timeout em todos os fetch/fetchConexao", () => {
  const rotas = [
    { arquivo: "src/app/api/v1/disparar/route.ts", minimo: 1 },
    { arquivo: "src/app/api/crm/avisar/route.ts", minimo: 1 },
    { arquivo: "src/app/api/conexoes/testar/route.ts", minimo: 3 },
  ];

  for (const r of rotas) {
    const src = fs.readFileSync(path.resolve(r.arquivo), "utf8");
    const qtd = (src.match(/AbortSignal\.timeout\(/g) || []).length;
    assert.ok(
      qtd >= r.minimo,
      `${r.arquivo}: esperado >= ${r.minimo} AbortSignal.timeout(, encontrado ${qtd}`
    );
  }
});
