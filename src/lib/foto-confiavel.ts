/**
 * Fork: a foto que a fonte mandou e mesmo do produto? Modulo puro (sem imports) para os testes.
 *
 * Caso real (08/12): a fonte mandou o perfume Natura Evolutio com a foto da cadeira de escritorio
 * que ela tinha postado 8 minutos antes (mesmo ID de foto do ML) e um endereco quebrado
 * ("...-AB{sanitized_title}.webp"). O post saiu no grupo de perfumes com uma cadeira.
 */

/** Endereco com pedaco de template nao preenchido ({sanitized_title}, %7B...%7D). */
export function fotoComTemplate(url: string): boolean {
  return /[{}]|%7B|%7D/i.test(url || "");
}

/** ID da foto no CDN do Mercado Livre (ex.: 905570-MLA95700627584), ou "" se nao for foto do ML. */
export function idDaFotoML(url: string): string {
  const m = (url || "").match(/(\d{5,7}-ML[A-Z]{1,3}\d{6,})/);
  return m ? m[1] : "";
}

const VAZIAS = new Set(["para", "com", "sem", "kit", "de", "da", "do", "das", "dos", "the", "and", "por", "em", "ml", "cm", "un"]);
function palavras(titulo: string): Set<string> {
  return new Set(
    (titulo || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((p) => p.length >= 3 && !VAZIAS.has(p) && !/^\d+$/.test(p))
  );
}

/** Os dois titulos falam do mesmo produto? (pelo menos 2 palavras em comum, ou 1 se um deles for curto) */
export function mesmoProduto(a: string, b: string): boolean {
  const pa = palavras(a);
  const pb = palavras(b);
  let iguais = 0;
  for (const p of pa) if (pb.has(p)) iguais++;
  const minimo = Math.min(pa.size, pb.size) <= 2 ? 1 : 2;
  return iguais >= minimo;
}
