/**
 * Backup diario automatizado do pega-oferta com rotacao (7 diarios + 4 semanais).
 * - Usa `scripts/backup.mjs --testar-restauracao` (VACUUM INTO consistente + teste de restauracao).
 * - Promove copia semanal aos domingos (ou se nao houver semanal ha >= 7 dias).
 * - Rotaciona EXCLUSIVAMENTE pastas `diario-*` e `semanal-*`, preservando backups manuais/pre-fase/pre-reinicio.
 *
 * Uso:
 *   node scripts/backup-diario.mjs
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { relogioNoFuso } from "../src/lib/fuso.ts";
import { enviarBackupParaNuvemSeConfigurado } from "./backup-nuvem.mjs";
import { rotacionarLogsSemanais } from "./rotacao-logs.mjs";

export const MANTER_DIARIOS_PADRAO = 7;
export const MANTER_SEMANAIS_PADRAO = 4;

const RE_DIARIO = /^diario-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
const RE_SEMANAL = /^semanal-(\d{4}-\d{2}-\d{2})$/;

export function carimboBackup(agora = new Date()) {
  const r = relogioNoFuso(agora);
  const p = (n) => String(n).padStart(2, "0");
  return `${r.dia}_${p(r.h)}-${p(r.m)}-${p(r.s)}`;
}

/** Decide se hoje deve ser gerada uma copia semanal (domingo ou >= 7 dias sem semanal). */
export function precisaCriarSemanal(backupsDir, agora = new Date()) {
  const r = relogioNoFuso(agora);
  const nomeHoje = `semanal-${r.dia}`;
  if (fs.existsSync(path.join(backupsDir, nomeHoje))) return false;
  if (r.semana === 0) return true;

  if (!fs.existsSync(backupsDir)) return true;
  const semanais = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && RE_SEMANAL.test(e.name))
    .map((e) => e.name)
    .sort();
  if (semanais.length === 0) return true;

  const ultimoDia = RE_SEMANAL.exec(semanais[semanais.length - 1])?.[1];
  if (!ultimoDia) return true;
  const diffDias = (Date.parse(`${r.dia}T00:00:00Z`) - Date.parse(`${ultimoDia}T00:00:00Z`)) / 86_400_000;
  return !Number.isFinite(diffDias) || diffDias >= 7;
}

/**
 * Rotaciona apenas pastas gerenciadas (`diario-*` e `semanal-*`).
 * Nunca remove backups manuais (`pre-fase*`, `pre-reinicio-*`), snapshots ou logs.
 */
export function rotacionarBackupsLocais(
  backupsDir,
  { manterDiarios = MANTER_DIARIOS_PADRAO, manterSemanais = MANTER_SEMANAIS_PADRAO } = {}
) {
  const diariosRemovidos = [];
  const semanaisRemovidos = [];
  if (!fs.existsSync(backupsDir)) return { diariosRemovidos, semanaisRemovidos };

  const dirs = fs.readdirSync(backupsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

  const diarios = dirs.filter((n) => RE_DIARIO.test(n)).sort().reverse();
  for (const antigo of diarios.slice(Math.max(1, manterDiarios))) {
    fs.rmSync(path.join(backupsDir, antigo), { recursive: true, force: true });
    diariosRemovidos.push(antigo);
  }

  const semanais = dirs.filter((n) => RE_SEMANAL.test(n)).sort().reverse();
  for (const antigo of semanais.slice(Math.max(1, manterSemanais))) {
    fs.rmSync(path.join(backupsDir, antigo), { recursive: true, force: true });
    semanaisRemovidos.push(antigo);
  }

  return { diariosRemovidos, semanaisRemovidos };
}

export async function executarBackupDiario({
  raiz = process.cwd(),
  dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados"),
  agora = new Date(),
  manterDiarios = MANTER_DIARIOS_PADRAO,
  manterSemanais = MANTER_SEMANAIS_PADRAO,
} = {}) {
  const backupsDir = path.join(dadosDir, "backups");
  fs.mkdirSync(backupsDir, { recursive: true });

  const destinoDiario = path.join(backupsDir, `diario-${carimboBackup(agora)}`);
  console.log(`[backup-diario] Iniciando backup em ${destinoDiario}...`);

  const r = spawnSync(
    process.execPath,
    [path.join(raiz, "scripts", "backup.mjs"), "--destino", destinoDiario, "--testar-restauracao"],
    { cwd: raiz, env: { ...process.env, PEGA_DADOS_DIR: dadosDir }, stdio: "inherit", windowsHide: true }
  );
  if (r.status !== 0) {
    throw new Error(`scripts/backup.mjs falhou com codigo ${r.status ?? 1}`);
  }

  let destinoSemanal = null;
  if (precisaCriarSemanal(backupsDir, agora)) {
    const rFuso = relogioNoFuso(agora);
    destinoSemanal = path.join(backupsDir, `semanal-${rFuso.dia}`);
    fs.cpSync(destinoDiario, destinoSemanal, { recursive: true, force: true });
    console.log(`[backup-diario] Copia semanal salva em ${destinoSemanal}`);
  }

  const rotacao = rotacionarBackupsLocais(backupsDir, { manterDiarios, manterSemanais });
  if (rotacao.diariosRemovidos.length || rotacao.semanaisRemovidos.length) {
    console.log(
      `[backup-diario] Rotacao concluida: -${rotacao.diariosRemovidos.length} diario(s), -${rotacao.semanaisRemovidos.length} semanal(is).`
    );
  }

  const nuvem = await enviarBackupParaNuvemSeConfigurado(destinoDiario, { agora, dadosDir });
  const logs = rotacionarLogsSemanais(backupsDir, { agora });
  if (logs.rotacionados.length || logs.removidos.length) {
    console.log(
      `[backup-diario] Rotacao semanal de logs: arquivados=${logs.rotacionados.length}, removidos=${logs.removidos.length}.`
    );
  }

  return { destinoDiario, destinoSemanal, rotacao, nuvem, logs };
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  executarBackupDiario().catch((err) => {
    console.error("[backup-diario] ERRO:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
