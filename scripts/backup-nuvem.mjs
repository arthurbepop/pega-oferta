/**
 * Backup externo criptografado (AES-256-GCM + scrypt + gzip) para Google Drive via rclone
 * (remote padrao: `gdrive:pega-oferta-backups`), com fallback opcional para pasta sincronizada local.
 *
 * Seguranca:
 * - A senha vem EXCLUSIVAMENTE de process.env.PEGA_BACKUP_SENHA (>= 12 caracteres).
 * - Nunca grava ou imprime a senha em log, stdout, stderr, alerta Telegram ou repositorio.
 * - Mantem apenas os 7 arquivos `pega-oferta-*.enc` mais recentes no Drive (ou pasta externa).
 * - Se o envio falhar, avisa no Telegram operacional sem afetar o backup local.
 *
 * Uso:
 *   node scripts/backup-nuvem.mjs --origem <pasta-backup> [--remote gdrive:pega-oferta-backups]
 *   node scripts/backup-nuvem.mjs --descriptografar <arquivo.enc> --saida <pasta-restauracao>
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { relogioNoFuso } from "../src/lib/fuso.ts";

const MAGIC = Buffer.from("PEGAENC1", "ascii"); // 8 bytes
const SALT_LEN = 32;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN; // 68 bytes
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1 };
const MIN_SENHA = 12;
export const MANTER_NUVEM_PADRAO = 7;
export const REMOTE_PADRAO_GDRIVE = "gdrive:pega-oferta-backups";
export const LIMITE_TELEGRAM_BYTES = 45 * 1024 * 1024;
export const CHAVE_CFG_CHAT_BACKUP = "backup_telegram_chat_id";

const RE_ARQUIVO_NUVEM = /^pega-oferta-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.enc$/;

function validarSenha(senha) {
  if (typeof senha !== "string" || senha.length < MIN_SENHA) {
    throw new Error(`PEGA_BACKUP_SENHA deve ter pelo menos ${MIN_SENHA} caracteres.`);
  }
}

/**
 * Le PEGA_BACKUP_SENHA de `env` e, no Windows (ex.: tarefa agendada em S4U sem herdar HKCU
 * diretamente no cmd.exe), consulta o Registro de Usuario como fallback sem gravar em log.
 */
export function lerSenhaBackup(
  env = process.env,
  { executar = spawnSync, platform = process.platform, consultarRegistro = env === process.env } = {}
) {
  const direta = (env.PEGA_BACKUP_SENHA || "").trim();
  if (direta) return direta;
  if (platform === "win32" && consultarRegistro) {
    try {
      const r = executar(
        "powershell.exe",
        ["-NoProfile", "-Command", "[System.Environment]::GetEnvironmentVariable('PEGA_BACKUP_SENHA','User')"],
        { encoding: "utf8", windowsHide: true, timeout: 5_000 }
      );
      if (r?.status === 0) return String(r.stdout || "").trim();
    } catch {
      /* segue vazio */
    }
  }
  return "";
}

function sanitizarMensagem(texto, segredos = []) {
  let out = String(texto ?? "");
  for (const s of segredos) {
    if (typeof s === "string" && s.length >= 4) {
      out = out.split(s).join("<redacted>");
    }
  }
  return out
    .replace(/bot\d{5,}:[A-Za-z0-9_-]{15,}/g, "bot<redacted>")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1<redacted>");
}

function coletarArquivosRecursivo(dirRaiz, sub = "", saida = []) {
  const atual = sub ? path.join(dirRaiz, sub) : dirRaiz;
  const entradas = fs.readdirSync(atual, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entradas) {
    const rel = sub ? `${sub}/${ent.name}` : ent.name;
    const completo = path.join(dirRaiz, rel);
    if (ent.isDirectory()) {
      coletarArquivosRecursivo(dirRaiz, rel, saida);
    } else if (ent.isFile()) {
      saida.push({ rel, completo });
    }
  }
  return saida;
}

