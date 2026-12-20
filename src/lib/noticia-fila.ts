/**
 * Fila dos Reels "noticia" (formato plantao do dois pila), para o time no OpenBot produzir sozinho.
 * Cada noticia fica em dados/noticias/<id>.json e passa por: recebida -> previa (mp4 salvo, critica) ->
 * publicada (Instagram e TikTok pelo Buffer). Regras aprovadas pelo arthur (20/12/2026):
 * fonte conferida obrigatoria, critica automatica do video, no maximo 2 noticias publicadas por dia,
 * a mesma noticia nunca sai duas vezes, e o modo "noticia_modo" (ativo/previa/desligado) no banco.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getDb } from "./db";
import { relogioNoFuso } from "./fuso";
import { validarNoticia, type NoticiaEntrada } from "./reel-noticia";
import { gerarReelNoticia } from "./reel-video";
import { criticarReel, registrarCritica } from "./reel-critica";
import { definirSerieDoReel, montarSerie } from "./reel-serie";
import { publicarReelNoticia, PREFIXO_BUFFER } from "./buffer";
import { destinosDaChamada, lerConfigPostsEspeciais, salvarConfigPostsEspeciais } from "./posts-especiais";

export type ModoNoticia = "ativo" | "previa" | "desligado";
export const MAX_NOTICIAS_DIA = 2;

export interface RegistroNoticia {
  id: string;
  hash: string;
  criada: string;
  origem: string;
  estado: "recebida" | "gerando" | "previa" | "publicando" | "publicada" | "falhou" | "recusada";
  acao: "previa" | "publicar";
  noticia: NoticiaEntrada;
  detalhe?: string;
  critica?: string;
  narracao?: string;
  voz?: string;
  video?: string;
  publicada_em?: string;
  resultados?: Array<{ rede: string; ok: boolean; detalhe: string }>;
}

function pasta(): string {
  const dir = path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "noticias");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function lerModoNoticia(): ModoNoticia {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = 'noticia_modo'").get() as { valor: string } | undefined;
  const v = row?.valor;
  // padrao "previa": o formato so publica sozinho depois que o arthur aprovar (noticia_modo = ativo)
  return v === "ativo" || v === "desligado" ? v : "previa";
}

export function definirModoNoticia(m: ModoNoticia): void {
  getDb().prepare("INSERT INTO configuracoes (chave, valor) VALUES ('noticia_modo', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(m);
}

function gravar(r: RegistroNoticia): void {
  fs.writeFileSync(path.join(pasta(), `${r.id}.json`), JSON.stringify(r, null, 2));
}

export function lerNoticia(id: string): RegistroNoticia | null {
  if (!/^[a-z0-9-]{6,40}$/.test(id)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(pasta(), `${id}.json`), "utf8")) as RegistroNoticia;
  } catch {
    return null;
  }
}

export function listarNoticias(limite = 20): RegistroNoticia[] {
  return fs
    .readdirSync(pasta())
    .filter((f) => f.endsWith(".json"))
    .map((f) => lerNoticia(f.slice(0, -5)))
    .filter((r): r is RegistroNoticia => Boolean(r))
    .sort((a, b) => b.criada.localeCompare(a.criada))
    .slice(0, limite);
}

function hashDe(n: NoticiaEntrada): string {
  return crypto.createHash("sha1").update([n.manchete.join("|"), n.fonte, n.data, n.vencedor].join("#").toLowerCase()).digest("hex").slice(0, 16);
}

/** Registra a noticia e comeca a gerar em segundo plano. Devolve o registro (ou os problemas). */
export function receberNoticia(
  corpo: { noticia?: Partial<NoticiaEntrada>; acao?: string },
  origem: string
): { ok: true; registro: RegistroNoticia } | { ok: false; erro: string; problemas?: string[] } {
  const modo = lerModoNoticia();
  if (modo === "desligado") return { ok: false, erro: "formato notícia desligado no painel (noticia_modo)" };
  const v = validarNoticia(corpo.noticia || {});
  if (!v.ok) return { ok: false, erro: "notícia incompleta", problemas: v.problemas };
  const acao = corpo.acao === "publicar" && modo === "ativo" ? "publicar" : "previa";
  const hash = hashDe(v.noticia);
  if (acao === "publicar" && listarNoticias(200).some((r) => r.hash === hash && r.estado === "publicada"))
    return { ok: false, erro: "essa notícia já foi publicada" };
  if (listarNoticias(200).some((r) => r.hash === hash && (r.estado === "gerando" || r.estado === "publicando")))
    return { ok: false, erro: "essa notícia já está sendo gerada" };
  const dia = relogioNoFuso().dia;
  if (acao === "publicar" && listarNoticias(200).filter((r) => r.estado === "publicada" && (r.publicada_em || "").startsWith(dia)).length >= MAX_NOTICIAS_DIA)
    return { ok: false, erro: `limite de ${MAX_NOTICIAS_DIA} notícias publicadas por dia` };
  const id = `${dia}-${hash.slice(0, 8)}-${Date.now().toString(36).slice(-4)}`;
  const registro: RegistroNoticia = { id, hash, criada: new Date().toISOString(), origem, estado: "recebida", acao, noticia: v.noticia };
  gravar(registro);
  void processar(registro);
  return { ok: true, registro };
}

