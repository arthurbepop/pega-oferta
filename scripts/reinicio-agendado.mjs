/**
 * Reinicio agendado e supervisionado (sem intervencao manual) do pega-oferta.
 *
 * Fluxo (executado na pasta de producao na branch `main`):
 *  1. Pre-checagem: branch `main`, arvore rastreada limpa, tarefa agendada `PegaOferta-Bot` existente,
 *     painel ativo em :3000 e WhatsApp ativo em :4320 (exceto com `--permitir-parado`) e Telegram operacional pareado.
 *     Se qualquer item falhar -> NAO reinicia, registra log e avisa no Telegram.
 *  2. Backup consistente (`scripts/backup.mjs --testar-restauracao`) e snapshot (`scripts/snapshot.mjs`).
 *  3. (Apenas modo real) `git pull --ff-only origin main` (salva o commit anterior para rollback),
 *     para `PegaOferta-Bot` via `schtasks /End` (aguarda parada graciosa e limpa portas se sobrar filho)
 *     e sobe via `schtasks /Run` (nunca como processo filho deste script!).
 *  4. Validacao pos-reinicio: painel :3000 OK, `PRAGMA user_version >= VERSAO_SCHEMA` + `integrity_check = ok`,
 *     WhatsApp :4320 `conectado`, 1 ciclo de coleta pos-boot concluido sem erro critico no log e snapshot sem perdas.
 *  5. Sucesso -> envia resumo curto no Telegram operacional.
 *     Falha (modo real) -> para `PegaOferta-Bot`, mantem o banco atual (envios feitos depois do backup
 *     continuam registrados), volta para o commit anterior (`git reset --hard <commitAnterior>`), sobe `PegaOferta-Bot` via `schtasks /Run`,
 *     valida retorno e avisa no Telegram com o motivo.
 *
 * Uso:
 *   node scripts/reinicio-agendado.mjs --dry-run
 *   node scripts/reinicio-agendado.mjs [--esperado-commit <hash>] [--rollback-commit <hash>] [--permitir-parado]
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { VERSAO_SCHEMA } from "../src/lib/migrations.ts";

const PORTA_WEB = 3000;
const PORTA_WA = 4320;
const APP_URL = (process.env.APP_URL || `http://127.0.0.1:${PORTA_WEB}`).replace(/\/+$/, "");
const WA_URL = (process.env.WHATSAPP_URL || `http://127.0.0.1:${PORTA_WA}`).replace(/\/+$/, "");
export const TAREFA_BOT_PADRAO = "PegaOferta-Bot";

const PADROES_ERRO_CRITICO = [
  /SQLITE_BUSY/i,
  /SQLITE_CORRUPT/i,
  /SQLITE_ERROR/i,
  /EADDRINUSE/i,
  /UnhandledPromiseRejection/i,
  /ERR_UNHANDLED_ERROR/i,
  /\bSyntaxError:/,
  /\bReferenceError:/,
  /Cannot find module/i,
  /Falha na migracao/i,
  /EnderecoBloqueado[^\r\n]*(?:amazon\.|mercadolivre\.|meli\.|shopee\.|shope\.ee|promobit\.|pechinchou\.|t\.me|aliexpress\.|awin\.com)/i,
];

export function carimboAgora(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function criarSanitizador(segredos = []) {
  const literais = segredos.filter((s) => typeof s === "string" && s.length >= 6);
  return function sanitizar(texto) {
    let out = String(texto ?? "");
    for (const seg of literais) {
      out = out.split(seg).join("<redacted>");
    }
    out = out
      .replace(/bot\d{5,}:[A-Za-z0-9_-]{15,}/g, "bot<redacted>")
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1<redacted>")
      .replace(/po_live_[A-Za-z0-9_-]+/g, "po_live_<redacted>")
      .replace(/((?:token|secret|password|apikey|segredo)\s*[=:]\s*)[^\s&"',}]+/gi, "$1<redacted>");
    return out;
  };
}

export function detectarErrosCriticosNoLog(conteudoLog) {
  const achados = [];
  const linhas = String(conteudoLog || "").split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha) continue;
    for (const rx of PADROES_ERRO_CRITICO) {
      if (rx.test(linha)) {
        achados.push(`L${i + 1}: ${linha.trim().slice(0, 220)}`);
        break;
      }
    }
    if (achados.length >= 10) break;
  }
  return achados;
}

/**
 * Rollback so de codigo: o banco atual fica, com os envios feitos depois do backup. So vale se a
 * versao nova nao migrou o banco: com migracao, o codigo antigo rodaria em cima de um schema que ele
 * nao conhece. Nesse caso (ou com banco danificado) para aqui e deixa a decisao para uma pessoa.
 */
export function conferirBancoParaRollback(backupDir, dadosDir) {
  const antes = inspecionarSqlite(path.join(backupDir, "dados", "pega-oferta.db"));
  const atual = inspecionarSqlite(path.join(dadosDir, "pega-oferta.db"));
  if (!atual.integridadeOk) {
    throw new Error(`ROLLBACK PARADO: banco atual falhou em integrity_check (${atual.integridade.slice(0, 3).join(", ")}). Nada foi restaurado.`);
  }
  if (atual.userVersion !== antes.userVersion) {
    throw new Error(`ROLLBACK PARADO: houve migracao do banco (${antes.userVersion} -> ${atual.userVersion}). Codigo e banco ficaram como estao.`);
  }
  return atual;
}

/** Volta o codigo sem tocar no banco. Confere antes de parar o bot e de novo com ele parado. */
export async function executarRollbackDeCodigo({ backupDir, dadosDir, parar, reverterCodigo, subir }) {
  conferirBancoParaRollback(backupDir, dadosDir);
  await parar();
  let info;
  try {
    info = conferirBancoParaRollback(backupDir, dadosDir);
  } catch (err) {
    subir(); // migrou entre as duas conferencias: a versao nova volta ao ar
    throw err;
  }
  reverterCodigo();
  subir();
  return info;
}

