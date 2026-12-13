/**
 * Leitura do preco escrito na mensagem da oferta. Sem dependencias para poder ser testado
 * direto com `npm test` (tests/preco.test.mjs).
 */

export function parseNumeroBR(str: string): number {
  const raw = str.trim().replace(/[^\d.,]/g, "");
  if (!raw) return 0;
  // Formato BR com virgula decimal: "1.299,90" ou "15,9"
  if (/,\d{1,2}$/.test(raw)) {
    const n = Number(raw.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  // Formato com ponto decimal: "15.90" ou "299.9" (1 ou 2 digitos finais; nao e milhar "1.299")
  if (/\.\d{1,2}$/.test(raw) && !/\.\d{3}/.test(raw)) {
    const n = Number(raw.replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  const limpo = raw.replace(/\./g, "").replace(",", ".");
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Frete: o valor que vem depois de "frete" na MESMA linha, com ate 12 palavras no meio
 * ("frete R$ 15", "frete: R$ 15", "frete a partir de R$ 12", "frete para o Rio de Janeiro R$ 15",
 * "frete para SP: a partir de R$ 15"). Dois-pontos e traco entre as palavras valem; virgula,
 * ponto, "!" e "|" fecham a frase ("Frete rapido, por R$ 99" e o preco). Nunca leva o valor da
 * linha de baixo nem frete gratis/incluso ("frete gratis por R$ 99" e o preco).
 */
const FRETE_GRATIS = /^(?:gr[aá]tis|gratuito|free|incluso|inclu[ií]do)$/i;
const RE_FRETE =
  /frete((?:(?:[ \t]*[:=\u2013-][ \t]*|[ \t]+)[A-Za-zÀ-ÿ0-9/]+){0,12})[ \t]*[:=\u2013-]?[ \t]*R\$\s*([\d.,]+)/gi;

/**
 * "por", "apenas", "so", "agora" e "hoje" anunciam o preco. Colados no frete ("frete por R$ 12")
 * ou depois de verbo ("frete sai por R$ 12") ainda falam do frete. Depois de outra palavra
 * ("frete Full por R$ 99", "frete Prime por R$ 99", "frete rapido por R$ 99") e o preco do produto.
 */
const ANUNCIA_PRECO = /^(?:por|apenas|s[oó]|agora|hoje)$/i;
const VERBO_DO_FRETE = /^(?:sai|saindo|fica|ficando|custa|custando|[eé]|est[aá]|vai|vem)$/i;

function falaDoFrete(meio: string): boolean {
  const palavras = meio.split(/[^A-Za-zÀ-ÿ0-9/]+/).filter(Boolean);
  if (palavras.some((p) => FRETE_GRATIS.test(p))) return false;
  return palavras.every(
    (p, i) => !ANUNCIA_PRECO.test(p) || i === 0 || VERBO_DO_FRETE.test(palavras[i - 1]) || ANUNCIA_PRECO.test(palavras[i - 1])
  );
}

/** Outros valores que nao sao o preco do produto: parcela, minimo de compra, cashback, cupom/desconto. */
const VALOR_QUE_NAO_E_PRECO = new RegExp(
  `(?:\\d{1,2}\\s*x\\s*(?:de\\s*)?|parcelas?\\s+de\\s*|acima\\s+de\\s*|compras?\\s+(?:a\\s+partir\\s+)?de\\s*|m[ií]nimo\\s+(?:de\\s*)?|cashback\\s+(?:de\\s+)?(?:at[eé]\\s+)?|economi[az]e?\\s+(?:de\\s+)?(?:at[eé]\\s+)?|desconto\\s+(?:de\\s+|:\\s*)?(?:at[eé]\\s+)?|cupom\\s+(?:de\\s+|:\\s*at[eé]\\s+)(?:at[eé]\\s+)?|b[oô]nus\\s+(?:de\\s+|:\\s*)?(?:at[eé]\\s+)?|(?:limite|teto|limitado\\s+a)\\s*(?:de\\s+|:\\s*)?(?:at[eé]\\s+)?|at[eé]\\s+)R\\$\\s*[\\d.,]+|R\\$\\s*[\\d.,]+\\s*(?:off\\b|de\\s+desconto\\b|de\\s+cashback\\b|em\\s+cashback\\b|de\\s+b[oô]nus\\b|de\\s+cr[eé]dito\\b)`,
  "gi"
);

const RE_VALOR = /R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i;

export function extrairPrecos(texto: string): {
  preco: number;
  precoAntigo: number | null;
  descontoPct: number | null;
} {
  const fretes: number[] = [];
  const semFrete = texto.replace(RE_FRETE, (inteiro, meio: string, valor: string, pos: number) => {
    if (!falaDoFrete(meio)) return inteiro;
    // "frete Full de R$ 149,90 por R$ 99,90": e o "de ... por" do produto, nao frete
    const depois = texto.slice(pos + inteiro.length);
    if (/(?:^|[^A-Za-zÀ-ÿ0-9])de$/i.test(meio) && /^[ \t]*~?[ \t]*\*?[ \t]*por\b/i.test(depois)) return inteiro;
    fretes.push(parseNumeroBR(valor));
    return " ";
  });
  const limpo = semFrete.replace(VALOR_QUE_NAO_E_PRECO, " ");
  const comDesconto = (preco: number, antigo: number | null) => ({
    preco,
    precoAntigo: antigo && antigo > preco ? antigo : null,
    descontoPct: antigo && antigo > preco ? Math.round(((antigo - preco) / antigo) * 100) : null,
  });

  // "De R$ X por R$ Y" escrito na mensagem vale mais que qualquer chute
  const dePor = limpo.match(
    new RegExp(`\\bde\\s*:?\\s*~?${RE_VALOR.source}~?[\\s\\S]{0,40}?\\bpor\\s*:?\\s*\\*?${RE_VALOR.source}`, "i")
  );
  if (dePor) {
    const antigo = parseNumeroBR(dePor[1]);
    const preco = parseNumeroBR(dePor[2]);
    if (preco > 0) return comDesconto(preco, antigo);
  }

  // Fork: "De: 562 | Por: R$287" (Clube do Rei): o preco antigo vem sem "R$". So vale quando
  // "de" inicia frase/linha ou traz ":"/"~" (evita confundir especificacao como "SSD de 512 por R$ 289")
  // e quando o antigo e maior que o atual (ate 90% de desconto).
  const deSemCifrao = limpo.match(
    new RegExp(
      `(?:(?:^|[\\r\\n|•—–\\-!?(\\[])\\s*\\bde\\s*:?\\s*~?|\\bde\\s*:\\s*~?|\\bde\\s+~)(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)~?\\s*[|/,-]?\\s*\\bpor\\s*:?\\s*\\*?${RE_VALOR.source}`,
      "i"
    )
  );
  if (deSemCifrao) {
    const antigo = parseNumeroBR(deSemCifrao[1]);
    const preco = parseNumeroBR(deSemCifrao[2]);
    if (preco > 0 && antigo > preco && preco >= antigo * 0.1) return comDesconto(preco, antigo);
  }

  const encontrados: number[] = [];
  for (const m of limpo.matchAll(new RegExp(RE_VALOR.source, "gi"))) {
    const val = parseNumeroBR(m[1]);
    if (val > 0) encontrados.push(val);
  }
  if (encontrados.length === 0) {
    // So sobrou valor lido como frete ("Fone com frete para todo o Brasil R$ 99,90"): uma
    // mensagem de oferta sem preco nenhum e bem mais rara que esse frete ser o preco.
    const unico = fretes.find((v) => v > 0);
    return unico ? comDesconto(unico, null) : { preco: 0, precoAntigo: null, descontoPct: null };
  }
  if (encontrados.length === 1) return comDesconto(encontrados[0], null);

  // Varios valores sem "de/por": o menor e o atual e o maior o antigo, mas so se for um desconto
  // plausivel (ate 90%). Diferenca maior que isso e outra coisa (ex.: valor de outro produto).
  const sorted = [...encontrados].sort((a, b) => a - b);
  const preco = sorted[0];
  const antigo = sorted[sorted.length - 1];
  return comDesconto(preco, antigo > preco && preco >= antigo * 0.1 ? antigo : null);
}

/**
 * Fork: o preco da oferta e o preco no Pix? Verdade quando uma linha que fala de Pix traz esse
 * mesmo valor ("R$ 854 no PIX com cupom", "R$ 767,15 PIX", "No Pix: R$ 170,90").
 */
export function precoNoPix(texto: string | null | undefined, preco: number): boolean {
  if (!texto || !(preco > 0)) return false;
  for (const linha of texto.split(/\r?\n/)) {
    if (!/\bpix\b/i.test(linha)) continue;
    for (const m of linha.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/gi)) {
      if (Math.abs(parseNumeroBR(m[1]) - preco) < 0.01) return true;
    }
  }
  return false;
}
