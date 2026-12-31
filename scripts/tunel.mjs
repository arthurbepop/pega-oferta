/**
 * Tunel do link curto (ir.doispila.me): sobe junto com o bot e volta sozinho se cair.
 *
 * Antes so o reiniciar-bot.cmd ligava o cloudflared. Quando o PC reiniciava, a tarefa agendada
 * subia o bot sem ele e os links dos posts davam erro 1033 (25 a 31/12/2026).
 *
 * PEGA_TUNEL_NOME troca o nome do tunel; "desligado" nao liga nenhum.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TUNEL_URL = (process.env.PEGA_TUNEL_URL || "https://ir.doispila.me").replace(/\/+$/, "");
export const TUNEL_NOME = (process.env.PEGA_TUNEL_NOME || "doispila").trim();
const INTERVALO_MS = 60_000;

/**
 * Testa o endereco publico. `conectado` diz se ha um tunel ligado: com o painel ainda subindo o
 * Cloudflare responde 502, e ai o tunel esta de pe. Sem tunel nenhum, responde 530 (erro 1033).
 */
export async function checarTunel({ url = TUNEL_URL, buscar = fetch, timeoutMs = 8_000 } = {}) {
  try {
    const res = await buscar(`${url}/l/ping`, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual", cache: "no-store" });
    const texto = (await res.text().catch(() => "")).trim();
    if (texto === "pega-ok") return { ok: true, conectado: true, detalhe: "OK" };
    return { ok: false, conectado: res.status !== 530, detalhe: res.status === 530 ? "túnel desligado" : `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, conectado: false, detalhe: err instanceof Error ? err.message : String(err) };
  }
}

function caminhoCloudflared() {
  if (process.platform !== "win32") return "cloudflared";
  const padrao = "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
  return fs.existsSync(padrao) ? padrao : "cloudflared.exe";
}

/**
 * Confere a cada minuto e liga o cloudflared quando nao ha tunel de pe. Se outro ja estiver
 * ligado (o do reiniciar-bot.cmd), nao abre um segundo.
 */
export function manterTunel({
  nome = TUNEL_NOME,
  checar = checarTunel,
  iniciar = spawn,
  intervaloMs = INTERVALO_MS,
  log = console.log,
} = {}) {
  let proc = null;
  let parado = !nome || nome === "desligado";
  let timer = null;

  async function conferir() {
    if (parado || proc) return;
    const estado = await checar();
    if (parado || proc || estado.conectado) return;
    const args = ["tunnel", "--loglevel", "warn", "--logfile", path.join(os.tmpdir(), "doispila-tunel.log"), "run", nome];
    const novo = iniciar(caminhoCloudflared(), args, { stdio: "ignore", windowsHide: true });
    proc = novo;
    const soltar = (motivo) => {
      if (proc !== novo) return;
      proc = null;
      if (!parado) log(`[tunel] link curto parou (${motivo}); tento de novo em até ${Math.round(intervaloMs / 1000)}s`);
    };
    novo.on("error", (err) => soltar(err.message));
    novo.on("exit", (codigo, sinal) => soltar(`código ${codigo ?? sinal ?? 0}`));
    log("[tunel] ligando o link curto");
  }

  if (!parado) {
    timer = setInterval(() => void conferir(), intervaloMs);
    void conferir();
  }
  return {
    conferir,
    parar() {
      parado = true;
      clearInterval(timer);
      return proc;
    },
  };
}
