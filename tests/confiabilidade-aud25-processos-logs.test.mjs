// Teste de confiabilidade (Fase 3 — AUD-25): auto-restart do web em tudo.mjs,
// encerramento da arvore de processos no Windows e remocao de catch silenciosos em instrumentation-node.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("AUD-25: scripts/tudo.mjs ativa auto-restart para web, encerra arvore de processos no Windows e loga falhas", async () => {
  const src = fs.readFileSync(path.join(process.cwd(), "scripts/tudo.mjs"), "utf8");
  assert.match(
    src,
    /subir\(\s*"web"\s*,\s*"npm"\s*,\s*\["run",\s*producao \? "start" : "dev"\]\s*,\s*raiz\s*,\s*true\s*\)/,
    "processo web em tudo.mjs deve subir com reiniciar=true"
  );
  assert.match(src, /taskkill/i, "encerrar() em tudo.mjs deve encerrar arvore de processos no Windows via taskkill /T");
  assert.match(src, /export function encerrarArvoreProcesso\(/, "tudo.mjs deve expor encerrarArvoreProcesso testavel");

  const mod = await import("../scripts/tudo.mjs");
  const chamadas = [];
  mod.encerrarArvoreProcesso(
    { pid: 4242, kill: () => chamadas.push("kill") },
    {
      platform: "win32",
      executar: (cmd, args) => {
        chamadas.push(`${cmd} ${args.join(" ")}`);
        return { status: 0 };
      },
    }
  );
  assert.ok(
    chamadas.some((c) => /taskkill/i.test(c) && c.includes("4242") && c.includes("/T")),
    `no Windows deve usar taskkill /T na arvore do PID 4242 (chamadas=${JSON.stringify(chamadas)})`
  );
});

test("AUD-25: src/instrumentation-node.ts nao engole erros em catch silenciosos e guarda setTimeout em globalThis", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src/instrumentation-node.ts"), "utf8");
  assert.doesNotMatch(src, /\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/, "nao deve haver .catch(() => {}) silencioso em instrumentation-node.ts");
  assert.match(src, /console\.error\(/, "falhas de jobs em instrumentation-node.ts devem ser logadas com console.error");
  assert.match(src, /__ajustesAsyncTimer/, "setTimeout de aplicarAjustesAssincronos deve ter guarda em globalThis");
});
