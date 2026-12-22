import { precoKgNatal } from "./natal";
import {
  converterLinkAfiliado,
  desencurtarUrl,
  extrairHashDedup,
  formatarMoeda,
  chegouNaLoja,
  NOMES_LOJAS,
  type LojaDetectada,
} from "./afiliado";
import { ganchoDeQueda } from "./repost-queda";
import type { Marca } from "./db";
import { extrairMetadadosUrl } from "./scraper-og";
import { finalizarLinkAfiliado, fotoProdutoShopee } from "./shopee-api";
import { extrairFotoProdutoMercadoLivre } from "./mercado-livre";
import { extrairPrecos, precoNoPix } from "./preco";
import { escolherGanchoEBotao, seloLojaOficial } from "./ganchos";
import { ganchosRecentes, registrarGancho } from "./ganchos-recentes";
import { ganchoIAGuardado, prepararGanchoIA } from "./gancho-ia";
import { blocoChegarNoValor, condicoesDaOferta, precoPorUnidade } from "./oferta-extras";
import { formatarTituloExibicao, indiceDoTitulo } from "./titulo-oferta";
export { seloLojaOficial };

/** Fork: preco sem centavos a partir de R$ 100 ("R$ 1.649") ou quando e redondo ("R$ 21"). */
function moedaCurta(v: number): string {
  const casas = v >= 100 || Number.isInteger(v) ? 0 : 2;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: casas, maximumFractionDigits: casas });
}


export { extrairPrecos };

export interface OfertaParseada {
  titulo: string;
  loja: LojaDetectada;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string;
  url_original: string;
  url_afiliado: string;
  imagem_url: string;
  convertido: boolean;
  hash_dedup: string;
  preview_mensagem: string;
}

import { extrairCupom, pareceCodigoCupom } from "./cupom-geral";
export { extrairCupom, pareceCodigoCupom };

/** Links que nunca sao da oferta: convite de grupo, rede social, etc. */
const HOST_NAO_E_OFERTA =
  /(^|\.)(chat\.whatsapp\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|instagram\.com|facebook\.com|fb\.me|youtube\.com|youtu\.be|tiktok\.com|twitter\.com|x\.com|linktr\.ee|discord\.gg)$/i;

