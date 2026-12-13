import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * Links que chegam de mensagens/fontes sao abertos pelo servidor (desencurtar, pegar foto/titulo).
 * Sem esse filtro, um link pra 127.0.0.1, 192.168.x.x ou 169.254.169.254 faria o servidor acessar
 * a propria maquina ou a rede interna. Aqui so passa endereco publico, e cada redirecionamento e
 * checado de novo.
 */

const bloqueados = new BlockList();
for (const [rede, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  bloqueados.addSubnet(rede, bits, "ipv4");
}
for (const [rede, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as const) {
  bloqueados.addSubnet(rede, bits, "ipv6");
}

/** IPv4 escondido dentro de um IPv6 (::ffff:127.0.0.1, 64:ff9b::7f00:1, ::127.0.0.1). */
function ipv4Embutido(ip: string): string | null {
  const v = ip.toLowerCase();
  const pontuado = v.match(/^(?:::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (pontuado) return pontuado[1];
  const hex = v.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const a = parseInt(hex[1], 16);
    const b = parseInt(hex[2], 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return null;
}

export function ipPrivado(ip: string): boolean {
  const limpo = ip.replace(/^\[|\]$/g, "").split("%")[0];
  const tipo = isIP(limpo);
  if (tipo === 4) return bloqueados.check(limpo, "ipv4");
  if (tipo === 6) {
    const v4 = ipv4Embutido(limpo);
    if (v4) return bloqueados.check(v4, "ipv4");
    return bloqueados.check(limpo, "ipv6");
  }
  return true;
}

/** O endereco e http(s) e TODOS os IPs do host sao publicos? */
export async function urlPublica(url: string): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (isIP(host)) return !ipPrivado(host);
  try {
    const ips = await lookup(host, { all: true, verbatim: true });
    return ips.length > 0 && ips.every((r) => !ipPrivado(r.address));
  } catch {
    return false;
  }
}

export class EnderecoBloqueado extends Error {
  constructor(url: string) {
    super(`Endereco local/privado bloqueado: ${url}`);
  }
}

const CABECALHOS_SENSIVEIS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "apikey",
  "client-token",
  "x-api-key",
  "x-whatsapp-token",
  "x-pega-segredo",
]);

function prepararInitRedirecionado(
  initAtual: RequestInit,
  urlAnterior: string,
  urlProxima: string,
  status: number
): RequestInit {
  const proximo: RequestInit = { ...initAtual };
  const mudouOrigem = new URL(urlProxima).origin !== new URL(urlAnterior).origin;
  const headers = new Headers(initAtual.headers);

  if (mudouOrigem) {
    for (const chave of Array.from(headers.keys())) {
      if (CABECALHOS_SENSIVEIS.has(chave.toLowerCase())) headers.delete(chave);
    }
  }

  const metodo = (initAtual.method || "GET").toUpperCase();
  const virarGet = status === 303 || ((status === 301 || status === 302) && metodo === "POST");
  if (virarGet) {
    proximo.method = "GET";
    delete proximo.body;
    headers.delete("content-type");
    headers.delete("content-length");
  }

  proximo.headers = headers;
  return proximo;
}

async function fetchComRedirecionamentos(
  url: string,
  init: RequestInit,
  exigirPublica: boolean,
  maxPulos: number
): Promise<Response> {
  const seguir = (init.redirect ?? "follow") === "follow";
  let atual = url;
  let initAtual: RequestInit = init;
  for (let pulo = 0; ; pulo++) {
    if (exigirPublica && !(await urlPublica(atual))) throw new EnderecoBloqueado(atual);
    const res = await fetch(atual, { ...initAtual, redirect: "manual" });
    const local = res.headers.get("location");
    if (!seguir || res.status < 300 || res.status >= 400 || !local) return res;
    if (pulo >= maxPulos) throw new Error("Redirecionamentos demais.");
    await res.body?.cancel().catch(() => {});
    const proximoUrl = new URL(local, atual).toString();
    initAtual = prepararInitRedirecionado(initAtual, atual, proximoUrl, res.status);
    atual = proximoUrl;
  }
}

/**
 * fetch que so acessa endereco publico. Com redirect "follow" (padrao) segue ate `maxPulos`
 * redirecionamentos, checando cada um e removendo credenciais se mudar de origem;
 * com "manual" devolve a resposta 3xx para quem chamou.
 */
export async function fetchSeguro(
  url: string,
  init: RequestInit = {},
  maxPulos = 5
): Promise<Response> {
  return fetchComRedirecionamentos(url, init, true, maxPulos);
}

/**
 * fetch para os endpoints de conexao (Evolution, Z-API, webhook). Por padrao so endereco publico;
 * quem roda a Evolution na propria rede libera com PEGA_PERMITIR_ENDPOINT_LOCAL=1 no .env.
 * Em qualquer modo, redirects cross-origin nunca encaminham credenciais.
 */
export function fetchConexao(url: string, init: RequestInit = {}, maxPulos = 5): Promise<Response> {
  const exigirPublica = process.env.PEGA_PERMITIR_ENDPOINT_LOCAL !== "1";
  return fetchComRedirecionamentos(url, init, exigirPublica, maxPulos);
}
