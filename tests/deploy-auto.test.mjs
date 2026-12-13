// Deploy automatico pelo vigia: commit novo na main remota vai para producao, com travas.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decidirDeploy, verificarDeploy, ARQUIVO_ESTADO } from "../scripts/deploy-auto.mjs";

const base = { head: "aaa1111", remoto: "bbb2222", ehAvanco: true, lockExiste: false, arvoreSuja: false, ultimoTentado: undefined };

test("decide deploy so com commit novo em fast-forward e sem travas", () => {
  assert.equal(decidirDeploy(base).acao, "deploy");
  assert.equal(decidirDeploy({ ...base, remoto: base.head }).motivo, "em dia");
  assert.equal(decidirDeploy({ ...base, lockExiste: true }).acao, "nada");
  assert.equal(decidirDeploy({ ...base, arvoreSuja: true }).acao, "nada");
  assert.equal(decidirDeploy({ ...base, ehAvanco: false }).acao, "nada");
});

test("commit que ja falhou (rollback) nao e tentado de novo a cada 5 min", () => {
  const d = decidirDeploy({ ...base, ultimoTentado: base.remoto });
  assert.equal(d.acao, "nada");
  assert.match(d.motivo, /ja foi tentado/);
  assert.equal(decidirDeploy({ ...base, ultimoTentado: "ccc3333" }).acao, "deploy", "commit mais novo volta a ser tentado");
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-auto-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function g(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
}

test("integracao com git real: detecta commit novo na origin/main (dry-run)", () => {
  const remoto = path.join(tmp, "remoto.git");
  const dev = path.join(tmp, "dev");
  const prod = path.join(tmp, "prod");
  g(tmp, "init", "-q", "--bare", "-b", "main", remoto);
  g(tmp, "clone", "-q", remoto, dev);
  fs.writeFileSync(path.join(dev, "a.txt"), "1");
  g(dev, "add", ".");
  g(dev, "commit", "-qm", "c1");
  g(dev, "push", "-q", "origin", "HEAD:main");
  g(tmp, "clone", "-q", "-b", "main", remoto, prod);

  const dados = path.join(prod, "dados");
  const silencio = () => {};
  assert.equal(verificarDeploy({ raiz: prod, dadosDir: dados, dryRun: true, esperaMin: 0, log: silencio }).motivo, "em dia");

  fs.writeFileSync(path.join(dev, "a.txt"), "2");
  g(dev, "commit", "-qam", "c2");
  g(dev, "push", "-q", "origin", "HEAD:main");
  const d = verificarDeploy({ raiz: prod, dadosDir: dados, dryRun: true, esperaMin: 0, log: silencio });
  assert.equal(d.acao, "deploy");
  assert.equal(fs.existsSync(path.join(dados, ARQUIVO_ESTADO)), false, "dry-run nao grava estado");
});

test("espera a main ficar parada antes do deploy (pushes seguidos viram um reinicio so)", async () => {
  const { decidirDeploy, ESPERA_MIN } = await import("../scripts/deploy-auto.mjs");
  const base = { head: "a".repeat(40), remoto: "b".repeat(40), ehAvanco: true, lockExiste: false, arvoreSuja: false, ultimoTentado: "" };
  assert.equal(decidirDeploy({ ...base, idadeRemotoMin: 2 }).acao, "nada");
  assert.match(decidirDeploy({ ...base, idadeRemotoMin: 2 }).motivo, /aguardando/);
  assert.equal(decidirDeploy({ ...base, idadeRemotoMin: ESPERA_MIN + 1 }).acao, "deploy");
});
