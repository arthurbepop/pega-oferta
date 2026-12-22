// Deploy automatico pelo vigia: commit novo na main remota vai para producao, com travas.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as reinicio from "../scripts/reinicio-agendado.mjs";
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

// 22/12/2026: o push sai da propria pasta de producao, entao HEAD === origin/main com o build ainda antigo.
const VELHO = "9".repeat(40);
const NOVO = "2".repeat(40);
const pushLocal = { ...base, head: NOVO, remoto: NOVO, build: VELHO };

test("HEAD igual ao remoto com build antigo faz deploy e mostra build -> remoto", () => {
  const d = decidirDeploy(pushLocal);
  assert.equal(d.acao, "deploy");
  assert.equal(d.motivo, "build 9999999 -> remoto 2222222");
});

test("em dia e quando o build em uso e o da main remota", () => {
  assert.equal(decidirDeploy({ ...pushLocal, build: NOVO }).motivo, "em dia");
});

test("sem carimbo do build vale a comparacao com o HEAD", () => {
  assert.equal(decidirDeploy({ ...pushLocal, build: "" }).motivo, "em dia");
  assert.equal(decidirDeploy({ ...base, build: "" }).acao, "deploy");
});

test("travas continuam valendo com HEAD igual ao remoto e build antigo", () => {
  assert.match(decidirDeploy({ ...pushLocal, ultimoTentado: NOVO }).motivo, /ja foi tentado/);
  assert.match(decidirDeploy({ ...pushLocal, arvoreSuja: true }).motivo, /arquivos rastreados/);
  assert.match(decidirDeploy({ ...pushLocal, lockExiste: true }).motivo, /reinicio em andamento/);
  assert.match(decidirDeploy({ ...pushLocal, ehAvanco: false }).motivo, /divergiu/);
  assert.match(decidirDeploy({ ...pushLocal, idadeRemotoMin: 2 }).motivo, /aguardando/);
});

/** Repositorio de producao com c1 (build em uso) e c2 (commitado e enviado daqui mesmo). */
function montarProducao(nome) {
  const remoto = path.join(tmp, `${nome}.git`);
  const prod = path.join(tmp, nome);
  g(tmp, "init", "-q", "--bare", "-b", "main", remoto);
  g(tmp, "clone", "-q", remoto, prod);
  fs.writeFileSync(path.join(prod, ".gitignore"), ".next/\ndados/\n");
  fs.writeFileSync(path.join(prod, "a.txt"), "1");
  g(prod, "add", ".");
  g(prod, "commit", "-qm", "c1");
  const c1 = g(prod, "rev-parse", "HEAD");
  fs.writeFileSync(path.join(prod, "a.txt"), "2");
  g(prod, "commit", "-qam", "c2");
  g(prod, "push", "-q", "origin", "HEAD:main");
  const c2 = g(prod, "rev-parse", "HEAD");
  fs.mkdirSync(path.join(prod, "dados")); fs.mkdirSync(path.join(prod, ".next"));
  const carimbar = (t) => fs.writeFileSync(path.join(prod, ".next", "build-head.txt"), t);
  carimbar(`${c1}\r\n`);
  const chamadas = [];
  const rodar = () =>
    verificarDeploy({
      raiz: prod,
      dadosDir: path.join(prod, "dados"),
      dryRun: false,
      esperaMin: 0,
      log: () => {},
      disparar: (_exe, args) => (chamadas.push(args.slice(1)), { pid: 1, unref() {} }),
    });
  return { prod, c1, c2, carimbar, chamadas, rodar };
}

test("integracao: push da propria producao dispara uma vez, com rollback para o build anterior", () => {
  const p = montarProducao("push-local");
  assert.equal(p.rodar().acao, "deploy");
  assert.deepEqual(p.chamadas, [["--esperado-commit", p.c2.slice(0, 7), "--rollback-commit", p.c1]]);
  assert.match(p.rodar().motivo, /ja foi tentado/);
  // depois do rollback o HEAD volta ao commit antigo e nem assim repete
  g(p.prod, "reset", "-q", "--hard", p.c1);
  assert.match(p.rodar().motivo, /ja foi tentado/);
  p.carimbar(`${p.c2}\r\n`);
  assert.equal(p.rodar().motivo, "em dia");
  assert.equal(p.chamadas.length, 1);
});

test("integracao: carimbo ausente ou ilegivel nao gera reinicio", () => {
  const p = montarProducao("sem-carimbo");
  p.carimbar("lixo\r\n");
  assert.equal(p.rodar().motivo, "em dia");
  fs.rmSync(path.join(p.prod, ".next"), { recursive: true });
  assert.equal(p.rodar().motivo, "em dia");
  assert.equal(p.chamadas.length, 0);
});

test("integracao: hash do carimbo fora do repositorio ou nao ancestral nao vira alvo de rollback", () => {
  const fora = montarProducao("fora");
  fora.carimbar(`${VELHO}\r\n`);
  assert.equal(fora.rodar().acao, "deploy");
  assert.deepEqual(fora.chamadas, [["--esperado-commit", fora.c2.slice(0, 7)]]);

  const lado = montarProducao("lado");
  const solto = g(lado.prod, "commit-tree", "HEAD^{tree}", "-p", lado.c1, "-m", "outro ramo");
  lado.carimbar(`${solto}\r\n`);
  assert.equal(lado.rodar().acao, "deploy");
  assert.deepEqual(lado.chamadas, [["--esperado-commit", lado.c2.slice(0, 7)]]);
});

test("rollback: os dois caminhos voltam ao commit do build anterior, mesmo com HEAD ja no commit novo", () => {
  const p = montarProducao("volta");
  const { rollbackCommit } = reinicio.parseArgs(["--rollback-commit", p.c1]);
  const alvo = reinicio.escolherAlvoRollback({ rollbackCommit, commitAntesDoPull: p.c2 });
  assert.equal(alvo, p.c1);
  assert.equal(reinicio.escolherAlvoRollback({ rollbackCommit: "", commitAntesDoPull: p.c2 }), p.c2);

  reinicio.reverterGitAposFalhaBuild(p.prod, { pullExecutado: true, headAtivo: p.c2, alvo });
  assert.equal(g(p.prod, "rev-parse", "HEAD"), p.c1, "falha no build em staging");

  g(p.prod, "reset", "-q", "--hard", p.c2);
  reinicio.reverterGitNoRollback(p.prod, { pullExecutado: true, alvo });
  assert.equal(g(p.prod, "rev-parse", "HEAD"), p.c1, "rollback apos a subida");
  assert.equal(g(p.prod, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("rollback: o main() usa o mesmo alvo nos dois caminhos", () => {
  const src = fs.readFileSync(path.resolve("scripts/reinicio-agendado.mjs"), "utf8");
  assert.equal(src.match(/= escolherAlvoRollback\(\{ rollbackCommit: opts\.rollbackCommit, commitAntesDoPull \}\);/g)?.length, 2);
  assert.match(src, /reverterGitAposFalhaBuild\(raiz, \{ pullExecutado, headAtivo, alvo, log \}\)/);
  assert.match(src, /reverterGitNoRollback\(raiz, \{ pullExecutado, alvo: alvoRollback \}\)/);
});
