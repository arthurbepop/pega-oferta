/**
 * Narracao dos Reels com voz da ElevenLabs (Celina, Paulo e Roberta).
 *
 * Fluxo: uma fala por cena (o motor do video informa quando cada cena comeca) -> TTS (cache em dados/cache-voz, para o mesmo Reels
 * no Instagram e no TikTok gastar credito uma vez so) -> mixagem com a trilha original no
 * Chrome/Edge do PC (decodeAudioData + OfflineAudioContext + AudioEncoder AAC), cada fala no
 * inicio da sua cena e nunca passando para a seguinte, com a trilha
 * abaixando enquanto a voz fala. Sem ffmpeg.
 *
 * Qualquer falha (sem chave, sem credito, narracao longa demais, navegador sem AAC) devolve
 * null e o Reels sai so com a trilha, como antes.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "playwright-core";
import { localizarNavegador } from "./navegador-local";
import type { AudioAac } from "./mp4-simples";
import { serieDoReel } from "./reel-serie";
import type { Abertura, RoteiroRaioX, RoteiroReel, RoteiroSetup, RoteiroShowNota, RoteiroTop3 } from "./reel-roteiro";
import { PAUSAS_ACHADO, PAUSAS_TOP3, segundosAte } from "./reel-roteiro";
import { marcasNoticia, type RoteiroNoticia } from "./reel-noticia";

type Roteiro = RoteiroReel | RoteiroTop3 | RoteiroRaioX | RoteiroShowNota | RoteiroSetup | RoteiroNoticia;

export type NomeVoz = "celina" | "roberta" | "paulo";

const VOZES_PADRAO: Record<NomeVoz, string> = {
  celina: "oOGHmureaquK8vYEBdgu",
  roberta: "RGymW84CSmfVugnA5tvA",
  paulo: "o1OFbwdvCgUIEgO4HfqF",
};

function idDaVoz(nome: NomeVoz): string {
  return (process.env[`ELEVENLABS_VOICE_${nome.toUpperCase()}`] || VOZES_PADRAO[nome]).trim();
}

/**
 * Teste A/B: alterna as vozes por dia (o mesmo dia usa a mesma voz em todos os Reels,
 * assim a comparacao no TikTok fica por dia). ELEVENLABS_VOZES_AB="celina,paulo" por padrao.
 */
export function vozDoDia(data = new Date()): NomeVoz {
  const lista = (process.env.ELEVENLABS_VOZES_AB || "celina,paulo")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter((v): v is NomeVoz => v in VOZES_PADRAO);
  const vozes: NomeVoz[] = lista.length ? lista : ["celina"];
  const diaSp = Math.floor((data.getTime() - 3 * 3600_000) / 86400_000);
  return vozes[diaSp % vozes.length];
}

// ---------- numeros falados ----------

const UNID = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DEZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CEM = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function ate999(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cem";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CEM[c]);
  if (r) partes.push(r < 20 ? UNID[r] : DEZ[Math.floor(r / 10)] + (r % 10 ? ` e ${UNID[r % 10]}` : ""));
  return partes.join(" e ");
}

/** 1 a 999.999 por extenso ("mil e duzentos", "dois mil quatrocentos e noventa e nove"). */
export function porExtenso(n: number): string {
  n = Math.round(Math.abs(n));
  if (n === 0) return "zero";
  const mil = Math.floor(n / 1000);
  const resto = n % 1000;
  const m = mil ? (mil === 1 ? "mil" : `${ate999(mil)} mil`) : "";
  if (!resto) return m;
  const r = ate999(resto);
  if (!m) return r;
  return resto < 100 || resto % 100 === 0 ? `${m} e ${r}` : `${m} ${r}`;
}

/** R$ 799,90 -> "setecentos e noventa e nove e noventa"; R$ 800 -> "oitocentos reais". */
export function valorFalado(v: number): string {
  const reais = Math.floor(v + 1e-6);
  const cent = Math.round((v - reais) * 100);
  if (!cent) return `${porExtenso(reais)} ${reais === 1 ? "real" : "reais"}`;
  return `${porExtenso(reais)} e ${porExtenso(cent)}`;
}

/**
 * Nome bom de ouvir: sem codigo de modelo ("27gs60f") nem o numero solto que vem logo depois
 * dele, e com no maximo 5 palavras. "rtx 4060" fica (numero que nao segue um codigo).
 */
