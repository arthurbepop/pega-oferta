/**
 * Fork (09/12/2026): BUG (erro de preco) que o La Promotion e o EconoMister postam sai na hora,
 * junto com o post deles: sem fila, sem intervalo, sem ritmo do dia, sem nota e sem nicho.
 *
 * Formatos vistos nos dois canais:
 * - "🔥 BUG - Kit 04 Pneus Aro 14 ... Preço: R$ 240 + link"      (produto com preco)
 * - "Whey Isolado ... R$ 19 + link + BUG"                        (BUG no fim)
 * - "🔥 Loja com BUG em Bikes + link" / "Bug Loja Shopee + link"  (loja inteira, sem preco)
 * - "BUG" sozinho, logo depois de um post                       (marca o post anterior)
 *
 * Modulo puro (sem banco e sem rede): tests/bug-alerta.test.mjs.
 */

/** Canais de onde o BUG sai na hora (nome do canal no t.me, minusculo). */
export const CANAIS_DE_BUG = ["lapromotion", "economister"];

/** Esses canais sao lidos a cada 3s quando saudáveis (os outros, a cada 60s). */
export const INTERVALO_LEITURA_BUG_MS = 3_000;

export function esperaLeitura(falhas: number, retryAfter?: string | null): number {
  const espera = INTERVALO_LEITURA_BUG_MS * 2 ** Math.min(6, falhas);
  const retry = Number(retryAfter) * 1000 || Date.parse(retryAfter || "") - Date.now();
  return Math.max(espera, retry || 0);
}

