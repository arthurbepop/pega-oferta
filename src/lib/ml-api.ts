/**
 * Consulta fotos e preços pela API do Mercado Livre.
 * As credenciais do app na tela Config ML (ml_client_id e ml_client_secret)
 * têm prioridade sobre ML_CLIENT_ID e ML_CLIENT_SECRET do .env.
 * O usuário autoriza a conta pelo painel via OAuth. O retorno em /l/ml-retorno
 * troca o código de autorização pelos tokens da conta.
 * tokenML() prioriza o token do usuário e tenta renová-lo com o refresh_token.
 * Se não obtiver um token de usuário, tenta o token do app (client_credentials),
 * mantido em memória e reutilizado enquanto faltar mais de um minuto para expirar.
 */
import crypto from "node:crypto";
import { getDb } from "./db";

let token: { valor: string; expira: number } | null = null;

/** Nomes aceitos no .env para cada credencial (o painel tem prioridade). */
const ENV_ML: Record<string, string[]> = {
  ml_client_id: ["ML_CLIENT_ID", "MERCADOLIVRE_CLIENT_ID", "MELI_CLIENT_ID", "ML_APP_ID"],
  ml_client_secret: ["ML_CLIENT_SECRET", "MERCADOLIVRE_CLIENT_SECRET", "MELI_CLIENT_SECRET", "ML_SECRET_KEY"],
};

function config(chave: string): string {
  let valor = "";
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(chave) as { valor: string } | undefined;
    valor = (r?.valor || "").trim();
  } catch {
    valor = "";
  }
  if (valor) return valor;
  for (const nome of ENV_ML[chave] || []) {
    const v = (process.env[nome] || "").trim();
    if (v) return v;
  }
  return "";
}

export function salvarAppML(clientId: string, clientSecret: string) {
  const db = getDb();
  const up = db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
  up.run("ml_client_id", clientId.trim());
  if (clientSecret.trim()) up.run("ml_client_secret", clientSecret.trim());
  token = null;
}

export function appMLConfigurado(): { client_id: string; tem_secret: boolean } {
  return { client_id: config("ml_client_id"), tem_secret: Boolean(config("ml_client_secret")) };
}

/** Endereco de retorno do login do ML (precisa estar cadastrado no app, em developers.mercadolivre.com.br). */
export const RETORNO_ML = (process.env.ML_REDIRECT_URI || "https://ir.doispila.me/l/ml-retorno").trim();

function gravarConfig(chave: string, valor: string) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(chave, valor);
}

/** Link para o arthur autorizar o app com a conta dele (uma vez). O state evita retorno forjado. */
export function linkAutorizacaoML(): string {
  const id = config("ml_client_id");
  const state = crypto.randomUUID();
  gravarConfig("ml_oauth_state", `${state}|${Date.now()}`);
  const q = new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: RETORNO_ML, state });
  return `https://auth.mercadolivre.com.br/authorization?${q}`;
}

type RespToken = { access_token?: string; refresh_token?: string; expires_in?: number; user_id?: number; message?: string };

async function pedirToken(corpo: Record<string, string>): Promise<RespToken> {
  const res = await fetch("https://api.mercadolibre.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(corpo),
    signal: AbortSignal.timeout(10_000),
  });
  const d = (await res.json().catch(() => ({}))) as RespToken;
  if (!res.ok || !d.access_token) throw new Error(`Mercado Livre recusou: ${d.message || res.status}`);
  return d;
}

function guardarTokenUsuario(d: RespToken) {
  gravarConfig("ml_user_access", d.access_token || "");
  if (d.refresh_token) gravarConfig("ml_user_refresh", d.refresh_token);
  gravarConfig("ml_user_expira", String(Date.now() + (d.expires_in || 21600) * 1000));
  if (d.user_id) gravarConfig("ml_user_id", String(d.user_id));
  token = null;
}

/** Troca o code do retorno pelo token do usuario. Confere o state (no maximo 15 min). */
export async function concluirAutorizacaoML(code: string, state: string): Promise<{ ok: boolean; motivo?: string }> {
  const [esperado, quando] = config("ml_oauth_state").split("|");
  if (!esperado || esperado !== state || Date.now() - Number(quando || 0) > 15 * 60_000) return { ok: false, motivo: "link vencido ou inválido: gere outro no painel" };
  try {
    const d = await pedirToken({
      grant_type: "authorization_code", client_id: config("ml_client_id"), client_secret: config("ml_client_secret"), code, redirect_uri: RETORNO_ML,
    });
    guardarTokenUsuario(d);
    gravarConfig("ml_oauth_state", "");
    return { ok: true };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

export function usuarioMLAutorizado(): boolean {
  return Boolean(config("ml_user_refresh"));
}

/** Token do usuario (renova sozinho pelo refresh_token). null = nao autorizado ou renovacao falhou. */
async function tokenUsuarioML(): Promise<string | null> {
  const refresh = config("ml_user_refresh");
  if (!refresh) return null;
  const atual = config("ml_user_access");
  if (atual && Number(config("ml_user_expira") || 0) > Date.now() + 120_000) return atual;
  try {
    const d = await pedirToken({ grant_type: "refresh_token", client_id: config("ml_client_id"), client_secret: config("ml_client_secret"), refresh_token: refresh });
    guardarTokenUsuario(d);
    return d.access_token || null;
  } catch {
    return null; // cai no token do app: o que ja funcionava continua funcionando
  }
}

async function tokenML(): Promise<string | null> {
  const doUsuario = await tokenUsuarioML();
  if (doUsuario) return doUsuario;
  if (token && token.expira > Date.now() + 60_000) return token.valor;
  const id = config("ml_client_id");
  const secret = config("ml_client_secret");
  if (!id || !secret) return null;
  const res = await fetch("https://api.mercadolibre.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
    signal: AbortSignal.timeout(10_000),
  });
  const d = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; message?: string };
  if (!res.ok || !d.access_token) throw new Error(`Mercado Livre recusou o app: ${d.message || res.status}`);
  token = { valor: d.access_token, expira: Date.now() + (d.expires_in || 21600) * 1000 };
  return token.valor;
}

