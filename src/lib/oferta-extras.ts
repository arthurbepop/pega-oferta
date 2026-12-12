/**
 * Fork: detalhes que deixam a oferta mais clara (ideias tiradas do @xetdaspromocoes no X):
 * - preco por unidade em kits ("R$ 22 cada")
 * - "pra chegar no valor": o passo a passo quando a oferta pede cupom, pix, app, prime...
 *
 * Modulo puro, sem import (testado direto em tests/oferta-extras.test.mjs).
 */

function normalizar(texto: string): string {
  return ` ${(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")} `;
}

/** Numero seguido de medida nao e quantidade ("kit 300ml", "pack 2kg"). */
const MEDIDA = /^\s*(ml|g|gr|kg|l|lt|litros?|cm|mm|m|w|v|gb|tb|mah|pol|polegadas|"|')(\b|\s|$)/;

/**
 * Quantas unidades vem na oferta: "Kit com 5 Cuecas", "Kit 3 Camisetas", "6 pares", "2x Gel",
 * "caixa com 12 latas". Null quando nao da para saber (ou e "2 em 1").
 */
export function quantidadeDoKit(titulo: string): number | null {
  const t = normalizar(titulo);
  const valida = (n: number, depois: string) => {
    if (!(n >= 2 && n <= 200)) return null;
    if (/^\s*em\s*\d/.test(depois)) return null; // "2 em 1"
    if (MEDIDA.test(depois)) return null;
    return n;
  };
  const kit = t.match(/\b(kit|pack|combo|conjunto|caixa|cx)\s*(com|c\/|de)?\s*(\d{1,3})(?!\d)/);
  if (kit) {
    const n = valida(Number(kit[3]), t.slice((kit.index ?? 0) + kit[0].length));
    if (n) return n;
  }
  const unidades = t.match(
    /\b(\d{1,3})\s*(unidades|unidade|unid|un|pares|par|latas|garrafas|camisetas|camisas|cuecas|meias|calcinhas|saches|refis|rolos|potes|frascos|sabonetes|escovas|toalhas)\b/
  );
  if (unidades) {
    const n = valida(Number(unidades[1]), "");
    if (n) return n;
  }
  const vezes = t.match(/^ (\d{1,2})\s*x\s/);
  if (vezes) {
    const n = valida(Number(vezes[1]), "");
    if (n) return n;
  }
  return null;
}

function reais(v: number): string {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: semCentavos ? 0 : 2,
    maximumFractionDigits: semCentavos ? 0 : 2,
  })
    .format(v)
    .replace(/ /g, " ");
}

/** "R$ 22 cada" para kits; vazio quando nao e kit. */
export function precoPorUnidade(titulo: string, preco: number): string {
  const n = quantidadeDoKit(titulo);
  if (!n || !(preco > 0)) return "";
  const cada = preco / n;
  if (cada < 0.5) return "";
  return `${reais(cada)} cada`;
}

export interface Condicao {
  id: string;
  /** Item da lista no WhatsApp/Telegram. */
  longo: string;
  /** Versao curta para o X ("cupom X + pix + app"). */
  curto: string;
}

/**
 * O que a pessoa precisa fazer para pagar o preco anunciado, lido do texto da fonte.
 * A ordem e a do checkout: cupom, programe e poupe, forma de pagamento, onde comprar.
 */
export function condicoesDaOferta(textoFonte: string | null | undefined, cupom: string, noPix: boolean): Condicao[] {
  const t = normalizar(textoFonte || "");
  const lista: Condicao[] = [];
  if (cupom) lista.push({ id: "cupom", longo: `use o cupom \`${cupom}\``, curto: `cupom ${cupom}` });
  if (/(aplique|ative|ativar|aplicar|resgate|resgatar)\s+o?\s*cupom[^\n]{0,30}\b(no|do)\s+anuncio|cupom\s+(no|do)\s+anuncio/.test(t)) {
    lista.push({ id: "cupom_anuncio", longo: "ative o cupom do anúncio (embaixo do preço)", curto: "cupom do anúncio" });
  }
  if (/programe\s+e\s+poupe/.test(t)) {
    lista.push({ id: "programe", longo: "escolha \"programe e poupe\" (dá pra cancelar depois)", curto: "programe e poupe" });
  }
  if (/cart[a]o\s+(do\s+)?mercado\s+pago/.test(t)) {
    lista.push({ id: "cartao_mp", longo: "pague com cartão mercado pago", curto: "cartão mercado pago" });
  }
  if (noPix) lista.push({ id: "pix", longo: "pague no pix", curto: "pix" });
  if (/(exclusiv\w*|so|somente|apenas)\s+(no|pelo|do)\s+(app|aplicativo)\b|\bpelo\s+(app|aplicativo)\b|\boferta\s+(no|do)\s+app\b/.test(t)) {
    lista.push({ id: "app", longo: "compre pelo app", curto: "app" });
  }
  if (/(exclusiv\w*|so|somente|apenas|membros|assinantes)\s+(pra\s+|para\s+)?(o\s+)?prime\b|\bprime\s+exclusiv/.test(t)) {
    lista.push({ id: "prime", longo: "oferta pra membros prime", curto: "prime" });
  }
  if (/(desconto|valor|preco)\s+(aparece|cai|vem|so\s+aparece)\s+(no|na)\s+(carrinho|finalizacao|pagamento)|desconto\s+na\s+finalizacao/.test(t)) {
    lista.push({ id: "carrinho", longo: "o desconto aparece no carrinho", curto: "desconto no carrinho" });
  }
  return lista;
}

/**
 * Bloco de condicoes no WhatsApp/Telegram:
 * - 1 passo: vazio (a linha simples do cupom ou "no pix" ja resolve)
 * - 2 passos com cupom: 1 linha enxuta ("🎟️ cupom `X` + pix") sem repetir texto
 * - 3+ passos (ou 2 sem cupom): lista "📋 pra chegar no valor:"
 */
export function blocoChegarNoValor(condicoes: Condicao[]): string {
  if (condicoes.length < 2) return "";
  if (condicoes.length === 2 && condicoes[0].id === "cupom") {
    const codigo = condicoes[0].curto.replace(/^cupom\s+/i, "");
    return `🎟️ cupom \`${codigo}\` + ${condicoes[1].curto}`;
  }
  return ["📋 pra chegar no valor:", ...condicoes.map((c) => `• ${c.longo}`)].join("\n");
}

/** Linha curta para o X: "pra chegar no valor: cupom X + pix + app". */
export function linhaChegarNoValor(condicoes: Condicao[]): string {
  if (condicoes.length < 2) return "";
  return `pra chegar no valor: ${condicoes.map((c) => c.curto).join(" + ")}`;
}
