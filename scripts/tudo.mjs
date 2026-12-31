import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import readline from "node:readline";
import { formatarLinha } from "./visual.mjs";
import { criarPainel } from "./painel-terminal.mjs";
import { manterTunel } from "./tunel.mjs";

let painel = null;
/** Manda uma linha ja formatada para a central ao vivo (ou direto para o terminal). */
function saida(bonita) {
  if (!bonita) return;
  if (painel?.ativo) {
    if (/ciclo ok/.test(bonita)) return; // o ciclo do piloto ja aparece nos numeros da central
    painel.log(bonita);
  } else process.stdout.write(bonita + "\n");
}

const filhos = [];
let encerrando = false;

/**
 * Encerra um processo filho e toda a sua arvore (no Windows, `proc.kill()` mata so o cmd.exe
 * deixando `next dev` / `tsx` orfaos nas portas 3000 e 4320).
 */
export function encerrarArvoreProcesso(
  proc,
  deps = { platform: process.platform, executar: spawnSync }
) {
  const pid = proc?.pid;
  if (!pid) return;
  try {
    if (deps.platform === "win32") {
      // Primeiro tenta encerramento gracioso da arvore (/T); se recusar, aplica /T /F
      const r = deps.executar("taskkill.exe", ["/PID", String(pid), "/T"], { stdio: "ignore" });
      if (r?.status !== 0) {
        deps.executar("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      }
      return;
    }
    proc.kill("SIGTERM");
  } catch {
    try {
      proc.kill?.();
    } catch {
      /* ja encerrado */
    }
  }
}

/**
 * Sobe um servico. Com `reiniciar`, se ele morrer sozinho volta em seguida
 * (5s, 10s, 20s... ate 1 min; a espera zera depois de 10 min de pe).
 */
function subir(nome, comando, args, cwd, reiniciar = false, quedas = 0) {
  const inicio = Date.now();
  const proc = spawn(comando, args, {
    cwd,
    stdio: ["inherit", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  // cada linha dos servicos passa pelo visual do terminal (scripts/visual.mjs)
  for (const fluxo of [proc.stdout, proc.stderr]) {
    readline.createInterface({ input: fluxo }).on("line", (linha) => {
      saida(formatarLinha(linha, nome));
    });
  }
  proc.on("exit", (code, sinal) => {
    const i = filhos.indexOf(proc);
    if (i >= 0) filhos.splice(i, 1);
    console.log(`[${nome}] encerrado (codigo ${code ?? sinal ?? 0})`);
    if (!reiniciar || encerrando) return;
    const seguidas = Date.now() - inicio > 10 * 60_000 ? 0 : quedas + 1;
    const espera = Math.min(60_000, 5_000 * 2 ** Math.max(0, seguidas - 1));
    console.log(`[${nome}] ${new Date().toLocaleTimeString("pt-BR")} caiu; subindo de novo em ${espera / 1000}s...`);
    setTimeout(() => {
      if (!encerrando) subir(nome, comando, args, cwd, true, seguidas);
    }, espera);
  });
  filhos.push(proc);
}

/** Segredo compartilhado entre painel, coletor e WhatsApp (dados/segredo-interno). */
function segredoInterno(raiz) {
  const doEnv = (process.env.PEGA_SEGREDO_INTERNO || "").trim();
  if (doEnv) return doEnv;
  const dir = process.env.PEGA_DADOS_DIR || path.join(raiz, "dados");
  fs.mkdirSync(dir, { recursive: true });
  const arquivo = path.join(dir, "segredo-interno");
  for (let i = 0; i < 5; i++) {
    try {
      const lido = fs.readFileSync(arquivo, "utf8").trim();
      if (lido) return lido;
    } catch {
      /* ainda nao existe */
    }
    const novo = crypto.randomBytes(32).toString("hex");
    const tmp = `${arquivo}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, novo, { mode: 0o600 });
      fs.linkSync(tmp, arquivo);
      return novo;
    } catch {
      /* outro processo criou antes */
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ja removido */
      }
    }
  }
  throw new Error(`Nao foi possivel criar ${arquivo}`);
}

function iniciarTudo() {
  for (const metodo of ["log", "error", "warn"]) {
    console[metodo] = (...partes) => {
      const texto = partes.map((p) => (p instanceof Error ? p.message : String(p))).join(" ");
      saida(formatarLinha(texto, "bot"));
    };
  }
  const raiz = process.cwd();
  const waDir = path.join(raiz, "servicos", "whatsapp");
  const appUrl = (process.env.APP_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
  const producao = process.argv.includes("--producao") || process.env.PEGA_PRODUCAO === "1";
  const garantirBuild = process.argv.includes("--garantir-build");
  const SEGREDO = segredoInterno(raiz);

  if (producao && !fs.existsSync(path.join(raiz, ".next", "BUILD_ID"))) {
    if (garantirBuild) {
      console.log("[tudo] Modo producao sem .next/BUILD_ID; executando npm run build...");
      const rBuild =
        process.platform === "win32"
          ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm run build"], { cwd: raiz, stdio: "inherit" })
          : spawnSync("npm", ["run", "build"], { cwd: raiz, stdio: "inherit" });
      if (rBuild.status !== 0 || !fs.existsSync(path.join(raiz, ".next", "BUILD_ID"))) {
        console.error(`[tudo] Falha no build de producao (codigo ${rBuild.status ?? 1}).`);
        process.exit(rBuild.status ?? 1);
      }
    } else {
      console.log("[tudo] Modo producao sem build. Rode antes: npm run build (ou use npm run producao).");
      process.exit(1);
    }
  }

  console.log(
    `[tudo] Subindo pega-oferta ${producao ? "(PRODUCAO)" : "(desenvolvimento)"}: Web + WhatsApp QR + Coletor 20s + Piloto Automatico...`
  );
  painel = criarPainel({ raiz, appUrl, segredo: SEGREDO });
  painel.ligar();
  subir("web", "npm", ["run", producao ? "start" : "dev"], raiz, true);

  // No Mac, o computador dormindo derruba o WhatsApp e para tudo. Enquanto o pega estiver rodando,
  // o caffeinate impede o Mac de dormir sozinho (a tela ainda apaga). PEGA_DEIXAR_DORMIR=1 desliga.
  if (process.platform === "darwin" && process.env.PEGA_DEIXAR_DORMIR !== "1") {
    try {
      const cafe = spawn("caffeinate", ["-i", "-s", "-w", String(process.pid)], { stdio: "ignore" });
      cafe.on("error", () => {});
      cafe.unref();
      console.log("[tudo] Mac acordado enquanto o pega roda (caffeinate).");
    } catch {
      /* sem caffeinate segue normal */
    }
  }

  if (fs.existsSync(path.join(waDir, "node_modules"))) {
    subir("whatsapp", "npm", ["start"], waDir, true);
  } else {
    console.log("[tudo] servicos/whatsapp nao instalado. Rode: cd servicos/whatsapp && npm install");
  }

  // Link curto (ir.doispila.me): sem o tunel, os links dos posts nao abrem
  const tunel = manterTunel();

  // Coletor continuo de todas as fontes ativas a cada 20 segundos (sem duplicar)
  let coletandoFontes = false;
  let jaConectouWeb = false;
  async function rodarColetorContinuo() {
    if (coletandoFontes) return;
    coletandoFontes = true;
    let novas = 0;
    let repetidas = 0;
    painel?.coletaComecou();
    try {
      const res = await fetch(`${appUrl}/api/fontes/coletar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-pega-segredo": SEGREDO },
        body: JSON.stringify({ automatico: true }),
        signal: AbortSignal.timeout(90_000),
      });
      jaConectouWeb = true;
      if (!res.ok) {
        console.error(`[coletor-20s] Falha HTTP ${res.status} ao acionar /api/fontes/coletar`);
        return;
      }
      const out = await res.json().catch(() => ({}));
      novas = Number(out?.novas) || 0;
      repetidas = Number(out?.duplicadas) || 0;
      if (out?.novas > 0 && !painel?.ativo) {
        console.log(`[coletor-20s] +${out.novas} novas ofertas (${out.duplicadas || 0} duplicadas barradas)`);
      }
    } catch (err) {
      if (jaConectouWeb) {
        console.error("[coletor-20s] Erro ao acionar coleta:", err instanceof Error ? err.message : String(err));
      }
    } finally {
      coletandoFontes = false;
      painel?.coletaTerminou(novas, repetidas);
    }
  }

  const inicioColetor = setTimeout(() => {
    rodarColetorContinuo();
  }, 6_000);

  const timerColetor = setInterval(() => {
    rodarColetorContinuo();
  }, 20_000);

  // O Piloto Automatico agora roda dentro do proprio servidor (src/instrumentation.ts).

  function encerrar() {
    if (encerrando) return;
    encerrando = true;
    painel?.desligar();
    clearTimeout(inicioColetor);
    clearInterval(timerColetor);
    for (const p of [...filhos, tunel.parar()]) {
      encerrarArvoreProcesso(p);
    }
    process.exit(0);
  }

  process.on("SIGINT", encerrar);
  process.on("SIGTERM", encerrar);
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  iniciarTudo();
}