/** Empacota arquivos em buffer binario: [uint32 count] seguido de [uint32 pathLen][pathUtf8][uint32 dataLen][data]. */
function empacotarDiretorio(dirOrigem) {
  const lista = coletarArquivosRecursivo(dirOrigem);
  const partes = [];
  const headCount = Buffer.alloc(4);
  headCount.writeUInt32BE(lista.length, 0);
  partes.push(headCount);

  for (const item of lista) {
    const pathBuf = Buffer.from(item.rel, "utf8");
    const dataBuf = fs.readFileSync(item.completo);
    const meta = Buffer.alloc(8);
    meta.writeUInt32BE(pathBuf.length, 0);
    meta.writeUInt32BE(dataBuf.length, 4);
    partes.push(meta, pathBuf, dataBuf);
  }
  return { buffer: Buffer.concat(partes), arquivos: lista.length };
}

function desempacotarDiretorio(buf, dirSaida) {
  if (buf.length < 4) throw new Error("Pacote de backup corrompido (cabecalho ausente).");
  const total = buf.readUInt32BE(0);
  let offset = 4;
  const raizResolvida = path.resolve(dirSaida);
  fs.mkdirSync(raizResolvida, { recursive: true });

  for (let i = 0; i < total; i++) {
    if (offset + 8 > buf.length) throw new Error("Pacote de backup truncado.");
    const pathLen = buf.readUInt32BE(offset);
    const dataLen = buf.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + pathLen + dataLen > buf.length) throw new Error("Pacote de backup truncado nos dados.");

    const rel = buf.subarray(offset, offset + pathLen).toString("utf8");
    offset += pathLen;
    const dados = buf.subarray(offset, offset + dataLen);
    offset += dataLen;

    // Protecao contra path traversal
    if (!rel || path.isAbsolute(rel) || rel.includes("\0")) {
      throw new Error(`Caminho invalido no backup: ${rel}`);
    }
    const destino = path.resolve(raizResolvida, rel);
    if (destino !== raizResolvida && !destino.startsWith(raizResolvida + path.sep)) {
      throw new Error(`Tentativa de path traversal bloqueada no backup: ${rel}`);
    }
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, dados);
  }
  return { arquivos: total };
}

