/**
 * Roteiro do Reels do achado do dia (puro, sem banco nem navegador).
 * Um modelo que serve para qualquer oferta, em 12s a 120 BPM (6 compassos), cada virada no tempo forte:
 *   0s   gancho: silhueta do produto + pergunta ("adivinha o que caiu 43% hoje"); 1s revela
 *   2s   o que e: nome do produto e a loja
 *   4s   o preco: "de R$ 349" riscado, contador descendo, R$ 199 bate no tempo forte (6s)
 *   7s   prova/urgencia: cupom (se tiver) ou "piscou, subiu!"
 *   9,5s chamada: grupo do whats, link na bio, "manda pra quem tava de olho"
 *   11,5s volta para a cena do comeco: o video fecha em loop
 * A capa e o quadro do preco revelado (produto + desconto + preco no centro seguro da grade 3:4).
 */

export interface OfertaRoteiro {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string | null;
}

/**
 * Abertura de impacto: o que aparece e e falado nos 2 primeiros segundos, antes de qualquer logo.
 * No TikTok o tempo medio assistido era de 1,7 a 3,3s: o quadro 0 precisa abrir uma lacuna
 * (pergunta ou numero absurdo, sempre tirado dos dados reais da oferta, nunca inventado).
 */
export interface Abertura {
  /** Linha curta em cima do numero ("caiu", "a loja diz"). */
  topo: string;
  /** O numero gigante ja formatado ("43%", "R$ 480", "97") ou um misterio ("?", "R$ ?"). */
  numero: string;
  /** Complemento pequeno colado no numero ("/100"). */
  sufixo?: string;
  /** A pergunta embaixo, com marca amarela. */
  base: string;
  /** Mostra a foto do produto (raio-x e caro ou barato: a pergunta e sobre aquele produto). */
  foto?: boolean;
  /** Narracao da abertura, da mais completa para a mais curta; "{n}" vira o numero falado. */
  fala: string[];
  /** Como falar o numero: porcentagem, reais, nota (inteiro) ou nada (misterio). */
  valor: { tipo: "pct" | "reais" | "nota" | "misterio"; n: number };
}

/** Valor exato na tela da abertura: centavos so quando existem (nunca arredonda R$ 799,90 para R$ 800). */
export function reaisTela(v: number): string {
  const semCentavos = Number.isInteger(Math.round(v * 100) / 100);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: semCentavos ? 0 : 2,
    maximumFractionDigits: semCentavos ? 0 : 2,
  })
    .format(v)
    .replace(/\s/g, " ");
}

export interface RoteiroReel {
  segundos: number;
  bpm: number;
  gancho: [string, string];
  titulo: string;
  loja: string;
  precoAntigo: number | null;
  preco: number;
  pct: number;
  economia: number;
  /** Sticker do gancho (public/marca/stickers). */
  seloGancho: "achadao" | "ta-valendo";
  /** Bloco de prova/urgencia. */
  prova: { tipo: "cupom"; codigo: string; selo: "cupom" } | { tipo: "urgencia"; linha: string; selo: "piscou-subiu" | "corre" };
  cta: { linha1: string; destaque: string; pilula: string; envio: string };
  /** Momento da capa, em milissegundos. */
  capaMs: number;
  abertura: Abertura;
}

/**
 * Mesmas pausas do motor (assets/reel/motor.js) e da trilha (scripts/trilha-reels.py): a animacao corre na
 * velocidade real e para nos pontos assentados. [batida, segundos parados].
 */
const BATIDA = 0.5;
export const PAUSAS_ACHADO: Array<[number, number]> = [[3.4, 1], [6.6, 1.5], [13.5, 2], [17.95, 1], [23.1, 1.5]];
export const PAUSAS_TOP3: Array<[number, number]> = [[8.2, 1], [14.2, 1], [20.5, 1.5], [29, 1.5]];
export const PAUSAS_RAIOX: Array<[number, number]> = [[5.6, 1], [7.5, 1], [11.4, 1.5], [13.6, 1.5], [16.8, 1], [21.5, 1.5], [23.4, 0.5], [28.5, 1.5]];
export const PAUSAS_SHOWNOTA: Array<[number, number]> = [[8.3, 1.5], [14.3, 1.5], [17.5, 1], [23, 1], [28.5, 1]];
/** Segundo do video em que a batida u acontece (igual ao segDe do motor). */
export function segundosAte(u: number, pausas: Array<[number, number]>): number {
  let s = 0;
  let uAnt = 0;
  for (const [b, p] of pausas) {
    if (u <= b) return s + (u - uAnt) * BATIDA;
    s += (b - uAnt) * BATIDA + p;
    uAnt = b;
  }
  return s + (u - uAnt) * BATIDA;
}