/** Restauracao manual do backup. O rollback automatico nao usa: apagaria os envios feitos depois dele. */
export function restaurarBancoDeBackup(backupDir, dadosDir) {
  const dbBackup = path.join(backupDir, "dados", "pega-oferta.db");
  const dbDestino = path.join(dadosDir, "pega-oferta.db");
  if (!fs.existsSync(dbBackup)) {
    throw new Error(`Arquivo de backup nao encontrado: ${dbBackup}`);
  }

  // Valida integridade do backup antes de sobrescrever o banco ativo
  const checkOrigem = inspecionarSqlite(dbBackup);
  if (!checkOrigem.integridadeOk) {
    throw new Error(`Backup corrompido (${checkOrigem.integridade.join(", ")}); restauracao abortada.`);
  }

  // Remove WAL/SHM antigos para impedir replay de transacoes pos-migracao sobre o backup restaurado
  for (const sufixo of ["-wal", "-shm"]) {
    const aux = `${dbDestino}${sufixo}`;
    if (fs.existsSync(aux)) fs.rmSync(aux, { force: true });
  }

  fs.copyFileSync(dbBackup, dbDestino);

  const checkDestino = inspecionarSqlite(dbDestino);
  if (!checkDestino.integridadeOk) {
    throw new Error(`Banco restaurado falhou em integrity_check: ${checkDestino.integridade.join(", ")}`);
  }
  return checkDestino;
}

export function inspecionarSqlite(arquivoDb) {
  const db = new DatabaseSync(arquivoDb, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    const uv = db.prepare("PRAGMA user_version;").get();
    const ic = db.prepare("PRAGMA integrity_check;").all();
    const integridade = ic.map((r) => r.integrity_check);
    const integridadeOk = integridade.length === 1 && integridade[0] === "ok";
    let ultimaColeta = null;
    try {
      const row = db.prepare("SELECT MAX(ultima_coleta) AS max_coleta FROM fontes WHERE ativa = 1").get();
      ultimaColeta = row?.max_coleta || null;
    } catch {
      /* tabela ausente em banco minimo */
    }
    return {
      userVersion: Number(uv?.user_version ?? 0),
      integridadeOk,
      integridade,
      ultimaColeta,
    };
  } finally {
    db.close();
  }
}

export function parseArgs(argv) {
  const val = (flag, padrao = "") => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] ? String(argv[i + 1]).trim() : padrao;
  };
  return {
    dryRun: argv.includes("--dry-run"),
    naoEnviarTelegram: argv.includes("--nao-enviar-telegram"),
    permitirParado: argv.includes("--permitir-parado"),
    semPull: argv.includes("--sem-pull"),
    semBuild: argv.includes("--sem-build"),
    branchEsperada: val("--branch", "main"),
    tarefaBot: val("--tarefa", TAREFA_BOT_PADRAO),
    esperadoCommit: val("--esperado-commit", ""),
    rollbackCommit: val("--rollback-commit", ""),
    timeoutGraciosoMs: Number(val("--timeout-gracioso-ms", "20000")) || 20000,
    timeoutBootMs: Number(val("--timeout-boot-ms", "120000")) || 120000,
    timeoutColetaMs: Number(val("--timeout-coleta-ms", "90000")) || 90000,
  };
}

export function versaoSchemaAtual() {
  return VERSAO_SCHEMA;
}

async function lerVersaoSchemaPosPull(raiz) {
  try {
    const modUrl = `${pathToFileURL(path.join(raiz, "src", "lib", "migrations.ts")).href}?t=${Date.now()}`;
    const mod = await import(modUrl);
    if (Number.isInteger(mod.VERSAO_SCHEMA) && mod.VERSAO_SCHEMA > 0) return mod.VERSAO_SCHEMA;
  } catch {
    /* usa versao carregada no inicio */
  }
  return VERSAO_SCHEMA;
}

export function montarComandoSchtasks(acao, nomeTarefa = TAREFA_BOT_PADRAO) {
  if (acao === "query") return { cmd: "schtasks.exe", args: ["/Query", "/TN", nomeTarefa] };
  if (acao === "end") return { cmd: "schtasks.exe", args: ["/End", "/TN", nomeTarefa] };
  if (acao === "run") return { cmd: "schtasks.exe", args: ["/Run", "/TN", nomeTarefa] };
  throw new Error(`Acao schtasks desconhecida: ${acao}`);
}

function executarSchtasks(acao, nomeTarefa) {
  const { cmd, args } = montarComandoSchtasks(acao, nomeTarefa);
  return spawnSync(cmd, args, { encoding: "utf8", windowsHide: true });
}

function tarefaBotExiste(nomeTarefa) {
  const r = executarSchtasks("query", nomeTarefa);
  return r.status === 0;
}

function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function portaAberta(porta, host = "127.0.0.1", timeoutMs = 1500) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port: porta, host });
    const fim = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => fim(false));
    sock.once("connect", () => fim(true));
    sock.once("error", () => fim(false));
  });
}

function lerSegredoInterno(dadosDir) {
  const doEnv = (process.env.PEGA_SEGREDO_INTERNO || "").trim();
  if (doEnv) return doEnv;
  const arq = path.join(dadosDir, "segredo-interno");
  if (!fs.existsSync(arq)) return "";
  return fs.readFileSync(arq, "utf8").trim();
}

function lerTelegramOperacional(arquivoDb) {
  const db = new DatabaseSync(arquivoDb, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    const bot = db
      .prepare("SELECT token, nome FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1")
      .get();
    const opRow = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'operacao_respostas'").get();
    let chatId = "";
    let nomeChat = "";
    if (opRow?.valor) {
      try {
        const parsed = JSON.parse(opRow.valor);
        chatId = String(parsed.chat_id || "").trim();
        nomeChat = String(parsed.nome_chat || "").trim();
      } catch {
        /* ignora json invalido */
      }
    }
    return {
      token: String(bot?.token || "").trim(),
      botNome: String(bot?.nome || "").trim(),
      chatId,
      nomeChat,
    };
  } finally {
    db.close();
  }
}