function limparFimDoLink(u: string): string {
  return u.replace(/[.,;:!?*_~'"”’)\]]+$/, "");
}

/** Todos os links da mensagem, na ordem, sem convite de grupo/rede social. Aceita link sem "https://". */
export function extrairUrls(texto: string): string[] {
  const achados: Array<{ pos: number; url: string }> = [];
  for (const m of texto.matchAll(/https?:\/\/[^\s<>()]+/gi)) {
    achados.push({ pos: m.index ?? 0, url: limparFimDoLink(m[0]) });
  }
  // Grupo de WhatsApp costuma mandar o link sem "https://" (ex.: amzn.to/xyz, link.amazon/abc, meli.la/abc)
  const semEsquema =
    /(?:^|[\s(*_~])((?:[a-z0-9-]+\.)*(?:amzn\.[a-z]{2,3}|a\.co|[a-z0-9-]+\.amazon|amazon\.com(?:\.br)?|meli\.la|mercadoli[vb]re\.com(?:\.br)?|shopee\.com\.br|shope\.ee|shp\.ee|aliexpress\.com|bit\.ly|tinyurl\.com|cutt\.ly|tidd\.ly)\/[^\s<>()]+)/gi;
  for (const m of texto.matchAll(semEsquema)) {
    if (/https?:\/\/$/i.test(texto.slice(0, (m.index ?? 0) + m[0].indexOf(m[1])))) continue;
    achados.push({ pos: m.index ?? 0, url: `https://${limparFimDoLink(m[1])}` });
  }
  const vistos = new Set<string>();
  return achados
    .sort((a, b) => a.pos - b.pos)
    .map((a) => a.url)
    .filter((u) => {
      let host = "";
      try {
        host = new URL(u).hostname;
      } catch {
        return false;
      }
      if (HOST_NAO_E_OFERTA.test(host) || vistos.has(u)) return false;
      vistos.add(u);
      return true;
    });
}

export function extrairUrl(texto: string): string {
  return extrairUrls(texto)[0] || "";
}

/** Abre os links da mensagem (ate 4) e fica com o primeiro que chega numa loja oficial. */
export async function urlDaLojaNaMensagem(texto: string): Promise<{ encontrada: string; expandida: string }> {
  const urls = extrairUrls(texto).slice(0, 4);
  let primeiro = { encontrada: urls[0] || "", expandida: "" };
  for (const u of urls) {
    const exp = await desencurtarUrl(u);
    if (!primeiro.expandida) primeiro = { encontrada: u, expandida: exp };
    if (chegouNaLoja(exp)) return { encontrada: u, expandida: exp };
  }
  return primeiro;
}

export function limparTituloOferta(raw: string): string {
  return (raw || "")
    .replace(/[\uFE0F\u200D]/g, "")
    // Fork: todo emoji (antes escapava "⏰", "⭐"... que vinham colados no nome pela fonte)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[*_~`]/g, "")
    .replace(/^[\s•\-–—|\]>]+|[\s•\-–—|\[]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function limparUrlPlaceholder(urlStr: string): string {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    const placeholders = new Set([
      "suatag-20",
      "sua_tag_ml",
      "an_seu_id_shopee",
      "seu_id_shopee",
      "seu_id_aliexpress",
      "seu_id_awin",
      "pegaoferta-20",
    ]);
    for (const [k, v] of Array.from(u.searchParams.entries())) {
      if (placeholders.has(v.toLowerCase())) {
        u.searchParams.delete(k);
      }
    }
    return u.toString();
  } catch {
    return urlStr;
  }
}

export function extrairTitulo(texto: string): string {
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => limparTituloOferta(l.replace(/https?:\/\/\S+/gi, "")))
    .filter((l) => l.length >= 6);

  // Fork: escolhe o nome do produto, nao a chamada do grupo de origem
  const indice = indiceDoTitulo(linhas);
  const candidata = (indice >= 0 ? linhas[indice] : linhas[0]) || "Oferta sem titulo";

  // Remove trechos de preco colados no fim da linha
  const limpa = candidata
    .replace(/\s*(?:de\s+)?R\$\s*[\d.,]+.*$/i, "")
    .replace(/\s*cupom\s*:?.*$/i, "")
    .trim();

  const finalStr = limpa.length >= 4 ? limpa : candidata;
  // Se estiver tudo em caixa alta, normaliza capitalizacao
  if (finalStr === finalStr.toUpperCase() && finalStr.length > 10) {
    return finalStr.charAt(0).toUpperCase() + finalStr.slice(1).toLowerCase();
  }
  return finalStr.slice(0, 140);
}

/**
 * Fork: gancho e botao da oferta, pulando os ganchos usados ha pouco por OUTRAS ofertas.
 * A mesma oferta em varios destinos (grupos, Telegram, X) tem a mesma escolha.
 */
export function escolhaDaOferta(oferta: { titulo: string; preco: number }): { gancho: string; botao: string; tituloLimpo: string } {
  const tituloLimpo = limparTituloOferta(oferta.titulo) || oferta.titulo;
  const e = escolherGanchoEBotao(tituloLimpo, new Date(), ganchosRecentes(tituloLimpo), { preco: oferta.preco });
  // Gancho escrito pelo Gemini (quando ja preparado para esta oferta) no lugar do banco de frases
  const ia = ganchoIAGuardado(tituloLimpo, oferta.preco);
  // Fork (16/12/2026): repost de queda de preco sai com "baixou mais ainda 👀 era R$ X ontem"
  const queda = ganchoDeQueda(oferta.titulo, oferta.preco);
  return { ...e, gancho: queda || ia || e.gancho, tituloLimpo };
}

/** Pede ao Gemini o gancho desta oferta antes do envio (uma vez; depois fica guardado). */
export async function prepararGanchoDaOferta(oferta: { titulo: string; preco: number }): Promise<void> {
  const tituloLimpo = limparTituloOferta(oferta.titulo) || oferta.titulo;
  await prepararGanchoIA(tituloLimpo, oferta.preco, ganchosRecentes(tituloLimpo));
}

/**
 * Fork: guarda o gancho na memoria SO quando a oferta sai de verdade. Antes registrava a cada
 * vez que a mensagem era montada (previa do painel, toda oferta coletada), e a memoria enchia
 * de ganchos que nunca foram postados.
 */
export function registrarGanchoDaOferta(oferta: { titulo: string; preco: number }) {
  const e = escolhaDaOferta(oferta);
  registrarGancho(e.gancho, e.tituloLimpo);
}

export function formatarMensagemOferta(
  oferta: {
    titulo: string;
    loja: string;
    preco: number;
    preco_antigo: number | null;
    desconto_pct: number | null;
    cupom: string;
    url_afiliado: string;
    imagem_url: string;
    /** Fork: texto da fonte, para saber se o preco e no Pix. */
    texto_original?: string | null;
  },
  template: string,
  extras?: { marca?: string; vitrine?: string; comentario?: string; gancho?: string; botao?: string }
): string {
  const nomeLoja =
    NOMES_LOJAS[(oferta.loja as LojaDetectada) || "outra"] || oferta.loja;

  const temAntigo = Boolean(
    oferta.preco > 0 && oferta.preco_antigo && oferta.preco_antigo > oferta.preco
  );
  const economiaVal = temAntigo && oferta.preco_antigo ? oferta.preco_antigo - oferta.preco : 0;
  const economiaFmt = economiaVal > 0 ? formatarMoeda(economiaVal) : "";
  const parcelasFmt =
    oferta.preco >= 100 ? `10x de ${formatarMoeda(oferta.preco / 10)} sem juros` : "";

  const lojaMin = oferta.loja && oferta.loja !== "outra" ? nomeLoja.toLowerCase() : "";
  const condicoes = condicoesDaOferta(oferta.texto_original, oferta.cupom, precoNoPix(oferta.texto_original, oferta.preco));
  const ehPix = precoNoPix(oferta.texto_original, oferta.preco);
  const passos = blocoChegarNoValor(condicoes);
  const pixJaNasCondicoes = Boolean(passos && condicoes.some((c) => c.id === "pix"));
  const destaqueFogo =
    !(/\{\{bloco_preco\}\}[^\n]*🔥/.test(template)) &&
    Number(oferta.desconto_pct || 0) >= 35;

  let blocoPreco = "";
  if (temAntigo && oferta.preco_antigo) {
    const desc = oferta.desconto_pct ? ` (-${oferta.desconto_pct}%)` : "";
    // Fork: em minusculas e sem centavos acima de R$ 100 ("de ~R$ 2.799~ por *R$ 1.649*")
    blocoPreco = `💸 de ~${moedaCurta(oferta.preco_antigo)}~ por *${moedaCurta(oferta.preco)}*${desc}`;
  } else if (oferta.preco > 0) {
    // Fork: sem preco "de", sai direto o valor (sem "por" solto)
    blocoPreco = `💸 *${moedaCurta(oferta.preco)}*`;
  }
  if (ehPix && !pixJaNasCondicoes && blocoPreco) blocoPreco += " no pix";
  // Fork: kit sai com o preco de cada um ("· R$ 22 cada")
  const unidade = precoPorUnidade(oferta.titulo, oferta.preco);
  if (unidade && blocoPreco) blocoPreco += ` · ${unidade}`;
  if (lojaMin && blocoPreco) blocoPreco += ` · ${lojaMin}`;
  if (destaqueFogo && blocoPreco) blocoPreco += " 🔥";
  const kgNatal = precoKgNatal(oferta.titulo, oferta.preco);
  if (kgNatal !== null && blocoPreco) blocoPreco += `\n⚖️ ${formatarMoeda(kgNatal)}/kg`;

  const blocoCupom = passos || (oferta.cupom ? `🎟️ cupom: \`${oferta.cupom}\`` : "");
  const tituloLimpo = formatarTituloExibicao(limparTituloOferta(oferta.titulo) || oferta.titulo);
  const linkLimpo = limparUrlPlaceholder(oferta.url_afiliado);

  // Fork: nao repete o gancho usado nas ultimas horas (so le a memoria; quem registra e o envio)
  const escolha = escolhaDaOferta(oferta);
  const mapa: Record<string, string> = {
    "{{titulo}}": tituloLimpo,
    "{{preco}}": oferta.preco > 0 ? formatarMoeda(oferta.preco) : "",
    "{{preco_antigo}}": temAntigo && oferta.preco_antigo ? formatarMoeda(oferta.preco_antigo) : "",
    "{{desconto}}": oferta.desconto_pct ? `${oferta.desconto_pct}%` : "",
    "{{economia}}": economiaFmt,
    "{{parcelas}}": parcelasFmt,
    "{{cupom}}": oferta.cupom || "",
    "{{loja}}": nomeLoja,
    "{{link}}": linkLimpo,
    "{{bloco_preco}}": blocoPreco,
    "{{bloco_cupom}}": blocoCupom,
    "{{marca}}": extras?.marca || "",
    "{{vitrine}}": extras?.vitrine || "",
    // Fork: linha pessoal so nas ofertas que se destacam (lib/frases). Vazia = a linha some
    "{{comentario}}": extras?.comentario || "",
    "{{preco_pix}}": ehPix ? formatarMoeda(oferta.preco) : "",
    // Fork: primeira linha ligada ao produto (lib/ganchos) e selo de loja oficial
    "{{gancho}}": extras?.gancho ?? escolha.gancho,
    "{{botao}}": extras?.botao ?? escolha.botao,
    "{{selo_loja}}": seloLojaOficial(oferta.texto_original),
  };

  // Processa linha por linha: se uma linha continha variaveis opcionais que ficaram vazias, remove a linha inteira para nao deixar lixo visual
  const linhas = template.split(/\r?\n/);
  const saida: string[] = [];
  for (const linha of linhas) {
    const varsNaLinha = linha.match(/\{\{[a-z_]+\}\}/g) || [];
    let substituida = linha;
    for (const [k, v] of Object.entries(mapa)) {
      substituida = substituida.replaceAll(k, v);
    }
    if (varsNaLinha.length > 0) {
      const algumaPreenchida = varsNaLinha.some((v) => Boolean(mapa[v]));
      if (!algumaPreenchida) continue;
    }
    saida.push(substituida.replace(/[ \t]+$/g, ""));
  }

  return saida.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function parsearTextoOferta(
  textoBruto: string,
  marca: Marca,
  /** Mensagem copiada de grupo/canal: so vale a foto da pagina do produto (nunca logo ou banner). */
  exigirFotoDaLoja = false,
  expresso: boolean | ((url: string) => Promise<boolean>) = false
): Promise<OfertaParseada> {
  const { encontrada: urlEncontrada, expandida: urlExpandida } = await urlDaLojaNaMensagem(textoBruto);
  const rapido = typeof expresso === "function" ? !!urlExpandida && await expresso(urlExpandida) : expresso;
  const meta = !rapido && urlExpandida
    ? await extrairMetadadosUrl(urlExpandida, exigirFotoDaLoja)
    : { imagemUrl: "", tituloPagina: "" };
  // A pagina nao entregou a foto: Mercado Livre pelo Chrome logado, Shopee pela API de afiliados
  if (!rapido && urlExpandida && !meta.imagemUrl) {
    meta.imagemUrl =
      (await extrairFotoProdutoMercadoLivre(urlExpandida).catch(() => "")) ||
      (await fotoProdutoShopee(urlExpandida).catch(() => ""));
  }
  const { preco, precoAntigo, descontoPct } = extrairPrecos(textoBruto);
  const cupom = extrairCupom(textoBruto);
  const tituloExtraido = extrairTitulo(textoBruto);
  const titulo = tituloExtraido === "Oferta sem titulo" && meta.tituloPagina ? meta.tituloPagina.slice(0, 140) : tituloExtraido;

  const conv = urlExpandida
    ? await finalizarLinkAfiliado(converterLinkAfiliado(urlExpandida, marca), urlExpandida)
    : { urlAfiliado: "", loja: "outra" as LojaDetectada, convertido: false };

  const hashDedup = extrairHashDedup(urlExpandida || titulo, titulo);

  const preview = formatarMensagemOferta(
    {
      titulo,
      loja: conv.loja,
      preco,
      preco_antigo: precoAntigo,
      desconto_pct: descontoPct,
      cupom,
      url_afiliado: conv.urlAfiliado || urlEncontrada,
    imagem_url: meta.imagemUrl,
    },
    marca.template_mensagem
  );

  return {
    titulo,
    loja: conv.loja,
    preco,
    preco_antigo: precoAntigo,
    desconto_pct: descontoPct,
    cupom,
    url_original: urlExpandida || urlEncontrada,
    url_afiliado: conv.urlAfiliado || urlEncontrada,
    imagem_url: meta.imagemUrl,
    convertido: conv.convertido,
    hash_dedup: hashDedup,
    preview_mensagem: preview,
  };
}