/** Achado: 24 batidas na velocidade real + pausas para ler e para a narracao (~19s). */
export const SEGUNDOS = Number(segundosAte(24, PAUSAS_ACHADO).toFixed(3));
export const BPM = 120;

const LOJAS: Record<string, string> = {
  amazon: "amazon",
  mercadolivre: "mercado livre",
  shopee: "shopee",
  aliexpress: "aliexpress",
  kabum: "kabum",
  magalu: "magalu",
  acer: "acer",
};

export function nomeLoja(loja: string): string {
  return LOJAS[loja] || (loja || "").toLowerCase();
}

/** Titulo curto em minusculas, cortado numa palavra inteira (usado na legenda). */
export function tituloCurto(t: string, max = 60): string {
  const limpo = t.replace(/\s*[—–]\s*/g, " - ").replace(/\s+/g, " ").replace(/[|•]+/g, " ").trim().toLowerCase();
  if (limpo.length <= max) return limpo;
  const corte = limpo.slice(0, max);
  return corte.slice(0, Math.max(24, corte.lastIndexOf(" "))).replace(/[\s,.;:-]+$/, "");
}

/** Palavras que so ocupam espaco no titulo do marketplace. */
const RUIDO = new RegExp(
  "\\b(" +
    [
      "original", "originais", "lacrad[oa]s?", "nov[oa]s?", "promo[cç][aã]o", "oferta", "envio imediato", "pronta entrega",
      "frete gr[aá]tis", "oficial", "nf", "nota fiscal", "com garantia", "garantia", "lan[cç]amento", "masculino", "feminino",
      "unissex", "importad[oa]", "nacional", "kit presente", "presente", "top", "premium", "lojas?", "brasil", "bivolt",
    ].join("|") +
    ")\\b",
  "gi"
);
const PALAVRA_SOLTA = /\s+(de|da|do|das|dos|com|e|para|pra|em|no|na|\+|-|\/)$/i;

/**
 * Nome do produto para a tela do Reels: sem "..." e sem o que nao ajuda a reconhecer o produto
 * (marca + modelo + tamanho). Fica com ate `max` caracteres, cortado em palavra inteira.
 */
export function nomeCurto(t: string, max = 42): string {
  let s = t.toLowerCase().replace(/[([{][^)\]}]*[)\]}]/g, " ").replace(/\s*[—–]\s*/g, " - ");
  // "nome - detalhes, mais detalhes": fica o nome, se ele tiver pelo menos 2 palavras
  const primeiro = s.split(/\s+-\s+|\s*[|,;•]\s*/)[0].trim();
  if (primeiro.split(/\s+/).length >= 2) s = primeiro;
  s = s.replace(RUIDO, " ").replace(/\s+/g, " ").trim();
  const palavras = s.split(" ");
  let saida = "";
  for (const p of palavras) {
    const teste = saida ? `${saida} ${p}` : p;
    if (teste.length > max && saida) break;
    saida = teste;
  }
  while (PALAVRA_SOLTA.test(saida)) saida = saida.replace(PALAVRA_SOLTA, "");
  return saida.replace(/[\s,.;:-]+$/, "") || tituloCurto(t, max);
}

export function descontoReal(o: Pick<OfertaRoteiro, "preco" | "preco_antigo" | "desconto_pct">): number {
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const calc = antigo ? Math.round((1 - o.preco / antigo) * 100) : 0;
  const pct = calc || o.desconto_pct || 0;
  return pct > 0 && pct < 100 ? pct : 0;
}

/** Gancho em pergunta: o produto comeca escondido (silhueta) e a resposta vem na revelacao (1s). */
function gancho(pct: number, cupom: boolean, semente: number): [string, string] {
  if (cupom) return ["adivinha o que", "tem cupom hoje"];
  if (pct <= 0) return ["adivinha o", "achado de hoje"];
  const opcoes: Array<[string, string]> = [
    ["adivinha o que", `caiu ${pct}% hoje`],
    ["o que será que", `caiu ${pct}% hoje?`],
  ];
  return opcoes[Math.abs(semente) % opcoes.length];
}

