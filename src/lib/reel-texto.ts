/**
 * Legenda do Reels do achado do dia (puro, sem banco). Voz do dois pila: minusculas, sem travessao.
 * Busca do Instagram: o nome do produto + "em promoção" + loja na primeira frase (palavra-chave
 * principal), o mesmo produto que aparece na tela, e 3 a 5 hashtags de rotulo. No Instagram o link
 * nao clica, entao a chamada e para o grupo do whats (link na bio).
 */

export interface OfertaReel {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string | null;
}

const LOJAS: Record<string, string> = {
  amazon: "amazon",
  mercadolivre: "mercado livre",
  shopee: "shopee",
  aliexpress: "aliexpress",
  kabum: "kabum",
  magalu: "magalu",
  acer: "acer",
};

const FECHOS = [
  "preço de oferta muda rápido. se tava de olho, a hora é essa.",
  "conferi o preço antes de postar. se subir, a gente avisa no grupo.",
  "preço assim costuma sumir antes do café esfriar.",
];

const reais = (n: number) =>
  `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

function tituloCurto(t: string, max = 90): string {
  const limpo = t.replace(/\s*[—–]\s*/g, " - ").replace(/\s+/g, " ").replace(/[|•]+/g, " ").trim().toLowerCase();
  if (limpo.length <= max) return limpo;
  return limpo.slice(0, max).replace(/[,\s-]+\S*$/, "").trim();
}

function hashtagDaLoja(loja: string): string {
  const nome = (LOJAS[loja] || loja || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  return nome ? `#${nome}` : "";
}

export function legendaReel(o: OfertaReel, semente: number): string {
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const pct = antigo ? Math.round((1 - o.preco / antigo) * 100) : o.desconto_pct || 0;
  const loja = LOJAS[o.loja] || o.loja;
  const produto = tituloCurto(o.titulo);
  const preco = antigo ? `de ${reais(antigo)} por ${reais(o.preco)}${pct > 0 ? ` (${pct}% off)` : ""}` : `por ${reais(o.preco)}`;
  // primeira frase = o que alguem digitaria na busca
  const primeira = `${produto} em promoção${loja ? ` na ${loja}` : ""}: ${preco}.`;
  const linhas = [
    primeira,
    o.cupom ? `com o cupom ${o.cupom.trim().toUpperCase()} fica ainda mais barato.` : "",
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "o link tá no grupo do whats do dois pila, o link da bio leva até lá 📲 os achadinhos saem lá primeiro, com o preço conferido (a gente olha, juramos).",
    "",
    "manda pra quem vive caçando desconto 👀",
    "",
    ["#achadinhos", "#promoção", "#ofertasdodia", o.cupom ? "#cupomdedesconto" : "", hashtagDaLoja(o.loja)].filter(Boolean).slice(0, 5).join(" "),
  ];
  return linhas
    .filter((l, i, arr) => !(l === "" && (arr[i - 1] === "" || i === 0)))
    .join("\n")
    .replace(/—/g, ",")
    .slice(0, 2200);
}

/** Legenda do Reels "top 3 do dia" (ofertas do 1o ao 3o lugar). */
export function legendaTop3(ofertas: OfertaReel[], semente: number): string {
  const linha = (o: OfertaReel, i: number) => {
    const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
    const pct = antigo ? Math.round((1 - o.preco / antigo) * 100) : o.desconto_pct || 0;
    const loja = LOJAS[o.loja] || o.loja;
    return `${i + 1}º ${tituloCurto(o.titulo, 70)}${loja ? ` (${loja})` : ""}: ${reais(o.preco)}${pct > 0 ? `, ${pct}% off` : ""}`;
  };
  const lojas = [...new Set(ofertas.map((o) => hashtagDaLoja(o.loja)).filter(Boolean))].slice(0, 2);
  const linhas = [
    "top 3 promoções de hoje: os achadinhos que mais valeram a pena no dois pila.",
    "",
    ...ofertas.slice(0, 3).map(linha),
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "os links estão no grupo do whats do dois pila, que você acha no link da bio 📲",
    "",
    "salva antes que suma e manda pra quem merece 👀",
    "",
    ["#achadinhos", "#promoção", "#ofertasdodia", ...lojas].slice(0, 5).join(" "),
  ];
  return linhas.join("\n").replace(/[—–]/g, ",").slice(0, 2200);
}

