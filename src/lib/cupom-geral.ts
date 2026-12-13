/**
 * Fork: reconhece post de "cupom geral" (sem produto) nas fontes, inclusive aviso antecipado
 * ("cupom 40% no ML as 17h", "em 5 minutos"), e monta os textos do dois pila.
 * Puro, sem banco nem rede: testado em tests/cupom-geral.test.mjs.
 */

// ---------- codigo de cupom no texto (usado tambem por lib/parser) ----------

/** Palavras que aparecem depois de "cupom"/"codigo" e nunca sao o codigo. */
export const NAO_E_CUPOM = new Set([
  "DE", "DO", "DA", "POR", "PARA", "COM", "LINK", "LOJA", "OFERTA", "GRATIS", "ABAIXO", "ACIMA", "AQUI",
  "AGORA", "HOJE", "NO", "NA", "EXCLUSIVO", "EXCLUSIVA", "PROMOCIONAL", "DESCONTO", "DISPONIVEL", "VALIDO",
  "ATIVO", "APLICADO", "AUTOMATICO", "CARRINHO", "SITE", "APP", "PAGINA", "PRODUTO", "FRETE", "CUPOM",
  "CUPONS", "CODIGO", "NOVO", "NOVA", "SECRETO", "SECRETA", "ESPECIAL", "MELI", "SHOPEE", "AMAZON",
]);

/**
 * O texto capturado tem cara de codigo de cupom? Codigo de verdade e escrito em maiusculas ou tem
 * numero (MELI20, VALE10). "use o cupom abaixo" nao vira o cupom ABAIXO.
 */
export function pareceCodigoCupom(bruto: string): boolean {
  const c = (bruto || "").trim();
  if (c.length < 4 || c.length > 22) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(c)) return false;
  if (NAO_E_CUPOM.has(c.toUpperCase())) return false;
  return /\d/.test(c) || c === c.toUpperCase();
}