/** Achado: o desconto real e o numero absurdo; sem desconto, o preco (sem dizer o produto). */
export function aberturaAchado(pct: number, cupom: boolean, preco: number): Abertura {
  if (pct > 0)
    return {
      topo: cupom ? "tem cupom e caiu" : "caiu",
      numero: `${pct}%`,
      base: "adivinha em quê?",
      fala: cupom
        ? ["[curious] tem cupom e caiu {n}. adivinha em quê?", "[curious] adivinha o que caiu {n}?", "[curious] caiu {n}. em quê?", "[curious] adivinha o quê?"]
        : ["[curious] adivinha o que caiu {n} hoje?", "[curious] adivinha o que caiu {n}?", "[curious] caiu {n}. em quê?", "[curious] adivinha o quê?"],
      valor: { tipo: "pct", n: pct },
    };
  if (cupom) return { topo: "tem cupom pra isso aqui", numero: "?", base: "adivinha o quê", fala: ["[curious] tem cupom pra uma coisa hoje. adivinha o quê?", "[curious] tem cupom hoje. adivinha pra quê?"], valor: { tipo: "misterio", n: 0 } };
  return {
    topo: "o que custa",
    numero: reaisTela(preco),
    base: "hoje? adivinha",
    fala: ["[curious] o que custa {n} hoje? adivinha.", "[curious] {n}. adivinha o quê?", "[curious] adivinha o quê?"],
    valor: { tipo: "reais", n: preco },
  };
}

export function montarRoteiro(o: OfertaRoteiro, semente: number): RoteiroReel {
  const pct = descontoReal(o);
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const cupom = (o.cupom || "").trim().toUpperCase().slice(0, 18);
  const urgencias = ["esse preço tá com pressa", "não vai durar, a gente avisou"];
  return {
    segundos: SEGUNDOS,
    bpm: BPM,
    gancho: gancho(pct, Boolean(cupom), semente),
    titulo: nomeCurto(o.titulo),
    loja: nomeLoja(o.loja),
    precoAntigo: antigo,
    preco: o.preco,
    pct,
    economia: antigo ? Math.round(antigo - o.preco) : 0,
    seloGancho: pct >= 50 ? "achadao" : "ta-valendo",
    prova: cupom
      ? { tipo: "cupom", codigo: cupom, selo: "cupom" }
      : { tipo: "urgencia", linha: urgencias[Math.abs(semente) % urgencias.length], selo: Math.abs(semente) % 2 ? "corre" : "piscou-subiu" },
    cta: { linha1: "o link tá no", destaque: "grupo do whats", pilula: "tá na bio", envio: "manda pra quem vive caçando desconto" },
    capaMs: Math.round(segundosAte(13.8, PAUSAS_ACHADO) * 1000),
    abertura: aberturaAchado(pct, Boolean(cupom), o.preco),
  };
}

// ---------- modelo "top 3 do dia" ----------

export interface ItemTop3 {
  titulo: string;
  loja: string;
  preco: number;
  precoAntigo: number | null;
  pct: number;
}

export interface RoteiroTop3 {
  modelo: "top3";
  segundos: number;
  bpm: number;
  /** Do 1o ao 3o lugar. */
  itens: ItemTop3[];
  capaMs: number;
  abertura: Abertura;
}

/** Top 3: a economia somada (numero absurdo de verdade); sem preco "de", o maior desconto. */
export function aberturaTop3(itens: ItemTop3[]): Abertura {
  const soma = Math.round(itens.reduce((t, it) => t + (it.precoAntigo ? it.precoAntigo - it.preco : 0), 0));
  if (soma >= 20)
    return {
      topo: "economia de",
      numero: reaisTela(soma),
      base: "em 3 achados de hoje",
      fala: ["[excited] {n} a menos, em três achados de hoje.", "[excited] {n} a menos em três achados.", "[excited] {n} a menos!", "[excited] olha esses três achados!"],
      valor: { tipo: "reais", n: soma },
    };
  const maior = Math.max(0, ...itens.map((it) => it.pct || 0));
  if (maior > 0)
    return { topo: "até", numero: `-${maior}%`, base: "nos 3 achados de hoje", fala: ["[excited] até {n} off, nos três achados de hoje.", "[excited] até {n} off.", "[excited] olha esses três achados!"], valor: { tipo: "pct", n: maior } };
  return { topo: "só 3 passaram hoje", numero: "3", base: "qual é o melhor?", fala: ["[curious] só três achados passaram hoje. qual é o melhor?", "[curious] qual é o melhor?"], valor: { tipo: "misterio", n: 0 } };
}

