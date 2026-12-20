/**
 * Reels do achado do dia: motion graphics de 12s com a identidade do dois pila e trilha original.
 * Sem ffmpeg e sem nada para instalar: o Chrome/Edge do PC (o mesmo que o pega ja usa) desenha
 * os quadros num canvas (assets/reel/motor.js) e codifica H.264 pelo WebCodecs; a trilha original
 * (musica + efeitos no tempo das animacoes, masterizada a -14 LUFS) ja vem pronta em AAC em
 * assets/reel, e o mp4-simples junta os dois.
 */
import fs from "node:fs";
import { serieDoReel } from "./reel-serie";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { localizarNavegador } from "./navegador-local";
import { trilhaComClipe, trilhaNarrada } from "./reel-narracao";
import { montarMp4, type AudioAac, type QuadroH264 } from "./mp4-simples";
import { baixarFotoAlta } from "./marca-dagua";
import { montarRoteiroNoticia, type NoticiaEntrada, type RoteiroNoticia } from "./reel-noticia";
import { montarRoteiro, montarRoteiroRaioX, montarRoteiroSetup, montarRoteiroShowNota, montarRoteiroTop3, type OfertaRoteiro, type ProvaRaioX, type RoteiroRaioX, type RoteiroReel, type RoteiroSetup, type RoteiroShowNota, type RoteiroTop3 } from "./reel-roteiro";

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

/** Fonte pincelada dos numeros grandes (preco, desconto, podio). Vazio = JetBrains Mono. */
const FONTE_NUMEROS = process.env.REEL_FONTE_NUMEROS ?? "fraunces-soft-latin-800-normal.woff";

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
    FONTE_NUMEROS ? f("Numeros", FONTE_NUMEROS, "100 900") : null,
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
  quadrosJpeg?: Record<string, string>;
  critica?: CriticaMotor;
  /** Inicio de cada cena, em segundos (a narracao se ancora nelas). */
  marcas?: Record<string, number>;
  /** Duracao real do video, em segundos (sem o clipe de antecipacao). */
  duracao?: number;
  /** Clipe de antecipacao: segundos antes do video (intro) e depois dele (outro). */
  intro?: number;
  /** Onde o clipe cortou (segundo do clipe) e se o motor achou sozinho. */
  corteClipe?: number;
  corteAuto?: boolean;
  outro?: number;
};

/** Clipe real de antecipacao (previas): o mp4 e os pontos do corte, em segundos do clipe. */
export interface ClipeAntecipacao {
  bytes: Buffer;
  inicio: number;
  corte: number;
  intro: number;
  outro: number;
}

/** O que o motor mediu enquanto desenhava (para a critica automatica antes de postar). */
export interface CriticaMotor {
  avisos: string[];
  medidas: Array<{ t: number; desvio: number }>;
}

/** Separa os quadros AAC de um arquivo ADTS (a trilha pronta em assets/reel). */
export function lerAdts(adts: Buffer): AudioAac {
  const quadros: Buffer[] = [];
  let taxa = 48000;
  let canais = 2;
  let objeto = 2;
  let indiceTaxa = 3;
  for (let i = 0; i + 7 <= adts.length; ) {
    if (adts[i] !== 0xff || (adts[i + 1] & 0xf0) !== 0xf0) throw new Error("Trilha AAC inválida.");
    const semCrc = adts[i + 1] & 0x01;
    objeto = ((adts[i + 2] >> 6) & 0x03) + 1;
    indiceTaxa = (adts[i + 2] >> 2) & 0x0f;
    canais = ((adts[i + 2] & 0x01) << 2) | (adts[i + 3] >> 6);
    const tam = ((adts[i + 3] & 0x03) << 11) | (adts[i + 4] << 3) | (adts[i + 5] >> 5);
    const cab = semCrc ? 7 : 9;
    if (tam <= cab || i + tam > adts.length) break;
    quadros.push(adts.subarray(i + cab, i + tam));
    i += tam;
  }
  taxa = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][indiceTaxa] || 48000;
  // AudioSpecificConfig: 5 bits objeto, 4 bits indice da taxa, 4 bits canais
  const asc = Buffer.from([(objeto << 3) | (indiceTaxa >> 1), ((indiceTaxa & 1) << 7) | (canais << 3)]);
  return { asc, quadros, taxa, canais };
}

