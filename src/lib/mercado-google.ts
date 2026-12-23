/**
 * Preco de mercado pela busca do Google (Gemini com "Grounding with Google Search").
 *
 * Para produto que o bot nunca viu (sem historico e sem catalogo do Mercado Livre), pergunta ao
 * Gemini o preco do produto NOVO em lojas brasileiras. So vale preco que veio com link da busca
 * (vertexaisearch.../grounding-api-redirect) e cujo link leva a uma pagina de verdade: sem isso o
 * modelo inventa numero (testado em 14/12/2026: 3 perguntas, 3 faixas de preco diferentes).
 * Com 3+ fontes distintas, grava em mercado_snap (status ok, detalhe "google: ...") e a avaliacao
 * de preco (lib/referencia-preco) passa a ter confianca "media", como o catalogo do ML.
 *
 * Quando o app do Mercado Livre estiver aprovado (API respondendo 200), o catalogo do ML vem
 * primeiro e o Google so entra para o que o ML nao achou (sem catalogo, sem par, sem vendedores).
 *
 * Custo: cada consulta e 1 busca. O plano pago tem 5.000 buscas/mes gratis; o limite diario
 * (GOOGLE_PRECO_POR_DIA, padrao 60) segura bem abaixo disso.
 */
import fs from "node:fs";
import path from "node:path";

export interface FontePreco {
  loja: string;
  preco: number;
  url: string;
  destino: string;
}

export interface MercadoGoogle {
  fontes: FontePreco[];
  menor: number;
  mediana: number;
  maior: number;
}

