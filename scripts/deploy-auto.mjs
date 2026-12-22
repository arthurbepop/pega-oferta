/**
 * Deploy automatico: chamado pelo vigia (a cada 5 min, na pasta de producao).
 * Se o build em uso (.next/build-head.txt) nao e o da main do GitHub, dispara o
 * reinicio-agendado.mjs (backup, build em staging,
 * reinicio, validacao e rollback) como processo independente e sai na hora.
 *
 * A comparacao e com o build, nao com o HEAD: o push sai desta mesma pasta, entao o HEAD ja fica
 * igual a origin/main sem o codigo ter sido compilado. Sem carimbo legivel, vale o HEAD.
 *
 * Travas:
 * - so avanca em fast-forward (nunca descarta commit local);
 * - nao dispara com reinicio em andamento (.reinicio-agendado.lock) nem com arvore rastreada suja;
 * - o mesmo commit so e tentado uma vez: se o reinicio falhar e voltar atras, espera um commit novo;
 * - espera a main ficar parada por ESPERA_MIN minutos: varios pushes seguidos viram um reinicio so.
 *
 * Uso manual: node scripts/deploy-auto.mjs [--dry-run]
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ARQUIVO_ESTADO = "deploy-auto-estado.json";
/** Minutos que o ultimo commit da main precisa ter antes do deploy (junta pushes em sequencia). */
export const ESPERA_MIN = 15;

/** Decisao pura (testavel): o que fazer com o estado atual do repositorio. */
export function decidirDeploy({ head, remoto, build = "", ehAvanco, lockExiste, arvoreSuja, ultimoTentado, idadeRemotoMin = Infinity, esperaMin = ESPERA_MIN }) {
  if (!head || !remoto) return { acao: "nada", motivo: "git sem resposta" };
  const emUso = build || head;
  if (emUso === remoto) return { acao: "nada", motivo: "em dia" };
  if (lockExiste) return { acao: "nada", motivo: "reinicio em andamento" };
  if (arvoreSuja) return { acao: "nada", motivo: "arquivos rastreados alterados na producao" };
  if (!ehAvanco) return { acao: "nada", motivo: "main local divergiu da remota (sem fast-forward)" };
  if (ultimoTentado === remoto) return { acao: "nada", motivo: `commit ${remoto.slice(0, 7)} ja foi tentado e nao ficou` };
  if (idadeRemotoMin < esperaMin) return { acao: "nada", motivo: `aguardando a main ficar parada ${esperaMin} min (commit de ${Math.floor(idadeRemotoMin)} min)` };
  return { acao: "deploy", motivo: `${build ? "build" : "HEAD (sem carimbo do build)"} ${emUso.slice(0, 7)} -> remoto ${remoto.slice(0, 7)}` };
}

/** Commit do build em uso, ou "" se o carimbo faltar ou estiver ilegivel. */
export function lerCarimboBuild(raiz) {
  try {
    const hash = fs.readFileSync(path.join(raiz, ".next", "build-head.txt"), "utf8").trim().toLowerCase();
    return /^[0-9a-f]{40}$/.test(hash) ? hash : "";
  } catch {
    return "";
  }
}

/** Argumentos do reinicio. O commit do build so vira alvo de rollback se for ancestral do novo. */
export function montarArgsReinicio({ remoto, build = "", buildEhAncestral = false }) {
  const args = ["--esperado-commit", remoto.slice(0, 7)];
  if (build && buildEhAncestral && build !== remoto) args.push("--rollback-commit", build);
  return args;
}

function git(raiz, args, timeoutMs = 60_000) {
  const r = spawnSync("git", args, { cwd: raiz, encoding: "utf8", timeout: timeoutMs, windowsHide: true });
  return { ok: r.status === 0, saida: (r.stdout || "").trim() };
}

function lerEstado(caminho) {
  try {
    return JSON.parse(fs.readFileSync(caminho, "utf8"));
  } catch {
    return {};
  }
}

function gravarEstado(caminho, estado) {
  const tmp = `${caminho}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(estado, null, 2), "utf8");
  fs.renameSync(tmp, caminho);
}

export function verificarDeploy({
  raiz = process.cwd(),
  dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados"),
  dryRun = process.argv.includes("--dry-run"),
  esperaMin = ESPERA_MIN,
  disparar = spawn,
  log = (m) => console.log(`[${new Date().toISOString()}] [deploy-auto] ${m}`),
} = {}) {
  const backupsDir = path.join(dadosDir, "backups");
  const estadoPath = path.join(dadosDir, ARQUIVO_ESTADO);
  const lockExiste = fs.existsSync(path.join(backupsDir, ".reinicio-agendado.lock"));

  if (!git(raiz, ["fetch", "--quiet", "origin", "main"]).ok) {
    log("git fetch falhou (sem internet?); tenta de novo no proximo ciclo.");
    return { acao: "nada", motivo: "fetch falhou" };
  }
  const head = git(raiz, ["rev-parse", "HEAD"]).saida;
  const remoto = git(raiz, ["rev-parse", "origin/main"]).saida;
  const build = lerCarimboBuild(raiz);
  const ehAvanco = git(raiz, ["merge-base", "--is-ancestor", "HEAD", "origin/main"]).ok;
  const arvoreSuja = git(raiz, ["status", "--porcelain", "--untracked-files=no"]).saida.length > 0;
  const estado = lerEstado(estadoPath);
  const quando = Number(git(raiz, ["log", "-1", "--format=%ct", "origin/main"]).saida) * 1000;
  const idadeRemotoMin = Number.isFinite(quando) && quando > 0 ? (Date.now() - quando) / 60_000 : Infinity;

  const decisao = decidirDeploy({ head, remoto, build, ehAvanco, lockExiste, arvoreSuja, ultimoTentado: estado.ultimoTentado, idadeRemotoMin, esperaMin });
  if (decisao.acao !== "deploy") {
    if (decisao.motivo !== "em dia" && !decisao.motivo.startsWith("commit ")) log(`sem deploy: ${decisao.motivo}`);
    return decisao;
  }
  if (dryRun) {
    log(`[dry-run] faria deploy ${decisao.motivo}`);
    return decisao;
  }

  gravarEstado(estadoPath, { ultimoTentado: remoto, em: new Date().toISOString(), de: build || head });
  // Falha tambem quando o hash nao existe neste repositorio
  const buildEhAncestral = Boolean(build) && git(raiz, ["merge-base", "--is-ancestor", build, remoto]).ok;
  fs.mkdirSync(backupsDir, { recursive: true });
  const fd = fs.openSync(path.join(backupsDir, "deploy-auto.log"), "a");
  try {
    // Processo independente: o vigia termina em segundos e o reinicio continua sozinho
    const filho = disparar(process.execPath, [path.join(raiz, "scripts", "reinicio-agendado.mjs"), ...montarArgsReinicio({ remoto, build, buildEhAncestral })], {
      cwd: raiz,
      env: process.env,
      detached: true,
      stdio: ["ignore", fd, fd],
      windowsHide: true,
    });
    filho.unref();
    log(`deploy disparado ${decisao.motivo} (pid ${filho.pid})`);
  } finally {
    fs.closeSync(fd);
  }
  return decisao;
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) verificarDeploy();
