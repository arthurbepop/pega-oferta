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

/** Sem a palavra BUG, só promover preço total inequívoco nas duas fontes autorizadas. */
export function bugImplicito(canal: string, texto: string, preco: number, anteriores: number[] = []): boolean {
  if (!canalDeBug(canal) || !temLink(texto) || !(preco > 0)) return false;
  const t = semLinks(texto).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const valores = [...t.matchAll(/r\$\s*([\d.]+(?:,\d{1,2})?)/g)];
  if (valores.length !== 1 || Number(valores[0][1].replace(/\./g, "").replace(",", ".")) !== preco) return false;
  if (/\b(entrada|parcela[s]?|mensal|assinatura|cashback|aluguel|a partir de|desconto|off|vale|sorteio|frete(?! gratis))\b|\d+\s*x\s*(?:de\s*)?r\$/.test(t)) return false;
  if (/\b(controle|suporte|capa|pelicula|cabo|antena|peca|placa|reparo|defeito|quebrad[oa]|tv box|stick|conversor|adaptador)\b/.test(t)) return false;
  const tv = /^[^\p{L}\d]*(?:smart\s+)?(?:tv|televisao)\b/u.test(t)
    && /\b(?:3[2-9]|[4-9]\d)\s*(?:["”″]|pol|polegadas)/.test(t);
  return (tv && preco <= 150) || (anteriores.length >= 2 && preco <= Math.min(...anteriores) / 4);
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