/** Top 3 e setup: 32 batidas na velocidade real + pausas em cada lugar/peca (~21s). */
export const SEGUNDOS_TOP3 = Number(segundosAte(32, PAUSAS_TOP3).toFixed(3));

/** As 3 ofertas ja vem ordenadas pela nota (1o lugar primeiro). */
export function montarRoteiroTop3(ofertas: OfertaRoteiro[]): RoteiroTop3 {
  if (ofertas.length < 3) throw new Error("Top 3 precisa de 3 ofertas.");
  const itens = ofertas.slice(0, 3).map((o) => ({
    titulo: nomeCurto(o.titulo),
    loja: nomeLoja(o.loja),
    preco: o.preco,
    precoAntigo: o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null,
    pct: descontoReal(o),
  }));
  return {
    modelo: "top3",
    segundos: SEGUNDOS_TOP3,
    bpm: BPM,
    itens,
    abertura: aberturaTop3(itens),
    // capa: o resumo com os 3 produtos e precos (salvavel)
    capaMs: Math.round(segundosAte(27.2, PAUSAS_TOP3) * 1000),
  };
}

// ---------- modelo "raio-x do preco" (25s): o loop da dopamina ----------

/** O que o historico robusto provou sobre a oferta (vem de referencia-preco / monitor-precos). */
export interface ProvaRaioX {
  /** Precos de referencia dos ultimos dias, do mais antigo ao de ontem (sem hoje). */
  serie: number[];
  /** Preco normal (Omnibus/mediana). */
  referencia: number;
  /** O "de" e inflado (> referencia * 1,15). */
  inflado: boolean;
  /** Hoje e o menor preco dos ultimos 30 dias. */
  menor30: boolean;
  dias: number;
  leituras: number;
}

export interface RoteiroRaioX {
  modelo: "raiox";
  /** "caroubarato": mesmo raio-x, com o gancho de chute ("caro ou barato?") e serie propria. */
  variante?: "caroubarato";
  segundos: number;
  bpm: number;
  gancho: [string, string];
  titulo: string;
  loja: string;
  preco: number;
  deLoja: number | null;
  pctLoja: number;
  referencia: number;
  pctReal: number;
  inflado: boolean;
  serie: number[];
  dias: number;
  leituras: number;
  cta: { linha1: string; destaque: string; envio: string };
  capaMs: number;
  abertura: Abertura;
}

export const SEGUNDOS_RAIOX = Number(segundosAte(30, PAUSAS_RAIOX).toFixed(3));

/** Raio-x: o desconto que a loja anuncia vira a pergunta; caro ou barato abre com o preco e a foto. */
export function aberturaRaioX(preco: number, pctLoja: number, inflado: boolean, chute: boolean): Abertura {
  if (chute)
    return {
      topo: "pagaria",
      numero: reaisTela(preco),
      base: "nisso? caro ou barato?",
      foto: true,
      fala: ["[curious] pagaria {n} nisso? caro ou barato?", "[curious] {n}. caro ou barato?", "[curious] caro ou barato?"],
      valor: { tipo: "reais", n: preco },
    };
  const temPct = pctLoja > 0;
  const numero = temPct ? `-${pctLoja}%` : reaisTela(preco);
  const valor = temPct ? { tipo: "pct" as const, n: pctLoja } : { tipo: "reais" as const, n: preco };
  if (inflado)
    return {
      topo: "a loja diz",
      numero,
      base: "é de verdade?",
      foto: true,
      fala: temPct ? ["[skeptical] {n} off. é de verdade?", "[skeptical] é de verdade?"] : ["[skeptical] {n}. esse desconto é de verdade?", "[skeptical] é de verdade?"],
      valor,
    };
  return {
    topo: "bom demais",
    numero,
    base: "pra ser verdade?",
    foto: true,
    fala: temPct ? ["[curious] {n} off. bom demais pra ser verdade?", "[curious] bom demais pra ser verdade?"] : ["[curious] {n}. bom demais pra ser verdade?", "[curious] bom demais pra ser verdade?"],
    valor,
  };
}