export function nomeFalado(t: string): string {
  const palavras = t.replace(/\s*[-|/,]\s*/g, " ").replace(/\s+/g, " ").trim().split(" ");
  const saida: string[] = [];
  let anteriorCortado = false;
  for (const p of palavras) {
    const codigo = /\d/.test(p) && /[a-z]/i.test(p) && p.length > 4;
    const numeroDepoisDeCodigo = /^\d+$/.test(p) && anteriorCortado;
    if (codigo || numeroDepoisDeCodigo) {
      anteriorCortado = true;
      continue;
    }
    anteriorCortado = false;
    saida.push(p);
  }
  return saida.slice(0, 5).join(" ");
}

// ---------- texto da narracao (tom da enjoei: minusculas, direto, com humor) ----------

/** ~14 caracteres falados por segundo na velocidade 1.0 (sem contar as tags). */
export function segundosEstimados(texto: string, velocidade = 1): number {
  const falado = texto.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  return falado.length / 14 / velocidade;
}

/**
 * Uma fala por cena: `marca` e o nome da cena no motor do video (assets/reel/motor.js devolve
 * o inicio de cada uma em segundos). `opcoes` vai da mais completa para a mais curta.
 * Cada fala so comenta o que a sua cena mostra, por isso voz e imagem andam juntas.
 */
export interface Fala {
  marca: string;
  opcoes: string[];
}

/** Preco falado sem "reais" e nome com ate 3 palavras: para as cenas curtas (2 a 3 segundos). */
function valorCurto(v: number): string {
  return valorFalado(v).replace(/ reais$| real$/, "");
}
function nomeCurto(t: string): string {
  return nomeFalado(t).split(" ").slice(0, 3).join(" ");
}

/** Numero da abertura falado: "quarenta e três por cento", "cento e noventa e nove reais", "noventa e sete". */
function numeroDaAbertura(v: Abertura["valor"]): string {
  if (v.tipo === "pct") return `${porExtenso(v.n)} por cento`;
  if (v.tipo === "reais") return valorFalado(v.n);
  if (v.tipo === "nota") return porExtenso(v.n);
  return "";
}

/** A fala da abertura de impacto: a mesma pergunta/numero que esta na tela no quadro 0. */
export function falaDaAbertura(a: Abertura): Fala {
  const n = numeroDaAbertura(a.valor);
  return { marca: "gancho", opcoes: a.fala.map((t) => t.replace(/\{n\}/g, n).replace(/\s+/g, " ").trim()) };
}

export function falasDoRoteiro(r: Roteiro): Fala[] {
  const falas = falasBase(r);
  const a = (r as { abertura?: Abertura }).abertura;
  return a ? falas.map((f) => (f.marca === "gancho" ? falaDaAbertura(a) : f)) : falas;
}