let OCUPADO = false;

async function processar(r: RegistroNoticia): Promise<void> {
  // um video por vez (o motor usa o navegador do PC)
  while (OCUPADO) await new Promise((ok) => setTimeout(ok, 5000));
  OCUPADO = true;
  try {
    r.estado = "gerando";
    gravar(r);
    const series = lerConfigPostsEspeciais().reels_series || {};
    const numero = (series.noticia || 0) + 1;
    definirSerieDoReel({ ...montarSerie("noticia", numero, r.noticia.vencedor), rede: "instagram" });
    const v = await gerarReelNoticia(r.noticia);
    const c = criticarReel(v);
    registrarCritica("noticia", c);
    const arq = `${r.id}.mp4`;
    fs.writeFileSync(path.join(pasta(), arq), v.mp4);
    r.video = arq;
    r.narracao = v.narracao;
    r.voz = v.voz;
    // sem narracao a noticia nao sai: a voz e metade do formato
    if (v.narracao !== "ok") c.graves.push(`sem narração (${v.narracao})`), (c.aprovado = false);
    r.critica = c.aprovado ? `aprovado${c.leves.length ? ` (avisos: ${c.leves.join("; ")})` : ""}` : `reprovado: ${c.graves.join("; ")}`;
    if (!c.aprovado) {
      r.estado = "recusada";
      r.detalhe = "a crítica automática segurou o vídeo; ajuste os textos e mande de novo";
      gravar(r);
      return;
    }
    if (r.acao !== "publicar" || lerModoNoticia() !== "ativo") {
      r.estado = "previa";
      gravar(r);
      return;
    }
    r.estado = "publicando";
    gravar(r);
    const cfg = lerConfigPostsEspeciais();
    const alvos = [
      ...destinosDaChamada()
        .filter((x) => x.instancia === "instagram")
        .map((x) => ({ canal: x.jid.slice(PREFIXO_BUFFER.length), rede: "instagram" as const })),
      ...(cfg.tiktok_canal ? [{ canal: cfg.tiktok_canal, rede: "tiktok" as const }] : []),
    ];
    r.resultados = [];
    for (const a of alvos) {
      definirSerieDoReel({ ...montarSerie("noticia", numero, r.noticia.vencedor), rede: a.rede });
      const res = await publicarReelNoticia(a.canal, r.noticia, undefined, a.rede);
      r.resultados.push({ rede: a.rede, ...res });
    }
    const algum = r.resultados.some((x) => x.ok);
    r.estado = algum ? "publicada" : "falhou";
    if (algum) {
      r.publicada_em = new Date(Date.now() - 3 * 3600_000).toISOString().replace("Z", "-03:00");
      salvarConfigPostsEspeciais({ reels_series: { ...(lerConfigPostsEspeciais().reels_series || {}), noticia: numero } });
    }
    gravar(r);
  } catch (e) {
    r.estado = "falhou";
    r.detalhe = e instanceof Error ? e.message : String(e);
    gravar(r);
  } finally {
    definirSerieDoReel(null);
    OCUPADO = false;
  }
}
