/**
 * Roteiro do Reels do achado do dia (puro, sem banco nem navegador).
 * Um modelo que serve para qualquer oferta, em 12s a 120 BPM (6 compassos), cada virada no tempo forte:
 *   0s   gancho: produto + "-43%" batendo na tela + frase curta (funciona no mudo)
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
}

export const SEGUNDOS = 12;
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

/** Titulo curto em minusculas, cortado numa palavra inteira. */
export function tituloCurto(t: string, max = 60): string {
  const limpo = t.replace(/\s*[—–]\s*/g, " - ").replace(/\s+/g, " ").replace(/[|•]+/g, " ").trim().toLowerCase();
  if (limpo.length <= max) return limpo;
  const corte = limpo.slice(0, max);
  return corte.slice(0, Math.max(24, corte.lastIndexOf(" "))).replace(/[\s,.;:-]+$/, "");
}

export function descontoReal(o: Pick<OfertaRoteiro, "preco" | "preco_antigo" | "desconto_pct">): number {
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const calc = antigo ? Math.round((1 - o.preco / antigo) * 100) : 0;
  const pct = calc || o.desconto_pct || 0;
  return pct > 0 && pct < 100 ? pct : 0;
}

function gancho(pct: number, cupom: boolean, semente: number): [string, string] {
  if (cupom) return ["com cupom", "fica ainda menor"];
  if (pct <= 0) return ["achado do dia", "preço conferido"];
  const opcoes: Array<[string, string]> = [
    ["caiu o preço", `${pct}% mais barato`],
    ["achado do dia:", `-${pct}% de verdade`],
    ["olha o preço", "que isso chegou"],
  ];
  if (pct >= 50) opcoes.push(["metade do preço", "ou quase isso"]);
  return opcoes[Math.abs(semente) % opcoes.length];
}

export function montarRoteiro(o: OfertaRoteiro, semente: number): RoteiroReel {
  const pct = descontoReal(o);
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const cupom = (o.cupom || "").trim().toUpperCase().slice(0, 18);
  const urgencias = ["preço de agora, pode subir", "conferido hoje, corre"];
  return {
    segundos: SEGUNDOS,
    bpm: BPM,
    gancho: gancho(pct, Boolean(cupom), semente),
    titulo: tituloCurto(o.titulo),
    loja: nomeLoja(o.loja),
    precoAntigo: antigo,
    preco: o.preco,
    pct,
    economia: antigo ? Math.round(antigo - o.preco) : 0,
    seloGancho: pct >= 50 ? "achadao" : "ta-valendo",
    prova: cupom
      ? { tipo: "cupom", codigo: cupom, selo: "cupom" }
      : { tipo: "urgencia", linha: urgencias[Math.abs(semente) % urgencias.length], selo: Math.abs(semente) % 2 ? "corre" : "piscou-subiu" },
    cta: { linha1: "o link tá no", destaque: "grupo do whats", pilula: "link na bio", envio: "manda pra quem tava de olho nisso" },
    capaMs: 6_900,
  };
}