/** Arquivo da trilha original (musica + efeitos no tempo do motor, -14 LUFS): com ou sem a parte do "de R$". */
function bytesDaTrilha(r: RoteiroReel | RoteiroTop3 | RoteiroRaioX | RoteiroShowNota | RoteiroSetup | RoteiroNoticia): Buffer | null {
  const nome = "modelo" in r && r.modelo === "noticia" ? "trilha-noticia.aac" : "modelo" in r && r.modelo === "shownota" ? "trilha-shownota.aac" : "modelo" in r && r.modelo === "raiox" ? "trilha-raiox.aac" : "modelo" in r && (r.modelo === "top3" || r.modelo === "setup") ? "trilha-top3.aac" : (r as RoteiroReel).precoAntigo ? "trilha-com-de.aac" : "trilha-sem-de.aac";
  // TikTok: mesma trilha com a digitacao do "doispila.me" no fim
  const tiktok = serieDoReel()?.rede === "tiktok" ? lerSeExiste(arquivo("assets", "reel", nome.replace(".aac", "-tiktok.aac"))) : null;
  return tiktok || lerSeExiste(arquivo("assets", "reel", nome));
}

function trilha(r: RoteiroReel | RoteiroTop3 | RoteiroRaioX | RoteiroShowNota | RoteiroSetup | RoteiroNoticia): AudioAac | null {
  const b = bytesDaTrilha(r);
  if (!b) return null;
  try {
    return lerAdts(b);
  } catch {
    return null;
  }
}

/** Trilha com a narracao da ElevenLabs; se a narracao falhar, so a trilha (como antes). */
async function audioDoReel(
  r: RoteiroReel | RoteiroTop3 | RoteiroRaioX | RoteiroShowNota | RoteiroSetup | RoteiroNoticia,
  executavel?: string,
  video?: Resultado
): Promise<{ audio: AudioAac | null; voz?: string; narracao: string }> {
  const b = bytesDaTrilha(r);
  // com clipe de antecipacao, a trilha e a voz comecam depois dele e o desfecho ganha um trecho no fim
  const clipe = video?.intro || video?.outro ? { atraso: video.intro || 0, cauda: video.outro || 0 } : undefined;
  if (b) {
    const n = await trilhaNarrada(r, b, { executavel, marcas: video?.marcas, duracao: video?.duracao, clipe });
    if (n.audio) return { audio: n.audio, voz: n.voz, narracao: "ok" };
    if (n.motivo && !/desligada|sem chave/.test(n.motivo)) console.warn(`[reels] sem narração: ${n.motivo}`);
    if (clipe && video?.duracao) {
      const a = await trilhaComClipe(b, video.duracao, clipe, executavel);
      return { audio: a, narracao: n.motivo || "sem narração" };
    }
    return { audio: trilha(r), narracao: n.motivo || "sem narração" };
  }
  return { audio: null, narracao: "sem trilha" };
}

async function rodarMotor(dados: Record<string, unknown>, executavel?: string): Promise<Resultado> {
  const navegador = await chromium.launch({ executablePath: executavel || localizarNavegador(), headless: true });
  try {
    const pagina = await navegador.newPage();
    // WebCodecs so existe em contexto seguro: localhost servido aqui mesmo, sem rede
    // o clipe de antecipacao (quando vem) e servido aqui mesmo, sem rede: o motor le em http://localhost/clipe.mp4
    const clipe = dados.clipe as ClipeAntecipacao | undefined;
    await pagina.route("http://localhost/**", (r) =>
      clipe && r.request().url().endsWith("/clipe.mp4")
        ? r.fulfill({ contentType: "video/mp4", body: clipe.bytes })
        : r.fulfill({ contentType: "text/html", body: "<!doctype html><title>reel</title>" })
    );
    await pagina.goto("http://localhost/reel");
    await pagina.addScriptTag({ content: fs.readFileSync(arquivo("assets", "reel", "motor.js"), "utf8") });
    // selo da serie ("raio-x do preço #12"): o agendador define antes de gerar
    const comSelo = {
      ...dados,
      clipe: clipe ? { url: "http://localhost/clipe.mp4", inicio: clipe.inicio, corte: clipe.corte, intro: clipe.intro, outro: clipe.outro } : undefined,
      selo: serieDoReel()?.selo || "",
      buscaFinal: serieDoReel()?.rede === "tiktok" ? "doispila.me" : "",
    };
    return (await pagina.evaluate((d) => (window as unknown as { renderReel: (x: unknown) => Promise<unknown> }).renderReel(d), comSelo)) as Resultado;
  } finally {
    await navegador.close().catch(() => {});
  }
}