function falasBase(r: Roteiro): Fala[] {
  const modelo = "modelo" in r ? r.modelo : "adivinha";
  if (modelo === "noticia") {
    const n = r as RoteiroNoticia;
    return (["gancho", "numero", "ranking", "curiosidade", "chamada"] as const).map((marca) => ({ marca, opcoes: n.falas[marca] }));
  }
  if (modelo === "top3") {
    const t = r as RoteiroTop3;
    const item = (i: number, lugar: string): Fala => ({
      marca: ["primeiro", "segundo", "terceiro"][i],
      opcoes: [
        `[playful] em ${lugar}, ${nomeCurto(t.itens[i].titulo)}, por ${valorFalado(t.itens[i].preco)}.`,
        `[playful] ${lugar}, ${nomeCurto(t.itens[i].titulo)}.`,
        `${lugar}, ${valorCurto(t.itens[i].preco)}.`,
      ],
    });
    return [
      { marca: "gancho", opcoes: ["[excited] os três achados mais fortes de hoje, todos conferidos.", "[excited] os três achados de hoje."] },
      item(2, "terceiro"),
      item(1, "segundo"),
      {
        marca: "primeiro",
        opcoes: [
          `[excited] e o primeiro: ${nomeFalado(t.itens[0].titulo)}, por ${valorFalado(t.itens[0].preco)}!`,
          `[excited] e o primeiro: ${nomeCurto(t.itens[0].titulo)}, por ${valorCurto(t.itens[0].preco)}!`,
          `[excited] primeiro: ${valorFalado(t.itens[0].preco)}!`,
        ],
      },
      { marca: "resumo", opcoes: ["[playful] salva esse vídeo pra não perder, [friendly] e o link de todos tá no grupo do whats.", "[friendly] o link de todos tá no grupo do whats."] },
    ];
  }
  if (modelo === "shownota") {
    const s = r as RoteiroShowNota;
    const nota = (i: number, lugar: string): Fala => ({
      marca: i === 2 ? "terceiro" : "segundo",
      opcoes: [
        `[playful] em ${lugar}, nota ${porExtenso(s.itens[i].nota)}: ${nomeFalado(s.itens[i].titulo)}.`,
        `[playful] em ${lugar}, nota ${porExtenso(s.itens[i].nota)}: ${nomeCurto(s.itens[i].titulo)}.`,
        `${lugar}: nota ${porExtenso(s.itens[i].nota)}.`,
      ],
    });
    return [
      { marca: "gancho", opcoes: ["[curious] qual oferta leva a maior nota hoje?"] },
      nota(2, "terceiro"),
      nota(1, "segundo"),
      { marca: "suspense", opcoes: ["[whispers] e a campeã..."] },
      {
        marca: "vencedor",
        opcoes: [
          `[excited] tirou ${porExtenso(s.itens[0].nota)}: ${nomeFalado(s.itens[0].titulo)}, por ${valorFalado(s.itens[0].preco)}!`,
          `[excited] tirou ${porExtenso(s.itens[0].nota)}: ${nomeCurto(s.itens[0].titulo)}!`,
          `[excited] nota ${porExtenso(s.itens[0].nota)}!`,
        ],
      },
      { marca: "chamada", opcoes: ["[friendly] o link tá no grupo do whats.", "[friendly] link no grupo do whats."] },
    ];
  }
  if (modelo === "setup") {
    const s = r as RoteiroSetup;
    const peca = (i: number): Fala => ({
      marca: `peca${i + 1}`,
      opcoes: [
        `[playful] ${s.itens[i].papel}: ${nomeCurto(s.itens[i].titulo)}, ${valorFalado(s.itens[i].preco)}.`,
        `[playful] ${s.itens[i].papel}: ${nomeCurto(s.itens[i].titulo)}.`,
        `${s.itens[i].papel}, ${valorCurto(s.itens[i].preco)}.`,
      ],
    });
    return [
      { marca: "gancho", opcoes: ["[curious] dá pra montar um setup só com ofertas de hoje?", "[curious] setup só com ofertas de hoje?"] },
      peca(0),
      peca(1),
      peca(2),
      { marca: "resumo", opcoes: [`[excited] tudo por ${valorFalado(s.total)}. [friendly] o link de todos tá no grupo do whats.`, `[excited] tudo por ${valorFalado(s.total)}.`] },
    ];
  }
  if (modelo === "raiox") {
    const x = r as RoteiroRaioX;
    const nome = nomeFalado(x.titulo);
    const dias = `${porExtenso(x.dias)} dias`;
    const real = `${porExtenso(x.pctReal)} por cento`;
    const gancho =
      x.variante === "caroubarato"
        ? [`[curious] caro ou barato? ${nome}, por ${valorFalado(x.preco)}.`, "[curious] caro ou barato?"]
        : x.inflado
          ? [`[curious] esse desconto é de verdade? ${nome}, na ${x.loja}.`, "[curious] esse desconto é de verdade?"]
          : [`[curious] bom demais pra ser verdade? ${nome}, por ${valorFalado(x.preco)}.`, "[curious] bom demais pra ser verdade?"];
    const scan =
      x.variante === "caroubarato"
        ? ["[playful] chuta aí antes de ver."]
        : x.inflado
          ? x.abertura
            ? ["[playful] bora passar no raio-x."]
            : [`a loja diz ${porExtenso(x.pctLoja)} por cento off.`, "olha o que a loja diz."]
          : ["[playful] bora conferir."];
    return [
      { marca: "gancho", opcoes: gancho },
      { marca: "scan", opcoes: scan },
      { marca: "prova", opcoes: [`${x.inflado ? "[skeptical] mas " : "[confident] "}a gente olhou ${dias} de preço, e o normal dele é ${valorFalado(x.referencia)}.`, `[confident] a gente olhou ${dias} de preço.`] },
      { marca: "veredito", opcoes: [`[confident] hoje tá ${real} abaixo, o menor preço do mês.`, `[confident] ${real} abaixo do normal.`] },
      { marca: "chamada", opcoes: [`[friendly] o link tá no grupo do whats, e amanhã tem outro ${x.variante === "caroubarato" ? "chute" : "raio-x"}.`, "[friendly] link no grupo do whats."] },
    ];
  }
  const a = r as RoteiroReel;
  const nome = nomeFalado(a.titulo);
  const abre = a.prova.tipo === "cupom" ? "[curious] adivinha o que tem cupom hoje?" : a.pct > 0 ? `[curious] adivinha o que caiu ${porExtenso(a.pct)} por cento hoje?` : "[curious] adivinha o achado de hoje?";
  const preco = a.precoAntigo
    ? [`[excited] ${nome}! de ${valorFalado(a.precoAntigo)}, por ${valorFalado(a.preco)}.`, `[excited] ${nome}, por ${valorFalado(a.preco)}!`, `[excited] por ${valorFalado(a.preco)}!`]
    : [`[excited] ${nome}, por ${valorFalado(a.preco)}!`, `[excited] por ${valorFalado(a.preco)}!`];
  const fim = a.prova.tipo === "cupom" ? "[excited] usa o cupom da tela!" : "[excited] corre, que não dura!";
  return [
    { marca: "gancho", opcoes: [abre, "[curious] adivinha o achado de hoje?"] },
    { marca: "preco", opcoes: preco },
    { marca: "chamada", opcoes: [`${fim} [friendly] o link tá no grupo do whats.`, "[friendly] link no grupo do whats."] },
  ];
}

