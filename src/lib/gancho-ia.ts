/**
 * Gancho (primeira linha do post) escrito pelo Gemini, na voz do dois pila.
 *
 * - Antes de enviar, o disparador chama prepararGanchoIA(); o texto aprovado fica guardado por
 *   oferta (titulo + preco), e escolhaDaOferta() passa a usar ele em todos os destinos
 *   (grupos, Telegram, X, Threads, Instagram).
 * - Sem chave, com erro ou com texto reprovado pela trava, sai o gancho do banco de frases.
 * - A IA nunca inventa preco, porcentagem, loja ou link: qualquer um desses reprova o texto.
 * - Situacao (chave ok, quantos hoje, ultimo erro) em dados/backups/ia-ganchos.json.
 */
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { categoriaDoGancho, GANCHOS_GERAIS } from "./ganchos";

const TIMEOUT_MS = 9_000;
const ESPERA_OFERTA_MS = 15 * 60_000;
const ESPERA_GERAL_MS = 10 * 60_000;
const MAX_CHARS = 70;

let tabelaPronta = false;
function db() {
  const d = getDb();
  if (!tabelaPronta) {
    d.exec("CREATE TABLE IF NOT EXISTS ganchos_ia (chave TEXT PRIMARY KEY, gancho TEXT NOT NULL, criado_em TEXT NOT NULL)");
    tabelaPronta = true;
  }
  return d;
}