/**
 * So vale fazer o raio-x quando a historia tem final verdadeiro: hoje e o menor preco em 30 dias
 * e esta abaixo do preco normal. Sem isso, o video seria uma finta mentirosa.
 */
export function cabeRaioX(o: Pick<OfertaRoteiro, "preco">, p: ProvaRaioX | null): boolean {
  return Boolean(p && p.menor30 && p.serie.length >= 7 && p.referencia > 0 && o.preco <= p.referencia * 0.97);
}

export function montarRoteiroRaioX(o: OfertaRoteiro, p: ProvaRaioX, variante?: "caroubarato"): RoteiroRaioX {
  const deLoja = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const chute = variante === "caroubarato";
  return {
    modelo: "raiox",
    ...(chute ? { variante } : {}),
    segundos: SEGUNDOS_RAIOX,
    bpm: BPM,
    gancho: chute ? ["caro ou", "barato?"] : p.inflado ? ["esse desconto", "é de verdade?"] : ["bom demais", "pra ser verdade?"],
    titulo: nomeCurto(o.titulo),
    loja: nomeLoja(o.loja),
    preco: o.preco,
    deLoja,
    pctLoja: descontoReal(o),
    referencia: p.referencia,
    pctReal: Math.max(0, Math.round((1 - o.preco / p.referencia) * 100)),
    inflado: p.inflado,
    serie: p.serie.slice(-30),
    dias: p.dias,
    leituras: p.leituras,
    cta: { linha1: "o link tá no", destaque: "grupo do whats", envio: chute ? "segue que amanhã tem outro chute" : "segue que amanhã tem mais raio-x" },
    // capa: o veredito (carimbo + preco), no centro seguro
    capaMs: Math.round(segundosAte(21.05, PAUSAS_RAIOX) * 1000),
    abertura: aberturaRaioX(o.preco, descontoReal(o), p.inflado, chute),
  };
}

// ---------- modelo "show da nota" (~21s): game show das notas do dois pila ----------

export interface ItemShowNota {
  titulo: string;
  loja: string;
  preco: number;
  precoAntigo: number | null;
  pct: number;
  nota: number;
  /** As partes da nota que mais pontuaram (para o "por que ganhou"). */
  partes: Array<{ nome: string; pontos: number; max: number }>;
}

export interface RoteiroShowNota {
  modelo: "shownota";
  segundos: number;
  bpm: number;
  gancho: [string, string];
  /** Do 1o ao 3o lugar (maior nota primeiro). */
  itens: ItemShowNota[];
  cta: { linha1: string; destaque: string; envio: string };
  capaMs: number;
  abertura: Abertura;
}

/** Show da nota: a nota da campea e o numero; quem tirou fica pro fim. */
export function aberturaShowNota(nota: number): Abertura {
  return {
    topo: "uma oferta tirou",
    numero: String(nota),
    sufixo: "/100",
    base: "adivinha qual",
    fala: ["[curious] uma oferta tirou {n} de cem hoje. adivinha qual?", "[curious] nota {n} de cem. adivinha qual?", "[curious] nota {n}. qual?", "[curious] adivinha qual?"],
    valor: { tipo: "nota", n: nota },
  };
}

export const SEGUNDOS_SHOWNOTA = Number(segundosAte(30, PAUSAS_SHOWNOTA).toFixed(3));

/** Nome curto das partes da nota para a tela (as do sistema sao longas). */
export function nomeDaParte(nome: string): string {
  const n = nome.toLowerCase();
  if (n.includes("desconto")) return "desconto";
  if (n.includes("posi") || n.includes("preço") || n.includes("preco")) return "preço do mês";
  if (n.includes("loja")) return "loja";
  if (n.includes("comiss")) return "vale a pena";
  if (n.includes("cupom")) return "cupom";
  return n.slice(0, 22);
}