/** No TikTok o video termina com "doispila.me" sendo digitado: a voz chama para o site, nao para o whats. */
export function paraRede(texto: string, rede?: string): string {
  if (rede !== "tiktok") return texto;
  return texto
    .replace(/(o )?link de todos tá no grupo do whats/g, "os links tão no doispila.me")
    .replace(/a resposta e o link tão no grupo do whats/g, "a resposta tá no doispila.me")
    .replace(/(o )?link tá no grupo do whats/g, "digita aí doispila.me")
    .replace(/link no grupo do whats/g, "digita aí doispila.me");
}

/** Respiro antes de cada fala comecar e antes da proxima cena. */
const ATRASO_FALA = 0.15;
const FOLGA_FIM = 0.2;
/** A voz nunca e acelerada para caber: o video tem tempo para ela; se nao couber, vai a frase mais curta. */
const ACELERA_MAX = 1;
/** Velocidade natural da voz na ElevenLabs. */
const VELOCIDADE_VOZ = 1;

export interface FalaPosicionada {
  marca: string;
  texto: string;
  /** Nao pode comecar antes disto (o inicio da sua cena + respiro). */
  inicio: number;
  /** Tem que terminar antes disto (o fim da sua cena; o gancho pode ir ate o fim da cena seguinte). */
  fim: number;
  /** Indice da opcao escolhida em `opcoes`. */
  opcao: number;
}

/**
 * Agenda as falas em sequencia, com a mesma regra que a mixagem aplica com a duracao real da voz:
 * cada fala comeca no inicio da sua cena (ou logo depois da fala anterior, se ela ainda estiver no ar)
 * e termina antes do fim da sua cena. Assim a voz nunca fala de algo antes de aparecer na tela
 * nem continua falando de uma cena que ja passou. A unica excecao e o gancho (a pergunta de
 * abertura, que nao revela nada): ele pode atravessar a cena seguinte, que entao espera ele acabar.
 */
export function agendar(falas: Array<{ inicio: number; fim: number; dur: number }>, acelera = 1): Array<{ comeca: number; termina: number; taxa: number } | null> {
  let livre = 0;
  return falas.map((f) => {
    const comeca = Math.max(f.inicio, livre + 0.08);
    const janela = f.fim - comeca;
    if (janela <= 0.3) return null;
    const taxa = Math.max(1, f.dur / janela);
    if (taxa > acelera) return null;
    const termina = comeca + f.dur / taxa;
    livre = termina;
    return { comeca, termina, taxa };
  });
}

export function planejarFalas(r: Roteiro, marcas: Record<string, number>, duracao: number, rede = serieDoReel()?.rede): FalaPosicionada[] {
  const tempos = Object.values(marcas)
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  const fimDaCena = (inicio: number) => Math.min(tempos.find((t) => t > inicio + 1e-6) ?? duracao, duracao);
  const saida: FalaPosicionada[] = [];
  let livre = 0;
  for (const f of falasDoRoteiro(r)) {
    const inicioCena = marcas[f.marca];
    if (!Number.isFinite(inicioCena)) continue;
    const gancho = f.marca === "gancho";
    // a abertura fala ja no comeco (o gancho falado e visual chegam juntos no 1o segundo)
    const inicio = inicioCena + (inicioCena === 0 ? 0.08 : ATRASO_FALA);
    const fim = (gancho ? fimDaCena(fimDaCena(inicioCena)) : fimDaCena(inicioCena)) - FOLGA_FIM;
    const comeca = Math.max(inicio, livre + 0.08);
    const textos = f.opcoes.map((t) => paraRede(t, rede));
    // o gancho deixa pelo menos 60% da cena seguinte livre para a fala dela
    const limite = gancho ? fimDaCena(inicioCena) + (fim - fimDaCena(inicioCena)) * 0.4 : fim;
    const i = textos.findIndex((t) => comeca + segundosEstimados(t, VELOCIDADE_VOZ) / 0.95 <= limite);
    if (i < 0) continue;
    livre = comeca + segundosEstimados(textos[i], VELOCIDADE_VOZ);
    saida.push({ marca: f.marca, texto: textos[i], inicio, fim, opcao: i });
  }
  return saida;
}