// Tetos conservadores em reais. Sem histórico, exigir família/modelo no título.
// O texto após o título pode conter palavras-chave de outra promoção.
function tetoEletronico(t: string): number {
  const titulo = t.trim().split(/\r?\n|r\$/, 1)[0].replace(/^[^\p{L}\d]+/u, "").trim();
  if (/\b(?:usad[oa]s?|seminov[oa]|semi[- ]nov[oa]|recondicionad[oa]|refurbished|renovad[oa]|vitrine|mostruario|outlet|open box|replica|clone|miniatura|brinquedo|infantil|sucata|avaria\w*|trincad[oa]|bloquead[oa]|inoperante|quebrad[oa]|sem funcionar|nao liga|para retirar pecas|sem garantia|com marcas|segunda mao)\b/.test(t)) return 0;
  if (/\b(?:reposicao|compativel|acessorios?|capinha|case|estojo|bateria avulsa|modulo|carcaca|dobradica|flat|painel para|tela original|tela compativel|tela completa|lcd para|frontal|refil|bolsa|mochila|carregador|fonte|teclado|mouse|hub|dock|base(?! ajustavel)|protetor|vidro|display de|lente|tampa|conector|bateria para|substituicao|flex|skin|adesivo|cooler|ventoinha|fone|headset|manual|seguro|garantia estendida|locacao)\b/.test(t)) return 0;
  if (/\b(?:gamepad|joystick|dualsense|joy[- ]?con|volante|jogos?|games?(?! mode)|game pass|gift card|cartao|credito|midia|conta|licenca|dlc|fifa|mario kart)\b/.test(t)) return 0;
  if (/^(?:smart\s+)?(?:tv|televisao)\b/.test(titulo) && /\b(?:3[2-9]|[4-9]\d)\s*(?:["”″]|pol|polegadas)/.test(titulo)) return 150;
  if (/^monitor\b/.test(titulo) && /\b(?:2[1-9]|3\d|4\d)(?:[.,]\d+)?\s*(?:["”″]|''|pol|(?=\s.*\d{2,3}\s*hz\b))/.test(titulo)
      && /\b(?:ips|oled|va|full hd|fhd|qhd|4k|\d{2,3}\s*hz|hdmi)\b/.test(titulo)) return 79;
  const modelo = titulo.replace(/^(?:celular|smartphone|tablet|console)\s+/, "");
  const memoria = /\b(?:64|128|256|512)\s*gb\b|\b[12]\s*tb\b/.test(modelo);
  if (/^(?:apple )?iphone (?:1[1-9][e]?|se)\b/.test(modelo) && memoria) return 199;
  if (/^(?:apple )?ipad (?:air|pro|mini|\d+)\b/.test(modelo) && (memoria || /\bm[1-9]\b/.test(modelo))) return 149;
  if (/^(?:(?:samsung )?galaxy tab |(?:xiaomi |redmi |honor )?pad |lenovo tab )\w*\d/.test(modelo) && memoria) return 89;
  if (/^(?:(?:samsung )?galaxy (?:[asfm]\d{2}|z (?:flip|fold)\s*\d)|(?:motorola )?(?:moto |edge )\w*\d|(?:xiaomi )?(?:redmi |poco |xiaomi )(?:note )?\w*\d|realme \w*\d)/.test(modelo)
      && (memoria || /\b(?:redmi note \d+|5g)\b/.test(modelo)) && !/\b(?:bateria|tela para)\b/.test(titulo)) return 99;
  if (/^(?:apple )?macbook (?:air|pro)\b.*\bm[1-9]\b/.test(titulo)) return 249;
  if (/^(?:notebook|laptop)\b/.test(titulo) && /\b(?:acer|asus|dell|samsung|lenovo|vaio|positivo|hp|avell|lg|gigabyte|msi)\b/.test(titulo)
      && /\b(?:ryzen\s*[3579]|core\s*(?:ultra\s*)?i?[3579]|i[3579][ -]\d+\w*|intel n\d{3}|celeron|snapdragon)\b/.test(titulo)) return 249;
  // Tolerar somente qualificadores do hardware, para não promover um título de jogo.
  const consoleNome = modelo.replace(/^(sony|microsoft) /, "");
  if (/^(?:playstation\s*5|ps5|xbox series [sx])\b(?:[\s,()-]+(?:slim|pro|edicao|digital|standard|branco|preto|com leitor|[12]\s*tb|(?:512|825)\s*gb|ps5))*$/.test(consoleNome)
      && (titulo.startsWith("console ") || memoria || /\b(?:slim|pro|series [sx])\b/.test(consoleNome))) return 249;
  if (/^nintendo switch (?:2|oled|lite)(?: (?:modelo internacional|neon|branco|cinza|(?:32|64|256)\s*gb))*$/.test(consoleNome)) return 149;
  return 0;
}

/** Sem a palavra BUG, só promover preço total inequívoco nas duas fontes autorizadas. */
export function bugImplicito(canal: string, texto: string, preco: number, anteriores: number[] = []): boolean {
  if (!canalDeBug(canal) || !temLink(texto) || !(preco > 0)) return false;
  const t = semLinks(texto).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\br\$\s*\d+,\d{3,}(?:\D|$)|\br\$\s*[\d.,]+\s*(?:mil\b|k\b|\/\s*mes|x\s*\d+)|\b(?:pix de volta|cupom no valor|valor do cupom|economize|custo mensal|recorrente|financiamento|consorcio)\b/.test(t)) return false;
  const valores = [...t.matchAll(/r\$\s*([\d.]+(?:,\d{1,2})?)/g)];
  if (valores.length !== 1 || Number(valores[0][1].replace(/\./g, "").replace(",", ".")) !== preco) return false;
  if (/\b(entrada|parcela[s]?|mensal|assinatura|cashback|aluguel|a partir de|desconto|off|vale|sorteio|frete(?! gratis))\b/.test(t)) return false;
  if (/\b(controle|suporte|capa|pelicula|cabo|antena|peca|placa|reparo|defeito|quebrad[oa]|tv box|stick|conversor|adaptador)\b/.test(t)) return false;
  if (/\b(?:esgotad[oa]|encerrad[oa]|acabou|indisponivel|plano|fidelidade|portabilidade|troca|por mes|mensalidade|cupom de|ganhe|resgate de)\b|\/mes\b|\d+\s*(?:x|vezes)\s*(?:de\s*)?[:=-]?\s*r\$/.test(t)) return false;
  if ((texto.match(/https?:\/\/\S+/gi) || []).length !== 1) return false;
  return (preco <= 249 && preco <= tetoEletronico(t)) || (anteriores.length >= 2 && preco <= Math.min(...anteriores) / 4);
}

/** "BUG" sozinho vale para o post anterior do mesmo canal se ele saiu ate este tempo antes. */
export const JANELA_MARCA_BUG_MS = 5 * 60_000;

/** Primeira linha da mensagem de BUG nos nossos canais. */
export const PREFIXO_BUG = "🚨 *possível bug de preço!* corre antes que arrumem\n\n";

export function canalDeBug(canal: string | null | undefined): boolean {
  return CANAIS_DE_BUG.includes((canal || "").toLowerCase());
}

function semLinks(texto: string): string {
  return (texto || "").replace(/https?:\/\/\S+/gi, " ");
}

function temLink(texto: string): boolean {
  return /https?:\/\/\S+/i.test(texto || "");
}

/** O texto fala em BUG (palavra inteira, fora dos links)? "Bugatti" e "debug" nao contam. */
export function falaEmBug(texto: string): boolean {
  return /(^|[^a-z0-9])bugs?([^a-z0-9]|$)/i.test(semLinks(texto));
}

/** Post de BUG com link (produto ou loja). */
export function ehPostDeBug(texto: string): boolean {
  return temLink(texto) && falaEmBug(texto);
}

/** Post que e so a palavra BUG (com emoji ou exclamacao): marca o post anterior. */
export function ehSoMarcaDeBug(texto: string): boolean {
  if (temLink(texto)) return false;
  const limpo = (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z]/gi, "")
    .toLowerCase();
  return limpo === "bug" || limpo === "bugs";
}

/** Titulo sem o "BUG -" da fonte (a nossa mensagem ja abre avisando que e bug). */
export function tituloSemBug(titulo: string): string {
  const limpo = (titulo || "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/^(regional\s*\/\s*)?bugs?\s*[-–—:|]\s*/i, "")
    .replace(/^caiu\s+r\$\s*[\d.,]+\s*[-–—:|]\s*/i, "")
    .replace(/\s*[-–—]\s*bugs?\s*$/i, "")
    .trim();
  return limpo || (titulo || "").trim();
}

/** Linha que descreve um BUG de loja inteira ("Loja com BUG em Bikes"), sem emoji. */
export function linhaDoAlerta(texto: string): string {
  const linha =
    semLinks(texto)
      .split("\n")
      .map((l) => l.replace(/^[^\p{L}\p{N}]+/u, "").trim())
      .find((l) => l && falaEmBug(l)) || "Loja com bug de preço";
  return linha.slice(0, 120);
}

/** Mensagem do BUG de loja inteira (sem produto e sem preco): o link vai trocado por destino. */
export function mensagemAlertaDeLoja(texto: string, link: string): string {
  return `${linhaDoAlerta(texto).toLowerCase()}\n\n👉 garimpa aqui: ${link}`;
}

/**
 * Quais posts novos sao BUG. Recebe todos os posts da pagina (do mais antigo ao mais novo) e os
 * ids que ainda nao foram processados; devolve os ids que devem sair como BUG, inclusive o post
 * anterior a um "BUG" sozinho. Ids antigos (ja processados) voltam em `anterioresJaLidos`.
 */
export function postsDeBug(
  posts: Array<{ id: number; texto: string; data?: string }>,
  idsNovos: Set<number>
): { bug: Set<number>; anterioresJaLidos: number[] } {
  const bug = new Set<number>();
  const anterioresJaLidos: number[] = [];
  const ordenados = [...posts].sort((a, b) => a.id - b.id);
  for (let i = 0; i < ordenados.length; i++) {
    const p = ordenados[i];
    if (!idsNovos.has(p.id)) continue;
    if (ehPostDeBug(p.texto)) {
      bug.add(p.id);
      continue;
    }
    if (ehSoMarcaDeBug(p.texto)) {
      const anterior = ordenados
        .slice(0, i)
        .reverse()
        .find((a) => !ehSoMarcaDeBug(a.texto));
      if (!anterior) continue;
      const pd = Date.parse(p.data || "");
      const ad = Date.parse(anterior.data || "");
      if (Number.isFinite(pd) && Number.isFinite(ad) && pd - ad > JANELA_MARCA_BUG_MS) continue;
      if (idsNovos.has(anterior.id)) bug.add(anterior.id);
      else anterioresJaLidos.push(anterior.id);
    }
  }
  return { bug, anterioresJaLidos };
}