/** Criptografa uma pasta de backup em arquivo unico .enc (AES-256-GCM + scrypt + gzip) com gravacao atomica. */
export function criptografarPastaBackup(dirOrigem, arquivoDestino, senha) {
  validarSenha(senha);
  if (!fs.existsSync(dirOrigem)) {
    throw new Error(`Pasta de backup nao encontrada: ${dirOrigem}`);
  }
  const { buffer: pacote, arquivos } = empacotarDiretorio(dirOrigem);
  const comprimido = zlib.gzipSync(pacote, { level: 6 });

  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const chave = crypto.scryptSync(senha, salt, 32, SCRYPT_OPTS);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  cipher.setAAD(MAGIC);
  const cifrado = Buffer.concat([cipher.update(comprimido), cipher.final()]);
  const tag = cipher.getAuthTag();

  fs.mkdirSync(path.dirname(arquivoDestino), { recursive: true });
  const tmp = `${arquivoDestino}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, Buffer.concat([MAGIC, salt, iv, tag, cifrado]));
    fs.renameSync(tmp, arquivoDestino);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* ignora */
    }
    throw err;
  }

  return {
    arquivo: arquivoDestino,
    arquivos,
    bytes: fs.statSync(arquivoDestino).size,
  };
}

/** Descriptografa e autentica um arquivo .enc, restaurando todos os arquivos na pasta de saida. */
export function descriptografarBackup(arquivoEnc, senha, dirSaida) {
  validarSenha(senha);
  const bruto = fs.readFileSync(arquivoEnc);
  if (bruto.length < HEADER_LEN || !bruto.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Arquivo de backup invalido ou formato nao reconhecido.");
  }
  let pos = MAGIC.length;
  const salt = bruto.subarray(pos, pos + SALT_LEN);
  pos += SALT_LEN;
  const iv = bruto.subarray(pos, pos + IV_LEN);
  pos += IV_LEN;
  const tag = bruto.subarray(pos, pos + TAG_LEN);
  pos += TAG_LEN;
  const cifrado = bruto.subarray(pos);

  const chave = crypto.scryptSync(senha, salt, 32, SCRYPT_OPTS);
  const decipher = crypto.createDecipheriv("aes-256-gcm", chave, iv);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);

  let comprimido;
  try {
    comprimido = Buffer.concat([decipher.update(cifrado), decipher.final()]);
  } catch {
    throw new Error("Falha ao descriptografar backup: senha incorreta ou arquivo adulterado.");
  }
  const pacote = zlib.gunzipSync(comprimido);
  return desempacotarDiretorio(pacote, dirSaida);
}

/** Mantem apenas os N arquivos `pega-oferta-*.enc` mais recentes na pasta local sincronizada. */
export function rotacionarBackupsNuvem(pastaNuvem, manter = MANTER_NUVEM_PADRAO) {
  const removidos = [];
  if (!fs.existsSync(pastaNuvem)) return removidos;
  const encs = fs
    .readdirSync(pastaNuvem, { withFileTypes: true })
    .filter((e) => e.isFile() && RE_ARQUIVO_NUVEM.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();

  for (const antigo of encs.slice(Math.max(1, manter))) {
    fs.unlinkSync(path.join(pastaNuvem, antigo));
    removidos.push(antigo);
  }
  return removidos;
}

export function resolverBinarioRclone(env = process.env) {
  const explicito = (env.PEGA_RCLONE_BIN || "").trim();
  if (explicito) return explicito;
  if (process.platform === "win32" && env.LOCALAPPDATA) {
    const linkWinget = path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "rclone.exe");
    if (fs.existsSync(linkWinget)) return linkWinget;
  }
  return "rclone";
}

export function resolverRemoteRclone(env = process.env, { binario = resolverBinarioRclone(env), executar = spawnSync } = {}) {
  const explicito = (env.PEGA_BACKUP_RCLONE_REMOTE || "").trim();
  if (explicito) return explicito.replace(/\/+$/, "");

  try {
    const r = executar(binario, ["listremotes"], { encoding: "utf8", windowsHide: true, timeout: 10_000 });
    if (r?.status === 0) {
      const lista = String(r.stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lista.includes("gdrive:")) return REMOTE_PADRAO_GDRIVE;
    }
  } catch {
    /* rclone nao disponivel ou nao configurado */
  }
  return "";
}

/** Resolve a pasta local sincronizada (fallback quando rclone nao esta configurado). */
export function resolverDestinoNuvem(env = process.env) {
  const explicito = (env.PEGA_BACKUP_NUVEM_DIR || "").trim();
  if (explicito) return path.resolve(explicito);

  const oneDrive = (env.OneDrive || env.OneDriveConsumer || "").trim();
  if (oneDrive && fs.existsSync(oneDrive)) {
    return path.join(oneDrive, "Backups", "pega-oferta");
  }
  return "";
}

function nomeArquivoEnc(agora = new Date()) {
  const r = relogioNoFuso(agora);
  const p = (n) => String(n).padStart(2, "0");
  return `pega-oferta-${r.dia}_${p(r.h)}-${p(r.m)}-${p(r.s)}.enc`;
}

/**
 * Gera o .enc temporario (AES-256-GCM), envia ao Google Drive com `rclone copyto`,
 * mantem os N .enc mais recentes no remoto e apaga o .enc temporario no finally.
 */
export function enviarBackupViaRclone(
  dirBackupOrigem,
  {
    remote = REMOTE_PADRAO_GDRIVE,
    senha,
    agora = new Date(),
    manter = MANTER_NUVEM_PADRAO,
    executar = spawnSync,
    binario = resolverBinarioRclone(),
  } = {}
) {
  validarSenha(senha);
  const remotoBase = remote.replace(/\/+$/, "");
  const nome = nomeArquivoEnc(agora);
  const destinoRemoto = `${remotoBase}/${nome}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-enc-"));
  const tmpEnc = path.join(tmpDir, nome);

  try {
    const info = criptografarPastaBackup(dirBackupOrigem, tmpEnc, senha);

    const up = executar(binario, ["copyto", tmpEnc, destinoRemoto], { encoding: "utf8", windowsHide: true, timeout: 300_000 });
    if (up.error || up.status !== 0) {
      const det = up.error?.message || (up.stderr || up.stdout || "").trim() || `codigo ${up.status ?? 1}`;
      throw new Error(`rclone copyto falhou: ${det.slice(0, 260)}`);
    }

    // Rotacao remota: lista apenas arquivos .enc gerenciados e remove excedentes alem dos N mais recentes
    const removidos = [];
    const ls = executar(binario, ["lsf", remotoBase, "--files-only"], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
    if (ls && ls.status === 0) {
      const encs = String(ls.stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((n) => RE_ARQUIVO_NUVEM.test(n))
        .sort()
        .reverse();
      const antigos = encs.slice(Math.max(1, manter)).sort();
      for (const antigo of antigos) {
        const del = executar(binario, ["deletefile", `${remotoBase}/${antigo}`], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
        if (del && del.status === 0) removidos.push(antigo);
      }
    }

    return {
      enviado: true,
      modo: "rclone",
      remoto: destinoRemoto,
      arquivos: info.arquivos,
      bytes: info.bytes,
      removidos,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function lerConfigTelegramBackup(dadosDir, env = process.env) {
  const chatEnv = (env.PEGA_BACKUP_TELEGRAM_CHAT_ID || "").trim();
  const dbPath = path.join(dadosDir, "pega-oferta.db");
  if (!fs.existsSync(dbPath)) return { token: "", chatId: chatEnv };

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    const bot = db
      .prepare("SELECT token FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1")
      .get();
    const token = String(bot?.token || "").trim();
    if (chatEnv) return { token, chatId: chatEnv };

    const bkp = db.prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE_CFG_CHAT_BACKUP);
    const chatSalvo = String(bkp?.valor || "").trim();
    return { token, chatId: chatSalvo };
  } catch {
    return { token: "", chatId: chatEnv };
  } finally {
    db.close();
  }
}

/**
 * Gera o .enc temporario (AES-256-GCM) e envia como documento para o canal/chat de backup no Telegram.
 * Acima de 45 MB (limiteTelegramBytes), NAO envia e retorna { enviado: false, motivo: "acima_do_limite" }.
 * Sem rotacao: o Telegram guarda todo o historico.
 */
export async function enviarBackupViaTelegram(
  dirBackupOrigem,
  {
    token,
    chatId,
    senha,
    agora = new Date(),
    limiteBytes = LIMITE_TELEGRAM_BYTES,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  validarSenha(senha);
  if (!token || !chatId) {
    throw new Error("Bot Telegram ou chat_id de backup nao configurado.");
  }
  const nome = nomeArquivoEnc(agora);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-tg-enc-"));
  const tmpEnc = path.join(tmpDir, nome);

  try {
    const info = criptografarPastaBackup(dirBackupOrigem, tmpEnc, senha);
    if (info.bytes > limiteBytes) {
      return {
        enviado: false,
        modo: "telegram",
        motivo: "acima_do_limite",
        nomeArquivo: nome,
        arquivos: info.arquivos,
        bytes: info.bytes,
        limiteBytes,
      };
    }

    const dados = fs.readFileSync(tmpEnc);
    const mb = (info.bytes / (1024 * 1024)).toFixed(2);
    const r = relogioNoFuso(agora);
    const p = (n) => String(n).padStart(2, "0");
    const caption = `🔐 Backup pega-oferta (${r.diaCurto} ${p(r.h)}:${p(r.m)}) — ${info.arquivos} arquivos (${mb} MB, AES-256-GCM)`;

    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", caption);
    form.set("document", new Blob([dados], { type: "application/octet-stream" }), nome);

    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
    const corpo = await res.json().catch(() => ({}));
    if (!res.ok || !corpo?.ok) {
      throw new Error(`Telegram sendDocument falhou: ${corpo?.description || `HTTP ${res.status}`}`);
    }

    return {
      enviado: true,
      modo: "telegram",
      chatId: String(chatId),
      messageId: corpo.result?.message_id ?? null,
      fileId: corpo.result?.document?.file_id ?? "",
      nomeArquivo: nome,
      arquivos: info.arquivos,
      bytes: info.bytes,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function notificarFalhaTelegramOperacional(dadosDir, texto) {
  try {
    const dbPath = path.join(dadosDir, "pega-oferta.db");
    if (!fs.existsSync(dbPath)) return { ok: false, motivo: "banco ausente" };
    const db = new DatabaseSync(dbPath, { readOnly: true });
    let token = "";
    let chatId = "";
    try {
      db.exec("PRAGMA busy_timeout = 5000;");
      const bot = db
        .prepare("SELECT token FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1")
        .get();
      token = String(bot?.token || "").trim();
      const cfg = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'operacao_respostas'").get();
      if (cfg?.valor) chatId = String(JSON.parse(cfg.valor)?.chat_id || "").trim();
    } finally {
      db.close();
    }
    if (!token || !chatId) return { ok: false, motivo: "Telegram operacional nao pareado" };
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: texto }),
      signal: AbortSignal.timeout(10_000),
    });
    const d = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && d?.ok), motivo: d?.description || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Executa backup externo criptografado (Google Drive via rclone ou pasta local sincronizada).
 * Se o envio falhar, avisa no Telegram operacional (sem vazar a senha) e NAO afeta o backup local.
 */
export async function enviarBackupParaNuvemSeConfigurado(
  dirBackupOrigem,
  {
    env = process.env,
    dadosDir = (env.PEGA_DADOS_DIR || "").trim() || path.join(process.cwd(), "dados"),
    agora = new Date(),
    manter = MANTER_NUVEM_PADRAO,
    log = console.log,
    executar = spawnSync,
    binario = resolverBinarioRclone(env),
    telegramConfig,
    limiteTelegramBytes = LIMITE_TELEGRAM_BYTES,
    fetchImpl = globalThis.fetch,
    notificarTelegram,
  } = {}
) {
  const senha = lerSenhaBackup(env, { executar });
  const remote = resolverRemoteRclone(env, { binario, executar });
  const tgBkp = telegramConfig || lerConfigTelegramBackup(dadosDir, env);
  const usarTelegram = !remote && Boolean(tgBkp?.token && tgBkp?.chatId);
  const pastaLocal = !remote && !usarTelegram ? resolverDestinoNuvem(env) : "";

  if (!remote && !usarTelegram && !pastaLocal) {
    log("[backup-nuvem] Nenhum destino externo configurado (Telegram backup_telegram_chat_id, rclone ou PEGA_BACKUP_NUVEM_DIR).");
    return { enviado: false, motivo: "sem_destino" };
  }

  const avisar = notificarTelegram || ((msg) => notificarFalhaTelegramOperacional(dadosDir, msg));

  if (!senha) {
    const aviso = "⚠️ Backup externo pulado: variável PEGA_BACKUP_SENHA não definida.\n• Backup local foi salvo normalmente.";
    log("[backup-nuvem] PEGA_BACKUP_SENHA nao definida no ambiente. Pulando envio externo.");
    await avisar(aviso).catch(() => {});
    return { enviado: false, motivo: "sem_senha" };
  }

  try {
    if (remote) {
      const res = enviarBackupViaRclone(dirBackupOrigem, { remote, senha, agora, manter, executar, binario });
      log(
        `[backup-nuvem] Enviado ao Google Drive (${res.remoto}): ${res.arquivos} arquivos, ${res.bytes} bytes` +
          (res.removidos.length ? `, -${res.removidos.length} antigo(s) removido(s)` : "") +
          "."
      );
      return res;
    }

    if (usarTelegram) {
      const res = await enviarBackupViaTelegram(dirBackupOrigem, {
        token: tgBkp.token,
        chatId: tgBkp.chatId,
        senha,
        agora,
        limiteBytes: limiteTelegramBytes,
        fetchImpl,
      });
      if (!res.enviado && res.motivo === "acima_do_limite") {
        const mb = (res.bytes / (1024 * 1024)).toFixed(2);
        const msgLimite = [
          `⚠️ Backup externo no Telegram não enviado: arquivo criptografado (${mb} MB) excedeu o limite de 45 MB.`,
          "• O backup local foi salvo e validado normalmente.",
        ].join("\n");
        log(`[backup-nuvem] AVISO: ${res.nomeArquivo} (${mb} MB) excedeu o limite de 45 MB do Telegram.`);
        await avisar(msgLimite).catch(() => {});
        return res;
      }
      log(
        `[backup-nuvem] Enviado ao Telegram (chat=${res.chatId}, msg=${res.messageId}, file_id=${res.fileId}): ` +
          `${res.nomeArquivo} (${res.arquivos} arquivos, ${res.bytes} bytes).`
      );
      return res;
    }

    const destinoEnc = path.join(pastaLocal, nomeArquivoEnc(agora));
    const info = criptografarPastaBackup(dirBackupOrigem, destinoEnc, senha);
    const removidos = rotacionarBackupsNuvem(pastaLocal, manter);
    log(
      `[backup-nuvem] Backup criptografado salvo em ${destinoEnc} (${info.arquivos} arquivos, ${info.bytes} bytes` +
        (removidos.length ? `, -${removidos.length} antigo(s) removido(s)` : "") +
        ")."
    );
    return { enviado: true, modo: "pasta", ...info, removidos };
  } catch (err) {
    const motivoLimpo = sanitizarMensagem(err instanceof Error ? err.message : String(err), [senha, tgBkp?.token || ""]);
    log(`[backup-nuvem] ERRO no envio externo (backup local preservado): ${motivoLimpo}`);
    const destinoNome = remote ? "Google Drive (rclone)" : usarTelegram ? "Telegram" : "pasta externa";
    const msgTg = [
      `⚠️ Falha ao enviar backup criptografado para ${destinoNome}.`,
      `• Motivo: ${motivoLimpo.slice(0, 260)}`,
      "• O backup local foi salvo e validado normalmente.",
    ].join("\n");
    await avisar(msgTg).catch(() => {});
    return { enviado: false, erro: motivoLimpo };
  }
}

function argVal(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : "";
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  (async () => {
    const argv = process.argv.slice(2);
    const encEntrada = argVal(argv, "--descriptografar");
    if (encEntrada) {
      const saida = argVal(argv, "--saida");
      if (!saida) throw new Error("Informe --saida <pasta-restauracao>");
      const senha = lerSenhaBackup(process.env);
      const res = descriptografarBackup(path.resolve(encEntrada), senha, path.resolve(saida));
      console.log(`[backup-nuvem] Restauracao concluida em ${path.resolve(saida)} (${res.arquivos} arquivos).`);
      return;
    }
    const origem = argVal(argv, "--origem");
    if (!origem) throw new Error("Informe --origem <pasta-backup>");
    const remote = argVal(argv, "--remote");
    const destinoNuvem = argVal(argv, "--destino-nuvem");
    const senhaCli = lerSenhaBackup(process.env);
    const env = {
      ...process.env,
      ...(senhaCli ? { PEGA_BACKUP_SENHA: senhaCli } : {}),
      ...(remote ? { PEGA_BACKUP_RCLONE_REMOTE: remote } : {}),
      ...(destinoNuvem ? { PEGA_BACKUP_NUVEM_DIR: destinoNuvem } : {}),
    };
    const out = await enviarBackupParaNuvemSeConfigurado(path.resolve(origem), { env });
    if (!out.enviado) process.exitCode = 1;
  })().catch((err) => {
    const msg = sanitizarMensagem(err instanceof Error ? err.message : String(err), [lerSenhaBackup(process.env)]);
    console.error("[backup-nuvem] ERRO:", msg);
    process.exit(1);
  });
}
