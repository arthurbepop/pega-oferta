import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable, pipeline } from "node:stream";
import zlib from "node:zlib";

/**
 * Links que chegam de mensagens/fontes sao abertos pelo servidor (desencurtar, pegar foto/titulo).
 * Sem esse filtro, um link pra 127.0.0.1, 192.168.x.x ou 169.254.169.254 faria o servidor acessar
 * a propria maquina ou a rede interna.
 *
 * Protecao em camadas:
 * - BlockList IPv4 + IPv6 (incluindo ::/96, ::ffff:0:0:0/96, NAT64 local, 6to4, Teredo e discard).
 * - Resolucao DNS pinada diretamente no `lookup` do socket TCP (elimina TOCTOU / DNS rebinding).
 * - Checagem de cada salto 3xx, removendo credenciais em mudancas de origem.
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
  ["::", 96],          // IPv4-compatible IPv6 (cobre ::, ::1, ::127.0.0.1 / ::7f00:1, ::10.0.0.1 / ::a00:1)
  ["::ffff:0:0:0", 96], // IPv4-translated (SIIT RFC 2765)
  ["64:ff9b:1::", 48],  // Local-use NAT64 (RFC 8215)
  ["100::", 64],        // Discard prefix (RFC 6666)
  ["2001::", 32],       // Teredo tunneling (RFC 4380)
  ["2001:db8::", 32],   // Documentation
  ["2002::", 16],       // 6to4 tunneling (RFC 3056)
  ["fc00::", 7],        // Unique local (ULA)
  ["fe80::", 10],       // Link-local
  ["fec0::", 10],       // Site-local (depreciado)
  ["ff00::", 8],        // Multicast
] as const) {
  bloqueados.addSubnet(rede, bits, "ipv6");
}

/** IPv4 escondido dentro de um IPv6 (::ffff:127.0.0.1, ::ffff:7f00:1, 64:ff9b::7f00:1, ::7f00:1). */
function ipv4Embutido(ip: string): string | null {
  const v = ip.toLowerCase();
  const pontuado = v.match(/^(?:::ffff:0:|::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (pontuado) return pontuado[1];
  const hex = v.match(/^(?:::ffff:0:|::ffff:|::|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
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

export type EnderecoResolvido = { address: string; family: number };
export type ResolvedorDns = (host: string) => Promise<EnderecoResolvido[]>;

const resolverSistema: ResolvedorDns = (host) => lookup(host, { all: true, verbatim: true });

function validarEstruturaUrl(url: string): URL | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return null;
  return u;
}

/** O endereco e http(s) e TODOS os IPs do host sao publicos? */
export async function urlPublica(url: string, resolver: ResolvedorDns = resolverSistema): Promise<boolean> {
  const u = validarEstruturaUrl(url);
  if (!u) return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) return !ipPrivado(host);
  try {
    const ips = await resolver(host);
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

async function serializarCorpo(init: RequestInit, headers: Headers): Promise<Buffer | null> {
  const body = init.body;
  if (body == null) return null;
  if (typeof body === "string") return Buffer.from(body, "utf8");
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (body instanceof URLSearchParams) {
    if (!headers.has("content-type")) headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
    return Buffer.from(body.toString(), "utf8");
  }
  const tmp = new Response(body);
  const ct = tmp.headers.get("content-type");
  if (ct && !headers.has("content-type")) headers.set("content-type", ct);
  return Buffer.from(await tmp.arrayBuffer());
}

/**
 * Executa um unico salto HTTP/HTTPS com o DNS validado e pinado diretamente no `lookup` do socket TCP,
 * garantindo que o socket nunca conecte a um IP diferente do validado (sem TOCTOU / DNS rebinding).
 */
async function requisicaoNoSocket(
  url: string,
  init: RequestInit,
  exigirPublica: boolean,
  resolver: ResolvedorDns
): Promise<Response> {
  const u = exigirPublica ? validarEstruturaUrl(url) : (() => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
    } catch {
      return null;
    }
  })();
  if (!u) throw new EnderecoBloqueado(url);

  const hostLimpo = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const ipLiteral = isIP(hostLimpo);
  if (exigirPublica && ipLiteral && ipPrivado(hostLimpo)) {
    throw new EnderecoBloqueado(url);
  }

  const headers = new Headers(init.headers);
  const corpo = await serializarCorpo(init, headers);
  if (corpo && !headers.has("content-length")) {
    headers.set("content-length", String(corpo.byteLength));
  }
  if (!headers.has("accept-encoding")) {
    headers.set("accept-encoding", "gzip, deflate, br");
  }

  const cabecalhosNode: Record<string, string> = {};
  headers.forEach((v, k) => {
    cabecalhosNode[k] = v;
  });

  // Lookup customizado chamado pelo proprio net.Socket no instante da conexao (1 resolucao por salto)
  const lookupPinado: http.RequestOptions["lookup"] = (hostname, opts, cb) => {
    const entregar = (lista: EnderecoResolvido[]) => {
      const familiaPedida = opts && typeof opts === "object" ? opts.family : undefined;
      const filtrados =
        familiaPedida === 4 || familiaPedida === 6
          ? lista.filter((r) => r.family === familiaPedida)
          : lista;
      const candidatos = filtrados.length > 0 ? filtrados : lista;
      if (opts && typeof opts === "object" && opts.all) {
        (cb as (err: NodeJS.ErrnoException | null, addresses: EnderecoResolvido[]) => void)(null, candidatos);
      } else {
        const escolhido = candidatos[0];
        (cb as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
          null,
          escolhido.address,
          escolhido.family
        );
      }
    };

    const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const tipoIp = isIP(h);
    if (tipoIp) {
      if (exigirPublica && ipPrivado(h)) {
        cb(new EnderecoBloqueado(url) as NodeJS.ErrnoException, "", 0);
        return;
      }
      entregar([{ address: h, family: tipoIp }]);
      return;
    }

    resolver(h)
      .then((ips) => {
        if (!ips.length || (exigirPublica && !ips.every((r) => !ipPrivado(r.address)))) {
          cb(new EnderecoBloqueado(url) as NodeJS.ErrnoException, "", 0);
          return;
        }
        entregar(ips);
      })
      .catch((err) => cb(err as NodeJS.ErrnoException, "", 0));
  };

  return new Promise<Response>((resolve, reject) => {
    const cliente = u.protocol === "https:" ? https : http;
    const reqOpts: https.RequestOptions & { autoSelectFamily?: boolean } = {
      protocol: u.protocol,
      hostname: hostLimpo,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: `${u.pathname}${u.search}`,
      method: (init.method || "GET").toUpperCase(),
      headers: cabecalhosNode,
      lookup: lookupPinado,
      autoSelectFamily: true,
      ...(u.protocol === "https:" && !ipLiteral ? { servername: hostLimpo } : {}),
    };

    let respostaRecebida = false;
    let respostaAtiva: http.IncomingMessage | null = null;
    let streamCorpoAtivo: Readable | null = null;

    const onAbort = () => {
      const motivo = init.signal?.reason instanceof Error ? init.signal.reason : new DOMException("Aborted", "AbortError");
      req.destroy(motivo);
      respostaAtiva?.destroy(motivo);
      if (streamCorpoAtivo && streamCorpoAtivo !== respostaAtiva) {
        streamCorpoAtivo.destroy(motivo);
      }
    };
    const limparAbort = () => init.signal?.removeEventListener("abort", onAbort);

    const req = cliente.request(reqOpts, (res) => {
      respostaRecebida = true;
      respostaAtiva = res;
      const status = res.statusCode || 500;
      const respHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) respHeaders.append(k, item);
        } else {
          respHeaders.set(k, v);
        }
      }

      const semCorpo = status === 101 || status === 204 || status === 205 || status === 304 || reqOpts.method === "HEAD";
      if (semCorpo) {
        limparAbort();
        res.resume();
        const r = new Response(null, { status, statusText: res.statusMessage || "", headers: respHeaders });
        Object.defineProperty(r, "url", { value: url, enumerable: true });
        resolve(r);
        return;
      }

      const enc = (res.headers["content-encoding"] || "").toLowerCase().trim();
      let streamCorpo: Readable = res;
      if (enc === "gzip" || enc === "x-gzip") {
        streamCorpo = pipeline(res, zlib.createGunzip(), () => {});
        respHeaders.delete("content-encoding");
        respHeaders.delete("content-length");
      } else if (enc === "deflate") {
        streamCorpo = pipeline(res, zlib.createInflate(), () => {});
        respHeaders.delete("content-encoding");
        respHeaders.delete("content-length");
      } else if (enc === "br") {
        streamCorpo = pipeline(res, zlib.createBrotliDecompress(), () => {});
        respHeaders.delete("content-encoding");
        respHeaders.delete("content-length");
      }

      streamCorpoAtivo = streamCorpo;
      streamCorpo.once("close", limparAbort);
      if (init.signal?.aborted) onAbort();

      const webStream = Readable.toWeb(streamCorpo) as ReadableStream<Uint8Array>;
      const r = new Response(webStream, { status, statusText: res.statusMessage || "", headers: respHeaders });
      Object.defineProperty(r, "url", { value: url, enumerable: true });
      resolve(r);
    });

    if (init.signal) {
      if (init.signal.aborted) {
        onAbort();
        return;
      }
      init.signal.addEventListener("abort", onAbort, { once: true });
      req.once("close", () => {
        if (!respostaRecebida) limparAbort();
      });
    }

    req.once("error", reject);
    if (corpo) req.write(corpo);
    req.end();
  });
}