/** Legenda do Reels "raio-x do preco": a busca primeiro, depois a prova em poucas linhas. */
export function legendaRaioX(o: OfertaReel, prova: { referencia: number; inflado: boolean }, semente: number, variante?: "caroubarato"): string {
  if (variante === "caroubarato") return legendaCaroOuBarato(o, prova, semente);
  const antigo = o.preco_antigo && o.preco_antigo > o.preco ? o.preco_antigo : null;
  const loja = LOJAS[o.loja] || o.loja;
  const produto = tituloCurto(o.titulo);
  const real = Math.max(0, Math.round((1 - o.preco / prova.referencia) * 100));
  const linhas = [
    `${produto} em promoção${loja ? ` na ${loja}` : ""}: o desconto é de verdade?`,
    "",
    "a gente passou no raio-x do preço 🔎",
    antigo && prova.inflado
      ? `a loja diz que era ${reais(antigo)}, mas nos últimos 30 dias ele custou em torno de ${reais(prova.referencia)}.`
      : `o preço normal dele nos últimos 30 dias foi ${reais(prova.referencia)}.`,
    `hoje: ${reais(o.preco)}, o menor preço do mês${real > 0 ? ` (${real}% abaixo do normal)` : ""}.`,
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "o link tá no grupo do whats do dois pila, que você acha no link da bio 📲",
    "segue que amanhã tem mais raio-x 👀",
    "",
    ["#achadinhos", "#promoção", "#ofertasdodia", "#precobaixo", hashtagDaLoja(o.loja)].filter(Boolean).slice(0, 5).join(" "),
  ];
  return linhas.join("\n").replace(/[—–]/g, ",").slice(0, 2200);
}

/** Legenda do Reels "show da nota": a busca primeiro, depois o placar. */
export function legendaShowNota(ofertas: Array<OfertaReel & { nota: number }>, semente: number): string {
  const ord = [...ofertas.slice(0, 3)].sort((a, b) => b.nota - a.nota);
  const linha = (o: OfertaReel & { nota: number }, i: number) => `${["🥇", "🥈", "🥉"][i]} ${tituloCurto(o.titulo, 60)}: nota ${o.nota}, ${reais(o.preco)}`;
  const lojas = [...new Set(ord.map((o) => hashtagDaLoja(o.loja)).filter(Boolean))].slice(0, 2);
  const linhas = [
    "promoções de hoje: qual oferta leva a maior nota do dois pila? 🎤",
    "",
    "a nota vai de 0 a 100 e soma desconto conferido, preço do mês, loja e se vale a pena.",
    "",
    ...ord.map(linha),
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "os links estão no grupo do whats do dois pila, que você acha no link da bio 📲",
    "segue que amanhã tem mais show 👀",
    "",
    ["#achadinhos", "#promoção", "#ofertasdodia", ...lojas].slice(0, 5).join(" "),
  ];
  return linhas.join("\n").replace(/[—–]/g, ",").slice(0, 2200);
}

/** Legenda do "caro ou barato?": a pergunta primeiro (puxa o chute nos comentarios), a prova depois. */
export function legendaCaroOuBarato(o: OfertaReel, prova: { referencia: number }, semente: number): string {
  const loja = LOJAS[o.loja] || o.loja;
  const produto = tituloCurto(o.titulo);
  const real = Math.max(0, Math.round((1 - o.preco / prova.referencia) * 100));
  const linhas = [
    `${produto} por ${reais(o.preco)}${loja ? ` na ${loja}` : ""}: caro ou barato?`,
    "",
    "chuta nos comentários antes de ver o final 👇",
    `spoiler: o preço normal dele nos últimos 30 dias foi ${reais(prova.referencia)}. hoje é o menor do mês${real > 0 ? `, ${real}% abaixo` : ""}.`,
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "o link tá no grupo do whats do dois pila, que você acha no link da bio 📲",
    "",
    ["#achadinhos", "#promoção", "#caroubarato", "#precobaixo", hashtagDaLoja(o.loja)].filter(Boolean).slice(0, 5).join(" "),
  ];
  return linhas.join("\n").replace(/[—–]/g, ",").slice(0, 2200);
}

/** Legenda do "setup com ofertas de hoje": as 3 pecas com preco e o total. */
export function legendaSetup(ofertas: Array<OfertaReel & { papel: string }>, semente: number): string {
  const total = ofertas.slice(0, 3).reduce((t, o) => t + o.preco, 0);
  const linhas = [
    `setup gamer só com ofertas de hoje: deu ${reais(total)} 🖥️`,
    "",
    ...ofertas.slice(0, 3).map((o) => `${o.papel}: ${tituloCurto(o.titulo, 70)}, ${reais(o.preco)}${LOJAS[o.loja] ? ` (${LOJAS[o.loja]})` : ""}`),
    "",
    FECHOS[Math.abs(semente) % FECHOS.length],
    "os links estão no grupo do whats do dois pila, que você acha no link da bio 📲",
    "",
    "salva pra montar o teu depois 👀",
    "",
    ["#setupgamer", "#achadinhos", "#promoção", "#pcgamer", "#ofertasdodia"].join(" "),
  ];
  return linhas.join("\n").replace(/[—–]/g, ",").slice(0, 2200);
}
