/**
 * Reinicio agendado e supervisionado (sem intervencao manual) do pega-oferta.
 *
 * Fluxo:
 *  1. Pre-checagem: branch `estabilizacao`, commit aprovado `9223592` presente (e `--esperado-commit` se informado),
 *     arvore rastreada limpa, painel ativo em :3000, WhatsApp ativo em :4320 e Telegram operacional pareado.
 *     Se qualquer item falhar -> NAO reinicia, registra log e avisa no Telegram.
 *  2. Backup consistente (`scripts/backup.mjs --testar-restauracao`) e snapshot (`scripts/snapshot.mjs`).
 *  3. (Apenas modo real) Parada graciosa (`taskkill /T`, fallback `/T /F` apos timeout) e subida com `npm run tudo`.
 *  4. Validacao pos-reinicio: painel :3000 OK, `PRAGMA user_version = 2` + `integrity_check = ok`,
 *     WhatsApp :4320 `conectado`, 1 ciclo de coleta concluido sem erro critico no log e snapshot sem perdas.
 *  5. Sucesso -> envia resumo curto no Telegram operacional.
 *     Falha (modo real) -> para servicos, restaura backup feito antes do reinicio (removendo -wal/-shm),
 *     faz `git checkout 58bce42`, sobe servicos de novo, valida retorno e avisa no Telegram com o motivo.
 *
 * Uso:
 *   node scripts/reinicio-agendado.mjs --dry-run
 *   node scripts/reinicio-agendado.mjs --esperado-commit <hash>
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const PORTA_WEB = 3000;
const PORTA_WA = 4320;
const APP_URL = (process.env.APP_URL || `http://127.0.0.1:${PORTA_WEB}`).replace(/\/+$/, "");
const WA_URL = (process.env.WHATSAPP_URL || `http://127.0.0.1:${PORTA_WA}`).replace(/\/+$/, "");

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
    branchEsperada: val("--branch", "estabilizacao"),
    commitBase: val("--commit-base", "9223592"),
    esperadoCommit: val("--esperado-commit", ""),
    rollbackCommit: val("--rollback-commit", "58bce42"),
    timeoutGraciosoMs: Number(val("--timeout-gracioso-ms", "20000")) || 20000,
    timeoutBootMs: Number(val("--timeout-boot-ms", "120000")) || 120000,
    timeoutColetaMs: Number(val("--timeout-coleta-ms", "90000")) || 90000,
  };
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
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8" }).trim();
}

function gitAncestral(raiz, ancestral, descendente = "HEAD") {
  const r = spawnSync("git", ["merge-base", "--is-ancestor", ancestral, descendente], {
    cwd: raiz,
    stdio: "ignore",
  });
  return r.status === 0;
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

  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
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
  return spawnSync("taskkill.exe", args, { encoding: "utf8" });
}

async function pararServicosGraciosamente(timeoutGraciosoMs, log) {
  const encontrados = listarPidsBotWindows();
  if (encontrados.length === 0) {
    log("[parada] Nenhum processo ativo do bot encontrado em :3000/:4320/tudo.mjs.");
    return;
  }

  // Primeiro tenta encerramento normal (sem /F): primeiro tudo.mjs (para nao ressuscitar filhos), depois portas
  const ordenados = [...encontrados].sort((a, b) => (a.papel === "tudo" ? -1 : b.papel === "tudo" ? 1 : 0));
  log(`[parada] Tentando encerramento normal (sem /F) nos PIDs: ${ordenados.map((x) => `${x.pid}(${x.papel})`).join(", ")}`);
  for (const item of ordenados) {
    taskkill(item.pid, false);
  }

  const limite = Date.now() + timeoutGraciosoMs;
  while (Date.now() < limite) {
    const restantes = listarPidsBotWindows();
    const p3000 = await portaAberta(PORTA_WEB);
    const p4320 = await portaAberta(PORTA_WA);
    if (restantes.length === 0 && !p3000 && !p4320) {
      log("[parada] Servicos encerrados normalmente dentro do prazo.");
      await esperar(1500);
      return;
    }
    await esperar(1000);
  }

  // Fallback forcado apenas apos esgotar o tempo limite do encerramento normal
  const restantes = listarPidsBotWindows();
  log(
    `[parada] Encerramento normal excedeu ${Math.round(timeoutGraciosoMs / 1000)}s; ` +
      `aplicando fallback forcado (/T /F) nos PIDs restantes: ${restantes.map((x) => `${x.pid}(${x.papel})`).join(", ") || "nenhum"}`
  );
  for (const item of restantes) {
    taskkill(item.pid, true);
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

export function montarEnvComNode(envBase = process.env, nodeDir = path.dirname(process.execPath)) {
  const envAtual = { ...envBase };
  const pathKey = Object.keys(envAtual).find((k) => k.toLowerCase() === "path") || "Path";
  const pathAtual = String(envAtual[pathKey] || "");
  const partes = pathAtual.split(path.delimiter).map((p) => p.trim().toLowerCase());
  envAtual[pathKey] = partes.includes(nodeDir.toLowerCase())
    ? pathAtual
    : pathAtual
      ? `${nodeDir}${path.delimiter}${pathAtual}`
      : nodeDir;
  return envAtual;
}

export async function subirServicosDetached(raiz, caminhoLogRuntime, log, comando = "npm run tudo") {
  fs.mkdirSync(path.dirname(caminhoLogRuntime), { recursive: true });
  const fd = fs.openSync(caminhoLogRuntime, "a");
  try {
    const envAtual = montarEnvComNode(process.env, path.dirname(process.execPath));
    const comspec = process.env.ComSpec || "C:\\Windows\\system32\\cmd.exe";
    // Mesmo comando usado hoje no reiniciar-bot.cmd: `npm run tudo`
    const child = spawn(comspec, ["/d", "/s", "/c", comando], {
      cwd: raiz,
      env: envAtual,
      detached: true,
      stdio: ["ignore", fd, fd],
      windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", () => resolve(undefined));
    });
    if (!child.pid) {
      throw new Error(`Falha ao iniciar '${comando}': PID indefinido.`);
    }
    child.unref();
    log(`[subida] Iniciado '${comando}' em segundo plano (PID=${child.pid}, log=${path.basename(caminhoLogRuntime)}).`);
    return child.pid;
  } finally {
    fs.closeSync(fd);
  }
}

function rodarNodeScript(raiz, scriptRelativo, args, sanitizar, log) {
  const res = spawnSync(process.execPath, [path.join(raiz, scriptRelativo), ...args], {
    cwd: raiz,
    encoding: "utf8",
  });
  for (const linha of `${res.stdout || ""}\n${res.stderr || ""}`.split(/\r?\n/)) {
    if (linha.trim()) log(`  ${sanitizar(linha)}`);
  }
  if (res.status !== 0) {
    throw new Error(`Script ${scriptRelativo} falhou com codigo ${res.status ?? 1}.`);
  }
}

async function aguardarValidacaoPosBoot({
  dbPath,
  segredo,
  maxColetaAntes,
  caminhoLogRuntime,
  exigirUserVersion2,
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

  // 2. PRAGMA user_version = 2 e integrity_check = ok
  const infoDb = inspecionarSqlite(dbPath);
  if (!infoDb.integridadeOk) {
    throw new Error(`SQLite falhou em integrity_check: ${infoDb.integridade.join(", ")}`);
  }
  if (exigirUserVersion2 && infoDb.userVersion !== 2) {
    throw new Error(`PRAGMA user_version esperado=2, obtido=${infoDb.userVersion}.`);
  }
  log(
    `[validacao] SQLite OK: integrity_check=ok, PRAGMA user_version=${infoDb.userVersion}` +
      (exigirUserVersion2 ? " (esperado=2)." : " (dry-run: passara para 2 no reinicio real).")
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

  // 4. Um ciclo de coleta concluido (ultima_coleta avancou)
  log(`[validacao] Aguardando ciclo de coleta (ultima_coleta anterior=${maxColetaAntes || "nenhuma"})...`);
  let coletaNova = null;
  const limiteColeta = Date.now() + timeoutColetaMs;
  while (Date.now() < limiteColeta) {
    const atual = inspecionarSqlite(dbPath).ultimaColeta;
    if (atual && (!maxColetaAntes || atual > maxColetaAntes)) {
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
    const conteudo = fs.readFileSync(caminhoLogRuntime, "utf8");
    const erros = detectarErrosCriticosNoLog(conteudo);
    if (erros.length > 0) {
      throw new Error(`Erros criticos encontrados no log pos-boot: ${erros.slice(0, 3).join(" | ")}`);
    }
    log(`[validacao] Log de runtime (${path.basename(caminhoLogRuntime)}) verificado sem erros criticos.`);
  }

  return { infoDb, wa, coletaNova };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const raiz = process.cwd();
  const dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados");
  const backupsDir = path.join(dadosDir, "backups");
  const dbPath = path.join(dadosDir, "pega-oferta.db");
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

  if (fs.existsSync(lockPath)) {
    log("[lock] Ja existe um reinicio agendado em andamento (.reinicio-agendado.lock). Abortando.");
    process.exit(1);
  }
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, inicio: new Date().toISOString(), dryRun: opts.dryRun }), "utf8");

  let backupDir = "";
  let snapshotPath = "";
  let servicosTocados = false;

  try {
    log(`=== Reinicio agendado pega-oferta (${opts.dryRun ? "DRY-RUN" : "MODO REAL"}) ===`);
    log(`Log gravado em: ${logPath}`);

    // ---------- ETAPA 1: PRE-CHECAGEM ----------
    const falhasPre = [];
    const branchAtual = gitCmd(raiz, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const headCompleto = gitCmd(raiz, ["rev-parse", "HEAD"]);
    const headCurto = headCompleto.slice(0, 7);
    const statusRastreado = gitCmd(raiz, ["status", "--porcelain", "--untracked-files=no"]);

    log(`[pre-check] Branch=${branchAtual}, HEAD=${headCurto}, rastreados_sujos=${statusRastreado ? "SIM" : "NAO"}`);

    if (branchAtual !== opts.branchEsperada) {
      falhasPre.push(`branch atual '${branchAtual}' difere de '${opts.branchEsperada}'`);
    }
    if (statusRastreado) {
      falhasPre.push("existem alteracoes locais nao commitadas em arquivos rastreados");
    }
    if (!gitAncestral(raiz, opts.commitBase, "HEAD")) {
      falhasPre.push(`commit aprovado '${opts.commitBase}' nao esta presente no HEAD (${headCurto})`);
    } else {
      log(`[pre-check] Commit base aprovado '${opts.commitBase}' confirmado como ancestral de HEAD (${headCurto}).`);
    }
    if (opts.esperadoCommit && !headCompleto.startsWith(opts.esperadoCommit)) {
      falhasPre.push(`HEAD (${headCurto}) nao corresponde ao commit esperado (${opts.esperadoCommit})`);
    }
    if (!segredo) {
      falhasPre.push("segredo-interno ausente em dados/segredo-interno");
    }

    const porta3000 = await portaAberta(PORTA_WEB);
    const porta4320 = await portaAberta(PORTA_WA);
    const painelPre = porta3000 ? await checarPainel(segredo, 10_000) : { ok: false, detalhe: "porta 3000 fechada" };
    const waPre = porta4320 ? await checarWhatsapp(segredo, 10_000) : { ok: false, estado: "porta 4320 fechada" };

    log(`[pre-check] Porta :3000=${porta3000 ? "aberta" : "fechada"} (API=${painelPre.ok ? "OK" : "FALHA"}), Porta :4320=${porta4320 ? "aberta" : "fechada"} (WA=${waPre.estado})`);

    if (!porta3000 || !painelPre.ok) {
      falhasPre.push(`painel nao esta ativo em :3000 (${painelPre.detalhe || "erro"})`);
    }
    if (!porta4320 || !waPre.ok) {
      falhasPre.push(`servico WhatsApp nao esta ativo em :4320 (${waPre.estado})`);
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
        `⚠️ Reinício agendado ABORTADO na pré-checagem (${opts.dryRun ? "DRY-RUN" : "00h30"}).\n• Motivo: ${resumo}\n• Serviços não foram tocados.`,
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

    // ---------- ETAPA 3: PARADA E SUBIDA (APENAS MODO REAL) ----------
    let caminhoLogRuntime = "";
    if (opts.dryRun) {
      log("[dry-run] Pulando parada e subida dos servicos (nenhum processo sera reiniciado).");
    } else {
      servicosTocados = true;
      await pararServicosGraciosamente(opts.timeoutGraciosoMs, log);
      caminhoLogRuntime = path.join(backupsDir, `bot-runtime-${carimbo}.log`);
      await subirServicosDetached(raiz, caminhoLogRuntime, log);
    }

    // ---------- ETAPA 4: VALIDACAO ----------
    const validacao = await aguardarValidacaoPosBoot({
      dbPath,
      segredo,
      maxColetaAntes,
      caminhoLogRuntime,
      exigirUserVersion2: !opts.dryRun,
      timeoutBootMs: opts.timeoutBootMs,
      timeoutColetaMs: opts.timeoutColetaMs,
      log,
    });

    log("[snapshot] Comparando snapshot pos-validacao contra o baseline recem-salvo...");
    rodarNodeScript(raiz, "scripts/snapshot.mjs", ["--comparar", snapshotPath], sanitizar, log);

    // ---------- ETAPA 5A: SUCESSO ----------
    const msgSucesso = opts.dryRun
      ? [
          `🧪 [DRY-RUN] Ensaio do reinício agendado OK (${branchAtual} @ ${headCurto}).`,
          `• Pré-checagem OK | Backup+restore OK | Snapshot OK`,
          `• Painel :3000 OK | WhatsApp :4320 ${validacao.wa.estado} | Coleta ativa OK`,
          `• SQLite: integrity_check=ok, user_version=${validacao.infoDb.userVersion} (passará para 2 no reinício real)`,
          `• Nenhum serviço foi reiniciado.`,
        ].join("\n")
      : [
          `✅ Reinício agendado concluído (${branchAtual} @ ${headCurto}).`,
          `• SQLite: user_version=${validacao.infoDb.userVersion}, integridade OK`,
          `• Painel :3000 OK | WhatsApp :4320 ${validacao.wa.estado}`,
          `• Coleta concluída (${validacao.coletaNova}) sem erros no log`,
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
      log(`[rollback] INICIANDO ROLLBACK automatico para ${opts.rollbackCommit} + backup ${path.basename(backupDir)}...`);
      let statusRollback = { painel: "ERRO", wa: "offline", banco: "ERRO", git: "ERRO" };
      try {
        await pararServicosGraciosamente(opts.timeoutGraciosoMs, log);

        const infoRestaurado = restaurarBancoDeBackup(backupDir, dadosDir);
        statusRollback.banco = `OK (user_version=${infoRestaurado.userVersion})`;
        log(`[rollback] Banco restaurado com sucesso: ${statusRollback.banco}`);

        gitCmd(raiz, ["checkout", opts.rollbackCommit]);
        const headRollback = gitCmd(raiz, ["rev-parse", "--short", "HEAD"]);
        statusRollback.git = headRollback;
        log(`[rollback] Git checkout concluido: HEAD=${headRollback}`);

        const logRollback = path.join(backupsDir, `bot-rollback-${carimbo}.log`);
        await subirServicosDetached(raiz, logRollback, log);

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
          `🚨 Reinício agendado FALHOU e rollback foi executado.`,
          `• Motivo: ${motivo}`,
          `• Backup restaurado: ${path.basename(backupDir)} (${statusRollback.banco})`,
          `• Commit ativo: ${statusRollback.git}`,
          `• Pós-rollback: painel=${statusRollback.painel} | WhatsApp=${statusRollback.wa}`,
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