/** Compatibilidade: o texto inteiro que sera falado (para registro e testes). */
export function escolherTexto(r: Roteiro, marcas?: Record<string, number>, duracao?: number): { texto: string; velocidade: number } | null {
  const plano = planejarFalas(r, marcas || marcasPadrao(r), duracao ?? r.segundos);
  return plano.length ? { texto: plano.map((p) => p.texto).join(" "), velocidade: VELOCIDADE_VOZ } : null;
}

/** Marcas iguais as do motor, so para testes e para quando o video nao informar (nao deve acontecer). */
export function marcasPadrao(r: Roteiro): Record<string, number> {
  const modelo = "modelo" in r ? r.modelo : "adivinha";
  const t = (u: number, p: Array<[number, number]>) => Number(segundosAte(u, p).toFixed(3));
  if (modelo === "top3") return { gancho: 0, terceiro: t(4, PAUSAS_TOP3), segundo: t(10, PAUSAS_TOP3), primeiro: t(16, PAUSAS_TOP3), resumo: t(24, PAUSAS_TOP3) };
  if (modelo === "setup") return { gancho: 0, peca1: t(4, PAUSAS_TOP3), peca2: t(10, PAUSAS_TOP3), peca3: t(16, PAUSAS_TOP3), resumo: t(24, PAUSAS_TOP3) };
  if (modelo === "adivinha") return { gancho: 0, preco: t(3.44, PAUSAS_ACHADO), chamada: t(18.45, PAUSAS_ACHADO) };
  if (modelo === "noticia") return marcasNoticia();
  return {}; // raio-x e show da nota tem tempo variavel: so o motor sabe as marcas

}

// ---------- ElevenLabs ----------

function pastaCache(): string {
  const dir = path.join(process.env.PEGA_DADOS_DIR || path.join(process.cwd(), "dados"), "cache-voz");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Mais animada: estabilidade baixa e estilo alto (a 0.4/0.25 a entonacao ficou contida). */
const AJUSTES_VOZ = { stability: 0.3, similarity_boost: 0.75, style: 0.45, use_speaker_boost: true };

async function falar(texto: string, voz: NomeVoz, velocidade: number): Promise<Buffer> {
  const chave = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!chave) throw new Error("sem ELEVENLABS_API_KEY");
  const modelo = (process.env.ELEVENLABS_MODEL_ID || "eleven_v4").trim();
  const id = idDaVoz(voz);
  const hash = crypto.createHash("sha1").update([modelo, id, velocidade, JSON.stringify(AJUSTES_VOZ), texto].join("|")).digest("hex").slice(0, 16);
  const cache = path.join(pastaCache(), `${voz}-${hash}.mp3`);
  if (fs.existsSync(cache)) return fs.readFileSync(cache);
  const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": chave, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({
      text: texto,
      model_id: modelo,
      language_code: "pt",
      voice_settings: { ...AJUSTES_VOZ, speed: velocidade },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!resp.ok) throw new Error(`ElevenLabs ${resp.status}: ${(await resp.text()).slice(0, 160)}`);
  const mp3 = Buffer.from(await resp.arrayBuffer());
  if (mp3.length < 1000) throw new Error("ElevenLabs devolveu audio vazio");
  fs.writeFileSync(cache, mp3);
  // cache nao cresce para sempre: fica com os 200 mais recentes
  const arquivos = fs.readdirSync(pastaCache()).map((f) => ({ f, t: fs.statSync(path.join(pastaCache(), f)).mtimeMs })).sort((x, y) => y.t - x.t);
  for (const { f } of arquivos.slice(200)) fs.rmSync(path.join(pastaCache(), f), { force: true });
  return mp3;
}

// ---------- mixagem no navegador ----------

type SaidaMix = {
  erro?: string;
  /** Falas que nao couberam na janela nem acelerando ate ACELERA_MAX (indices). */
  longas?: number[];
  duracoes?: number[];
  asc?: string;
  quadros?: string[];
  taxa?: number;
  canais?: number;
};

/**
 * Mistura a trilha com as falas, cada uma no inicio da sua cena. Se uma fala passar da janela,
 * acelera ate ACELERA_MAX; se nem assim couber, devolve o indice em `longas` e nao gera audio.
 * O audio final tem exatamente a duracao do video.
 */