export function chaveDoGancho(titulo: string, preco: number): string {
  const t = titulo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${t}|${Math.round(preco)}`;
}

/** Gancho da IA ja guardado para esta oferta (sincrono, para escolhaDaOferta). */
export function ganchoIAGuardado(titulo: string, preco: number): string | null {
  try {
    const r = db().prepare("SELECT gancho FROM ganchos_ia WHERE chave = ?").get(chaveDoGancho(titulo, preco)) as { gancho: string } | undefined;
    return r?.gancho ?? null;
  } catch {
    return null;
  }
}

export function montarPromptGancho(titulo: string, exemplos: string[], evitar: string[]): string {
  return [
    "Você escreve a PRIMEIRA LINHA (o gancho) de um post de oferta do dois pila, canal de promoções no Telegram, WhatsApp, X e Instagram.",
    "Quem escreve é um jovem gaúcho, gamer, que fala como gente de verdade, não como propaganda. Tudo em letra minúscula, como a enjoei.",
    "O gancho faz a pessoa parar de rolar a tela: cria curiosidade, identificação ou uma piada rápida ligada ao produto e a quem usa.",
    "Ele aparece em cima do nome do produto e do preço (que já vêm depois), então não precisa repetir o nome nem falar o preço.",
    `Produto: ${titulo}`,
    "Ganchos do dois pila que funcionam (mesmo estilo, não copie):",
    ...exemplos.map((e) => `- ${e}`),
    evitar.length ? `Não use estes, que saíram há pouco: ${evitar.join(" | ")}` : "",
    "Regras obrigatórias:",
    `- No máximo ${MAX_CHARS} caracteres, português do Brasil informal, tudo minúsculo.`,
    "- NÃO escreva preço, R$, porcentagem, desconto em número, data, link nem nome de loja.",
    "- Números só se fizerem parte do nome do produto (ex.: ps5, rtx 5070).",
    "- NÃO prometa o que não dá para saber (ex.: 'menor preço da história', 'última unidade').",
    "- NÃO use travessão, hífen solto nem aspas. Termine com exatamente 1 emoji que combine.",
    'Responda só com JSON: {"ganchos": ["opção 1", "opção 2", "opção 3"]}, da melhor para a pior.',
  ]
    .filter(Boolean)
    .join("\n");
}

const RE_EMOJI = /\p{Extended_Pictographic}/gu;

/** Trava: devolve o gancho limpo ou null se a IA desobedeceu alguma regra. */
export function validarGancho(bruto: string, titulo: string, evitar: Set<string> = new Set()): string | null {
  if (!bruto) return null;
  const g = bruto.replace(/\s+/g, " ").trim().toLowerCase();
  if (!g || g.length > MAX_CHARS || g.length < 6) return null;
  if (/r\$|%|https?:|www\.|\.com|[—–"“”«»]|\s-\s/.test(g)) return null;
  if (/(menor preço da história|última unidade|ultima unidade|grátis|gratis)/.test(g)) return null;
  if (/\b(amazon|mercado ?livre|shopee|kabum|magalu|aliexpress|shein|casas bahia)\b/.test(g)) return null;
  const tituloMin = titulo.toLowerCase();
  for (const n of g.match(/\d+/g) || []) if (!tituloMin.includes(n)) return null;
  const emojis = g.match(RE_EMOJI) || [];
  if (emojis.length > 2) return null;
  if (evitar.has(g)) return null;
  return g;
}

// ---------- situacao (para o painel e para mim conferir) ----------
interface Situacao {
  chave_configurada: boolean;
  modelo: string;
  dia: string;
  ok_hoje: number;
  falhas_hoje: number;
  reprovados_hoje: number;
  ultimo_ok?: { em: string; gancho: string; titulo: string };
  ultimo_erro?: { em: string; detalhe: string };
}
let situacao: Situacao | null = null;
let falhasSeguidas = 0;
let pausaAte = 0;
const falhasPorOferta = new Map<string, number>();

function arquivoSituacao() {
  return path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups", "ia-ganchos.json");
}
function hoje() {
  return new Date().toISOString().slice(0, 10);
}
function atualizarSituacao(f: (s: Situacao) => void) {
  const modelo = modeloGemini();
  if (!situacao || situacao.dia !== hoje()) {
    situacao = { chave_configurada: false, modelo, dia: hoje(), ok_hoje: 0, falhas_hoje: 0, reprovados_hoje: 0 };
  }
  situacao.chave_configurada = Boolean(process.env.GEMINI_API_KEY?.trim());
  situacao.modelo = modelo;
  f(situacao);
  try {
    fs.mkdirSync(path.dirname(arquivoSituacao()), { recursive: true });
    fs.writeFileSync(arquivoSituacao(), JSON.stringify(situacao, null, 2));
  } catch {
    /* sem disco: so na memoria */
  }
}

export function modeloGemini(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
}

/** Corpo da chamada. Os modelos "pro" nao aceitam desligar o raciocinio (thinkingBudget 0 da erro 400). */
export function corpoGemini(prompt: string, modelo: string) {
  const geracao: Record<string, unknown> = { temperature: 1.0, maxOutputTokens: 1024, responseMimeType: "application/json" };
  if (/flash/.test(modelo)) geracao.thinkingConfig = { thinkingBudget: 0 };
  return { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: geracao };
}

/** Escreve (uma vez por oferta) o gancho com o Gemini e guarda. Nunca lanca erro. */
export async function prepararGanchoIA(titulo: string, preco: number, recentes: Set<string> = new Set()): Promise<string | null> {
  try {
    const chaveApi = process.env.GEMINI_API_KEY?.trim();
    if (!chaveApi || !titulo) return null;
    const guardado = ganchoIAGuardado(titulo, preco);
    if (guardado) return guardado;
    const chave = chaveDoGancho(titulo, preco);
    const agora = Date.now();
    if (agora < pausaAte || agora - (falhasPorOferta.get(chave) || 0) < ESPERA_OFERTA_MS) return null;

    const categoria = categoriaDoGancho(titulo);
    const exemplos = [...(categoria?.frases || []).slice(0, 10), ...GANCHOS_GERAIS.slice(0, 6)].slice(0, 14);
    const evitar = [...recentes].slice(-12);
    const modelo = modeloGemini();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "x-goog-api-key": chaveApi },
      body: JSON.stringify(corpoGemini(montarPromptGancho(titulo, exemplos, evitar), modelo)),
    });
    if (!res.ok) {
      const corpo = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 240);
      throw new Error(`HTTP ${res.status}: ${corpo}`);
    }
    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const texto = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    let opcoes: string[] = [];
    try {
      const j = JSON.parse(texto.replace(/^```(?:json)?|```$/g, "").trim()) as { ganchos?: unknown };
      if (Array.isArray(j.ganchos)) opcoes = j.ganchos.map(String);
    } catch {
      opcoes = texto.split("\n");
    }
    const evitarMin = new Set([...recentes].map((r) => r.toLowerCase()));
    const gancho = opcoes.map((o) => validarGancho(o, titulo, evitarMin)).find(Boolean) || null;
    falhasSeguidas = 0;
    if (!gancho) {
      falhasPorOferta.set(chave, agora);
      atualizarSituacao((s) => (s.reprovados_hoje += 1));
      return null;
    }
    db().prepare("INSERT OR REPLACE INTO ganchos_ia (chave, gancho, criado_em) VALUES (?, ?, ?)").run(chave, gancho, new Date().toISOString());
    atualizarSituacao((s) => {
      s.ok_hoje += 1;
      s.ultimo_ok = { em: new Date().toISOString(), gancho, titulo: titulo.slice(0, 80) };
    });
    return gancho;
  } catch (e) {
    const detalhe = e instanceof Error ? e.message : String(e);
    falhasPorOferta.set(chaveDoGancho(titulo, preco), Date.now());
    falhasSeguidas += 1;
    if (falhasSeguidas >= 5) pausaAte = Date.now() + ESPERA_GERAL_MS;
    atualizarSituacao((s) => {
      s.falhas_hoje += 1;
      s.ultimo_erro = { em: new Date().toISOString(), detalhe: detalhe.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[chave]") };
    });
    return null;
  }
}