export const MIN_FONTES = 3;
const MODELO_PADRAO = "gemini-3.5-flash";

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Lista de precos do texto do modelo (JSON solto ou em bloco ```json). Puro, para teste. */
export function lerPrecosDoTexto(texto: string): Array<{ loja: string; preco: number; url: string; estado: string }> {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { precos?: Array<Record<string, unknown>> };
    return (j.precos || [])
      .map((p) => ({ loja: String(p.loja || "").trim(), preco: Number(p.preco) || 0, url: String(p.url || "").trim(), estado: String(p.estado || "novo").toLowerCase() }))
      .filter((p) => p.preco > 0 && p.url.startsWith("https://"));
  } catch {
    return [];
  }
}

/**
 * Das fontes ja conferidas, fica uma por site (a de menor preco), so produto novo, e tira os
 * pontos fora da curva (abaixo de 40% ou acima de 250% da mediana). Puro, para teste.
 */
export function consolidar(fontes: Array<FontePreco & { estado?: string }>): MercadoGoogle | null {
  const porSite = new Map<string, FontePreco>();
  for (const f of fontes) {
    if (f.estado && /usad|recond|semino|vitrine/.test(f.estado)) continue;
    if (/usad|recondicionad|seminov|trocafone/i.test(f.destino)) continue;
    let host = "";
    try {
      host = new URL(f.destino).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (!host || /google\.|vertexaisearch/.test(host)) continue;
    const atual = porSite.get(host);
    if (!atual || f.preco < atual.preco) porSite.set(host, f);
  }
  let lista = [...porSite.values()];
  if (lista.length < MIN_FONTES) return null;
  const med0 = mediana(lista.map((f) => f.preco));
  lista = lista.filter((f) => f.preco >= med0 * 0.4 && f.preco <= med0 * 2.5);
  if (lista.length < MIN_FONTES) return null;
  const precos = lista.map((f) => f.preco);
  return { fontes: lista, menor: Math.min(...precos), mediana: Math.round(mediana(precos) * 100) / 100, maior: Math.max(...precos) };
}

/** Segue o link de redirecionamento da busca ate a pagina de destino ("" = link morto). */
async function destinoDoLink(url: string, sitesDaBusca: Set<string>): Promise<string> {
  try {
    if (!/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect/.test(url)) {
      // Link direto da loja (15/12/2026: 56% das buscas morriam aqui). So vale se o site apareceu
      // de verdade nos resultados da busca, para nao aceitar URL inventada pelo modelo.
      const host = new URL(url).hostname.replace(/^www\./, "");
      const bate = [...sitesDaBusca].some((h) => host === h || host.endsWith(`.${h}`) || h.endsWith(`.${host}`));
      return bate ? url : "";
    }
    const r = await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const destino = r.headers.get("location") || "";
    return /^https?:\/\//.test(destino) ? destino : "";
  } catch {
    return "";
  }
}

function prompt(titulo: string): string {
  return [
    "Use a busca do Google agora.",
    `Produto: "${titulo.slice(0, 160)}".`,
    "Qual o preço atual desse MESMO produto (mesmo modelo, mesma capacidade/tamanho), NOVO, em lojas brasileiras?",
    "Ignore usado, recondicionado, seminovo, vitrine, kit diferente e acessórios.",
    "Para cada preço dê a loja, o valor em reais, o estado e a URL exata de onde tirou o preço (o link da busca).",
    'Responda só JSON: {"precos":[{"loja":"","preco":0,"estado":"novo","url":""}]} com até 8 resultados de sites diferentes.',
  ].join(" ");
}

/** Consulta o mercado. null = sem chave, sem busca de verdade ou menos de 3 fontes conferidas. */
export async function consultarMercadoGoogle(titulo: string): Promise<{ mercado: MercadoGoogle | null; nota: string }> {
  const chave = process.env.GEMINI_API_KEY?.trim();
  if (!chave) return { mercado: null, nota: "sem GEMINI_API_KEY" };
  const modelo = process.env.GEMINI_MODELO_BUSCA?.trim() || MODELO_PADRAO;
  let texto = "";
  const sitesDaBusca = new Set<string>();
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt(titulo) }] }], tools: [{ google_search: {} }] }),
    });
    if (!res.ok) return { mercado: null, nota: `gemini HTTP ${res.status}` };
    const j = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; groundingMetadata?: { groundingChunks?: Array<{ web?: { title?: string; uri?: string } }> } }>;
    };
    texto = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    for (const c of j.candidates?.[0]?.groundingMetadata?.groundingChunks || []) {
      const t = (c.web?.title || "").trim().toLowerCase().replace(/^www\./, "");
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(t) && !/google\./.test(t)) sitesDaBusca.add(t);
    }
  } catch (e) {
    return { mercado: null, nota: `gemini: ${e instanceof Error ? e.message : "falhou"}` };
  }
  const brutos = lerPrecosDoTexto(texto);
  if (!brutos.length) return { mercado: null, nota: "sem preços com link" };
  const conferidas = await Promise.all(
    brutos.slice(0, 8).map(async (b) => ({ loja: b.loja, preco: b.preco, url: b.url, estado: b.estado, destino: await destinoDoLink(b.url, sitesDaBusca) }))
  );
  const validas = conferidas.filter((c) => c.destino);
  const mercado = consolidar(validas);
  return { mercado, nota: mercado ? `${mercado.fontes.length} fontes, mediana ${mercado.mediana}` : `só ${validas.length} link(s) válido(s) de ${brutos.length}` };
}

// ---------- limite diario ----------

function arquivoCota(): string {
  return path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups", "mercado-google.json");
}

export function limiteDiario(): number {
  const n = Number(process.env.GOOGLE_PRECO_POR_DIA);
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

/**
 * Cota liberada aos poucos ao longo da janela de envio (07h a meia-noite), para a fila noturna nao
 * gastar tudo de madrugada e deixar as ofertas do dia sem conferencia (15/12/2026).
 */
export function cotaLiberadaAgora(agora = Date.now()): number {
  const hora = new Date(agora - 3 * 3_600_000).getUTCHours();
  if (hora < 7) return 0;
  return Math.ceil((limiteDiario() * (hora - 6)) / 17);
}

/** Buscas do dia ja usadas (so leitura). */
function usadasHoje(): number {
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  try {
    const lido = JSON.parse(fs.readFileSync(arquivoCota(), "utf8"));
    return lido.dia === hoje ? Number(lido.usadas) || 0 : 0;
  } catch {
    return 0;
  }
}

/**
 * Busca paga de precos (Gemini API). Desligada por padrao desde 23/12/2026: so roda com
 * PEGA_MERCADO_GOOGLE=1 e chave. Os ganchos usam a mesma chave e nao dependem disto.
 */
export function buscaPagaLigada(): boolean {
  return process.env.PEGA_MERCADO_GOOGLE === "1" && Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** O registro e so falha de cobranca do Gemini (HTTP 402)? Nao prova falta de preco: vale como nao conferido. */
export function falhouPorCobranca(s: { status: string; detalhe?: string | null }): boolean {
  return s.status === "sem_google" && /gemini HTTP 402/i.test(s.detalhe || "");
}

/**
 * A busca do Google pode conferir alguma oferta agora? (ligada, com chave e com cota liberada).
 * So leitura: nao gasta cota. A triagem das redes usa para decidir se vale esperar (18/12/2026).
 */
export function googleConfereAgora(): boolean {
  if (!buscaPagaLigada()) return false;
  return usadasHoje() < cotaLiberadaAgora();
}

/** Usa uma busca do dia (false = cota do dia acabou). Guarda as ultimas consultas para conferencia. */
export function usarCota(registro?: Record<string, unknown>): boolean {
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  let estado: { dia: string; usadas: number; ultimas: unknown[] } = { dia: hoje, usadas: 0, ultimas: [] };
  try {
    const lido = JSON.parse(fs.readFileSync(arquivoCota(), "utf8"));
    if (lido.dia === hoje) estado = { ...estado, ...lido };
    else estado.ultimas = lido.ultimas || [];
  } catch {
    /* primeira vez */
  }
  if (!registro && estado.usadas >= cotaLiberadaAgora()) return false;
  if (registro) estado.ultimas = [{ em: new Date().toISOString(), ...registro }, ...estado.ultimas].slice(0, 30);
  else estado.usadas++;
  try {
    fs.mkdirSync(path.dirname(arquivoCota()), { recursive: true });
    fs.writeFileSync(arquivoCota(), JSON.stringify(estado, null, 2));
  } catch {
    /* sem disco */
  }
  return true;
}
