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
import {
  CATEGORIAS_GANCHO,
  categoriaDoGancho,
  escolherGancho,
  GANCHOS_COMUNIDADE,
  GANCHOS_CORRE,
  GANCHOS_DE_EPOCA,
  GANCHOS_GERAIS,
  PERFIS_PERFUME,
  referenciaDoPerfume,
  VIBES_PERFUME,
} from "./ganchos";

const TIMEOUT_MS = 20_000;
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

/**
 * Contexto fixo da marca: TODO o banco de ganchos do dois pila (as ~840 frases, por categoria),
 * as referencias de perfume e a voz. Vem primeiro e igual em toda chamada, para o Gemini
 * reaproveitar (cache implicito) e escrever a partir do que ja construimos, sem inventar voz.
 */
let contextoFixo = "";
export function contextoDaMarca(): string {
  if (contextoFixo) return contextoFixo;
  const linhas: string[] = [
    "# dois pila: guia de voz dos ganchos",
    "canal de promoções (tech, perfumes, acessórios, casa, fitness) no telegram, whatsapp, x, threads e instagram.",
    "quem escreve: jovem gaúcho, gamer, que fala como gente de verdade no grupo dos amigos, não como propaganda.",
    "tudo em letra minúscula (estilo enjoei). frase curta. gíria leve e gaúcha na medida (bah, tri, tchê), sem exagero.",
    "o gancho é a primeira linha do post: fica em cima do nome do produto e do preço, que vêm depois.",
    "ele fala de quem usa e do que o produto resolve, com identificação, curiosidade ou uma piada rápida.",
    "",
    "# banco completo de ganchos do dois pila, por categoria de produto (é a referência de voz e qualidade)",
  ];
  for (const c of CATEGORIAS_GANCHO) {
    linhas.push(`## ${c.id}`);
    for (const f of c.frases) linhas.push(`- ${f}`);
  }
  linhas.push("## gerais (qualquer produto)", ...GANCHOS_GERAIS.map((f) => `- ${f}`));
  linhas.push("## comunidade (piadas internas do canal)", ...GANCHOS_COMUNIDADE.map((f) => `- ${f}`));
  linhas.push("## produto do momento (hype)", ...GANCHOS_CORRE.map((f) => `- ${f}`));
  linhas.push("## datas de presente, por mês");
  for (const [mes, fs] of Object.entries(GANCHOS_DE_EPOCA)) linhas.push(`- mês ${mes}: ${fs.join(" | ")}`);
  linhas.push("", "# perfumes: referências famosas (vibe) e perfis de cheiro que o canal usa");
  for (const v of VIBES_PERFUME) linhas.push(`- ${v.palavras.join(" ")} → ${v.vibe} ${v.emoji}`);
  for (const p of PERFIS_PERFUME) linhas.push(`- ${p.palavras.join(" ")} → ${p.perfil} ${p.emoji}`);
  contextoFixo = linhas.join("\n");
  return contextoFixo;
}

export function montarPromptGancho(titulo: string, evitar: string[], agora: Date = new Date()): string {
  const categoria = categoriaDoGancho(titulo);
  const ref = referenciaDoPerfume(titulo);
  const doBanco = escolherGancho(titulo, agora);
  const mes = agora.getMonth() + 1;
  return [
    contextoDaMarca(),
    "",
    "# tarefa",
    "escreva o gancho desta oferta. use o banco acima como referência de voz, ritmo e humor: pode se inspirar e recombinar ideias, mas escreva algo específico para este produto, no mesmo nível ou melhor que o banco.",
    "se nada melhor surgir, é melhor ficar perto do banco do que inventar uma fala que o canal não diria.",
    `produto: ${titulo}`,
    categoria ? `categoria no banco: ${categoria.id}` : "categoria no banco: nenhuma específica (use os gerais como base)",
    ref.vibe ? `perfume inspirado em: ${ref.vibe}` : "",
    ref.perfil ? `perfil do cheiro: ${ref.perfil}` : "",
    `mês atual: ${mes}`,
    `gancho que o banco escolheria hoje: ${doBanco}`,
    "a categoria e o gancho do banco acima saem de palavras-chave do título e podem estar errados (ex.: uma tv com 'processador' no nome cair em processador de pc). leia o produto primeiro: se a categoria ou o gancho sugerido não combinarem com o que o produto é de verdade, ignore os dois e escreva a partir do produto.",
    evitar.length ? `não repita estes, que saíram há pouco: ${evitar.join(" | ")}` : "",
    "",
    "# regras obrigatórias",
    `- no máximo ${MAX_CHARS} caracteres, português do brasil informal, tudo minúsculo.`,
    "- não escreva preço, r$, porcentagem, desconto em número, data, link nem nome de loja.",
    "- números só se fizerem parte do nome do produto (ex.: ps5, rtx 5070).",
    "- não afirme nada que não esteja no nome do produto ou no banco (sem inventar especificação, prêmio, promessa ou 'menor preço da história').",
    "- o gancho tem que bater com o que o produto é e como ele é usado: gabinete, placa, memória, ssd e periférico são de pc (nunca fale de console nesses); não mande levar pro banho, piscina ou rua algo que é grande ou de casa (ex.: caixa de som grande, soundbar).",
    "- presente é sempre algo que agrada: nunca sugira que vai ser trocado, devolvido ou que ninguém vai querer.",
    "- nada de metáfora sem sentido (ex.: chamar perfume de raio só porque o frasco tem um raio). se a imagem não for clara para quem lê, use uma ideia simples.",
    "- não use travessão, hífen solto nem aspas. termine com 1 emoji que combine, como no banco.",
    'responda só com json: {"ganchos": ["opção 1", "opção 2", "opção 3"]}, da melhor para a pior.',
  ]
    .filter((l) => l !== "")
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
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

/**
 * Raciocinio minimo para respostas rapidas. Gemini 3+ usa thinkingLevel (thinkingBudget da erro
 * 400); Gemini 2.x flash usa thinkingBudget 0; os "pro" 2.x nao aceitam desligar.
 */
export function configRaciocinio(modelo: string): Record<string, unknown> | null {
  if (/gemini-[3-9]/.test(modelo)) return { thinkingLevel: "minimal" };
  if (/flash/.test(modelo)) return { thinkingBudget: 0 };
  return null;
}

/** Corpo da chamada. Os modelos "pro" nao aceitam desligar o raciocinio (thinkingBudget 0 da erro 400). */
export function corpoGemini(prompt: string, modelo: string) {
  const geracao: Record<string, unknown> = { temperature: 1.0, maxOutputTokens: 1024, responseMimeType: "application/json" };
  const t = configRaciocinio(modelo);
  if (t) geracao.thinkingConfig = t;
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

    const evitar = [...recentes].slice(-12);
    const modelo = modeloGemini();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "x-goog-api-key": chaveApi },
      body: JSON.stringify(corpoGemini(montarPromptGancho(titulo, evitar), modelo)),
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
