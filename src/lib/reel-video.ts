/**
 * Reels do achado do dia: motion graphics de 12s com a identidade do dois pila e trilha original.
 * Sem ffmpeg e sem nada para instalar: o Chrome/Edge do PC (o mesmo que o pega ja usa) desenha
 * os quadros num canvas (assets/reel/motor.js), codifica H.264 + AAC pelo WebCodecs e o
 * mp4-simples monta o arquivo. Se o navegador nao tiver AAC, o video sai sem som.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { localizarNavegador } from "./navegador-local";
import { montarMp4, type AudioAac, type QuadroH264 } from "./mp4-simples";
import { baixarFotoAlta } from "./marca-dagua";
import { montarRoteiro, type OfertaRoteiro, type RoteiroReel } from "./reel-roteiro";

export const LARGURA_REEL = 1080;
export const ALTURA_REEL = 1920;
export const FPS_REEL = 30;

/** Zoom do quadro i (de 1.00 a 1.08, suave no comeco e no fim). */
export function zoomDoQuadro(i: number, total: number): number {
  const t = total <= 1 ? 1 : i / (total - 1);
  const suave = t * t * (3 - 2 * t);
  return 1 + 0.08 * suave;
}

const LOGOS: Record<string, string> = {
  amazon: "amazon.svg",
  mercadolivre: "mercadolivre-oficial.png",
  shopee: "shopee.svg",
  aliexpress: "aliexpress.svg",
  kabum: "kabum.svg",
  magalu: "magalu.png",
  acer: "acer.svg",
};

function arquivo(...partes: string[]): string {
  return path.join(process.cwd(), ...partes);
}

function dataUrl(buf: Buffer, tipo: string): string {
  return `data:${tipo};base64,${buf.toString("base64")}`;
}

function lerSeExiste(caminho: string): Buffer | null {
  try {
    return fs.readFileSync(caminho);
  } catch {
    return null;
  }
}

async function pngDe(buf: Buffer | null, altura?: number): Promise<string> {
  if (!buf) return "";
  try {
    const img = sharp(buf, { density: 300 });
    return dataUrl(await (altura ? img.resize({ height: altura }) : img).png().toBuffer(), "image/png");
  } catch {
    return "";
  }
}

async function fotoDoProduto(url: string, pronta?: Buffer): Promise<string> {
  const bytes = pronta || (await baixarFotoAlta(url));
  if (!bytes) return "";
  try {
    const png = await sharp(bytes, { limitInputPixels: 40_000_000 })
      .resize(1000, 900, { fit: "inside", withoutEnlargement: false })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
    return dataUrl(png, "image/png");
  } catch {
    return "";
  }
}

function fontes() {
  const f = (nome: string, arq: string, peso: string, estilo = "normal") => {
    const b = lerSeExiste(arquivo("assets", "fontes", arq));
    return b ? { nome, url: dataUrl(b, "font/woff"), peso, estilo } : null;
  };
  return [
    f("Display", "inter-tight-latin-800-normal.woff", "800"),
    f("Display", "inter-tight-latin-500-normal.woff", "500"),
    f("Mono", "jetbrains-mono-latin-800-normal.woff", "800"),
    f("Mono", "jetbrains-mono-latin-500-normal.woff", "500"),
  ].filter(Boolean);
}

async function imagensDoReel(r: RoteiroReel, loja: string, fotoUrl: string, fotoPronta?: Buffer): Promise<Record<string, string>> {
  const sticker = (nome: string) => pngDe(lerSeExiste(arquivo("public", "marca", "stickers", `${nome}.png`)));
  const logo = LOGOS[loja];
  const [foto, avatar, logoPng, stGancho, stProva, mascote] = await Promise.all([
    fotoDoProduto(fotoUrl, fotoPronta),
    pngDe(lerSeExiste(arquivo("public", "marca-dagua", "avatar.png"))),
    logo ? pngDe(lerSeExiste(arquivo("public", "logos", logo)), 88) : Promise.resolve(""),
    sticker(r.seloGancho),
    sticker(r.prova.selo),
    sticker("pilinha-etiqueta-dois"),
  ]);
  if (!foto) throw new Error("Reels sem foto do produto.");
  return {
    foto,
    avatar,
    logo: logoPng,
    [`st_${r.seloGancho}`]: stGancho,
    [`st_${r.prova.selo}`]: stProva,
    st_mascote: mascote,
  };
}