async function mixar(
  trilhaAdts: Buffer,
  falas: Array<{ mp3: Buffer; inicio: number; fim: number }>,
  duracao: number,
  executavel?: string,
  /** Clipe real de antecipacao antes do video (atraso) e o desfecho dele no fim (cauda), em segundos. */
  clipe: { atraso: number; cauda: number } = { atraso: 0, cauda: 0 }
): Promise<SaidaMix> {
  const navegador = await chromium.launch({ executablePath: executavel || localizarNavegador(), headless: true });
  try {
    const pagina = await navegador.newPage();
    await pagina.route("http://localhost/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>mix</title>" }));
    await pagina.goto("http://localhost/mix");
    return (await pagina.evaluate(
      async (d) => {
        const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
        const TAXA = 48000;
        const ctxDecod = new OfflineAudioContext(2, TAXA, TAXA);
        const musica = await ctxDecod.decodeAudioData(bytes(d.trilha));
        const vozes = await Promise.all(d.falas.map((f) => ctxDecod.decodeAudioData(bytes(f.mp3))));
        // corta o silencio do comeco e do fim de cada fala (a ElevenLabs deixa um pouco)
        const aparar = (b: AudioBuffer) => {
          const c0 = b.getChannelData(0);
          let ini = 0;
          let fim = c0.length - 1;
          while (ini < c0.length && Math.abs(c0[ini]) < 0.01) ini++;
          while (fim > ini && Math.abs(c0[fim]) < 0.01) fim--;
          ini = Math.max(0, ini - Math.round(0.02 * b.sampleRate));
          fim = Math.min(c0.length - 1, fim + Math.round(0.08 * b.sampleRate));
          return { ini: ini / b.sampleRate, dur: (fim - ini) / b.sampleRate };
        };
        const cortes = vozes.map(aparar);
        // mesma regra de agendar() (reel-narracao.ts): comeca na sua cena ou depois da anterior, termina antes do fim
        let livre = 0;
        const agenda = d.falas.map((f, i) => {
          const comeca = Math.max(f.inicio, livre + 0.08);
          const janela = f.fim - comeca;
          const taxa = janela > 0.3 ? Math.max(1, cortes[i].dur / janela) : Infinity;
          if (taxa > d.aceleraMax) return null;
          livre = comeca + cortes[i].dur / taxa;
          return { comeca, termina: livre, taxa };
        });
        const longas = agenda.flatMap((a, i) => (a ? [] : [i]));
        if (longas.length) return { longas, duracoes: cortes.map((c) => c.dur) };
        const taxas = agenda.map((a) => a!.taxa);

        // com clipe: a trilha e as falas andam d.atraso pra frente; o desfecho do clipe ganha d.cauda no fim
        const A = d.atraso;
        const ctx = new OfflineAudioContext(2, Math.round((A + d.duracao + d.cauda) * TAXA), TAXA);
        const gM = ctx.createGain();
        gM.gain.setValueAtTime(1, 0);
        // trilha abaixa enquanto cada fala toca e volta entre elas
        d.falas.forEach((f, i) => {
          const ini = agenda[i]!.comeca + A;
          const fimReal = agenda[i]!.termina + A;
          gM.gain.setValueAtTime(1, Math.max(0, ini - 0.2));
          gM.gain.linearRampToValueAtTime(0.28, ini + 0.05);
          gM.gain.setValueAtTime(0.28, fimReal);
          gM.gain.linearRampToValueAtTime(1, Math.min(A + d.duracao, fimReal + 0.35));
        });
        // fecha a trilha suave no fim do video
        gM.gain.setValueAtTime(gM.gain.value, Math.max(0, A + d.duracao - 0.4));
        gM.gain.linearRampToValueAtTime(0, A + d.duracao);
        const sM = ctx.createBufferSource();
        sM.buffer = musica;
        sM.connect(gM);

        // volume da voz: RMS das partes faladas em -16 dBFS (mesma regra de antes, sobre todas as falas)
        let soma = 0;
        let n = 0;
        for (const v of vozes)
          for (let c = 0; c < v.numberOfChannels; c++) {
            const dados = v.getChannelData(c);
            for (let i = 0; i < dados.length; i++) {
              const x = dados[i];
              if (Math.abs(x) > 0.02) {
                soma += x * x;
                n++;
              }
            }
          }
        const rmsDb = n ? 10 * Math.log10(soma / n) : -20;
        const gV = ctx.createGain();
        gV.gain.value = Math.min(8, Math.max(0.5, Math.pow(10, (-16 - rmsDb) / 20)));
        const limitador = ctx.createDynamicsCompressor();
        limitador.threshold.value = -3;
        limitador.knee.value = 0;
        limitador.ratio.value = 20;
        limitador.attack.value = 0.002;
        limitador.release.value = 0.1;
        gM.connect(limitador);
        gV.connect(limitador);
        limitador.connect(ctx.destination);
        sM.start(A);
        if (A > 0) {
          // tensao no clipe (ruido subindo) e um impacto grave no corte pro video
          const ruido = ctx.createBuffer(1, Math.round(A * TAXA), TAXA);
          const r = ruido.getChannelData(0);
          let lp = 0;
          for (let i = 0; i < r.length; i++) {
            const k = i / r.length;
            lp = 0.85 * lp + 0.15 * (Math.random() * 2 - 1);
            r[i] = lp * k * k * 0.5;
          }
          const sR = ctx.createBufferSource();
          sR.buffer = ruido;
          sR.connect(limitador);
          sR.start(0);
          const osc = ctx.createOscillator();
          const gO = ctx.createGain();
          osc.frequency.setValueAtTime(140, A);
          osc.frequency.exponentialRampToValueAtTime(40, A + 0.35);
          gO.gain.setValueAtTime(0.0001, A - 0.005);
          gO.gain.exponentialRampToValueAtTime(0.9, A + 0.01);
          gO.gain.exponentialRampToValueAtTime(0.0001, A + 0.5);
          osc.connect(gO);
          gO.connect(limitador);
          osc.start(A - 0.01);
          osc.stop(A + 0.55);
        }
        if (d.cauda > 0) {
          // o desfecho entra com um estalo curto
          const n = Math.round(0.25 * TAXA);
          const b = ctx.createBuffer(1, n, TAXA);
          const x = b.getChannelData(0);
          for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.exp(-i / (0.04 * TAXA)) * 0.6;
          const sB = ctx.createBufferSource();
          sB.buffer = b;
          sB.connect(limitador);
          sB.start(A + d.duracao);
        }
        d.falas.forEach((f, i) => {
          const s = ctx.createBufferSource();
          s.buffer = vozes[i];
          s.playbackRate.value = taxas[i];
          s.connect(gV);
          // toca so o trecho falado, comecando no inicio da janela da cena e parando antes do fim dela
          s.start(agenda[i]!.comeca + A, cortes[i].ini, cortes[i].dur);
        });
        const mix = await ctx.startRendering();

        const AE = (window as unknown as { AudioEncoder?: typeof AudioEncoder }).AudioEncoder;
        if (!AE) return { erro: "navegador sem AudioEncoder" };
        const cfg = { codec: "mp4a.40.2", sampleRate: TAXA, numberOfChannels: 2, bitrate: 192_000 };
        const suporte = await AE.isConfigSupported(cfg);
        if (!suporte.supported) return { erro: "navegador sem AAC" };
        const quadros: string[] = [];
        let asc = "";
        const b64 = (u: Uint8Array) => {
          let s = "";
          for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
          return btoa(s);
        };
        let falha = "";
        const enc = new AE({
          output: (chunk, meta) => {
            const u = new Uint8Array(chunk.byteLength);
            chunk.copyTo(u);
            quadros.push(b64(u));
            const desc = meta?.decoderConfig?.description;
            if (desc && !asc) asc = b64(new Uint8Array(desc instanceof ArrayBuffer ? desc : (desc as ArrayBufferView).buffer));
          },
          error: (e) => (falha = String(e)),
        });
        enc.configure(cfg);
        const L = mix.getChannelData(0);
        const R = mix.getChannelData(1);
        const BLOCO = 1024;
        for (let i = 0; i < mix.length; i += BLOCO) {
          const k = Math.min(BLOCO, mix.length - i);
          const planar = new Float32Array(k * 2);
          planar.set(L.subarray(i, i + k), 0);
          planar.set(R.subarray(i, i + k), k);
          enc.encode(new AudioData({ format: "f32-planar", sampleRate: TAXA, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((i / TAXA) * 1e6), data: planar }));
        }
        await enc.flush();
        enc.close();
        if (falha) return { erro: falha };
        if (!asc) asc = b64(new Uint8Array([0x11, 0x90])); // AAC-LC, 48 kHz, estereo
        return { duracoes: cortes.map((c) => c.dur), asc, quadros, taxa: TAXA, canais: 2 };
      },
      {
        trilha: trilhaAdts.toString("base64"),
        falas: falas.map((f) => ({ mp3: f.mp3.toString("base64"), inicio: f.inicio, fim: f.fim })),
        duracao,
        aceleraMax: ACELERA_MAX,
        atraso: clipe.atraso,
        cauda: clipe.cauda,
      }
    )) as SaidaMix;
  } finally {
    await navegador.close().catch(() => {});
  }
}

