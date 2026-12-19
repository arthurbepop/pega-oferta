/**
 * Clipes reais do gancho de antecipacao (Pexels e Pixabay, uso comercial liberado), baixados no PC
 * pela API oficial de cada um e guardados em dados/clipes. So as previas usam por enquanto.
 * Chaves no .env: PEXELS_API_KEY e PIXABAY_API_KEY (contas gratis).
 */
import fs from "node:fs";
import path from "node:path";
import type { ModeloReel } from "./reel-serie";
import type { ClipeAntecipacao } from "./reel-video";

export interface ClipeDoModelo {
  id: string;
  base: "pexels" | "pixabay";
  numero: number;
  pagina: string;
  autor: string;
  corte: number;
  desfecho: string;
}

interface ConfigClipes {
  intro: number;
  outro: number;
  modelos: Partial<Record<ModeloReel, ClipeDoModelo>>;
  licencas: Record<string, string>;
}

export function configClipes(): ConfigClipes {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), "assets", "reel", "clipes-antecipacao.json"), "utf8")) as ConfigClipes;
}

function pastaClipes(): string {
  return path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "clipes");
}

/** Qual chave falta para baixar o clipe desta base (ou "" se ja tem). */
export function chaveQueFalta(base: ClipeDoModelo["base"]): string {
  const nome = base === "pexels" ? "PEXELS_API_KEY" : "PIXABAY_API_KEY";
  return (process.env[nome] || "").trim() ? "" : nome;
}

interface ArquivoPexels {
  link: string;
  file_type: string;
  width: number;
  height: number;
}

/** O arquivo mais perto de 1080p (o maior lado ate 1920): leve para o navegador e nitido no celular. */
export function escolherArquivoPexels(arquivos: ArquivoPexels[]): string | null {
  const mp4 = arquivos.filter((a) => a.file_type === "video/mp4" && a.link && a.width && a.height);
  if (!mp4.length) return null;
  const nota = (a: ArquivoPexels) => Math.abs(Math.max(a.width, a.height) - 1920) + (Math.max(a.width, a.height) > 1920 ? 400 : 0);
  return [...mp4].sort((a, b) => nota(a) - nota(b))[0].link;
}

async function urlDoVideo(c: ClipeDoModelo): Promise<string> {
  if (c.base === "pexels") {
    const r = await fetch(`https://api.pexels.com/videos/videos/${c.numero}`, { headers: { Authorization: (process.env.PEXELS_API_KEY || "").trim() } });
    if (!r.ok) throw new Error(`Pexels respondeu ${r.status}`);
    const j = (await r.json()) as { video_files?: ArquivoPexels[] };
    const link = escolherArquivoPexels(j.video_files || []);
    if (!link) throw new Error("Pexels sem arquivo mp4 para esse clipe");
    return link;
  }
  const r = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent((process.env.PIXABAY_API_KEY || "").trim())}&id=${c.numero}`);
  if (!r.ok) throw new Error(`Pixabay respondeu ${r.status}`);
  const j = (await r.json()) as { hits?: Array<{ videos?: Record<string, { url?: string }> }> };
  const v = j.hits?.[0]?.videos || {};
  const url = v.large?.url || v.medium?.url || v.small?.url;
  if (!url) throw new Error("Pixabay sem arquivo para esse clipe");
  return url;
}

/** Baixa (ou pega do cache) o clipe do modelo e devolve pronto pro motor; o motivo quando nao der. */
export async function clipeDoModelo(modelo: ModeloReel): Promise<{ clipe: ClipeAntecipacao; info: ClipeDoModelo; licenca: string } | { motivo: string }> {
  const cfg = configClipes();
  const c = cfg.modelos[modelo];
  if (!c) return { motivo: "sem clipe escolhido para esse modelo" };
  const arq = path.join(pastaClipes(), `${c.id}.mp4`);
  if (!fs.existsSync(arq)) {
    const falta = chaveQueFalta(c.base);
    if (falta) return { motivo: `falta a chave ${falta} no .env` };
    try {
      const url = await urlDoVideo(c);
      const r = await fetch(url);
      if (!r.ok) throw new Error(`download respondeu ${r.status}`);
      fs.mkdirSync(pastaClipes(), { recursive: true });
      fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      return { motivo: `não baixou o clipe: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  const inicio = Math.max(0, c.corte - cfg.intro);
  return {
    clipe: { bytes: fs.readFileSync(arq), inicio, corte: c.corte, intro: c.corte - inicio, outro: cfg.outro },
    info: c,
    licenca: cfg.licencas[c.base] || "",
  };
}
