/**
 * Legenda do Reels do achado do dia (puro, sem banco). Voz do dois pila: minusculas, sem travessao.
 * No Instagram o link nao clica, entao a chamada e para o grupo do whats (link na bio).
 */

export interface OfertaReel {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string | null;
}

const ABERTURAS = [
  "achado do dia 👀",
  "o melhor preço que passou hoje 🏷️",
  "esse aqui valeu o dia 🔥",
  "se tava esperando baixar, baixou 📉",
  "oferta do dia conferida ✅",
];

const LOJAS: Record<string, string> = {
  amazon: "amazon",
  mercadolivre: "mercado livre",
  shopee: "shopee",
  aliexpress: "aliexpress",
  kabum: "kabum",
  magalu: "magalu",
};

const reais = (n: number) =>
  `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

function tituloCurto(t: string, max = 90): string {
  const limpo = t.replace(/\s+/g, " ").trim().toLowerCase();
  if (limpo.length <= max) return limpo;
  return limpo.slice(0, max).replace(/[,\s-]+\S*$/, "").trim();
}

function hashtagDaLoja(loja: string): string {
  const nome = (LOJAS[loja] || loja || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  return nome ? `#${nome}` : "";
}

export function legendaReel(o: OfertaReel, semente: number): string {
  const abertura = ABERTURAS[Math.abs(semente) % ABERTURAS.length];
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const pct = o.desconto_pct || (antigo ? Math.round((1 - o.preco / antigo) * 100) : 0);
  const preco = antigo ? `de ${reais(antigo)} por ${reais(o.preco)}${pct > 0 ? ` (${pct}% off)` : ""}` : `por ${reais(o.preco)}`;
  const loja = LOJAS[o.loja] || o.loja;
  const linhas = [
    abertura,
    "",
    tituloCurto(o.titulo),
    `${preco}${loja ? ` na ${loja}` : ""}`,
    o.cupom ? `🎟️ cupom: ${o.cupom}` : "",
    "",
    "preço muda rápido. essa e muitas outras saem primeiro no grupo do whats, link na bio 📲",
    "",
    ["#achadinhos", "#ofertas", "#promoção", "#descontos", hashtagDaLoja(o.loja)].filter(Boolean).join(" "),
  ];
  return linhas
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n")
    .replace(/—/g, ",")
    .slice(0, 2000);
}