/** Sem narracao, mas com clipe de antecipacao: a trilha so precisa andar pra depois do clipe (mesma mixagem, sem falas). */
export async function trilhaComClipe(
  trilhaAdts: Buffer,
  duracao: number,
  clipe: { atraso: number; cauda: number },
  executavel?: string
): Promise<AudioAac | null> {
  const m = await mixar(trilhaAdts, [], duracao, executavel, clipe);
  if (m.erro || !m.quadros?.length || !m.asc) return null;
  return { asc: Buffer.from(m.asc, "base64"), quadros: m.quadros.map((q) => Buffer.from(q, "base64")), taxa: m.taxa || 48000, canais: m.canais || 2 };
}

function registrarVoz(linha: Record<string, unknown>): void {
  try {
    fs.appendFileSync(path.join(pastaCache(), "..", "reels-voz.jsonl"), JSON.stringify({ quando: new Date().toISOString(), ...linha }) + "\n");
  } catch {
    // registro e so para o teste A/B; nunca derruba o Reels
  }
}

/**
 * Trilha com narracao ancorada nas cenas. null = segue so com a trilha (motivo em `motivo`).
 * Garantia de sincronia: cada fala comeca no inicio da sua cena e termina antes da proxima;
 * fala que nao cabe e trocada pela versao curta ou cortada. Sem as marcas do video, nao narra.
 */