async function enviarTelegramOperacional(tg, texto, log, desabilitado = false) {
  if (desabilitado) {
    log("[telegram] Envio desabilitado por --nao-enviar-telegram.");
    return { ok: true, simulado: true };
  }
  if (!tg?.token || !tg?.chatId) {
    log("[telegram] AVISO: bot ou chat_id operacional ausente; aviso nao enviado.");
    return { ok: false, motivo: "sem_credencial_ou_chat" };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: tg.chatId,
        text: texto,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      log(`[telegram] ERRO ao enviar aviso (HTTP ${res.status}): ${data?.description || "falha desconhecida"}`);
      return { ok: false, motivo: data?.description || `HTTP ${res.status}` };
    }
    log(`[telegram] Mensagem enviada com sucesso para o chat operacional (${tg.nomeChat || "pareado"}, message_id=${data.result?.message_id ?? "?"}).`);
    return { ok: true, messageId: data.result?.message_id };
  } catch (err) {
    log(`[telegram] ERRO de rede ao enviar aviso: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

function gitCmd(raiz, args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8", windowsHide: true }).trim();
}

async function checarPainel(segredo, timeoutMs = 15_000) {
  try {
    const res = await fetch(`${APP_URL}/api/v1/status`, {
      headers: segredo ? { "x-pega-segredo": segredo } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, detalhe: `HTTP ${res.status}` };
    const data = await res.json().catch(() => null);
    return { ok: Boolean(data?.ok), status: res.status, data };
  } catch (err) {
    return { ok: false, detalhe: err instanceof Error ? err.message : String(err) };
  }
}

async function checarWhatsapp(segredo, timeoutMs = 10_000) {
  try {
    const res = await fetch(`${WA_URL}/status`, {
      headers: segredo ? { "x-whatsapp-token": segredo } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, estado: "erro_http" };
    const data = await res.json().catch(() => null);
    return {
      ok: true,
      conectado: data?.estado === "conectado",
      estado: String(data?.estado || "desconhecido"),
      instancias: Array.isArray(data?.instancias) ? data.instancias.length : 0,
    };
  } catch (err) {
    return { ok: false, conectado: false, estado: "offline", detalhe: err instanceof Error ? err.message : String(err) };
  }
}

function listarPidsBotWindows() {
  const ps = [
    "$pids = New-Object System.Collections.Generic.List[object]",
    "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*scripts*tudo.mjs*' } | ForEach-Object { $pids.Add([pscustomobject]@{ pid = [int]$_.ProcessId; papel = 'tudo' }) }",
    `Get-NetTCPConnection -LocalPort ${PORTA_WEB},${PORTA_WA} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $pids.Add([pscustomobject]@{ pid = [int]$_.OwningProcess; papel = ('porta_' + $_.LocalPort) }) }`,
    "$pids | Sort-Object pid -Unique | ConvertTo-Json -Compress",
  ].join("; ");

  const r = spawnSync("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps], { encoding: "utf8", windowsHide: true });
  const raw = (r.stdout || "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const lista = Array.isArray(parsed) ? parsed : [parsed];
    return lista.filter((x) => Number.isInteger(x?.pid) && x.pid > 0 && x.pid !== process.pid);
  } catch {
    return [];
  }
}

function taskkill(pid, forcado) {
  const args = ["/PID", String(pid), "/T"];
  if (forcado) args.push("/F");
  return spawnSync("taskkill.exe", args, { encoding: "utf8", windowsHide: true });
}

async function pararBotViaTarefa(nomeTarefa, timeoutGraciosoMs, log) {
  log(`[parada] Encerrando tarefa agendada '${nomeTarefa}' via schtasks /End...`);
  executarSchtasks("end", nomeTarefa);

  // Aguarda encerramento normal (sem /F)
  const limite = Date.now() + timeoutGraciosoMs;
  while (Date.now() < limite) {
    const restantes = listarPidsBotWindows();
    const p3000 = await portaAberta(PORTA_WEB);
    const p4320 = await portaAberta(PORTA_WA);
    if (restantes.length === 0 && !p3000 && !p4320) {
      log("[parada] Servicos encerrados normalmente apos schtasks /End.");
      await esperar(1500);
      return;
    }
    // Se ainda restaram processos apos schtasks /End, tenta encerramento normal sem /F antes do fallback
    if (Date.now() > limite - timeoutGraciosoMs + 3000) {
      for (const item of restantes) taskkill(item.pid, false);
    }
    await esperar(1000);
  }

  // Fallback forcado apenas apos esgotar o tempo limite do encerramento normal
  const restantes = listarPidsBotWindows();
  if (restantes.length > 0) {
    log(
      `[parada] Encerramento normal excedeu ${Math.round(timeoutGraciosoMs / 1000)}s; ` +
        `aplicando fallback forcado (/T /F) nos PIDs restantes: ${restantes.map((x) => `${x.pid}(${x.papel})`).join(", ")}`
    );
    for (const item of restantes) {
      taskkill(item.pid, true);
    }
  }

  const limitePosForca = Date.now() + 15_000;
  while (Date.now() < limitePosForca) {
    const p3000 = await portaAberta(PORTA_WEB);
    const p4320 = await portaAberta(PORTA_WA);
    if (!p3000 && !p4320) {
      log("[parada] Portas :3000 e :4320 confirmadas livres.");
      await esperar(1500);
      return;
    }
    await esperar(1000);
  }
  throw new Error("Portas :3000 ou :4320 permaneceram ocupadas mesmo apos fallback de parada.");
}

function subirBotViaTarefa(nomeTarefa, log) {
  const r = executarSchtasks("run", nomeTarefa);
  if (r.status !== 0) {
    const msg = `${r.stdout || ""} ${r.stderr || ""}`.trim();
    throw new Error(`Falha ao iniciar tarefa '${nomeTarefa}' via schtasks /Run (codigo ${r.status}): ${msg}`);
  }
  log(`[subida] Tarefa agendada '${nomeTarefa}' iniciada via schtasks /Run (processo independente deste terminal).`);
}

function rodarNodeScript(raiz, scriptRelativo, args, sanitizar, log) {
  const res = spawnSync(process.execPath, [path.join(raiz, scriptRelativo), ...args], {
    cwd: raiz,
    encoding: "utf8",
    windowsHide: true,
  });
  for (const linha of `${res.stdout || ""}\n${res.stderr || ""}`.split(/\r?\n/)) {
    if (linha.trim()) log(`  ${sanitizar(linha)}`);
  }
  if (res.status !== 0) {
    throw new Error(`Script ${scriptRelativo} falhou com codigo ${res.status ?? 1}.`);
  }
}

function lerLogDesdeOffset(caminho, offsetBytes) {
  if (!caminho || !fs.existsSync(caminho)) return "";
  const stat = fs.statSync(caminho);
  const inicio = stat.size >= offsetBytes ? offsetBytes : 0;
  const tam = stat.size - inicio;
  if (tam <= 0) return "";
  const fd = fs.openSync(caminho, "r");
  try {
    const buf = Buffer.alloc(tam);
    fs.readSync(fd, buf, 0, tam, inicio);
    return buf.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Commit de volta em caso de falha. No deploy automatico o push costuma sair desta mesma pasta: o HEAD
 * antes do pull ja e o commit com problema, entao vale o commit do build anterior (--rollback-commit).
 */
export function escolherAlvoRollback({ rollbackCommit = "", commitAntesDoPull = "" } = {}) {
  return rollbackCommit || commitAntesDoPull;
}

/** Build em staging falhou (bot intacto): devolve o codigo ao commit do build em uso. */
export function reverterGitAposFalhaBuild(raiz, { pullExecutado, headAtivo, alvo, log = () => {} }) {
  if (!pullExecutado || !alvo || headAtivo === alvo) return false;
  log(`[build] Revertendo o codigo para ${alvo.slice(0, 7)} apos falha no build...`);
  gitCmd(raiz, ["reset", "--hard", alvo]);
  return true;
}

/** Rollback depois da subida: devolve o codigo ao commit do build anterior. */
export function reverterGitNoRollback(raiz, { pullExecutado, alvo }) {
  if (pullExecutado) {
    gitCmd(raiz, ["reset", "--hard", alvo]);
  } else if (alvo) {
    gitCmd(raiz, ["checkout", alvo]);
  }
}

export const DIST_STAGING = ".next-staging";
export const DIST_ANTERIOR = ".next-prev";

/**
 * Executa `next build` em pasta isolada (.next-staging) para nunca corromper o .next/ em uso
 * pelo bot vivo. Se falhar, remove .next-staging e lanca erro sem tocar nos servicos.
 */
export function executarBuildProducaoStaging(
  raiz,
  { sanitizar = (s) => s, log = () => {}, executar = spawnSync } = {}
) {
  const stagingPath = path.join(raiz, DIST_STAGING);
  if (fs.existsSync(stagingPath)) {
    fs.rmSync(stagingPath, { recursive: true, force: true });
  }
  log(`[build] Executando next build em staging (${DIST_STAGING}) sem tocar no bot ativo...`);
  const arquivosProtegidos = ["tsconfig.json", "next-env.d.ts"].map((nome) => {
    const caminho = path.join(raiz, nome);
    return { caminho, antes: fs.existsSync(caminho) ? fs.readFileSync(caminho, "utf8") : null };
  });
  const env = { ...process.env, NEXT_DIST_DIR: DIST_STAGING };
  const isWin = process.platform === "win32";
  let r;
  try {
    r = isWin
      ? executar("cmd.exe", ["/d", "/s", "/c", "npx next build"], { cwd: raiz, env, encoding: "utf8", windowsHide: true })
      : executar("npx", ["next", "build"], { cwd: raiz, env, encoding: "utf8", windowsHide: true });
  } finally {
    // O Next.js reescreve tsconfig.json e next-env.d.ts ao usar distDir customizado;
    // restaurar evita sujar a arvore git de producao.
    for (const arq of arquivosProtegidos) {
      if (arq.antes !== null && fs.existsSync(arq.caminho)) {
        const atual = fs.readFileSync(arq.caminho, "utf8");
        if (atual !== arq.antes) fs.writeFileSync(arq.caminho, arq.antes, "utf8");
      }
    }
  }

  const buildIdPath = path.join(stagingPath, "BUILD_ID");
  if (r.status !== 0 || !fs.existsSync(buildIdPath)) {
    const erroResumo = sanitizar((r.stderr || r.stdout || "").trim()).split(/\r?\n/).slice(-6).join(" | ");
    if (fs.existsSync(stagingPath)) {
      fs.rmSync(stagingPath, { recursive: true, force: true });
    }
    throw new Error(
      `Build de producao (next build) falhou (codigo ${r.status ?? 1})${erroResumo ? `: ${erroResumo.slice(0, 300)}` : ""}`
    );
  }
  log(`[build] Build em staging concluido com sucesso (BUILD_ID=${fs.readFileSync(buildIdPath, "utf8").trim()}).`);
}

/**
 * Promove .next-staging -> .next (guardando o anterior em .next-prev para eventual rollback).
 * `head` vira .next/build-head.txt: o reiniciar-bot.cmd compara esse carimbo com o HEAD e, se
 * estiver velho, recompila com o bot parado (21/12/2026: quase 4 min fora do ar).
 */
export function promoverBuildStaging(raiz, log = () => {}, head = "") {
  const atual = path.join(raiz, ".next");
  const staging = path.join(raiz, DIST_STAGING);
  const anterior = path.join(raiz, DIST_ANTERIOR);
  if (!fs.existsSync(path.join(staging, "BUILD_ID"))) {
    throw new Error(`Pasta de build staging ausente ou incompleta: ${staging}`);
  }
  if (head) {
    fs.writeFileSync(path.join(staging, "build-head.txt"), `${head}\r\n`, "utf8");
  }
  if (fs.existsSync(anterior)) {
    fs.rmSync(anterior, { recursive: true, force: true });
  }
  if (fs.existsSync(atual)) {
    fs.renameSync(atual, anterior);
  }
  fs.renameSync(staging, atual);
  log("[build] Build staging promovido para .next (build anterior salvo em .next-prev).");
}

/** Restaura .next-prev -> .next durante rollback automatico. */
export function restaurarBuildAnterior(raiz, log = () => {}) {
  const atual = path.join(raiz, ".next");
  const anterior = path.join(raiz, DIST_ANTERIOR);
  if (!fs.existsSync(anterior)) return false;
  if (fs.existsSync(atual)) {
    fs.rmSync(atual, { recursive: true, force: true });
  }
  fs.renameSync(anterior, atual);
  log("[rollback] Build anterior (.next-prev) restaurado para .next.");
  return true;
}

export function limparBuildAnterior(raiz) {
  const anterior = path.join(raiz, DIST_ANTERIOR);
  if (fs.existsSync(anterior)) {
    fs.rmSync(anterior, { recursive: true, force: true });
  }
}

async function aguardarValidacaoPosBoot({
  dbPath,
  segredo,
  coletaLimiteMinIso,
  caminhoLogRuntime,
  offsetLogRuntime,
  versaoSchemaEsperada,
  exigirVersaoSchema,
  timeoutBootMs,
  timeoutColetaMs,
  log,
}) {
  // 1. Painel :3000 responde (chamando /api/v1/status, que tambem executa getDb() / migracoes)
  log("[validacao] Aguardando painel responder em 127.0.0.1:3000...");
  let painel = { ok: false, detalhe: "timeout" };
  const limiteBoot = Date.now() + timeoutBootMs;
  while (Date.now() < limiteBoot) {
    painel = await checarPainel(segredo, 20_000);
    if (painel.ok) break;
    await esperar(2500);
  }
  if (!painel.ok) {
    throw new Error(`Painel em 127.0.0.1:3000 nao respondeu OK dentro do prazo (${painel.detalhe || "sem detalhe"}).`);
  }
  log(`[validacao] Painel :3000 OK (ofertas_total=${painel.data?.ofertas_total ?? "?"}).`);

  // 2. PRAGMA user_version >= VERSAO_SCHEMA e integrity_check = ok
  const infoDb = inspecionarSqlite(dbPath);
  if (!infoDb.integridadeOk) {
    throw new Error(`SQLite falhou em integrity_check: ${infoDb.integridade.join(", ")}`);
  }
  if (exigirVersaoSchema && infoDb.userVersion < versaoSchemaEsperada) {
    throw new Error(`PRAGMA user_version esperado>=${versaoSchemaEsperada}, obtido=${infoDb.userVersion}.`);
  }
  log(
    `[validacao] SQLite OK: integrity_check=ok, PRAGMA user_version=${infoDb.userVersion}` +
      (exigirVersaoSchema
        ? ` (esperado>=${versaoSchemaEsperada}).`
        : ` (dry-run: exigira >=${versaoSchemaEsperada} no reinicio real).`)
  );

  // 3. WhatsApp conectado em :4320
  log("[validacao] Aguardando WhatsApp conectado em 127.0.0.1:4320...");
  let wa = { ok: false, conectado: false, estado: "offline" };
  const limiteWa = Date.now() + timeoutBootMs;
  while (Date.now() < limiteWa) {
    wa = await checarWhatsapp(segredo, 10_000);
    if (wa.ok && wa.conectado) break;
    await esperar(2500);
  }
  if (!wa.ok || !wa.conectado) {
    throw new Error(`WhatsApp em 127.0.0.1:4320 nao atingiu estado=conectado (estado=${wa.estado}).`);
  }
  log(`[validacao] WhatsApp :4320 OK (estado=${wa.estado}, instancias=${wa.instancias}).`);

  // 4. Um ciclo de coleta concluido apos o boot (ultima_coleta avancou)
  log(`[validacao] Aguardando ciclo de coleta (referencia=${coletaLimiteMinIso || "nenhuma"})...`);
  let coletaNova = null;
  const limiteColeta = Date.now() + timeoutColetaMs;
  while (Date.now() < limiteColeta) {
    const atual = inspecionarSqlite(dbPath).ultimaColeta;
    if (atual && (!coletaLimiteMinIso || atual > coletaLimiteMinIso)) {
      coletaNova = atual;
      break;
    }
    await esperar(3000);
  }
  if (!coletaNova) {
    throw new Error(`Nenhum ciclo de coleta concluiu dentro de ${Math.round(timeoutColetaMs / 1000)}s.`);
  }
  log(`[validacao] Ciclo de coleta concluido com sucesso (nova ultima_coleta=${coletaNova}).`);

  // 5. Log de runtime sem erros criticos (quando disponivel no modo real)
  if (caminhoLogRuntime && fs.existsSync(caminhoLogRuntime)) {
    const trechoNovo = lerLogDesdeOffset(caminhoLogRuntime, offsetLogRuntime);
    const erros = detectarErrosCriticosNoLog(trechoNovo);
    if (erros.length > 0) {
      throw new Error(`Erros criticos encontrados no log pos-boot: ${erros.slice(0, 3).join(" | ")}`);
    }
    log(`[validacao] Log de runtime (${path.basename(caminhoLogRuntime)}) verificado sem erros criticos.`);
  }

  return { infoDb, wa, coletaNova };
}

export const MAX_IDADE_LOCK_MS = 30 * 60_000;

function processoExiste(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM significa que o processo existe, apenas pertence a outro usuario/sessao
    return err?.code === "EPERM";
  }
}

/**
 * Avalia se `.reinicio-agendado.lock` representa uma execucao realmente ativa.
 * Ignora trava obsoleta se o JSON estiver corrompido, se tiver mais de 30 min ou se o PID nao existir mais.
 */
export function avaliarLockReinicio(
  lockPath,
  { agoraMs = Date.now(), maxIdadeMs = MAX_IDADE_LOCK_MS, pidExiste = processoExiste } = {}
) {
  if (!fs.existsSync(lockPath)) return { ativo: false, obsoleto: false, motivo: "" };
  let dados = null;
  try {
    dados = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  } catch {
    return { ativo: false, obsoleto: true, motivo: "arquivo de lock corrompido/ilegivel" };
  }
  const inicioMs = dados?.inicio ? Date.parse(dados.inicio) : NaN;
  const pid = Number(dados?.pid);
  if (!Number.isFinite(inicioMs) || agoraMs - inicioMs > maxIdadeMs) {
    const min = Number.isFinite(inicioMs) ? Math.round((agoraMs - inicioMs) / 60_000) : "?";
    return { ativo: false, obsoleto: true, motivo: `lock expirado (${min} min > 30 min)` };
  }
  if (!pidExiste(pid)) {
    return { ativo: false, obsoleto: true, motivo: `PID ${pid || "?"} nao existe mais` };
  }
  return { ativo: true, obsoleto: false, motivo: `PID ${pid} ativo desde ${dados.inicio}` };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const raiz = process.cwd();
  const dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados");
  const backupsDir = path.join(dadosDir, "backups");
  const dbPath = path.join(dadosDir, "pega-oferta.db");
  const runtimeLogPath = path.join(backupsDir, "bot-runtime.log");
  fs.mkdirSync(backupsDir, { recursive: true });

  const carimbo = carimboAgora();
  const logPath = path.join(backupsDir, `reinicio-${opts.dryRun ? "dryrun" : "real"}-${carimbo}.log`);
  const lockPath = path.join(backupsDir, ".reinicio-agendado.lock");

  const segredo = lerSegredoInterno(dadosDir);
  const tg = fs.existsSync(dbPath) ? lerTelegramOperacional(dbPath) : { token: "", chatId: "", botNome: "", nomeChat: "" };
  const sanitizar = criarSanitizador([segredo, tg.token]);

  const log = (msg) => {
    const linha = `[${new Date().toISOString()}] ${sanitizar(msg)}`;
    console.log(linha);
    fs.appendFileSync(logPath, `${linha}\n`, "utf8");
  };

  const estadoLock = avaliarLockReinicio(lockPath);
  if (estadoLock.ativo) {
    log(`[lock] Ja existe um reinicio agendado em andamento (${estadoLock.motivo}). Abortando.`);
    process.exit(1);
  }
  if (estadoLock.obsoleto) {
    log(`[lock] Removendo lock obsoleto (${estadoLock.motivo}) e prosseguindo.`);
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      /* ignora */
    }
  }
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, inicio: new Date().toISOString(), dryRun: opts.dryRun }), "utf8");

  let backupDir = "";
  let snapshotPath = "";
  let servicosTocados = false;
  let commitAntesDoPull = "";
  let pullExecutado = false;

  try {
    log(`=== Reinicio agendado pega-oferta (${opts.dryRun ? "DRY-RUN" : "MODO REAL"}) ===`);
    log(`Log gravado em: ${logPath}`);

    // ---------- ETAPA 1: PRE-CHECAGEM ----------
    const falhasPre = [];
    const branchAtual = gitCmd(raiz, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const headInicial = gitCmd(raiz, ["rev-parse", "HEAD"]);
    commitAntesDoPull = headInicial;
    const statusRastreado = gitCmd(raiz, ["status", "--porcelain", "--untracked-files=no"]);

    log(`[pre-check] Branch=${branchAtual}, HEAD=${headInicial.slice(0, 7)}, rastreados_sujos=${statusRastreado ? "SIM" : "NAO"}`);

    if (branchAtual !== opts.branchEsperada) {
      falhasPre.push(`branch atual '${branchAtual}' difere de '${opts.branchEsperada}'`);
    }
    if (statusRastreado) {
      falhasPre.push("existem alteracoes locais nao commitadas em arquivos rastreados");
    }
    if (!tarefaBotExiste(opts.tarefaBot)) {
      falhasPre.push(`tarefa agendada '${opts.tarefaBot}' nao encontrada no Agendador do Windows`);
    } else {
      log(`[pre-check] Tarefa agendada '${opts.tarefaBot}' confirmada no Agendador do Windows.`);
    }
    if (!segredo) {
      falhasPre.push("segredo-interno ausente em dados/segredo-interno");
    }

    const porta3000 = await portaAberta(PORTA_WEB);
    const porta4320 = await portaAberta(PORTA_WA);
    const painelPre = porta3000 ? await checarPainel(segredo, 10_000) : { ok: false, detalhe: "porta 3000 fechada" };
    const waPre = porta4320 ? await checarWhatsapp(segredo, 10_000) : { ok: false, estado: "porta 4320 fechada" };

    log(
      `[pre-check] Porta :3000=${porta3000 ? "aberta" : "fechada"} (API=${painelPre.ok ? "OK" : "FALHA"}), ` +
        `Porta :4320=${porta4320 ? "aberta" : "fechada"} (WA=${waPre.estado})` +
        (opts.permitirParado ? " [--permitir-parado ativo]" : "")
    );

    if (!opts.permitirParado) {
      if (!porta3000 || !painelPre.ok) {
        falhasPre.push(`painel nao esta ativo em :3000 (${painelPre.detalhe || "erro"})`);
      }
      if (!porta4320 || !waPre.ok) {
        falhasPre.push(`servico WhatsApp nao esta ativo em :4320 (${waPre.estado})`);
      }
    }
    if (!tg.token || !tg.chatId) {
      falhasPre.push("chat operacional do Telegram nao configurado/pareado");
    } else {
      log(`[pre-check] Telegram operacional configurado (${tg.botNome} -> ${tg.nomeChat || "pareado"}).`);
    }

    if (falhasPre.length > 0) {
      const resumo = falhasPre.join("; ");
      log(`[pre-check] ABORTADO: ${resumo}. Nenhum servico foi reiniciado.`);
      await enviarTelegramOperacional(
        tg,
        `⚠️ Reinício agendado ABORTADO na pré-checagem (${opts.dryRun ? "DRY-RUN" : "REAL"}).\n• Motivo: ${resumo}\n• Serviços não foram tocados.`,
        log,
        opts.naoEnviarTelegram
      );
      process.exit(1);
    }
    log("[pre-check] APROVADO.");

    // ---------- ETAPA 2: BACKUP E SNAPSHOT ----------
    backupDir = path.join(backupsDir, `${opts.dryRun ? "dryrun" : "pre-reinicio"}-${carimbo}`);
    snapshotPath = path.join(backupsDir, `snapshot-${opts.dryRun ? "dryrun" : "pre-reinicio"}-${carimbo}.json`);

    log(`[backup] Executando scripts/backup.mjs em ${backupDir}...`);
    rodarNodeScript(raiz, "scripts/backup.mjs", ["--destino", backupDir, "--testar-restauracao"], sanitizar, log);

    log(`[snapshot] Executando scripts/snapshot.mjs em ${snapshotPath}...`);
    rodarNodeScript(raiz, "scripts/snapshot.mjs", ["--salvar", snapshotPath], sanitizar, log);

    const maxColetaAntes = inspecionarSqlite(dbPath).ultimaColeta;
    log(`[estado] Ultima coleta antes da operacao: ${maxColetaAntes || "nenhuma"}`);

    // ---------- ETAPA 3: GIT PULL + PARADA E SUBIDA VIA SCHTASKS (APENAS MODO REAL) ----------
    let headAtivo = headInicial;
    let versaoEsperada = VERSAO_SCHEMA;
    let offsetLogRuntime = fs.existsSync(runtimeLogPath) ? fs.statSync(runtimeLogPath).size : 0;
    let coletaLimiteMinIso = maxColetaAntes;

    if (opts.dryRun) {
      log("[dry-run] Pulando git pull, parada e subida da tarefa agendada.");
    } else {
      if (!opts.semPull) {
        log(`[git] Executando git pull --ff-only origin ${opts.branchEsperada}...`);
        const saidaPull = gitCmd(raiz, ["pull", "--ff-only", "origin", opts.branchEsperada]);
        pullExecutado = true;
        headAtivo = gitCmd(raiz, ["rev-parse", "HEAD"]);
        log(`[git] Pull concluido: ${commitAntesDoPull.slice(0, 7)} -> ${headAtivo.slice(0, 7)} (${saidaPull.replace(/\r?\n/g, " | ")})`);
      }
      if (opts.esperadoCommit && !headAtivo.startsWith(opts.esperadoCommit)) {
        if (pullExecutado && headAtivo !== commitAntesDoPull) {
          gitCmd(raiz, ["reset", "--hard", commitAntesDoPull]);
        }
        throw new Error(`HEAD pos-pull (${headAtivo.slice(0, 7)}) difere do commit esperado (${opts.esperadoCommit}).`);
      }

      versaoEsperada = await lerVersaoSchemaPosPull(raiz);
      log(`[schema] VERSAO_SCHEMA esperada pos-pull: ${versaoEsperada}`);

      // Build de producao em staging DEPOIS do git pull e ANTES de parar o bot.
      // Se falhar, reverte o git pull e aborta sem derrubar os servicos ativos.
      let buildStagingPronto = false;
      if (!opts.semBuild) {
        try {
          executarBuildProducaoStaging(raiz, { sanitizar, log });
          buildStagingPronto = true;
        } catch (errBuild) {
          const alvo = escolherAlvoRollback({ rollbackCommit: opts.rollbackCommit, commitAntesDoPull });
          reverterGitAposFalhaBuild(raiz, { pullExecutado, headAtivo, alvo, log });
          throw errBuild;
        }
      }

      servicosTocados = true;
      await pararBotViaTarefa(opts.tarefaBot, opts.timeoutGraciosoMs, log);

      if (buildStagingPronto) {
        promoverBuildStaging(raiz, log, headAtivo);
      }

      // Atualiza referencia de coleta e offset de log imediatamente antes de subir o novo processo
      const coletaPosParada = inspecionarSqlite(dbPath).ultimaColeta;
      const bootInicioIso = new Date().toISOString();
      coletaLimiteMinIso = coletaPosParada && coletaPosParada > bootInicioIso ? coletaPosParada : bootInicioIso;
      offsetLogRuntime = fs.existsSync(runtimeLogPath) ? fs.statSync(runtimeLogPath).size : 0;

      subirBotViaTarefa(opts.tarefaBot, log);
    }

    const headCurto = headAtivo.slice(0, 7);

    // ---------- ETAPA 4: VALIDACAO ----------
    const validacao = await aguardarValidacaoPosBoot({
      dbPath,
      segredo,
      coletaLimiteMinIso,
      caminhoLogRuntime: opts.dryRun ? "" : runtimeLogPath,
      offsetLogRuntime,
      versaoSchemaEsperada: versaoEsperada,
      exigirVersaoSchema: !opts.dryRun,
      timeoutBootMs: opts.timeoutBootMs,
      timeoutColetaMs: opts.timeoutColetaMs,
      log,
    });

    log("[snapshot] Comparando snapshot pos-validacao contra o baseline recem-salvo...");
    rodarNodeScript(raiz, "scripts/snapshot.mjs", ["--comparar", snapshotPath], sanitizar, log);
    if (!opts.dryRun) limparBuildAnterior(raiz);

    // ---------- ETAPA 5A: SUCESSO ----------
    const msgSucesso = opts.dryRun
      ? [
          `🧪 [DRY-RUN] Ensaio do reinício agendado OK (${branchAtual} @ ${headCurto}).`,
          `• Pré-checagem OK (tarefa ${opts.tarefaBot}) | Backup+restore OK | Snapshot OK`,
          `• Painel :3000 OK | WhatsApp :4320 ${validacao.wa.estado} | Coleta ativa OK`,
          `• SQLite: integrity_check=ok, user_version=${validacao.infoDb.userVersion} (esperado>=${versaoEsperada} no real)`,
          `• Nenhum serviço foi reiniciado.`,
        ].join("\n")
      : [
          `✅ Reinício agendado concluído (${branchAtual} @ ${headCurto}).`,
          `• Tarefa: ${opts.tarefaBot} (via schtasks)`,
          `• SQLite: user_version=${validacao.infoDb.userVersion} (>=${versaoEsperada}), integridade OK`,
          `• Painel :3000 OK | WhatsApp :4320 ${validacao.wa.estado}`,
          `• Coleta pós-boot concluída (${validacao.coletaNova}) sem erros no log`,
          `• Snapshot OK | Backup: ${path.basename(backupDir)}`,
        ].join("\n");

    let envTg = await enviarTelegramOperacional(tg, msgSucesso, log, opts.naoEnviarTelegram);
    if (!envTg.ok && !opts.dryRun) {
      log("[telegram] Tentando reenviar confirmacao em 5s (sem acionar rollback — validacao ja passou)...");
      await esperar(5000);
      envTg = await enviarTelegramOperacional(tg, msgSucesso, log, opts.naoEnviarTelegram);
    }
    if (!envTg.ok) {
      if (opts.dryRun) {
        throw new Error(`Dry-run falhou ao enviar confirmacao no Telegram: ${envTg.motivo}`);
      }
      log(`[telegram] AVISO: reinicio e validacao passaram 100%, mas nao foi possivel notificar no Telegram (${envTg.motivo}).`);
    }

    log(`=== Concluido com SUCESSO (${opts.dryRun ? "DRY-RUN" : "MODO REAL"}) ===`);
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    log(`[ERRO] Falha durante execucao: ${motivo}`);

    // ---------- ETAPA 5B: ROLLBACK AUTOMATICO (APENAS SE SERVICOS FORAM TOCADOS NO MODO REAL) ----------
    if (!opts.dryRun && servicosTocados && backupDir) {
      const alvoRollback = escolherAlvoRollback({ rollbackCommit: opts.rollbackCommit, commitAntesDoPull });
      log(`[rollback] INICIANDO ROLLBACK automatico para ${alvoRollback.slice(0, 7)} (so codigo; banco atual mantido)...`);
      const statusRollback = { painel: "ERRO", wa: "offline", banco: "ERRO", git: "ERRO", erroRollback: "" };
      try {
        const infoBanco = await executarRollbackDeCodigo({
          backupDir,
          dadosDir,
          parar: () => pararBotViaTarefa(opts.tarefaBot, opts.timeoutGraciosoMs, log),
          reverterCodigo: () => {
            reverterGitNoRollback(raiz, { pullExecutado, alvo: alvoRollback });
            statusRollback.git = gitCmd(raiz, ["rev-parse", "--short", "HEAD"]);
            log(`[rollback] Git restaurado: HEAD=${statusRollback.git}`);
            restaurarBuildAnterior(raiz, log);
          },
          subir: () => subirBotViaTarefa(opts.tarefaBot, log),
        });
        statusRollback.banco = `mantido, com os envios (user_version=${infoBanco.userVersion})`;
        log(`[rollback] Banco atual ${statusRollback.banco}`);

        const limiteRetorno = Date.now() + opts.timeoutBootMs;
        while (Date.now() < limiteRetorno) {
          const p = await checarPainel(segredo, 15_000);
          const w = await checarWhatsapp(segredo, 10_000);
          if (p.ok) statusRollback.painel = "OK";
          if (w.ok) statusRollback.wa = w.estado;
          if (p.ok && w.conectado) break;
          await esperar(2500);
        }
        log(`[rollback] Servicos apos rollback: painel=${statusRollback.painel}, whatsapp=${statusRollback.wa}`);
      } catch (errRb) {
        const msgRb = errRb instanceof Error ? errRb.message : String(errRb);
        log(`[rollback] ERRO CRITICO durante rollback: ${msgRb}`);
        statusRollback.erroRollback = msgRb;
      }

      await enviarTelegramOperacional(
        tg,
        [
          statusRollback.erroRollback
            ? `🚨 Reinício agendado FALHOU e o rollback NÃO foi concluído. Precisa de decisão manual.`
            : `🚨 Reinício agendado FALHOU e o código voltou à versão anterior.`,
          `• Motivo: ${motivo}`,
          statusRollback.erroRollback ? null : `• Banco: ${statusRollback.banco}`,
          `• Backup guardado, não restaurado: ${path.basename(backupDir)}`,
          statusRollback.erroRollback ? null : `• Commit ativo: ${statusRollback.git}`,
          statusRollback.erroRollback ? null : `• Pós-rollback: painel=${statusRollback.painel} | WhatsApp=${statusRollback.wa}`,
          statusRollback.erroRollback ? `• Erro no rollback: ${statusRollback.erroRollback}` : null,
          `• Log: ${path.basename(logPath)}`,
        ]
          .filter(Boolean)
          .join("\n"),
        log,
        opts.naoEnviarTelegram
      );
    } else if (!opts.dryRun) {
      await enviarTelegramOperacional(
        tg,
        `⚠️ Reinício agendado interrompido antes da parada dos serviços.\n• Motivo: ${motivo}\n• Serviços não foram tocados.`,
        log,
        opts.naoEnviarTelegram
      );
    }

    process.exitCode = 1;
  } finally {
    try {
      if (fs.existsSync(lockPath)) fs.rmSync(lockPath, { force: true });
    } catch {
      /* ignora */
    }
  }
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  main();
}