const TIMEOUT_PADRAO_REDE_MS = 25_000;

async function fetchComRedirecionamentos(
  url: string,
  init: RequestInit,
  exigirPublica: boolean,
  maxPulos: number,
  resolver: ResolvedorDns = resolverSistema
): Promise<Response> {
  const seguir = (init.redirect ?? "follow") === "follow";
  let atual = url;
  // Garante timeout padrao ativo ate o fim da leitura do body quando o chamador nao passa signal
  let initAtual: RequestInit = init.signal ? init : { ...init, signal: AbortSignal.timeout(TIMEOUT_PADRAO_REDE_MS) };
  for (let pulo = 0; ; pulo++) {
    const res = await requisicaoNoSocket(atual, initAtual, exigirPublica, resolver);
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
 * fetch que so acessa endereco publico, com validacao DNS pinada no socket TCP.
 * Com redirect "follow" (padrao) segue ate `maxPulos` redirecionamentos, checando cada um
 * e removendo credenciais se mudar de origem; com "manual" devolve a resposta 3xx.
 */
export async function fetchSeguro(
  url: string,
  init: RequestInit = {},
  maxPulos = 5
): Promise<Response> {
  return fetchComRedirecionamentos(url, init, true, maxPulos, resolverSistema);
}

/** Variante com resolvedor DNS injetavel para testes deterministicos de pinning/anti-rebinding. */
export async function fetchSeguroComLookup(
  url: string,
  init: RequestInit = {},
  resolver: ResolvedorDns = resolverSistema,
  maxPulos = 5
): Promise<Response> {
  return fetchComRedirecionamentos(url, init, true, maxPulos, resolver);
}

/**
 * fetch para os endpoints de conexao (Evolution, Z-API, webhook). Por padrao so endereco publico;
 * quem roda a Evolution na propria rede libera com PEGA_PERMITIR_ENDPOINT_LOCAL=1 no .env.
 * Em qualquer modo, redirects cross-origin nunca encaminham credenciais.
 */
export function fetchConexao(
  url: string,
  init: RequestInit = {},
  maxPulos = 5,
  resolver: ResolvedorDns = resolverSistema
): Promise<Response> {
  const exigirPublica = process.env.PEGA_PERMITIR_ENDPOINT_LOCAL !== "1";
  return fetchComRedirecionamentos(url, init, exigirPublica, maxPulos, resolver);
}

export class PayloadMuitoGrande extends Error {
  readonly limiteBytes: number;
  constructor(limiteBytes: number) {
    super(`Payload excedeu o limite maximo de ${limiteBytes} bytes.`);
    this.name = "PayloadMuitoGrande";
    this.limiteBytes = limiteBytes;
  }
}

/**
 * Le o corpo de uma Response/Request em streaming impondo teto rigido de bytes
 * (checa Content-Length antes e cancela o reader assim que o limite for ultrapassado).
 */
export async function lerBufferComLimite(msg: Pick<Response, "headers" | "body">, maxBytes: number): Promise<Buffer> {
  const cl = Number(msg.headers.get("content-length") || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    await msg.body?.cancel().catch(() => {});
    throw new PayloadMuitoGrande(maxBytes);
  }
  if (!msg.body) return Buffer.alloc(0);

  const reader = msg.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PayloadMuitoGrande(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/** Le texto UTF-8 em streaming com teto rigido de bytes (lanca PayloadMuitoGrande ao exceder). */
export async function lerTextoComLimite(msg: Pick<Response, "headers" | "body">, maxBytes: number): Promise<string> {
  const buf = await lerBufferComLimite(msg, maxBytes);
  return buf.toString("utf8");
}

/**
 * Le HTML/texto em streaming ate `maxBytes`, retornando o conteudo truncado e cancelando o restante
 * sem lancar erro (evita rejeitar paginas de produto pesadas da Amazon/ML que passam de 2 MB).
 */
export async function lerTextoTruncadoComLimite(msg: Pick<Response, "headers" | "body">, maxBytes: number): Promise<string> {
  if (!msg.body || maxBytes <= 0) {
    await msg.body?.cancel().catch(() => {});
    return "";
  }
  const reader = msg.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength >= maxBytes) {
        const restante = maxBytes - total;
        if (restante > 0) {
          chunks.push(value.subarray(0, restante));
          total += restante;
        }
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks, total));
}

/** Le JSON de um Request Next.js em streaming com teto rigido de bytes (padrao 2 MB). */
export async function lerJsonComLimite<T = Record<string, unknown>>(
  req: Request,
  maxBytes = 2 * 1024 * 1024
): Promise<T> {
  const texto = await lerTextoComLimite(req, maxBytes);
  if (!texto.trim()) return {} as T;
  return JSON.parse(texto) as T;
}