export async function trilhaNarrada(
  r: Roteiro,
  trilhaAdts: Buffer,
  opcoes: { executavel?: string; voz?: NomeVoz; marcas?: Record<string, number>; duracao?: number; clipe?: { atraso: number; cauda: number } } = {}
): Promise<{ audio: AudioAac | null; voz?: NomeVoz; texto?: string; motivo?: string }> {
  if (process.env.ELEVENLABS_DESLIGADO === "1") return { audio: null, motivo: "narração desligada" };
  if (!(process.env.ELEVENLABS_API_KEY || "").trim()) return { audio: null, motivo: "sem chave da ElevenLabs" };
  if (!opcoes.marcas || !Object.keys(opcoes.marcas).length || !opcoes.duracao) return { audio: null, motivo: "vídeo sem marcas de cena (narração desligada para não sair fora de sincronia)" };
  const modelo = "modelo" in r ? r.modelo : "adivinha";
  const voz = opcoes.voz || vozDoDia();
  const rede = serieDoReel()?.rede;
  const todas = falasDoRoteiro(r);
  try {
    let plano = planejarFalas(r, opcoes.marcas, opcoes.duracao, rede);
    for (let rodada = 0; rodada < 8 && plano.length; rodada++) {
      const mp3s = await Promise.all(plano.map((p) => falar(p.texto, voz, VELOCIDADE_VOZ)));
      const m = await mixar(trilhaAdts, plano.map((p, i) => ({ mp3: mp3s[i], inicio: p.inicio, fim: p.fim })), opcoes.duracao, opcoes.executavel, opcoes.clipe);
      if (m.longas?.length) {
        // a voz real saiu mais longa que a estimativa: essas falas vao para a versao mais curta, ou saem
        const i = m.longas[0];
        const encurtar = (k: number) => {
          const fala = todas.find((f) => f.marca === plano[k].marca);
          if (!fala || plano[k].opcao + 1 >= fala.opcoes.length) return false;
          const opcao = plano[k].opcao + 1;
          plano[k] = { ...plano[k], opcao, texto: paraRede(fala.opcoes[opcao], rede) };
          return true;
        };
        if (!encurtar(i) && !(i > 0 && encurtar(i - 1))) plano = plano.filter((_, k) => k !== i);
        continue;
      }
      if (m.erro || !m.quadros?.length || !m.asc) return { audio: null, voz, motivo: `mixagem: ${m.erro || "sem áudio"}` };
      const texto = plano.map((p) => p.texto).join(" ");
      registrarVoz({ modelo, voz, falas: plano.map((p, i) => ({ cena: p.marca, inicio: Number(p.inicio.toFixed(2)), fim: Number(p.fim.toFixed(2)), voz: Number((m.duracoes?.[i] || 0).toFixed(2)) })), texto });
      return {
        audio: { asc: Buffer.from(m.asc, "base64"), quadros: m.quadros.map((q) => Buffer.from(q, "base64")), taxa: m.taxa || 48000, canais: m.canais || 2 },
        voz,
        texto,
      };
    }
    return { audio: null, voz, motivo: "nenhuma fala coube nas cenas" };
  } catch (e) {
    return { audio: null, voz, motivo: e instanceof Error ? e.message : "falha na narração" };
  }
}