export function extrairCupom(texto: string): string {
  const semUrls = texto.replace(/https?:\/\/\S+/gi, " ");
  const padroes = [
    /\b(?:cupom|c[oó]digo|use\s+o\s+cupom|aplicar)\s*[:\-]?\s*[`"'*]?([A-Za-z0-9_-]{4,22})[`"'*]?/gi,
    /🏷️?\s*(?:cupom:?\s*)?[`*]?([A-Z0-9]{5,18})\b/g,
  ];
  for (const r of padroes) {
    for (const m of semUrls.matchAll(r)) {
      if (m[1] && pareceCodigoCupom(m[1])) return m[1].toUpperCase();
    }
  }
  // Falou de cupom e tem um codigo em maiusculas com numero na mensagem (ex.: "codigo promocional VALE10")
  if (/\b(?:cupom|c[oó]digo)\b/i.test(semUrls)) {
    const m = semUrls.match(/\b([A-Z]{2,}\d+[A-Z0-9]*)\b/);
    if (m && pareceCodigoCupom(m[1])) return m[1];
  }
  return "";
}

// ---------- cupom geral ----------

export type LojaCupom = "mercadolivre" | "amazon" | "shopee" | "aliexpress";

export interface CupomGeral {
  loja: LojaCupom;
  codigo: string;
  percentual: number | null;
  valor_off: number | null;
  teto: number | null;
  minimo: number | null;
  /** "HH:MM" quando o post anuncia horario de liberacao. */
  hora: string | null;
  /** Minutos ate liberar ("em 5 minutos"). */
  em_minutos: number | null;
  /** O cupom e ativado na pagina (sem codigo para digitar). */
  na_pagina: boolean;
  /** Fork (10/12/2026): onde o cupom vale ("eletrônicos", "produtos selecionados"). null = loja toda ou nao informado. */
  categoria?: string | null;
  /** O post diz explicitamente que nao tem valor minimo ("sem minimo", "qualquer valor"). */
  sem_minimo?: boolean;
}

// ---------- categoria do cupom ----------

/** Termo no post (sem acento, minusculo) -> como aparece no texto do dois pila. */
const CATEGORIAS: Array<[RegExp, string]> = [
  [/\beletronicos?\b/, "eletrônicos"],
  [/\bcelulares?\b|\bsmartphones?\b/, "celulares"],
  [/\binformatica\b/, "informática"],
  [/\bgames?\b|\bgamer\b|\bvideo ?games?\b/, "games"],
  [/\beletrodomesticos?\b/, "eletrodomésticos"],
  [/\beletroportateis\b/, "eletroportáteis"],
  [/\bperfum(e|es|aria)\b/, "perfumes"],
  [/\bbeleza\b|\bcosmeticos?\b/, "beleza"],
  [/\bmoda\b|\broupas?\b|\bcalcados?\b|\btenis\b/, "moda"],
  [/\bsupermercado\b|\bmercado\b(?! ?livre| ?pago)/, "supermercado"],
  [/\bcasa\b(?! e )|\bdecoracao\b|\bmoveis\b/, "casa"],
  [/\besportes?\b|\bfitness\b|\bsuplementos?\b/, "esportes e fitness"],
  [/\bbrinquedos?\b/, "brinquedos"],
  [/\blivros?\b/, "livros"],
  [/\bpet ?shop\b|\bpets?\b/, "pet"],
  [/\bferramentas?\b/, "ferramentas"],
  [/\bautomotivo\b|\bautopecas\b/, "automotivo"],
  [/\binternaciona(l|is)\b|\bimportados? da china\b/, "itens internacionais"],
  [/\blojas? oficia(l|is)\b/, "lojas oficiais"],
  [/\bshopee choice\b/, "shopee choice"],
  [/\b(produtos|itens) selecionados\b|\bselecionad[oa]s\b/, "produtos selecionados"],
  [/\bem todo (?:o )?(?:site|app)\b|\bloja (?:toda|inteira)\b|\bsitewide\b/, "todo o site"],
];

/** Le em que categoria o cupom vale. Ignora links e o nome da loja. */
export function categoriaDoCupom(texto: string): string | null {
  const t = semAcento((texto || "").replace(/https?:\/\/\S+/gi, " "));
  // "valido para: celulares e acessorios", "categoria: games" -> usa o que veio escrito, se for curto
  const livre = t.match(/(?:valid[oa]s?\s*(?:para|em|nos?|nas?)|categoria|categorias|so\s*(?:para|em))\s*:?\s*([a-z][a-z ,&e]{2,40}?)(?:\.|!|\n|$| acima| a partir| em compras| limitad| ate r\$| min)/);
  if (livre) {
    const achada = CATEGORIAS.find(([r]) => r.test(livre[1]));
    if (achada) return achada[1];
  }
  for (const [r, nome] of CATEGORIAS) if (r.test(t)) return nome;
  return null;
}

const NOME_LOJA: Record<LojaCupom, string> = {
  mercadolivre: "mercado livre",
  amazon: "amazon",
  shopee: "shopee",
  aliexpress: "aliexpress",
};

export function nomeDaLoja(l: LojaCupom): string {
  return NOME_LOJA[l];
}

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function numero(t: string | undefined): number | null {
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function lojaDoTexto(texto: string): LojaCupom | null {
  const t = semAcento(texto);
  if (/mercado ?livre|\bmeli\b|mercadoli[vb]re\.com|meli\.la/.test(t)) return "mercadolivre";
  if (/shopee|shope\.ee|shp\.ee/.test(t)) return "shopee";
  if (/aliexpress|\baliex/.test(t)) return "aliexpress";
  if (/amazon|amzn\.|link\.amazon/.test(t)) return "amazon";
  return null;
}

/** Link que aponta para um produto especifico (ai e oferta com cupom, nao cupom geral). */
function temLinkDeProduto(texto: string): boolean {
  return /amazon\.com(\.br)?\/(?:[^\s]*\/)?(?:dp|gp\/product)\/|mercadoli[vb]re\.com\.br\/[^\s]*(?:\/p\/MLB|MLB-\d)|produto\.mercadolivre|shopee\.com\.br\/[^\s]*-i\.\d+\.\d+|aliexpress\.com\/item\//i.test(
    texto
  );
}

/** Linha de produto com preco ("Telha PVC - R$ 85,37", "por R$ 199"). */
function temPrecoDeProduto(texto: string): boolean {
  return texto.split("\n").some((linha) => {
    const l = semAcento(linha);
    if (!/r\$\s*\d/.test(l)) return false;
    // Preco que descreve o cupom nao conta
    if (/(desconto|off|limitad|acima de|a partir de|minimo|ate r\$|max|teto|compras? de|pedidos? de)/.test(l)) return false;
    return /(\s-\s*r\$|por\s+r\$|^\s*r\$|💰|pix)/.test(l);
  });
}

/**
 * Le o post e devolve o cupom geral, ou null se nao for (oferta de produto, recado, outra loja).
 * `agora` so serve para testes.
 */
/** Fork: acima disso, nao e cupom geral (e leitura errada). */
export const PERCENTUAL_MAXIMO = 60;
/** Fork: cupom em reais acima disso tambem e leitura errada (ex.: preco do produto). */
export const VALOR_OFF_MAXIMO = 500;

export function analisarCupomGeral(texto: string): CupomGeral | null {
  const bruto = (texto || "").trim();
  if (!bruto) return null;
  const t = semAcento(bruto);
  if (!/\bcupo(m|ns)\b/.test(t)) return null;
  if (temLinkDeProduto(bruto) || temPrecoDeProduto(bruto)) return null;
  const loja = lojaDoTexto(bruto);
  if (!loja) return null;

  // Fork: a porcentagem precisa estar ligada ao cupom ("45% off", "cupom 40%", "desconto de 10%").
  // Antes valia a primeira "%" do post inteiro: saiu "cupom de 99% off" e "75% off" (08/12/2026)
  const percentual = numero(
    (
      t.match(/(\d{1,2})\s*%\s*(?:de\s*)?(?:off|desconto)/) ||
      t.match(/\bcupo(?:m|ns)\s*(?:de\s*)?(\d{1,2})\s*%/) ||
      t.match(/\bdesconto\s*de\s*(\d{1,2})\s*%/)
    )?.[1]
  );
  // Cupom geral de loja acima de 60% nao existe na pratica: e erro de leitura (desconto de produto, "99% aprovado")
  if (percentual && percentual > PERCENTUAL_MAXIMO) return null;
  const teto = numero(
    t.match(/(?:limitad[oa]|limite|maximo|max\.?|teto|ate)\s*(?:a|de)?\s*r\$\s*([\d.,]+)\s*(?:de desconto|off)?/)?.[1]
  );
  const valorOff = percentual
    ? null
    : numero(t.match(/r\$\s*([\d.,]+)\s*(?:de desconto|off|de volta)/)?.[1]);
  // Fork (10/12/2026): mais jeitos de escrever o minimo ("compra minima: R$ 899", "valor minimo R$899",
  // "acima de 899", "R$ 80 off em R$ 899")
  // 13/12/2026: abreviado ("min.", "mín:"), barra ("R$100 OFF / R$1.299"), sem R$ ("compras de 1299"),
  // "gastando R$ 999", "+R$ 899". Sem nenhum desses, o cupom nao sai (ver temCondicaoDeUso).
  const minimo = numero(
    (
      t.match(/(?:acima de|a partir de|compras? (?:acima )?de|pedidos? (?:acima )?de|minimo de)\s*\+?\s*r\$\s*([\d.,]+)/) ||
      t.match(/(?:compra|pedido|valor|gasto)s?\s*min(?:im[oa]s?|\.)?\s*(?:de)?\s*:?\s*(?:r\$)?\s*([\d.,]+)/) ||
      t.match(/\bminimo\s*:?\s*(?:de\s*)?(?:r\$)?\s*([\d.,]+)/) ||
      t.match(/\bmin\.?\s*:?\s*(?:de\s*)?r\$\s*([\d.,]+)/) ||
      t.match(/(?:gastando|carrinho de|compras? (?:a partir|acima) de)\s*\+?\s*(?:r\$)?\s*([\d.,]{3,})/) ||
      t.match(/(?:acima de|a partir de)\s*([\d.,]{2,})\b/) ||
      t.match(/r\$\s*[\d.,]+\s*off\s*(?:em|nas?|nos?)\s*(?:compras?\s*(?:acima\s*)?(?:de)?\s*)?\+?\s*(?:r\$)?\s*([\d.,]{3,})/) ||
      t.match(/r\$\s*[\d.,]+\s*off\s*\/\s*(?:r\$)?\s*([\d.,]{3,})/) ||
      t.match(/compras?\s*\+\s*r\$\s*([\d.,]+)/) ||
      // "12% OFF em R$ 129" / "R$ 20 OFF em R$ 99" (Fraguas84)
      t.match(/(?:%|\d)\s*off\s*(?:em|nas?|nos?)\s*(?:compras?\s*(?:acima\s*)?(?:de\s*)?)?r\$\s*([\d.,]+)/)
    )?.[1]
  );
  const semMinimo = !minimo && /\bsem (?:valor |pedido |compra )?minimo\b|\bqualquer valor\b|\bnao (?:tem|exige) (?:valor )?minimo\b/.test(t);
  if (!percentual && !valorOff) return null;
  if (valorOff && valorOff > VALOR_OFF_MAXIMO) return null;

  const mHora = t.match(/\bas\s*(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b/) || t.match(/\b(\d{1,2})h(\d{2})?\b/);
  let hora: string | null = null;
  if (/meia[- ]?noite/.test(t)) hora = "00:00";
  else if (mHora) {
    const h = Number(mHora[1]);
    const m = Number(mHora[2] || 0);
    if (h <= 23 && m <= 59) hora = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  const emMin = numero(t.match(/em\s*(\d{1,2})\s*min/)?.[1]);

  return {
    loja,
    codigo: extrairCupom(bruto),
    percentual,
    valor_off: valorOff,
    teto,
    minimo,
    hora,
    em_minutos: emMin,
    na_pagina: /(ativ|resgat|peg)(a|ar|e)\s+(o\s+)?cupom|na pagina|no site|cupom no site/.test(t),
    categoria: categoriaDoCupom(bruto),
    sem_minimo: semMinimo,
  };
}

/**
 * O cupom diz como usar? (minimo, categoria, "sem minimo" explicito, ou teto de um cupom em %).
 * Sem isso o post nao sai: cupom sem condicao confunde quem chega no carrinho e nao consegue aplicar.
 */
export function temCondicaoDeUso(c: CupomGeral): boolean {
  return Boolean(c.minimo || c.categoria || c.sem_minimo || (c.percentual && c.teto));
}

function reais(v: number): string {
  return `R$ ${Number.isInteger(v) ? v : v.toFixed(2).replace(".", ",")}`;
}

/** "40% off (até R$ 40)" ou "R$ 30 off". */
export function resumoDoCupom(c: CupomGeral): string {
  const base = c.percentual ? `${c.percentual}% off` : `${reais(c.valor_off || 0)} off`;
  const teto = c.teto && c.percentual ? ` (até ${reais(c.teto)})` : "";
  return `${base}${teto}`;
}

/** Cupom realmente forte (30%+ off, ou R$ 100+ com >=25% real, ou R$ 50+ com >=30% real): pode sair fora da janela. */
export function ehCupomMuitoBom(c: CupomGeral): boolean {
  if (c.percentual && c.percentual >= 30) return true;
  if (c.valor_off) {
    if (c.valor_off >= 100 && (!c.minimo || c.valor_off / c.minimo >= 0.25)) return true;
    if (c.valor_off >= 50 && c.minimo && c.valor_off / c.minimo >= 0.3) return true;
  }
  return false;
}

/** Chave para nao postar o mesmo cupom duas vezes (fontes diferentes, aviso e liberacao). */
export function chaveDoCupom(c: CupomGeral): string {
  const base = [c.loja, c.percentual || "", c.valor_off || "", c.teto || "", c.minimo || ""].join(":");
  return c.categoria ? `${base}:${c.categoria}` : base;
}

/** Linhas de condicao: minimo e categoria ("em compras a partir de R$ 899" / "válido em eletrônicos"). */
function condicoesDoCupom(c: CupomGeral): string {
  const linhas: string[] = [];
  if (c.minimo) linhas.push(`em compras a partir de ${reais(c.minimo)}`);
  else if (c.sem_minimo) linhas.push("sem valor mínimo");
  if (c.categoria) linhas.push(`válido em ${c.categoria}`);
  return linhas.length ? `\n${linhas.join("\n")}` : "";
}

/** `hora`: "HH:MM" da liberacao. Com `c.em_minutos`, o aviso diz "em N minutos". */
export function textoAvisoCupom(c: CupomGeral, hora: string): string {
  const quando = c.em_minutos
    ? `em ${c.em_minutos} minuto${c.em_minutos > 1 ? "s" : ""}`
    : hora === "00:00"
      ? "à meia-noite"
      : `às ${hora.replace(/:00$/, "h").replace(":", "h")}`;
  const minimo = condicoesDoCupom(c);
  return `⏰ *${quando}: cupom de ${resumoDoCupom(c)} no ${nomeDaLoja(c.loja)}*${minimo}\n\nprepara o carrinho que a gente posta aqui na hora 👀`;
}

export function textoCupom(c: CupomGeral, link: string): string {
  const minimo = condicoesDoCupom(c);
  const codigo = c.codigo ? `\n\ncódigo: *${c.codigo}*` : "\n\nativa o cupom direto na página";
  const acao = c.codigo ? "👉 usa aqui" : "👉 ativa aqui";
  return `🎟️ *cupom no ${nomeDaLoja(c.loja)}: ${resumoDoCupom(c)}*${minimo}${codigo}\n${acao}: ${link}\n\n_cupom costuma acabar rápido_`;
}
