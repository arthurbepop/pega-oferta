/**
 * Video curto (Reels) a partir de uma arte vertical 1080x1920: zoom lento na arte, 7 segundos.
 * Sem ffmpeg: o Chrome/Edge do PC (o mesmo que o pega ja usa) codifica em H.264 pelo WebCodecs
 * e o mp4-simples monta o arquivo. Nada novo para instalar.
 */
import { chromium } from "playwright-core";
import { localizarNavegador } from "./navegador-local";
import { montarMp4, type QuadroH264 } from "./mp4-simples";

export const LARGURA_REEL = 1080;
export const ALTURA_REEL = 1920;
export const FPS_REEL = 30;
export const SEGUNDOS_REEL = 7;
/** Baseline primeiro: sem quadros B, o mp4 nao precisa de ctts. */
const CODECS = ["avc1.42e028", "avc1.42002a", "avc1.4d0028", "avc1.640028"];

/** Zoom do quadro i (de 1.00 a 1.08, suave no comeco e no fim). */
export function zoomDoQuadro(i: number, total: number): number {
  const t = total <= 1 ? 1 : i / (total - 1);
  const suave = t * t * (3 - 2 * t);
  return 1 + 0.08 * suave;
}

type Codificado = { erro?: string; avcC?: string; quadros?: Array<{ b64: string; chave: boolean }> };

export async function gerarVideoReel(arteJpeg: Buffer, segundos = SEGUNDOS_REEL): Promise<Buffer> {
  const navegador = await chromium.launch({ executablePath: localizarNavegador(), headless: true });
  try {
    const pagina = await navegador.newPage();
    // WebCodecs so existe em contexto seguro: localhost servido aqui mesmo, sem rede
    await pagina.route("http://localhost/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>reel</title>" }));
    await pagina.goto("http://localhost/reel");
    const total = Math.round(segundos * FPS_REEL);
    const r = (await pagina.evaluate(
      async ({ arte, total, largura, altura, fps, codecs, zoomFn }) => {
        const zoom = new Function("i", "total", zoomFn) as (i: number, total: number) => number;
        if (typeof VideoEncoder === "undefined") return { erro: "Este navegador não tem WebCodecs." };
        let codec = "";
        for (const c of codecs) {
          const s = await VideoEncoder.isConfigSupported({ codec: c, width: largura, height: altura, bitrate: 6_000_000, framerate: fps, avc: { format: "avc" } });
          if (s.supported) {
            codec = c;
            break;
          }
        }
        if (!codec) return { erro: "O navegador não codifica H.264." };
        const bytes = Uint8Array.from(atob(arte), (ch) => ch.charCodeAt(0));
        const imagem = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
        const tela = new OffscreenCanvas(largura, altura);
        const ctx = tela.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        const b64 = (u: Uint8Array) => {
          let s = "";
          for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
          return btoa(s);
        };
        const quadros: Array<{ b64: string; chave: boolean }> = [];
        let avcC = "";
        let falha = "";
        const enc = new VideoEncoder({
          output: (chunk, meta) => {
            const u = new Uint8Array(chunk.byteLength);
            chunk.copyTo(u);
            quadros.push({ b64: b64(u), chave: chunk.type === "key" });
            const d = meta?.decoderConfig?.description;
            if (d && !avcC) avcC = b64(d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength));
          },
          error: (e) => {
            falha = String(e);
          },
        });
        enc.configure({ codec, width: largura, height: altura, bitrate: 6_000_000, framerate: fps, latencyMode: "quality", avc: { format: "avc" } });
        for (let i = 0; i < total; i++) {
          const z = zoom(i, total);
          const w = largura * z;
          const h = altura * z;
          ctx.drawImage(imagem, (largura - w) / 2, (altura - h) / 2, w, h);
          const quadro = new VideoFrame(tela, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
          enc.encode(quadro, { keyFrame: i % fps === 0 });
          quadro.close();
          while (enc.encodeQueueSize > 8) await new Promise((ok) => setTimeout(ok, 5));
          if (falha) break;
        }
        await enc.flush().catch((e) => {
          falha = falha || String(e);
        });
        enc.close();
        if (falha) return { erro: falha };
        return { avcC, quadros };
      },
      {
        arte: arteJpeg.toString("base64"),
        total,
        largura: LARGURA_REEL,
        altura: ALTURA_REEL,
        fps: FPS_REEL,
        codecs: CODECS,
        zoomFn: "const t = total <= 1 ? 1 : i / (total - 1); const s = t * t * (3 - 2 * t); return 1 + 0.08 * s;",
      }
    )) as Codificado;
    if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do Reels falhou: ${r.erro || "sem quadros"}`);
    const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
    return montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL });
  } finally {
    await navegador.close().catch(() => {});
  }
}
