import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";

/**
 * Contador da landing doispila.me: visitas por origem e cliques por destino.
 * Base para saber de onde vem quem entra nos grupos (instagram, tiktok, anuncio)
 * antes de gastar com Meta Ads. Guarda so contagens por dia, nada de pessoa.
 */

export const ORIGENS = ["instagram", "tiktok", "meta-ads", "google", "x", "whatsapp", "telegram", "direto", "outro"] as const;
export type Origem = (typeof ORIGENS)[number];
export const DESTINOS = ["telegram", "whats-tech", "whats-perfumes", "instagram", "x", "threads", "outro"] as const;
export type Destino = (typeof DESTINOS)[number];

let pronto = false;
function db() {
  const d = getDb();
  if (!pronto) {
    d.exec(`CREATE TABLE IF NOT EXISTS landing_eventos (
      dia TEXT NOT NULL, tipo TEXT NOT NULL, origem TEXT NOT NULL, destino TEXT NOT NULL DEFAULT '',
      total INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, tipo, origem, destino))`);
    pronto = true;
  }
  return d;
}

/** Origem a partir do ?o= (links nossos e anuncios) ou, sem ele, do referrer. */
export function origemDe(param: string, referrer: string): Origem {
  const p = (param || "").toLowerCase().trim();
  if ((ORIGENS as readonly string[]).includes(p)) return p as Origem;
  if (/^(ig|insta)/.test(p)) return "instagram";
  if (/^(tt|tik)/.test(p)) return "tiktok";
  if (/^(meta|fb|ads)/.test(p)) return "meta-ads";
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return p ? "outro" : "direto";
  }
  if (!host || /(^|\.)doispila\.me$/.test(host)) return "direto";
  if (/instagram\.com$/.test(host)) return "instagram";
  if (/tiktok\.com$/.test(host)) return "tiktok";
  if (/facebook\.com$|fb\.com$|fb\.me$/.test(host)) return "meta-ads";
  if (/google\./.test(host)) return "google";
  if (/(^|\.)(x|twitter|t)\.co(m)?$/.test(host)) return "x";
  if (/whatsapp/.test(host)) return "whatsapp";
  if (/t\.me$|telegram/.test(host)) return "telegram";
  return "outro";
}

/** Destino a partir do link clicado. */
export function destinoDe(href: string): Destino {
  const h = (href || "").toLowerCase();
  if (/t\.me\/doispila|telegram/.test(h)) return "telegram";
  if (/doispila-perfumes/.test(h)) return "whats-perfumes";
  if (/doispila-whats|chat\.whatsapp|wa\.me/.test(h)) return "whats-tech";
  if (/instagram\.com/.test(h)) return "instagram";
  if (/threads\./.test(h)) return "threads";
  if (/(^|\/\/)(www\.)?(x|twitter)\.com/.test(h)) return "x";
  return "outro";
}

export function registrarEvento(tipo: "visita" | "clique", origem: Origem, destino: Destino | "", agora = new Date()): void {
  const dia = new Date(agora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10); // dia de Brasilia
  db()
    .prepare(
      `INSERT INTO landing_eventos (dia, tipo, origem, destino, total) VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(dia, tipo, origem, destino) DO UPDATE SET total = total + 1`
    )
    .run(dia, tipo, origem, destino || "");
}

export interface ResumoLanding {
  atualizado: string;
  dias: number;
  porOrigem: Record<string, { visitas: number; cliques: number; taxa: number }>;
  porDestino: Record<string, number>;
  porDia: Array<{ dia: string; visitas: number; cliques: number }>;
}

export function resumoLanding(dias = 30, agora = new Date()): ResumoLanding {
  const desde = new Date(agora.getTime() - 3 * 3_600_000 - dias * 86_400_000).toISOString().slice(0, 10);
  const linhas = db()
    .prepare("SELECT dia, tipo, origem, destino, total FROM landing_eventos WHERE dia >= ?")
    .all(desde) as Array<{ dia: string; tipo: string; origem: string; destino: string; total: number }>;
  const porOrigem: ResumoLanding["porOrigem"] = {};
  const porDestino: Record<string, number> = {};
  const dia = new Map<string, { visitas: number; cliques: number }>();
  for (const l of linhas) {
    const o = (porOrigem[l.origem] ||= { visitas: 0, cliques: 0, taxa: 0 });
    const d = dia.get(l.dia) || { visitas: 0, cliques: 0 };
    if (l.tipo === "visita") {
      o.visitas += l.total;
      d.visitas += l.total;
    } else {
      o.cliques += l.total;
      d.cliques += l.total;
      porDestino[l.destino] = (porDestino[l.destino] || 0) + l.total;
    }
    dia.set(l.dia, d);
  }
  for (const o of Object.values(porOrigem)) o.taxa = o.visitas ? Math.round((o.cliques / o.visitas) * 1000) / 10 : 0;
  return {
    atualizado: agora.toISOString(),
    dias,
    porOrigem,
    porDestino,
    porDia: [...dia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => ({ dia: d, ...v })),
  };
}

/** Resumo em arquivo (dados/backups/landing-eventos.json), no maximo 1 vez por minuto. */
let ultimoArquivo = 0;
export function gravarResumoLanding(): void {
  if (Date.now() - ultimoArquivo < 60_000) return;
  ultimoArquivo = Date.now();
  try {
    const pasta = path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups");
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, "landing-eventos.json"), JSON.stringify(resumoLanding(), null, 2));
  } catch {
    /* contador nao pode derrubar nada */
  }
}