export interface VideoReel {
  mp4: Buffer;
  roteiro: RoteiroReel | RoteiroTop3 | RoteiroRaioX | RoteiroShowNota | RoteiroSetup | RoteiroNoticia;
  /** "aac" ou o motivo de ter saido sem som. */
  audio: string;
  /** Voz da narracao (celina, paulo, roberta); vazio = so trilha. */
  voz?: string;
  /** "ok" ou o motivo de ter saido sem narracao. */
  narracao?: string;
  critica?: CriticaMotor;
  quadrosTotal?: number;
  corteClipe?: number;
  corteAuto?: boolean;
}

export async function gerarReel(
  oferta: OfertaRoteiro & { imagem_url: string },
  semente: number,
  opcoes: { executavel?: string; fotoPronta?: Buffer; clipe?: ClipeAntecipacao } = {}
): Promise<VideoReel> {
  const roteiro = montarRoteiro(oferta, semente);
  const imagens = await imagensDoReel(roteiro, oferta.loja, oferta.imagem_url, opcoes.fotoPronta);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do Reels falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length, ...(r.corteClipe !== undefined ? { corteClipe: r.corteClipe, corteAuto: r.corteAuto } : {}) };
}

/** Quadros soltos em JPEG (conferencia visual, sem codificar video). */
export async function quadrosDoReel(
  oferta: OfertaRoteiro & { imagem_url: string },
  semente: number,
  quadros: number[],
  opcoes: { executavel?: string; fotoPronta?: Buffer; clipe?: ClipeAntecipacao } = {}
): Promise<Record<number, Buffer>> {
  const roteiro = montarRoteiro(oferta, semente);
  const imagens = await imagensDoReel(roteiro, oferta.loja, oferta.imagem_url, opcoes.fotoPronta);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), soQuadros: quadros, ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  return Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
}

async function imagensDoTop3(ofertas: Array<OfertaRoteiro & { imagem_url: string }>, fotosProntas?: Buffer[]): Promise<Record<string, string>> {
  const fotos = await Promise.all(ofertas.map((o, i) => fotoDoProduto(o.imagem_url, fotosProntas?.[i])));
  if (fotos.some((f) => !f)) throw new Error("Top 3 sem a foto de algum produto.");
  const logos = await Promise.all(ofertas.map((o) => (LOGOS[o.loja] ? pngDe(lerSeExiste(arquivo("public", "logos", LOGOS[o.loja])), 88) : Promise.resolve(""))));
  const imagens: Record<string, string> = { avatar: await pngDe(lerSeExiste(arquivo("public", "marca-dagua", "avatar.png"))) };
  fotos.forEach((f, i) => (imagens[`foto${i}`] = f));
  logos.forEach((l, i) => (imagens[`logo${i}`] = l));
  return imagens;
}

/** Reels "top 3 do dia": as ofertas vem do 1o ao 3o lugar. */
export async function gerarReelTop3(
  ofertas: Array<OfertaRoteiro & { imagem_url: string }>,
  opcoes: { executavel?: string; fotosProntas?: Buffer[]; soQuadros?: number[]; clipe?: ClipeAntecipacao } = {}
): Promise<VideoReel & { quadrosJpeg?: Record<number, Buffer> }> {
  const roteiro = montarRoteiroTop3(ofertas);
  const imagens = await imagensDoTop3(ofertas.slice(0, 3), opcoes.fotosProntas);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.soQuadros ? { soQuadros: opcoes.soQuadros } : {}), ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  if (opcoes.soQuadros) {
    const quadrosJpeg = Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
    return { mp4: Buffer.alloc(0), roteiro, audio: "", quadrosJpeg, corteClipe: r.corteClipe, corteAuto: r.corteAuto };
  }
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do Top 3 falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length, ...(r.corteClipe !== undefined ? { corteClipe: r.corteClipe, corteAuto: r.corteAuto } : {}) };
}

