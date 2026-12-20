/**
 * Clipes reais do gancho de antecipacao (Pexels e Pixabay, uso comercial liberado), baixados no PC
 * pela API oficial de cada um e guardados em dados/clipes. So as previas usam por enquanto.
 * Chaves no .env: PEXELS_API_KEY e PIXABAY_API_KEY (contas gratis). Cada modelo tem uma lista de
 * clipes em ordem de preferencia; vale o primeiro cujo banco tem chave (o Pexels pausou chaves novas).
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
  /** Vazio: vem da API do banco no download. */
  autor: string;
  /** Segundo do clipe logo antes do desfecho; null = o motor acha sozinho. */
  corte: number | null;
  desfecho: string;
}

interface ConfigClipes {
  intro: number;
  outro: number;
  modelos: Partial<Record<ModeloReel, ClipeDoModelo[]>>;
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

async function urlDoVideo(c: ClipeDoModelo): Promise<{ url: string; autor: string }> {
  if (c.base === "pexels") {
    const r = await fetch(`https://api.pexels.com/videos/videos/${c.numero}`, { headers: { Authorization: (process.env.PEXELS_API_KEY || "").trim() } });
    if (!r.ok) throw new Error(`Pexels respondeu ${r.status}`);
    const j = (await r.json()) as { video_files?: ArquivoPexels[] };
    const link = escolherArquivoPexels(j.video_files || []);
    if (!link) throw new Error("Pexels sem arquivo mp4 para esse clipe");
    return { url: link, autor: (j as { user?: { name?: string } }).user?.name || "" };
  }
  const r = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent((process.env.PIXABAY_API_KEY || "").trim())}&id=${c.numero}`);
  if (!r.ok) throw new Error(`Pixabay respondeu ${r.status}`);
  const j = (await r.json()) as { hits?: Array<{ user?: string; videos?: Record<string, { url?: string }> }> };
  const v = j.hits?.[0]?.videos || {};
  const url = v.large?.url || v.medium?.url || v.small?.url;
  if (!url) throw new Error("Pixabay sem arquivo para esse clipe");
  return { url, autor: j.hits?.[0]?.user || "" };
}

/** O clipe do modelo que da pra usar: o primeiro ja baixado, ou o primeiro cujo banco tem chave. */
export function escolherClipe(lista: ClipeDoModelo[], baixado: (c: ClipeDoModelo) => boolean): ClipeDoModelo | { motivo: string } {
  const pronto = lista.find(baixado) || lista.find((c) => !chaveQueFalta(c.base));
  if (pronto) return pronto;
  const faltam = [...new Set(lista.map((c) => chaveQueFalta(c.base)))].join(" ou ");
  return { motivo: lista.length ? `falta a chave ${faltam} no .env` : "sem clipe escolhido para esse modelo" };
}

/** Baixa (ou pega do cache) o clipe do modelo e devolve pronto pro motor; o motivo quando nao der. */
export async function clipeDoModelo(modelo: ModeloReel): Promise<{ clipe: ClipeAntecipacao; info: ClipeDoModelo; licenca: string } | { motivo: string }> {
  const cfg = configClipes();
  const arqDe = (c: ClipeDoModelo) => path.join(pastaClipes(), `${c.id}.mp4`);
  const escolha = escolherClipe(cfg.modelos[modelo] || [], (c) => fs.existsSync(arqDe(c)));
  if ("motivo" in escolha) return escolha;
  const c = { ...escolha };
  const arq = arqDe(c);
  const meta = arq.replace(/\.mp4$/, ".json");
  if (!fs.existsSync(arq)) {
    try {
      const v = await urlDoVideo(c);
      const r = await fetch(v.url);
      if (!r.ok) throw new Error(`download respondeu ${r.status}`);
      fs.mkdirSync(pastaClipes(), { recursive: true });
      fs.writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
      fs.writeFileSync(meta, JSON.stringify({ autor: v.autor }));
    } catch (e) {
      return { motivo: `não baixou o clipe: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  if (!c.autor) {
    try {
      c.autor = (JSON.parse(fs.readFileSync(meta, "utf8")) as { autor?: string }).autor || "";
    } catch {
      // sem o nome do autor o card mostra so o banco
    }
  }
  const corte = c.corte && c.corte > 0 ? c.corte : 0;
  return {
    // corte 0: o motor acha o desfecho sozinho e devolve onde cortou
    clipe: { bytes: fs.readFileSync(arq), inicio: corte ? Math.max(0, corte - cfg.intro) : 0, corte, intro: corte ? Math.min(cfg.intro, corte) : cfg.intro, outro: cfg.outro },
    info: c,
    licenca: cfg.licencas[c.base] || "",
  };
}
