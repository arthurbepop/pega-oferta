/**
 * Backup externo criptografado (AES-256-GCM + scrypt + gzip) para pasta sincronizada na nuvem
 * (OneDrive, Google Drive para desktop ou caminho customizado via PEGA_BACKUP_NUVEM_DIR).
 *
 * Seguranca:
 * - A senha vem EXCLUSIVAMENTE de process.env.PEGA_BACKUP_SENHA (>= 12 caracteres).
 * - Nunca grava ou imprime a senha em log, stdout, stderr ou repositorio.
 * - Escrita atomica (.tmp -> rename) para o cliente de nuvem nunca sincronizar arquivo parcial.
 * - Mantem apenas os 7 arquivos `pega-oferta-*.enc` mais recentes na pasta externa.
 *
 * Uso:
 *   node scripts/backup-nuvem.mjs --origem <pasta-backup> [--destino-nuvem <pasta>]
 *   node scripts/backup-nuvem.mjs --descriptografar <arquivo.enc> --saida <pasta-restauracao>
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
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

const RE_ARQUIVO_NUVEM = /^pega-oferta-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.enc$/;

function validarSenha(senha) {
  if (typeof senha !== "string" || senha.length < MIN_SENHA) {
    throw new Error(`PEGA_BACKUP_SENHA deve ter pelo menos ${MIN_SENHA} caracteres.`);
  }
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

/** Mantem apenas os N arquivos `pega-oferta-*.enc` mais recentes na pasta da nuvem. */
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

/** Resolve a pasta sincronizada da nuvem (PEGA_BACKUP_NUVEM_DIR -> OneDrive -> Google Drive). */
export function resolverDestinoNuvem(env = process.env) {
  const explicito = (env.PEGA_BACKUP_NUVEM_DIR || "").trim();
  if (explicito) return path.resolve(explicito);

  const oneDrive = (env.OneDrive || env.OneDriveConsumer || "").trim();
  if (oneDrive && fs.existsSync(oneDrive)) {
    return path.join(oneDrive, "Backups", "pega-oferta");
  }

  for (const candidato of ["G:\\Meu Drive", "G:\\My Drive"]) {
    if (fs.existsSync(candidato)) {
      return path.join(candidato, "Backups", "pega-oferta");
    }
  }
  return "";
}

/**
 * Executa backup externo criptografado se PEGA_BACKUP_SENHA e destino da nuvem estiverem configurados.
 * Nunca imprime a senha em logs.
 */
export function enviarBackupParaNuvemSeConfigurado(
  dirBackupOrigem,
  {
    env = process.env,
    agora = new Date(),
    manter = MANTER_NUVEM_PADRAO,
    log = console.log,
  } = {}
) {
  const pastaNuvem = resolverDestinoNuvem(env);
  const senha = env.PEGA_BACKUP_SENHA || "";
  if (!pastaNuvem) {
    log("[backup-nuvem] Pasta de nuvem nao configurada/detectada (defina PEGA_BACKUP_NUVEM_DIR). Pulando copia externa.");
    return { enviado: false, motivo: "sem_pasta_nuvem" };
  }
  if (!senha) {
    log("[backup-nuvem] PEGA_BACKUP_SENHA nao definida no ambiente. Pulando copia externa criptografada.");
    return { enviado: false, motivo: "sem_senha" };
  }

  const r = relogioNoFuso(agora);
  const p = (n) => String(n).padStart(2, "0");
  const nomeArquivo = `pega-oferta-${r.dia}_${p(r.h)}-${p(r.m)}-${p(r.s)}.enc`;
  const destinoEnc = path.join(pastaNuvem, nomeArquivo);

  const info = criptografarPastaBackup(dirBackupOrigem, destinoEnc, senha);
  const removidos = rotacionarBackupsNuvem(pastaNuvem, manter);
  log(
    `[backup-nuvem] Backup criptografado salvo em ${destinoEnc} (${info.arquivos} arquivos, ${info.bytes} bytes` +
      (removidos.length ? `, -${removidos.length} antigo(s) removido(s)` : "") +
      ")."
  );
  return { enviado: true, ...info, removidos };
}

function argVal(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : "";
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  try {
    const argv = process.argv.slice(2);
    const encEntrada = argVal(argv, "--descriptografar");
    if (encEntrada) {
      const saida = argVal(argv, "--saida");
      if (!saida) throw new Error("Informe --saida <pasta-restauracao>");
      const senha = process.env.PEGA_BACKUP_SENHA || "";
      const res = descriptografarBackup(path.resolve(encEntrada), senha, path.resolve(saida));
      console.log(`[backup-nuvem] Restauracao concluida em ${path.resolve(saida)} (${res.arquivos} arquivos).`);
    } else {
      const origem = argVal(argv, "--origem");
      if (!origem) throw new Error("Informe --origem <pasta-backup>");
      const destinoNuvem = argVal(argv, "--destino-nuvem");
      const env = destinoNuvem ? { ...process.env, PEGA_BACKUP_NUVEM_DIR: destinoNuvem } : process.env;
      const out = enviarBackupParaNuvemSeConfigurado(path.resolve(origem), { env });
      if (!out.enviado) process.exitCode = 1;
    }
  } catch (err) {
    console.error("[backup-nuvem] ERRO:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
