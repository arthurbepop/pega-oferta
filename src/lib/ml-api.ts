/**
 * Fork: foto oficial do produto pela API do Mercado Livre.
 * A pagina do ML bloqueia robo (account-verification); a API com um app proprio nao.
 * Credenciais do app (developers.mercadolivre.com.br) em `configuracoes` (tela Config ML do painel):
 * ml_client_id e ml_client_secret. Sem elas no banco, vale o .env (ML_CLIENT_ID / ML_CLIENT_SECRET).
 * Token client_credentials, guardado em memoria ate expirar.
 */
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

async function tokenML(): Promise<string | null> {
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
