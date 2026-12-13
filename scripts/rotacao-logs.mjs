/**
 * Rotacao semanal segura para logs de longa duracao do pega-oferta
 * (bot-runtime.log, vigia.log e backup-diario.log), mantendo os 4 arquivos mais recentes.
 *
 * Usa copy + truncate (em vez de rename) para funcionar com seguranca no Windows mesmo
 * quando `bot-runtime.log` esta aberto para append pelo processo do bot.
 */
import fs from "node:fs";
import path from "node:path";
import { relogioNoFuso } from "../src/lib/fuso.ts";

export const LOGS_ROTACIONAVEIS = ["bot-runtime.log", "vigia.log", "backup-diario.log"];
export const MANTER_LOGS_PADRAO = 4;

function escapaRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function precisaRotacionar(backupsDir, base, agora, forcar) {
  if (forcar) return true;
  const r = relogioNoFuso(agora);
  const nomeHoje = `${base}-${r.dia}.log`;
  if (fs.existsSync(path.join(backupsDir, nomeHoje))) return false;
  if (r.semana === 0) return true;

  const re = new RegExp(`^${escapaRegex(base)}-(\\d{4}-\\d{2}-\\d{2})\\.log$`);
  const existentes = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && re.test(e.name))
    .map((e) => e.name)
    .sort();
  if (existentes.length === 0) return true;

  const ultimoDia = re.exec(existentes[existentes.length - 1])?.[1];
  if (!ultimoDia) return true;
  const diffDias = (Date.parse(`${r.dia}T00:00:00Z`) - Date.parse(`${ultimoDia}T00:00:00Z`)) / 86_400_000;
  return !Number.isFinite(diffDias) || diffDias >= 7;
}

/**
 * Arquiva e trunca cada log gerenciado (semanalmente) e mantem apenas os N mais recentes por base.
 * Nunca toca em logs de reinicio (`reinicio-*.log`), backups ou snapshots.
 */
export function rotacionarLogsSemanais(
  backupsDir,
  {
    agora = new Date(),
    manter = MANTER_LOGS_PADRAO,
    nomes = LOGS_ROTACIONAVEIS,
    forcar = false,
  } = {}
) {
  const rotacionados = [];
  const removidos = [];
  if (!fs.existsSync(backupsDir)) return { rotacionados, removidos };

  const { dia } = relogioNoFuso(agora);

  for (const nome of nomes) {
    const base = nome.replace(/\.log$/i, "");
    const caminhoAtivo = path.join(backupsDir, nome);

    if (fs.existsSync(caminhoAtivo)) {
      let tamanho = 0;
      try {
        tamanho = fs.statSync(caminhoAtivo).size;
      } catch {
        tamanho = 0;
      }
      if (tamanho > 0 && precisaRotacionar(backupsDir, base, agora, forcar)) {
        const destino = path.join(backupsDir, `${base}-${dia}.log`);
        try {
          fs.copyFileSync(caminhoAtivo, destino);
          try {
            fs.truncateSync(caminhoAtivo, 0);
          } catch {
            /* se o handle estiver exclusivo no Windows, preserva a copia sem falhar */
          }
          rotacionados.push(path.basename(destino));
        } catch {
          /* erro pontual de I/O nao derruba o backup diario */
        }
      }
    }

    const re = new RegExp(`^${escapaRegex(base)}-\\d{4}-\\d{2}-\\d{2}\\.log$`);
    const arquivados = fs
      .readdirSync(backupsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && re.test(e.name))
      .map((e) => e.name)
      .sort()
      .reverse();

    for (const antigo of arquivados.slice(Math.max(1, manter))) {
      try {
        fs.unlinkSync(path.join(backupsDir, antigo));
        removidos.push(antigo);
      } catch {
        /* ignora */
      }
    }
  }

  return { rotacionados, removidos };
}
