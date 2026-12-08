/**
 * Texto da oferta para cada rede do Buffer. Sem dependencias para poder ser testado
 * direto (tests/texto-redes.test.mjs).
 */

export interface OfertaTexto {
  titulo: string;
  preco: number;
  desconto_pct: number | null;
  cupom: string;
  url_afiliado: string;
  /** Fork: gancho do dois pila ("sua coluna agradece 🪑"). Com ele, o post sai na voz da marca. */
  gancho?: string;
}

/**
 * Tira a marcacao do WhatsApp (*negrito*, _italico_, ~riscado~) para as outras redes.
 * Os links ficam intactos: "matt_word=x&matt_tool=y" tem "_" e e a tag de afiliado.
 */
export function semMarcacao(texto: string): string {
  return texto
    .split(/(https?:\/\/\S+)/i)
    .map((parte, i) => (i % 2 === 1 ? parte : parte.replace(/([*_~])(\S(?:[^\n]*?\S)?)\1/g, "$2")))
    .join("");
}

/** Fork: como no WhatsApp, sem centavos a partir de R$ 100 ou em valor redondo. */
function reaisCurto(v: number) {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: semCentavos ? 0 : 2, maximumFractionDigits: semCentavos ? 0 : 2 })
    .format(v)
    .replace(/\u00a0/g, " ");
}

function reais(v: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v).replace(/ /g, " ");
}

/** Texto curto para redes com limite apertado. tamanhoLink: quanto o link conta (no X, sempre 23). */
export function textoCurto(oferta: OfertaTexto, limite: number, tamanhoLink: number): string {
  const cupom = oferta.cupom ? ` · cupom ${oferta.cupom}` : "";
  const desconto = oferta.desconto_pct ? ` (-${oferta.desconto_pct}%)` : "";
  // Fork: com gancho, a voz do dois pila (gancho, produto, preco, link); sem ele, o formato original
  const gancho = oferta.gancho?.trim();
  const inicio = gancho ? `${gancho}\n\n` : "🔥 ";
  const resto = gancho ? `\n${reaisCurto(oferta.preco)}${desconto}${cupom}\n👉 ` : `\n💰 ${reais(oferta.preco)}${desconto}${cupom}\n🛒 `;
  // emoji conta 2 em algumas redes, entao sobra folga
  const espacoTitulo = limite - tamanhoLink - [...resto].length - [...inicio].length - 4;
  const titulo =
    [...oferta.titulo].length > espacoTitulo
      ? `${[...oferta.titulo].slice(0, Math.max(10, espacoTitulo - 1)).join("").trim()}…`
      : oferta.titulo;
  return `${inicio}${titulo}${resto}${oferta.url_afiliado}`;
}

/**
 * Fork: no X, link no post derruba o alcance. O post principal sai sem link (gancho, produto,
 * preco) e o link vai numa resposta logo embaixo.
 */
export function threadX(oferta: OfertaTexto): { post: string; resposta: string } {
  const aviso = "\n👇 link na resposta";
  // "link" de tamanho 0: textoCurto reserva espaco para o aviso no lugar dele
  const corpo = textoCurto({ ...oferta, url_afiliado: "" }, 280 - [...aviso].length, 0).replace(/\n(👉|🛒) $/, "");
  return { post: `${corpo}${aviso}`, resposta: `👉 pega aqui: ${oferta.url_afiliado}` };
}

export function textoParaRede(rede: string, oferta: OfertaTexto, mensagem: string): string {
  if (rede === "twitter") return textoCurto(oferta, 280, 23);
  if (rede === "bluesky") return textoCurto(oferta, 300, oferta.url_afiliado.length);
  const limite = rede === "threads" || rede === "mastodon" ? 500 : 3000;
  const texto = semMarcacao(mensagem);
  return [...texto].length <= limite ? texto : textoCurto(oferta, limite, oferta.url_afiliado.length);
}
