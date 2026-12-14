/**
 * Critica automatica do Reels antes de postar. Confere o video que acabou de sair do motor:
 * som presente, duracao inteira, nenhum quadro em branco (o motor mede o gancho, a capa e um
 * quadro a cada 2s) e texto cortado. Problema grave segura o post (o agendador cai para o
 * modelo "adivinha"); o resto vira aviso. Historico em dados/backups/reel-critica.json.
 *
 * A critica de som (Earshot: volume, estereo, sincronia, realismo) roda quando um modelo muda,
 * no ambiente de desenvolvimento: a trilha de cada modelo e fixa, entao nao muda de um dia pro outro.
 */
import fs from "node:fs";
import path from "node:path";
import { FPS_REEL, type VideoReel } from "./reel-video";

export interface CriticaReel {
  aprovado: boolean;
  graves: string[];
  leves: string[];
}

/** Desvio de luminancia abaixo disso = tela praticamente lisa (vazia). */
const DESVIO_MINIMO = 6;
const DESVIO_MINIMO_GANCHO = 12;

export function criticarReel(reel: Pick<VideoReel, "mp4" | "roteiro" | "audio" | "critica" | "quadrosTotal">): CriticaReel {
  const graves: string[] = [];
  const leves: string[] = [];
  if (reel.audio !== "aac") graves.push(`sem som (${reel.audio})`);
  const esperado = Math.round(reel.roteiro.segundos * FPS_REEL);
  if (reel.quadrosTotal !== undefined && reel.quadrosTotal < esperado * 0.97) graves.push(`vídeo incompleto (${reel.quadrosTotal} de ${esperado} quadros)`);
  if (reel.mp4.length < 500_000) graves.push(`arquivo pequeno demais (${Math.round(reel.mp4.length / 1024)} KB)`);
  for (const m of reel.critica?.medidas || []) {
    const minimo = m.t === 0 ? DESVIO_MINIMO_GANCHO : DESVIO_MINIMO;
    if (m.desvio < minimo) graves.push(m.t === 0 ? "gancho (1º quadro) quase vazio" : `quadro vazio em ${m.t}s`);
  }
  if (!reel.critica) leves.push("motor não mandou as medidas dos quadros");
  for (const a of reel.critica?.avisos || []) leves.push(a);
  return { aprovado: graves.length === 0, graves, leves };
}

export function registrarCritica(modelo: string, c: CriticaReel) {
  try {
    const pasta = path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups");
    const arq = path.join(pasta, "reel-critica.json");
    let hist: unknown[] = [];
    try {
      hist = JSON.parse(fs.readFileSync(arq, "utf8"));
    } catch {
      hist = [];
    }
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(arq, JSON.stringify([{ em: new Date().toISOString(), modelo, ...c }, ...hist].slice(0, 30), null, 2));
  } catch {
    /* critica e best-effort */
  }
}