type Resultado = {
  erro?: string;
  codec?: string;
  avcC?: string;
  quadros?: Array<{ b64: string; chave: boolean }>;
  audio?: { asc?: string; quadros?: string[]; taxa?: number; motivo?: string };
  pcm?: string | null;
  quadrosJpeg?: Record<string, string>;
};

async function rodarMotor(dados: Record<string, unknown>, executavel?: string): Promise<Resultado> {
  const navegador = await chromium.launch({ executablePath: executavel || localizarNavegador(), headless: true });
  try {
    const pagina = await navegador.newPage();
    // WebCodecs so existe em contexto seguro: localhost servido aqui mesmo, sem rede
    await pagina.route("http://localhost/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>reel</title>" }));
    await pagina.goto("http://localhost/reel");
    await pagina.addScriptTag({ content: fs.readFileSync(arquivo("assets", "reel", "motor.js"), "utf8") });
    return (await pagina.evaluate((d) => (window as unknown as { renderReel: (x: unknown) => Promise<unknown> }).renderReel(d), dados)) as Resultado;
  } finally {
    await navegador.close().catch(() => {});
  }
}

export interface VideoReel {
  mp4: Buffer;
  roteiro: RoteiroReel;
  /** "aac" ou o motivo de ter saido sem som. */
  audio: string;
  /** Trilha em PCM 16 bits estereo 48 kHz (so quando pedida, para conferencia). */
  pcm?: Buffer;
}

export async function gerarReel(
  oferta: OfertaRoteiro & { imagem_url: string },
  semente: number,
  opcoes: {
    executavel?: string;
    devolverPcm?: boolean;
    fotoPronta?: Buffer;
    /** So para previa/conferencia fora do Windows: codifica o PCM da trilha quando o navegador nao tem AAC. */
    aacExterno?: (pcm: Buffer) => Promise<AudioAac | null>;
  } = {}
): Promise<VideoReel> {
  const roteiro = montarRoteiro(oferta, semente);
  const imagens = await imagensDoReel(roteiro, oferta.loja, oferta.imagem_url, opcoes.fotoPronta);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), devolverPcm: Boolean(opcoes.devolverPcm || opcoes.aacExterno) }, opcoes.executavel);
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do Reels falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const pcm = r.pcm ? Buffer.from(r.pcm, "base64") : undefined;
  let audio: AudioAac | null =
    r.audio?.asc && r.audio.quadros?.length
      ? { asc: Buffer.from(r.audio.asc, "base64"), quadros: r.audio.quadros.map((q) => Buffer.from(q, "base64")), taxa: r.audio.taxa || 48000, canais: 2 }
      : null;
  let origem = audio ? "aac" : r.audio?.motivo || "sem audio";
  if (!audio && pcm && opcoes.aacExterno) {
    audio = await opcoes.aacExterno(pcm);
    if (audio) origem = "aac externo";
  }
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: origem, pcm };
}

/** Quadros soltos em JPEG (conferencia visual, sem codificar video). */
export async function quadrosDoReel(
  oferta: OfertaRoteiro & { imagem_url: string },
  semente: number,
  quadros: number[],
  opcoes: { executavel?: string; fotoPronta?: Buffer } = {}
): Promise<Record<number, Buffer>> {
  const roteiro = montarRoteiro(oferta, semente);
  const imagens = await imagensDoReel(roteiro, oferta.loja, oferta.imagem_url, opcoes.fotoPronta);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), soQuadros: quadros }, opcoes.executavel);
  return Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
}
