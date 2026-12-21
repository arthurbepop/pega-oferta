// DP2112-1504/D: o deploy automatico promove o build em staging mas nao gravava .next/build-head.txt.
// O reiniciar-bot.cmd compara HEAD com build-head.txt; com o carimbo velho ele recompilava o painel
// com o bot parado (21/12/2026 14:41-14:45 BRT, quase 4 min fora do ar).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as reinicio from "../scripts/reinicio-agendado.mjs";

const HEAD_NOVO = "45e4741147c95a511900f90966cc3e1d68048e7e";
const HEAD_VELHO = "cc47e3757c9e3ada379c9cc8ed02238a5afaeab0";

function montar() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "build-head-"));
  fs.mkdirSync(path.join(tmp, ".next"));
  fs.writeFileSync(path.join(tmp, ".next", "BUILD_ID"), "build-velho", "utf8");
  fs.writeFileSync(path.join(tmp, ".next", "build-head.txt"), `${HEAD_VELHO}\r\n`, "utf8");
  fs.mkdirSync(path.join(tmp, ".next-staging"));
  fs.writeFileSync(path.join(tmp, ".next-staging", "BUILD_ID"), "build-novo", "utf8");
  return tmp;
}

// mesma leitura do reiniciar-bot.cmd: set /p pega a primeira linha
const lerCarimbo = (dir) => fs.readFileSync(path.join(dir, "build-head.txt"), "utf8").split(/\r?\n/)[0].trim();

test("promover o build grava o HEAD do build em .next/build-head.txt", () => {
  const tmp = montar();
  try {
    reinicio.promoverBuildStaging(tmp, () => {}, HEAD_NOVO);
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-novo");
    assert.equal(lerCarimbo(path.join(tmp, ".next")), HEAD_NOVO, "o reiniciar-bot.cmd nao pode ver carimbo velho");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("rollback volta o carimbo junto com o build anterior", () => {
  const tmp = montar();
  try {
    reinicio.promoverBuildStaging(tmp, () => {}, HEAD_NOVO);
    assert.equal(reinicio.restaurarBuildAnterior(tmp, () => {}), true);
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-velho");
    assert.equal(lerCarimbo(path.join(tmp, ".next")), HEAD_VELHO);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("sem HEAD informado a promocao continua funcionando e nao inventa carimbo", () => {
  const tmp = montar();
  try {
    reinicio.promoverBuildStaging(tmp, () => {});
    assert.equal(fs.readFileSync(path.join(tmp, ".next", "BUILD_ID"), "utf8"), "build-novo");
    assert.equal(fs.existsSync(path.join(tmp, ".next", "build-head.txt")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("o fluxo do deploy passa o HEAD ativo para a promocao", () => {
  const src = fs.readFileSync(path.resolve("scripts/reinicio-agendado.mjs"), "utf8");
  assert.match(src, /promoverBuildStaging\(raiz,\s*log,\s*headAtivo\)/);
});