async function imagensDoRaioX(r: RoteiroRaioX, loja: string, fotoUrl: string, fotoPronta?: Buffer): Promise<Record<string, string>> {
  const marca = (pasta: string, nome: string, alt?: number) => pngDe(lerSeExiste(arquivo("public", "marca", pasta, `${nome}.png`)), alt);
  const logo = LOGOS[loja];
  const [foto, avatar, logoPng, ...resto] = await Promise.all([
    fotoDoProduto(fotoUrl, fotoPronta),
    pngDe(lerSeExiste(arquivo("public", "marca-dagua", "avatar.png"))),
    logo ? pngDe(lerSeExiste(arquivo("public", "logos", logo)), 88) : Promise.resolve(""),
    marca("pilinha", "pilinha-rosto-desconfiado", 500),
    marca("pilinha", "pilinha-lupa", 520),
    marca("pilinha", "pilinha-rosto-bravo", 500),
    marca("pilinha", "pilinha-rosto-chocado", 500),
    marca("pilinha", "pilinha-comemorando", 600),
    marca("pilinha", "pilinha-celular", 800),
    marca("carimbos", "carimbo-maquiado"),
    marca("carimbos", "carimbo-desconto-de-verdade"),
  ]);
  if (!foto) throw new Error("Raio-x sem a foto do produto.");
  const nomes = ["pl_desconfiado", "pl_lupa", "pl_bravo", "pl_chocado", "pl_comemorando", "pl_celular", "cb_maquiado", "cb_verdade"];
  const imagens: Record<string, string> = { foto, avatar, logo: logoPng };
  nomes.forEach((n, i) => (imagens[n] = resto[i]));
  void r;
  return imagens;
}

/** Reels "raio-x do preco": so chamar quando cabeRaioX() aprovou a prova. */
export async function gerarReelRaioX(
  oferta: OfertaRoteiro & { imagem_url: string },
  prova: ProvaRaioX,
  opcoes: { executavel?: string; fotoPronta?: Buffer; soQuadros?: number[]; variante?: "caroubarato"; clipe?: ClipeAntecipacao } = {}
): Promise<VideoReel & { quadrosJpeg?: Record<number, Buffer> }> {
  const roteiro = montarRoteiroRaioX(oferta, prova, opcoes.variante);
  const imagens = await imagensDoRaioX(roteiro, oferta.loja, oferta.imagem_url, opcoes.fotoPronta);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.soQuadros ? { soQuadros: opcoes.soQuadros } : {}), ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  if (opcoes.soQuadros) {
    const quadrosJpeg = Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
    return { mp4: Buffer.alloc(0), roteiro, audio: "", quadrosJpeg, corteClipe: r.corteClipe, corteAuto: r.corteAuto };
  }
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do raio-x falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length, ...(r.corteClipe !== undefined ? { corteClipe: r.corteClipe, corteAuto: r.corteAuto } : {}) };
}

type OfertaShowNota = OfertaRoteiro & { imagem_url: string; nota: number; partes?: Array<{ nome: string; pontos: number; max: number }> };

/** Reels "show da nota": 3 ofertas do dia, reveladas da menor para a maior nota. */
export async function gerarReelShowNota(
  ofertas: OfertaShowNota[],
  opcoes: { executavel?: string; fotosProntas?: Buffer[]; soQuadros?: number[]; clipe?: ClipeAntecipacao } = {}
): Promise<VideoReel & { quadrosJpeg?: Record<number, Buffer> }> {
  const ordenadas = [...ofertas.slice(0, 3)].sort((a, b) => b.nota - a.nota);
  const fotosProntas = opcoes.fotosProntas ? ordenadas.map((o) => opcoes.fotosProntas![ofertas.indexOf(o)]) : undefined;
  const roteiro = montarRoteiroShowNota(ordenadas);
  const marca = (pasta: string, nome: string, alt?: number) => pngDe(lerSeExiste(arquivo("public", "marca", pasta, `${nome}.png`)), alt);
  const imagens = await imagensDoTop3(ordenadas, fotosProntas);
  const extras: Array<[string, string, string, number]> = [
    ["pl_apontando", "pilinha", "pilinha-apontando", 600],
    ["pl_joinha", "pilinha", "pilinha-joinha", 500],
    ["pl_entediado", "pilinha", "pilinha-entediado", 500],
    ["pl_surpreso", "pilinha", "pilinha-surpreso", 500],
    ["pl_comemorando", "pilinha", "pilinha-comemorando", 600],
    ["pl_celular", "pilinha", "pilinha-celular", 800],
    ["medalha_ouro", "objetos", "podio-medalha-ouro", 400],
  ];
  const pngs = await Promise.all(extras.map(([, pasta, nome, alt]) => marca(pasta, nome, alt)));
  extras.forEach(([k], i) => (imagens[k] = pngs[i]));
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.soQuadros ? { soQuadros: opcoes.soQuadros } : {}), ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  if (opcoes.soQuadros) {
    const quadrosJpeg = Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
    return { mp4: Buffer.alloc(0), roteiro, audio: "", quadrosJpeg, corteClipe: r.corteClipe, corteAuto: r.corteAuto };
  }
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do show da nota falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length, ...(r.corteClipe !== undefined ? { corteClipe: r.corteClipe, corteAuto: r.corteAuto } : {}) };
}

