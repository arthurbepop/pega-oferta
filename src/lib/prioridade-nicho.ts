/**
 * Fork (09/12/2026): peso de cada tipo de oferta. Decisao do dono: acessorio nao tem o mesmo peso
 * de um monitor, um iPhone ou uma placa de video. Acessorio so entra se for de marca conhecida
 * ou erro de preco ("bug"), e na fila o hardware de peso sai primeiro.
 * Termo com espaco no fim so casa a palavra inteira ("tv " nao pega "tvbox").
 * Modulo puro (sem banco): tests/prioridade-nicho.test.mjs.
 */

/** Desconto conhecido a partir do qual um acessorio sem marca conta como erro de preco. */
export const DESCONTO_BUG = 70;

/** Pontos somados a nota so na hora de escolher quem sai da fila (nao mexe na nota minima do X). */
export const BONUS_PRIORITARIO = 15;
export const PENALIDADE_ACESSORIO = 10;

/** Quantas palavras do comeco do titulo dizem o que o produto e ("Mochila Notebook ..." e mochila). */
const PALAVRAS_DA_CABECA = 5;

function normalizar(texto: string): string {
  return ` ${(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+\-]+/g, " ")
    .trim()} `;
}

function cabeca(titulo: string): string {
  return ` ${normalizar(titulo).trim().split(" ").slice(0, PALAVRAS_DA_CABECA).join(" ")} `;
}

function temAlgum(texto: string, termos: string[]): boolean {
  return termos.some((t) => texto.includes(` ${t} `) || texto.includes(` ${t}`));
}

function listaNichos(nichos: string | string[] | null | undefined): string[] {
  if (Array.isArray(nichos)) return nichos;
  return (nichos || "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Produto que e acessorio, mesmo quando o titulo cita um aparelho ("Mochila para Notebook"). */
const TIPOS_ACESSORIO = [
  "mochila", "bolsa", "pochete", "carteira", "necessaire", "capa", "capinha", "case ", "pelicula",
  "relogio", "oculos", "pulseira", "colar ", "brinco", "anel ", "corrente ", "cinto ", "bone ", "chapeu",
  "gorro", "cachecol", "porta cartao", "semijoia", "joia", "kit relogio",
  "carregador", "power bank", "powerbank", "bateria portatil", "bateria externa",
  "cabo usb", "cabo tipo c", "cabo hdmi", "cabo lightning",
];

/** Hardware de peso: monitor, notebook, placa de video, TV, celular, console, processador. */
const TIPOS_PRIORITARIOS = [
  "monitor", "notebook", "laptop", "macbook", "chromebook", "placa de video", "placa grafica", "placa mae",
  "geforce", "radeon", "rtx ", "smart tv", "tv ", "televis", "iphone", "smartphone", "celular", "galaxy s",
  "galaxy z", "console", "playstation", "ps5 ", "xbox", "nintendo switch", "processador", "ryzen", "ipad",
  "pc gamer",
];

/** Marcas de acessorio que o publico conhece e procura (relogio, oculos, bolsa, joia). */
const MARCAS_CONHECIDAS = [
  "casio", "g-shock", "technos", "orient ", "seiko", "citizen", "invicta", "fossil", "mondaine", "champion",
  "tommy hilfiger", "lacoste", "michael kors", "armani", "emporio armani", "hugo boss", "diesel", "guess",
  "calvin klein", "swatch", "tissot", "garmin", "condor", "ray-ban", "rayban", "ray ban", "oakley",
  "chilli beans", "prada", "carrera", "vivara", "pandora", "rommanel", "life by vivara", "samsonite",
  "jansport", "the north face", "herschel", "nike", "adidas", "puma", "fila ", "new era", "vans ",
  "lenovo", "dell ", "xiaomi", "apple", "samsung",
  "anker", "baseus", "ugreen", "i2go", "geonav", "belkin", "motorola", "philips", "elg ", "intelbras", "essager",
];

export interface OfertaPeso {
  titulo: string;
  nichos: string | string[] | null | undefined;
  /** Desconto que se sabe (0 quando a fonte nao deu o preco "de"). */
  desconto?: number;
}

/** O produto e um acessorio? (nicho Acessorios, ou o titulo comeca por um tipo de acessorio) */
export function ehAcessorio(o: OfertaPeso): boolean {
  const c = cabeca(o.titulo);
  if (temAlgum(c, TIPOS_ACESSORIO)) return true;
  if (temAlgum(c, TIPOS_PRIORITARIOS)) return false;
  return listaNichos(o.nichos).includes("acessorios");
}

/** Hardware de peso (monitor, iPhone, placa de video...). Acessorio nunca e prioritario. */
export function ehPrioritario(o: OfertaPeso): boolean {
  const c = cabeca(o.titulo);
  if (temAlgum(c, TIPOS_ACESSORIO)) return false;
  // So vale o produto que vem no comeco do titulo ("Smartwatch ... Monitor Cardiaco" nao e monitor)
  return temAlgum(c, TIPOS_PRIORITARIOS);
}

export function marcaConhecida(titulo: string): boolean {
  return temAlgum(normalizar(titulo), MARCAS_CONHECIDAS);
}

/** null = pode seguir. Texto = motivo de o acessorio nao entrar (sem marca conhecida e sem erro de preco). */
export function motivoAcessorio(o: OfertaPeso): string | null {
  if (!ehAcessorio(o)) return null;
  if (marcaConhecida(o.titulo)) return null;
  if ((o.desconto ?? 0) >= DESCONTO_BUG) return null;
  return "Acessório sem marca conhecida";
}

/** Ajuste na ordem da fila: hardware de peso sobe, acessorio desce. */
export function pesoNaFila(o: OfertaPeso): number {
  if (ehPrioritario(o)) return BONUS_PRIORITARIO;
  if (ehAcessorio(o)) return -PENALIDADE_ACESSORIO;
  return 0;
}
