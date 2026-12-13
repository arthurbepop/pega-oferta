// Teste de seguranca (Fase 1 — AUD-03): valida .dockerignore, contexto Docker sem segredos/dados/sessoes e Dockerfile
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const raiz = process.cwd();

/** Avalia se um caminho relativo (POSIX) e ignorado pelas regras do .dockerignore. */
function ignoradoPeloDockerignore(relPath, linhas) {
  const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  let ignorado = false;
  for (const bruta of linhas) {
    const l = bruta.trim();
    if (!l || l.startsWith("#")) continue;
    const negado = l.startsWith("!");
    const padrao = (negado ? l.slice(1) : l).replace(/^\/+/, "").replace(/\/+$/, "");
    if (!padrao) continue;

    // Converte glob Docker simples em RegExp
    const esc = padrao
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "__DOUBLESTAR__")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      .replace(/__DOUBLESTAR__/g, ".*");
    const reDireto = new RegExp(`^${esc}(?:/.*)?$`);
    const reQualquerNivel = padrao.includes("/") ? reDireto : new RegExp(`(?:^|/)${esc}(?:/.*)?$`);

    if (reQualquerNivel.test(norm)) {
      ignorado = !negado;
    }
  }
  return ignorado;
}

test("AUD-03: .dockerignore existe e exclui banco, .env, sessoes, segredos e node_modules do contexto Docker", () => {
  const arq = path.join(raiz, ".dockerignore");
  assert.equal(fs.existsSync(arq), true, ".dockerignore precisa existir na raiz do projeto");
  const linhas = fs.readFileSync(arq, "utf8").split(/\r?\n/);

  const deveIgnorar = [
    ".env",
    ".env.local",
    ".env.production",
    "dados",
    "dados/pega-oferta.db",
    "dados/pega-oferta.db-wal",
    "dados/pega-oferta.db-shm",
    "dados/segredo-interno",
    "dados/mercado-livre/Local State",
    "dados/backups/2026-12-13/dados/pega-oferta.db",
    "servicos/whatsapp/.sessao/creds.json",
    "servicos/whatsapp/.sessao-extra/creds.json",
    "servicos/whatsapp/.espelho.json",
    "servicos/whatsapp/.instancias.json",
    "node_modules/next/package.json",
    "servicos/whatsapp/node_modules/pino/package.json",
    ".next/BUILD_ID",
    ".git/HEAD",
    "tsconfig.tsbuildinfo",
    "HANDOFF-CARBON.md",
    "HANDOFF-NEON.md",
    "=",
    "erro.log",
  ];
  for (const p of deveIgnorar) {
    assert.equal(ignoradoPeloDockerignore(p, linhas), true, `Contexto Docker deve ignorar: ${p}`);
  }

  const deveIncluir = [
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "tsconfig.json",
    "src/middleware.ts",
    "src/lib/db.ts",
    "public/logos/amazon.svg",
  ];
  for (const p of deveIncluir) {
    assert.equal(ignoradoPeloDockerignore(p, linhas), false, `Contexto Docker precisa incluir: ${p}`);
  }
});

test("AUD-03: Dockerfile usa npm ci, roda com usuario nao-root e nao usa npx como PID 1", () => {
  const df = fs.readFileSync(path.join(raiz, "Dockerfile"), "utf8");
  assert.match(df, /npm\s+ci/, "Dockerfile deve usar npm ci para build reproduzivel");
  assert.match(df, /^USER\s+(?!root\b)\S+/m, "Dockerfile deve executar o container como usuario nao-root");
  assert.doesNotMatch(df, /CMD\s+\["npx"/, "Dockerfile nao deve usar npx como PID 1");
});
