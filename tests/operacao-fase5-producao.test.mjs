// Fase 5 (Item 1): Modo producao + build em staging no reinicio-agendado.mjs sem derrubar bot se falhar
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as reinicio from "../scripts/reinicio-agendado.mjs";

test("Fase 5.1: next.config.ts suporta NEXT_DIST_DIR para build em staging isolado", () => {
  const src = fs.readFileSync(path.resolve("next.config.ts"), "utf8");
  assert.match(src, /NEXT_DIST_DIR/, "next.config.ts deve aceitar NEXT_DIST_DIR como distDir");
  assert.match(src, /distDir\s*:/, "next.config.ts deve definir distDir");
});

test("Fase 5.1: reinicio-agendado promove .next-staging atomicamente, preserva .next em falha e restaura .next-prev no rollback", () => {
  assert.equal(typeof reinicio.executarBuildProducaoStaging, "function");
  assert.equal(typeof reinicio.promoverBuildStaging, "function");
  assert.equal(typeof reinicio.restaurarBuildAnterior, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-build-"));
  try {
    // Cria .next ativo atual
    fs.mkdirSync(path.join(tmp, ".next"), { recursive: true });
    fs.writeFileSync(path.join(tmp, ".next", "BUILD_ID"), "build-atual-v1", "utf8");

    // 1) Se o build em staging FALHA: .next ativo permanece intacto e .next-staging e limpo
    assert.throws(() => {
      reinicio.executarBuildProducaoStaging(tmp, {
        log: () => {},
        executar: () => {
          fs.mkdirSync(path.join(tmp, ".next-staging"), { recursive: true });
          fs.writeFileSync(path.join(tmp, ".next-staging", "parcial.txt"), "lixo");
          return { status: 1, stdout: "", stderr: "Type error in page.tsx" };
        },
      });
    }, /build|falhou/i);

    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-atual-v1");
    assert.equal(fs.existsSync(path.join(tmp, ".next-staging")), false, ".next-staging quebrado deve ser removido");

    // 2) Se o build em staging PASSA: cria .next-staging/BUILD_ID sem tocar em .next ainda
    reinicio.executarBuildProducaoStaging(tmp, {
      log: () => {},
      executar: (_cmd, _args, opts) => {
        assert.equal(opts.env.NEXT_DIST_DIR, ".next-staging");
        fs.mkdirSync(path.join(tmp, ".next-staging"), { recursive: true });
        fs.writeFileSync(path.join(tmp, ".next-staging", "BUILD_ID"), "build-novo-v2", "utf8");
        return { status: 0, stdout: "Compiled successfully", stderr: "" };
      },
    });
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-atual-v1", ".next ainda nao foi trocado antes de parar o bot");

    // 3) Promocao apos parar o bot: .next-staging -> .next e antigo vai para .next-prev
    reinicio.promoverBuildStaging(tmp, () => {});
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-novo-v2");
    assert.equal(fs.readFileSync(path.join(tmp, ".next-prev", "BUILD_ID"), "utf8"), "build-atual-v1");
    assert.equal(fs.existsSync(path.join(tmp, ".next-staging")), false);

    // 4) Rollback: restaura .next-prev -> .next
    const restaurou = reinicio.restaurarBuildAnterior(tmp, () => {});
    assert.equal(restaurou, true);
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-atual-v1");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.1: fluxo do reinicio-agendado roda build apos git pull e ANTES de parar o bot; package.json e tudo.mjs suportam producao", () => {
  const srcReinicio = fs.readFileSync(path.resolve("scripts/reinicio-agendado.mjs"), "utf8");
  const posPull = srcReinicio.indexOf('"pull", "--ff-only", "origin"');
  const posBuild = srcReinicio.indexOf("executarBuildProducaoStaging(raiz");
  const posTocados = srcReinicio.indexOf("servicosTocados = true");
  assert.ok(posPull > 0 && posBuild > posPull && posBuild < posTocados, "build deve rodar DEPOIS do git pull e ANTES de servicosTocados = true");

  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.match(pkg.scripts.producao, /--producao/, "script producao deve rodar tudo.mjs --producao");

  const srcTudo = fs.readFileSync(path.resolve("scripts/tudo.mjs"), "utf8");
  assert.match(srcTudo, /--garantir-build/, "tudo.mjs deve suportar --garantir-build (so roda next build se .next/BUILD_ID nao existir)");
});