/** Reels "setup com ofertas de hoje": 3 pecas de grupos diferentes e o total no fim (batida do top 3). */
export async function gerarReelSetup(
  ofertas: Array<OfertaRoteiro & { imagem_url: string; papel: string }>,
  opcoes: { executavel?: string; fotosProntas?: Buffer[]; soQuadros?: number[]; clipe?: ClipeAntecipacao } = {}
): Promise<VideoReel & { quadrosJpeg?: Record<number, Buffer> }> {
  const roteiro = montarRoteiroSetup(ofertas);
  const imagens = await imagensDoTop3(ofertas.slice(0, 3), opcoes.fotosProntas);
  const marca = (pasta: string, nome: string, alt?: number) => pngDe(lerSeExiste(arquivo("public", "marca", pasta, `${nome}.png`)), alt);
  imagens.pl_comemorando = await marca("pilinha", "pilinha-comemorando", 600);
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.soQuadros ? { soQuadros: opcoes.soQuadros } : {}), ...(opcoes.clipe ? { clipe: opcoes.clipe } : {}) }, opcoes.executavel);
  if (opcoes.soQuadros) {
    const quadrosJpeg = Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
    return { mp4: Buffer.alloc(0), roteiro, audio: "", quadrosJpeg, corteClipe: r.corteClipe, corteAuto: r.corteAuto };
  }
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo do setup falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length, ...(r.corteClipe !== undefined ? { corteClipe: r.corteClipe, corteAuto: r.corteAuto } : {}) };
}

/** Reels "noticia": noticia de consumo conferida (manchete, numero, ranking, curiosidade, chamada). */
export async function gerarReelNoticia(
  noticia: NoticiaEntrada,
  opcoes: { executavel?: string; fotoPronta?: Buffer; soQuadros?: number[] } = {}
): Promise<VideoReel & { quadrosJpeg?: Record<number, Buffer> }> {
  const roteiro = montarRoteiroNoticia(noticia);
  const marca = (pasta: string, nome: string, alt?: number) => pngDe(lerSeExiste(arquivo("public", "marca", pasta, `${nome}.png`)), alt);
  const [foto, avatar, ...resto] = await Promise.all([
    fotoDoProduto(noticia.foto_url, opcoes.fotoPronta),
    pngDe(lerSeExiste(arquivo("public", "marca-dagua", "avatar.png"))),
    marca("pilinha", "pilinha-rosto-chocado", 500),
    marca("pilinha", "pilinha-surpreso", 500),
    marca("pilinha", "pilinha-comemorando", 600),
    marca("pilinha", "pilinha-lupa", 520),
    marca("pilinha", "pilinha-celular", 800),
  ]);
  if (!foto) throw new Error("Notícia sem a foto do produto.");
  const imagens: Record<string, string> = { foto, avatar };
  ["pl_chocado", "pl_surpreso", "pl_comemorando", "pl_lupa", "pl_celular"].forEach((n, i) => (imagens[n] = resto[i]));
  const r = await rodarMotor({ roteiro, imagens, fontes: fontes(), ...(opcoes.soQuadros ? { soQuadros: opcoes.soQuadros } : {}) }, opcoes.executavel);
  if (opcoes.soQuadros) {
    const quadrosJpeg = Object.fromEntries(Object.entries(r.quadrosJpeg || {}).map(([k, v]) => [Number(k), Buffer.from(v, "base64")]));
    return { mp4: Buffer.alloc(0), roteiro, audio: "", quadrosJpeg };
  }
  if (r.erro || !r.avcC || !r.quadros?.length) throw new Error(`Vídeo da notícia falhou: ${r.erro || "sem quadros"}`);
  const quadros: QuadroH264[] = r.quadros.map((q) => ({ dados: Buffer.from(q.b64, "base64"), chave: q.chave }));
  const { audio, voz, narracao } = await audioDoReel(roteiro, opcoes.executavel, r);
  const mp4 = montarMp4({ avcC: Buffer.from(r.avcC, "base64"), quadros, largura: LARGURA_REEL, altura: ALTURA_REEL, fps: FPS_REEL, audio });
  return { mp4, roteiro, audio: audio ? "aac" : "sem trilha", voz, narracao, critica: r.critica, quadrosTotal: quadros.length };
}