export function montarRoteiroShowNota(ofertas: Array<OfertaRoteiro & { nota: number; partes?: Array<{ nome: string; pontos: number; max: number }> }>): RoteiroShowNota {
  if (ofertas.length < 3) throw new Error("Show da nota precisa de 3 ofertas.");
  const tres = [...ofertas.slice(0, 3)].sort((a, b) => b.nota - a.nota);
  return {
    modelo: "shownota",
    segundos: SEGUNDOS_SHOWNOTA,
    bpm: BPM,
    gancho: ["qual oferta leva", "a maior nota hoje?"],
    itens: tres.map((o) => ({
      titulo: nomeCurto(o.titulo),
      loja: nomeLoja(o.loja),
      preco: o.preco,
      precoAntigo: o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null,
      pct: descontoReal(o),
      nota: Math.max(0, Math.min(100, Math.round(o.nota))),
      partes: (o.partes || [])
        .filter((p) => p.max > 0 && p.pontos > 0)
        .sort((a, b) => b.pontos / b.max - a.pontos / a.max || b.pontos - a.pontos)
        .slice(0, 3)
        .map((p) => ({ nome: nomeDaParte(p.nome), pontos: Math.round(p.pontos), max: p.max })),
    })),
    cta: { linha1: "o link tá no", destaque: "grupo do whats", envio: "segue que amanhã tem mais show" },
    // capa: a campea revelada com a nota cheia e a medalha
    capaMs: Math.round(segundosAte(21.7, PAUSAS_SHOWNOTA) * 1000),
    abertura: aberturaShowNota(Math.max(0, Math.min(100, Math.round(tres[0].nota)))),
  };
}

// ---------- modelo "setup com ofertas de hoje" (16s, mesma batida do top 3) ----------

export interface ItemSetup extends ItemTop3 {
  /** "a tela", "o periférico"...: o papel da peça no setup. */
  papel: string;
}

export interface RoteiroSetup {
  modelo: "setup";
  segundos: number;
  bpm: number;
  itens: ItemSetup[];
  total: number;
  capaMs: number;
  abertura: Abertura;
}

/** Setup: o total e o final do video, entao a abertura e o chute (numero misterioso). */
export const ABERTURA_SETUP: Abertura = {
  topo: "montei um setup",
  numero: "R$ ?",
  base: "chuta quanto deu",
  fala: ["[curious] montei um setup só com ofertas de hoje. chuta quanto deu?", "[curious] chuta quanto deu esse setup?"],
  valor: { tipo: "misterio", n: 0 },
};

/** Papel da peca no setup pela categoria do gancho (ganchos.ts); null = nao e peca de setup. */
export const GRUPOS_SETUP: Array<{ grupo: string; papel: string; categorias: string[] }> = [
  { grupo: "upgrade", papel: "o upgrade", categorias: ["placa-video", "processador", "memoria-ram", "ssd"] },
  { grupo: "tela", papel: "a tela", categorias: ["monitor"] },
  { grupo: "periferico", papel: "o periférico", categorias: ["teclado", "mouse", "mousepad"] },
  { grupo: "som", papel: "o som", categorias: ["headset", "fone-tws", "caixa-som"] },
  { grupo: "conforto", papel: "a cadeira", categorias: ["cadeira"] },
  { grupo: "controle", papel: "o controle", categorias: ["controle"] },
];

export function grupoSetup(categoria: string | null | undefined): { grupo: string; papel: string } | null {
  if (!categoria) return null;
  const g = GRUPOS_SETUP.find((x) => x.categorias.includes(categoria));
  return g ? { grupo: g.grupo, papel: g.papel } : null;
}

/** As 3 pecas ja vem escolhidas (uma por grupo, ver posts-especiais). */
export function montarRoteiroSetup(ofertas: Array<OfertaRoteiro & { papel: string }>): RoteiroSetup {
  if (ofertas.length < 3) throw new Error("Setup precisa de 3 peças.");
  const itens = ofertas.slice(0, 3).map((o) => ({
    titulo: nomeCurto(o.titulo),
    loja: nomeLoja(o.loja),
    preco: o.preco,
    precoAntigo: o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null,
    pct: descontoReal(o),
    papel: o.papel,
  }));
  return {
    modelo: "setup",
    segundos: SEGUNDOS_TOP3,
    bpm: BPM,
    itens,
    total: Math.round(itens.reduce((t, it) => t + it.preco, 0) * 100) / 100,
    // capa: o resumo com as 3 pecas e o total
    capaMs: Math.round(segundosAte(27.2, PAUSAS_TOP3) * 1000),
    abertura: ABERTURA_SETUP,
  };
}
