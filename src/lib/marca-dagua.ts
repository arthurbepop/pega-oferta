/**
 * Fork: marca d'agua do dois pila nas fotos das ofertas.
 * Um selo pequeno no canto inferior direito (avatar azul + @doispila), visivel o bastante
 * para quem copiar a foto levar a marca junto. Liga/desliga e texto em `configuracoes`:
 * marca_dagua_ligada ("0" desliga) e marca_dagua_texto (padrao "@doispila").
 */
import fs from "node:fs";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { getDb } from "./db";
import { fetchSeguro } from "./rede-segura";

const cache = new Map<string, Buffer>();
let avatar: Buffer | null | undefined;

function config(chave: string): string {
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(chave) as { valor: string } | undefined;
    return (r?.valor || "").trim();
  } catch {
    return "";
  }
}

export function marcaDaguaLigada(): boolean {
  return config("marca_dagua_ligada") !== "0";
}

function textoDaMarca(): string {
  return config("marca_dagua_texto") || "@doispila";
}

function lerAvatar(): Buffer | null {
  if (avatar !== undefined) return avatar;
  try {
    avatar = fs.readFileSync(path.join(process.cwd(), "public", "marca-dagua", "avatar.png"));
  } catch {
    avatar = null;
  }
  return avatar;
}

function escaparXml(t: string): string {
  return t.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c] as string);
}

/** O selo em PNG, na altura pedida: pilula branca, avatar redondo e o @. */
async function selo(altura: number): Promise<Buffer> {
  const texto = textoDaMarca();
  const fonte = Math.round(altura * 0.42);
  const pad = Math.round(altura * 0.12);
  const diam = altura - pad * 2;
  // Largura aproximada do texto (0.56 em por letra em negrito)
  const largTexto = Math.ceil(texto.length * fonte * 0.58);
  const largura = pad + diam + Math.round(altura * 0.22) + largTexto + Math.round(altura * 0.38);
  const r = altura / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}">
  <rect x="1" y="1" width="${largura - 2}" height="${altura - 2}" rx="${r - 1}" fill="#ffffff" fill-opacity="0.92" stroke="#111827" stroke-opacity="0.18" stroke-width="2"/>
  <text x="${pad + diam + Math.round(altura * 0.22)}" y="${Math.round(altura / 2 + fonte * 0.36)}" font-family="Inter, Segoe UI, Arial, Helvetica, sans-serif" font-weight="700" font-size="${fonte}" fill="#111827">${escaparXml(texto)}</text>
</svg>`;
  const camadas: OverlayOptions[] = [];
  const av = lerAvatar();
  if (av) {
    const mascara = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${diam}" height="${diam}"><circle cx="${diam / 2}" cy="${diam / 2}" r="${diam / 2}" fill="#fff"/></svg>`);
    const redondo = await sharp(av).resize(diam, diam).composite([{ input: mascara, blend: "dest-in" }]).png().toBuffer();
    camadas.push({ input: redondo, left: pad, top: pad });
  }
  return sharp(Buffer.from(svg)).composite(camadas).png().toBuffer();
}

/** Cola o selo no canto inferior direito de uma foto. Devolve JPEG. */
export async function aplicarMarca(original: Buffer): Promise<Buffer> {
  // Fundo branco (PNG transparente de loja vira preto no WhatsApp) e no maximo 1280px
  let base = await sharp(original)
    .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toBuffer({ resolveWithObject: true });
  // Foto muito estreita ou muito larga: o Telegram e o WhatsApp completam as laterais e o selo
  // ficava no meio da tela. Completa com branco ate ficar quadrada, e o selo vai pro canto de verdade.
  {
    const w = base.info.width || 800;
    const h = base.info.height || 800;
    if (w / h < 0.8 || w / h > 1.25) {
      const lado = Math.max(w, h);
      base = await sharp(base.data)
        .extend({
          top: Math.floor((lado - h) / 2),
          bottom: Math.ceil((lado - h) / 2),
          left: Math.floor((lado - w) / 2),
          right: Math.ceil((lado - w) / 2),
          background: "#ffffff",
        })
        .toBuffer({ resolveWithObject: true });
    }
  }
  const { width = 800, height = 800 } = base.info;
  const menor = Math.min(width, height);
  const altura = Math.max(34, Math.round(menor * 0.075));
  const marca = await selo(altura);
  const meta = await sharp(marca).metadata();
  const margem = Math.round(menor * 0.03);
  const left = Math.max(0, width - (meta.width || 0) - margem);
  const top = Math.max(0, height - altura - margem);
  return sharp(base.data).composite([{ input: marca, left, top }]).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}

/**
 * Baixa a foto da oferta e devolve um JPEG com o selo no canto. null se nao der
 * (foto fora do ar, formato estranho, marca desligada): ai quem chamou usa a URL original.
 */
export async function fotoComMarca(url: string): Promise<Buffer | null> {
  if (!url || !/^https?:\/\//i.test(url) || !marcaDaguaLigada()) return null;
  const chave = `${textoDaMarca()}|${url}`;
  const emCache = cache.get(chave);
  if (emCache) return emCache;
  try {
    let res = await fetchSeguro(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: "image/*" } });
    // Foto do ML em resolucao maxima (-F) as vezes nao existe: tenta a media (-O)
    if (!res.ok && /mlstatic\.com\/.*-F\.webp$/i.test(url)) {
      const media = url.replace("D_NQ_NP_2X_", "D_NQ_NP_").replace(/-F\.webp$/i, "-O.webp");
      res = await fetchSeguro(media, { signal: AbortSignal.timeout(15_000), headers: { Accept: "image/*" } });
    }
    if (!res.ok) return null;
    const original = Buffer.from(await res.arrayBuffer());
    if (original.length < 1000 || original.length > 15_000_000) return null;
    const final = await aplicarMarca(original);
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    cache.set(chave, final);
    return final;
  } catch {
    return null;
  }
}