/** /p/MLB123 = produto de catalogo; MLB-123 ou MLB123 no caminho = anuncio. */
export function idDoLinkML(url: string): { tipo: "produto" | "item"; id: string } | null {
  try {
    const u = new URL(url);
    if (!/mercadoli(vre|bre)\./i.test(u.hostname)) return null;
    const p = u.pathname.match(/\/p\/(MLB\d+)/i);
    if (p) return { tipo: "produto", id: p[1].toUpperCase() };
    const i = u.pathname.match(/(MLB)-?(\d{6,})/i) || (u.searchParams.get("item_id") || "").match(/(MLB)-?(\d{6,})/i);
    if (i) return { tipo: "item", id: `MLB${i[2]}` };
  } catch {
    /* link estranho */
  }
  return null;
}

async function api(caminho: string, t: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`https://api.mercadolibre.com${caminho}`, {
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as Record<string, unknown> | null;
}

function primeiraFoto(d: Record<string, unknown> | null): string {
  const fotos = (d?.pictures as Array<{ url?: string; secure_url?: string }> | undefined) || [];
  const f = fotos[0];
  const url = f?.secure_url || f?.url || (d?.thumbnail as string) || "";
  return url.replace(/^http:/, "https:");
}

/** Foto oficial do produto do link do ML, ou "" se nao tiver app configurado ou nao achar. */
export async function fotoDoML(url: string): Promise<string> {
  const alvo = idDoLinkML(url);
  if (!alvo) return "";
  try {
    const t = await tokenML();
    if (!t) return "";
    if (alvo.tipo === "produto") {
      const d = await api(`/products/${alvo.id}`, t);
      const foto = primeiraFoto(d);
      if (foto) return foto;
      // Produto sem foto propria: pega a do anuncio vencedor
      const vencedor = (d?.buy_box_winner as { item_id?: string } | undefined)?.item_id;
      if (vencedor) return primeiraFoto(await api(`/items/${vencedor}`, t));
      return "";
    }
    return primeiraFoto(await api(`/items/${alvo.id}`, t));
  } catch {
    return "";
  }
}

/**
 * Fork: dados de preco do link do ML pela API (para ler o preco "de" quando a fonte nao manda).
 * null = sem app configurado ou nao achou.
 */
export async function dadosDePrecoML(url: string): Promise<Record<string, unknown> | null> {
  const alvo = idDoLinkML(url);
  if (!alvo) return null;
  const t = await tokenML();
  if (!t) return null;
  const d = await api(alvo.tipo === "produto" ? `/products/${alvo.id}` : `/items/${alvo.id}`, t);
  if (!d) return null;
  if (alvo.tipo === "produto") {
    const vencedor = d.buy_box_winner as { item_id?: string; original_price?: unknown } | undefined;
    if (!vencedor?.original_price && vencedor?.item_id) {
      const item = await api(`/items/${vencedor.item_id}`, t);
      if (item) return item;
    }
  }
  return d;
}

/**
 * GET autenticado na API do ML (null sem app configurado, ou se o ML nao respondeu bem).
 * Usado pelo monitor de precos (lib/monitor-precos).
 */
let ultimoStatus = 0;
let semAppAte = 0;
let erroToken = "";

/** Ultimo erro ao pedir o token do app (vazio = sem app ou token ok). Sem segredo no texto. */
export function erroTokenML(): string {
  return erroToken;
}

/** Ultimo HTTP status da API do ML (0 = nenhuma chamada ainda ou erro de rede). */
export function ultimoStatusML(): number {
  return ultimoStatus;
}

/**
 * O app do ML esta respondendo: tem token valido (so e guardado quando o ML aceita o app) e a
 * ultima chamada nao foi recusada por falta de permissao.
 */
export function appMLRespondendo(): boolean {
  return Boolean(token && token.expira > Date.now()) && ultimoStatus !== 401 && ultimoStatus !== 403;
}

/** A API do ML pode ser chamada agora (sem espera por falta de app)? */
export function mlDisponivel(): boolean {
  // Com app cadastrado, sempre tenta (a espera de 6 h e so para a API publica)
  if (config("ml_client_id") && config("ml_client_secret")) return true;
  return Date.now() >= semAppAte;
}

export async function getML(caminho: string): Promise<Record<string, unknown> | null> {
  let t: string | null = null;
  try {
    t = await tokenML();
    erroToken = "";
  } catch (err) {
    t = null;
    erroToken = (err instanceof Error ? err.message : String(err)).slice(0, 160);
  }
  // Sem app configurado, tenta a API publica; se o ML exigir login (401/403), espera 6 h
  if (!t && !mlDisponivel()) return null;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (t) headers.Authorization = `Bearer ${t}`;
  try {
    const res = await fetch(`https://api.mercadolibre.com${caminho}`, { headers, signal: AbortSignal.timeout(10_000) });
    ultimoStatus = res.status;
    if (!t && (res.status === 401 || res.status === 403)) semAppAte = Date.now() + 6 * 3_600_000;
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    return (await res.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    ultimoStatus = 0;
    return null;
  }
}
