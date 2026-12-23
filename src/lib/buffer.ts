/**
 * Outras redes pela API oficial do Buffer (https://developers.buffer.com).
 * Instagram vira post no feed (arte do dois pila) e story; X, Threads, Bluesky, Mastodon, Facebook e LinkedIn
 * viram post com texto, link e foto. Cada canal do Buffer e um destino da esteira: "buffer:<id>".
 */
import { getDb, type Oferta } from "./db";
import { gerarArteStory } from "./arte-story";
import type { NoticiaEntrada } from "./reel-noticia";
import { gerarReel, gerarReelNoticia, gerarReelRaioX, gerarReelSetup, gerarReelShowNota, gerarReelTop3, type VideoReel } from "./reel-video";
import { legendaRaioX, legendaReel, legendaSetup, legendaShowNota, legendaTop3, type OfertaReel } from "./reel-texto";
import type { ProvaRaioX } from "./reel-roteiro";
import { criticarReel, registrarCritica } from "./reel-critica";
import { legendaTikTokComSerie, serieDoReel } from "./reel-serie";
import { legendaInstagram, textoParaRede, threadThreads, threadX, TOPICO_THREADS, type OfertaTexto } from "./texto-redes";
import { gerarArteApresentacao, gerarArteFeedInstagram } from "./arte-achado";
import { APRESENTACAO_THREADS, LEGENDA_APRESENTACAO_INSTAGRAM, LIMITE_TEXTO, precisaApresentacao, validarTextoApresentacao } from "./apresentacao-redes";
import { descontoDoAchado } from "./achado-criterio";
import { avaliacaoDaOferta, contextoDaNota } from "./contexto-nota";
import { lerRegrasInstagram } from "./regras-instagram";
import { vaiProFeed } from "./instagram-criterio";
import { notaOferta } from "./nota-oferta";
import { detectarLoja, NOMES_LOJAS, type LojaDetectada } from "./afiliado";
import { seloLojaOficial } from "./ganchos";
import { escolhaDaOferta } from "./parser";
import { formatarTituloExibicao } from "./titulo-oferta";
import { condicoesDaOferta, linhaChegarNoValor, precoPorUnidade } from "./oferta-extras";
import { precoNoPix } from "./preco";
import { fotoComMarca } from "./marca-dagua";
import { custoDoPost, lerCabecalhoRateLimit, registrarLeitura, situacaoCota, type CotaConta, type SituacaoCota } from "./buffer-cota";
import { diaNoFuso } from "./fuso";
import { textoChamadaComResposta, textoChamadaInstagram, textoChamadaUmPost } from "./chamada-grupo-texto";

const API = "https://api.buffer.com";
const UPLOADS = "https://uploads.buffer.com/uploads";
const CONTAS = "buffer_contas";
// Versao antiga guardava uma chave so; migra na primeira leitura
const CHAVE_ANTIGA = "buffer_chave";
const ORG_ANTIGA = "buffer_org";

export const PREFIXO_BUFFER = "buffer:";

/** Redes que o pega publica pelo Buffer. As outras (TikTok, YouTube, Pinterest...) pedem video ou outro formato. */
export const REDES_BUFFER: Record<string, string> = {
  instagram: "Instagram (story e feed das bombas)",
  twitter: "X",
  threads: "Threads",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

/**
 * Uma conta do Buffer. Da para ligar varias: o plano gratis tem 3 canais por conta,
 * entao quem tem mais perfis junta contas gratis em vez de pagar o plano pago.
 */
export interface ContaBuffer {
  id: string;
  nome: string;
  chave: string;
  org: string;
  criado_em: string;
}

export interface CanalBuffer {
  id: string;
  nome: string;
  rede: string;
  tipo: string;
  avatar: string;
  conta_id: string;
  suportado: boolean;
  /** Instagram pessoal so aceita lembrete no celular: nao da para publicar sozinho. */
  so_lembrete: boolean;
  bloqueado: boolean;
}

function lerCfg(chave: string): string {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(chave) as { valor: string } | undefined;
  return row?.valor || "";
}

function gravarCfg(chave: string, valor: string) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(chave, valor);
}

export function contasBuffer(): ContaBuffer[] {
  const bruto = lerCfg(CONTAS);
  if (!bruto) {
    const chave = lerCfg(CHAVE_ANTIGA);
    const org = lerCfg(ORG_ANTIGA);
    if (!chave || !org) return [];
    const contas = [{ id: "conta_1", nome: "Conta 1", chave, org, criado_em: new Date().toISOString() }];
    gravarContas(contas);
    getDb().prepare("DELETE FROM configuracoes WHERE chave IN (?, ?)").run(CHAVE_ANTIGA, ORG_ANTIGA);
    return contas;
  }
  try {
    const lista = JSON.parse(bruto) as ContaBuffer[];
    return Array.isArray(lista) ? lista.filter((c) => c && c.id && c.chave && c.org) : [];
  } catch {
    return [];
  }
}

function gravarContas(contas: ContaBuffer[]) {
  gravarCfg(CONTAS, JSON.stringify(contas));
  cacheCanais = null;
  // Remove do mapa persistido canais de contas que nao existem mais
  const idsValidos = new Set(contas.map((c) => c.id));
  const mapaAtual = lerMapaCanais();
  const filtrado: Record<string, string> = {};
  let mudou = false;
  for (const [canalId, contaId] of Object.entries(mapaAtual)) {
    if (idsValidos.has(contaId)) filtrado[canalId] = contaId;
    else mudou = true;
  }
  if (mudou) gravarCfg(CFG_MAPA_CANAIS, JSON.stringify(filtrado));
}

export function bufferConfigurado(): boolean {
  return contasBuffer().length > 0;
}

/** Final da chave, para a tela mostrar qual esta salva sem expor a chave. */
export function mascararChave(chave: string): string {
  return chave ? `••••${chave.slice(-4)}` : "";
}

/** Fork: o que sobra da cota da API em cada conta, lido do cabecalho RateLimit de cada resposta. */
const CFG_COTA = "buffer_cota";
const CFG_MAPA_CANAIS = "buffer_mapa_canais";

function diaLocal(agora = new Date()): string {
  return diaNoFuso(agora);
}

function lerMapaCanais(): Record<string, string> {
  try {
    const bruto = JSON.parse(lerCfg(CFG_MAPA_CANAIS) || "{}");
    return bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function salvarMapaCanais(canais: CanalBuffer[]) {
  try {
    const contasValidas = new Set(contasBuffer().map((c) => c.id));
    const mapa = lerMapaCanais();
    for (const [canalId, contaId] of Object.entries(mapa)) {
      if (!contasValidas.has(contaId)) delete mapa[canalId];
    }
    for (const c of canais) {
      if (c.id && c.conta_id) mapa[c.id] = c.conta_id;
    }
    gravarCfg(CFG_MAPA_CANAIS, JSON.stringify(mapa));
  } catch {
    /* persistencia auxiliar de cold-start */
  }
}

function lerCotas(): Record<string, CotaConta> {
  try {
    return JSON.parse(lerCfg(CFG_COTA) || "{}") as Record<string, CotaConta>;
  } catch {
    return {};
  }
}

function anotarCota(chave: string, cabecalho: string | null, politica: string | null) {
  try {
    const janelas = lerCabecalhoRateLimit(cabecalho, politica);
    if (!janelas.length) return;
    const conta = contasBuffer().find((c) => c.chave === chave);
    if (!conta) return;
    const cotas = lerCotas();
    const agora = new Date();
    const nova = registrarLeitura(cotas[conta.id] || null, janelas, agora, diaLocal(agora));
    if (!nova) return;
    cotas[conta.id] = nova;
    gravarCfg(CFG_COTA, JSON.stringify(cotas));
  } catch {
    // A cota e um extra: se nao der para anotar, o post segue
  }
}

/** Situacao da cota de uma conta (para a tela): um pedido de custo. */
export function situacaoCotaDaConta(contaId: string): SituacaoCota {
  const agora = new Date();
  return situacaoCota(lerCotas()[contaId] || null, 1, agora, diaLocal(agora));
}

/** Conta dona do canal sem ir ao Buffer: com uma conta so, e ela; senao, cache em memoria ou mapa persistido no SQLite. */
function contaDoCanalSemPedido(canalId: string): ContaBuffer | undefined {
  const contas = contasBuffer();
  if (contas.length === 1) return contas[0];
  const contaId =
    cacheCanais?.canais.find((c) => c.id === canalId)?.conta_id ||
    lerMapaCanais()[canalId];
  return contaId ? contas.find((c) => c.id === contaId) : undefined;
}

/**
 * Fork: o automatico pode postar neste canal sem estourar a cota do Buffer? Divide o que sobra
 * do mes pelos dias que faltam (ver lib/buffer-cota). Sem leitura ainda, libera.
 */
export function cotaLiberaCanal(canalId: string, rede: string): SituacaoCota {
  const conta = contaDoCanalSemPedido(canalId);
  if (!conta) return { ok: true, motivo: "" };
  const agora = new Date();
  const custo = custoDoPost(rede, rede === "instagram" && lerRegrasInstagram().story);
  return situacaoCota(lerCotas()[conta.id] || null, custo, agora, diaLocal(agora));
}

export type TipoErroBuffer = "validacao" | "auth" | "rate_limit" | "rede" | "http";

export class ErroBufferGraphql extends Error {
  readonly tipo: TipoErroBuffer;
  readonly status?: number;
  constructor(tipo: TipoErroBuffer, message: string, status?: number) {
    super(message);
    this.name = "ErroBufferGraphql";
    this.tipo = tipo;
    this.status = status;
  }
}

/**
 * Fallback de thread -> post simples so e seguro em erro explicito de validacao/schema GraphQL.
 * Timeout, erro de rede, HTTP 429, 401/403 ou 5xx nunca acionam fallback (evita postagem duplicada).
 */
export function erroPermiteFallbackThreadBuffer(err: unknown): boolean {
  return err instanceof ErroBufferGraphql && err.tipo === "validacao";
}

async function graphql<T>(chave: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  if (!chave) throw new ErroBufferGraphql("auth", "Conecte uma conta do Buffer em Outras Redes.");
  let res: Response;
  try {
    res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new ErroBufferGraphql("rede", err instanceof Error ? err.message : "Falha de rede ao falar com o Buffer.");
  }
  anotarCota(chave, res.headers.get("RateLimit"), res.headers.get("RateLimit-Policy"));
  if (res.status === 401 || res.status === 403) {
    throw new ErroBufferGraphql("auth", "O Buffer recusou a chave. Confira ou gere outra em Buffer → API.", res.status);
  }
  if (res.status === 429) {
    throw new ErroBufferGraphql("rate_limit", "Limite de pedidos do Buffer atingido. Tente mais tarde.", 429);
  }
  const corpo = (await res.json().catch(() => null)) as { data?: T; errors?: Array<{ message?: string; extensions?: { code?: string } }> } | null;
  if (!res.ok || !corpo) {
    throw new ErroBufferGraphql("http", `Buffer respondeu HTTP ${res.status}.`, res.status);
  }
  if (corpo.errors?.length) {
    const primeiro = corpo.errors[0];
    const code = (primeiro.extensions?.code || "").toUpperCase();
    const msg = primeiro.message || "Erro no Buffer.";
    if (code === "UNAUTHENTICATED" || code === "FORBIDDEN") {
      throw new ErroBufferGraphql("auth", "Chave expirada ou revogada. Gere outra em Buffer → API e troque aqui.");
    }
    if (code === "TOO_MANY_REQUESTS" || /rate\s*limit/i.test(msg)) {
      throw new ErroBufferGraphql("rate_limit", msg);
    }
    if (code === "INTERNAL_SERVER_ERROR") {
      throw new ErroBufferGraphql("http", msg, 500);
    }
    throw new ErroBufferGraphql("validacao", msg);
  }
  return corpo.data as T;
}

/** Confere a chave no Buffer e guarda a conta (ou troca a chave de uma conta que ja existe). */
export async function salvarContaBuffer(entrada: { id?: string; nome?: string; chave: string }): Promise<ContaBuffer> {
  const chave = entrada.chave.trim();
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(chave)) throw new Error("Chave do Buffer inválida.");
  const d = await graphql<{ account: { organizations: Array<{ id: string }> } }>(chave, "query { account { organizations { id } } }");
  const org = d.account?.organizations?.[0]?.id;
  if (!org) throw new Error("Essa conta do Buffer não tem organização.");

  const contas = contasBuffer();
  const repetida = contas.find((c) => c.org === org && c.id !== entrada.id);
  if (repetida) throw new Error(`Essa chave é da mesma conta que "${repetida.nome}".`);
  const nome = (entrada.nome || "").trim().slice(0, 40);
  const existente = entrada.id ? contas.find((c) => c.id === entrada.id) : undefined;
  let conta: ContaBuffer;
  if (existente) {
    conta = { ...existente, chave, org, nome: nome || existente.nome };
    gravarContas(contas.map((c) => (c.id === conta.id ? conta : c)));
  } else {
    const n = contas.reduce((m, c) => Math.max(m, Number(c.id.replace(/\D/g, "")) || 0), 0) + 1;
    conta = { id: `conta_${n}`, nome: nome || `Conta ${n}`, chave, org, criado_em: new Date().toISOString() };
    gravarContas([...contas, conta]);
  }
  return conta;
}

export function renomearContaBuffer(id: string, nome: string) {
  const limpo = nome.trim().slice(0, 40);
  if (!limpo) throw new Error("Dê um nome para a conta.");
  gravarContas(contasBuffer().map((c) => (c.id === id ? { ...c, nome: limpo } : c)));
}

/** Tira a conta. Devolve os canais dela que conhecia, para a esteira tirar os destinos tambem. */
export function removerContaBuffer(id: string): string[] {
  const canais = (cacheCanais?.canais || []).filter((c) => c.conta_id === id).map((c) => c.id);
  gravarContas(contasBuffer().filter((c) => c.id !== id));
  return canais;
}

let cacheCanais: { em: number; canais: CanalBuffer[]; erros: Record<string, string> } | null = null;

type CanalApi = { id: string; name: string; service: string; type: string; avatar?: string; isLocked: boolean; isDisconnected: boolean };

/** Canais de todas as contas. Uma conta com problema nao derruba as outras: o erro vem em "erros". */
export async function listarCanaisBuffer(forcar = false): Promise<{ canais: CanalBuffer[]; erros: Record<string, string> }> {
  if (!forcar && cacheCanais && Date.now() - cacheCanais.em < 5 * 60_000) return cacheCanais;
  const contas = contasBuffer();
  const respostas = await Promise.all(
    contas.map(async (conta) => {
      try {
        const consulta = (campos: string) =>
          graphql<{ channels: CanalApi[] }>(
            conta.chave,
            `query($org: OrganizationId!) { channels(input: { organizationId: $org }) { ${campos} } }`,
            { org: conta.org }
          );
        const campos = "id name service type isLocked isDisconnected";
        // A foto do perfil e um extra: se o Buffer nao tiver o campo, lista sem ela
        const d = await consulta(`${campos} avatar`).catch((e: Error) => {
          if (/avatar/i.test(e.message)) return consulta(campos);
          throw e;
        });
        return { conta, canais: d.channels || [], erro: "" };
      } catch (e) {
        return { conta, canais: [] as CanalApi[], erro: e instanceof Error ? e.message : "Falha ao listar os canais." };
      }
    })
  );
  const vistos = new Set<string>();
  const canais: CanalBuffer[] = [];
  const erros: Record<string, string> = {};
  for (const r of respostas) {
    if (r.erro) erros[r.conta.id] = r.erro;
    for (const c of r.canais) {
      if (vistos.has(c.id)) continue;
      vistos.add(c.id);
      canais.push({
        id: c.id,
        nome: c.name,
        rede: c.service,
        tipo: c.type,
        avatar: /^https:\/\//.test(c.avatar || "") ? c.avatar || "" : "",
        conta_id: r.conta.id,
        suportado: c.service in REDES_BUFFER,
        so_lembrete: c.service === "instagram" && c.type === "profile",
        bloqueado: c.isLocked || c.isDisconnected,
      });
    }
  }
  cacheCanais = { em: Date.now(), canais, erros };
  salvarMapaCanais(canais);
  return cacheCanais;
}

export function limparCacheCanaisBufferParaTeste() {
  cacheCanais = null;
}

export async function canaisBuffer(forcar = false): Promise<CanalBuffer[]> {
  return (await listarCanaisBuffer(forcar)).canais;
}

/** Conta do Buffer dona do canal. Se o canal e novo, atualiza a lista uma vez antes de desistir. */
async function contaDoCanal(canalId: string): Promise<ContaBuffer> {
  // Fork: com uma conta so, nao gasta pedido da cota listando canais a cada post
  const unica = contasBuffer();
  if (unica.length === 1) return unica[0];
  let canal = (await canaisBuffer()).find((c) => c.id === canalId);
  if (!canal) canal = (await canaisBuffer(true)).find((c) => c.id === canalId);
  const conta = canal && contasBuffer().find((c) => c.id === canal.conta_id);
  if (!conta) throw new Error("Esse canal não está em nenhuma conta do Buffer conectada.");
  return conta;
}

/** Fork: no X, o link vai numa resposta (link no post derruba o alcance). "0" desliga. */
export const CFG_X_LINK_NA_RESPOSTA = "x_link_na_resposta";
export function xLinkNaResposta(): boolean {
  return lerCfg(CFG_X_LINK_NA_RESPOSTA) !== "0";
}
export function definirXLinkNaResposta(ligado: boolean) {
  gravarCfg(CFG_X_LINK_NA_RESPOSTA, ligado ? "1" : "0");
}

/**
 * Fork: no Threads, o post sai com a foto (no estudo do Buffer de 2026, post com imagem teve
 * engajamento mediano maior que so texto). "1" = so texto, para testar a conversa sem foto.
 */
export const CFG_THREADS_SO_TEXTO = "threads_so_texto";
export function threadsSoTexto(): boolean {
  return lerCfg(CFG_THREADS_SO_TEXTO) === "1";
}
export function definirThreadsSoTexto(ligado: boolean) {
  gravarCfg(CFG_THREADS_SO_TEXTO, ligado ? "1" : "0");
}

export function nomeDestinoBuffer(c: Pick<CanalBuffer, "nome" | "rede">): string {
  return `${REDES_BUFFER[c.rede] || c.rede} · ${c.nome}`;
}

/** Sobe a arte para o Buffer (o upload nao conta no limite de pedidos) e devolve o id do arquivo. */
async function subirImagem(conta: ContaBuffer, jpeg: Buffer): Promise<string> {
  return subirArquivo(conta, jpeg, "oferta.jpg");
}

/** Upload de qualquer midia (o Buffer le o formato pela extensao do nome). */
async function subirArquivo(conta: ContaBuffer, dados: Buffer, nome: string): Promise<string> {
  const b64 = (v: string) => Buffer.from(v).toString("base64");
  const res = await fetch(UPLOADS, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${conta.chave}`,
      "Tus-Resumable": "1.0.0",
      "Content-Type": "application/offset+octet-stream",
      "Upload-Length": String(dados.length),
      "Upload-Metadata": `filename ${b64(nome)},organizationId ${b64(conta.org)}`,
    },
    body: new Uint8Array(dados),
    signal: AbortSignal.timeout(120_000),
  });
  const d = (await res.json().catch(() => ({}))) as { id?: string; status?: string; message?: string };
  if (res.status === 403) throw new Error("A chave do Buffer não tem permissão de enviar imagem (assets:write).");
  if (!res.ok || !d.id) throw new Error(d.message || `Upload no Buffer falhou (HTTP ${res.status}).`);
  return d.id;
}

type ResultadoPost = { createPost: { post?: { id: string; status: string }; message?: string } };
const CRIAR_POST = `mutation($input: CreatePostInput!) {
  createPost(input: $input) {
    ... on PostActionSuccess { post { id status } }
    ... on MutationError { message }
  }
}`;

/** Desconto que a arte mostra: o real (historico de 90 dias) quando ha, senao o da loja. 0 se maquiado. */
function descontoDaArte(oferta: Oferta): number {
  try {
    return descontoDoAchado(oferta, contextoDaNota(oferta as Parameters<typeof contextoDaNota>[0]).historico);
  } catch {
    return descontoDoAchado(oferta, null);
  }
}

/** Timeout/rede ou 5xx no createPost: o Buffer pode ter criado o post mesmo sem responder. 4xx, auth e validacao sao definitivos. */
export function falhaIncerta(e: unknown): boolean {
  return e instanceof ErroBufferGraphql && (e.tipo === "rede" || (e.tipo === "http" && (e.status ?? 500) >= 500));
}

/** Cria um post e diz se deu certo (sem lancar erro). */
async function criarPost(
  conta: ContaBuffer,
  input: Record<string, unknown>,
  onde: string
): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  try {
    const d = await graphql<ResultadoPost>(conta.chave, CRIAR_POST, { input });
    const p = d.createPost?.post;
    if (!p) return { ok: false, detalhe: d.createPost?.message || `O Buffer não aceitou o ${onde}.` };
    if (p.status === "error") return { ok: false, detalhe: `O Buffer aceitou, mas a rede recusou o ${onde}.` };
    return { ok: true, detalhe: "" };
  } catch (e) {
    // Timeout ou erro de servidor: o Buffer pode ter criado o post mesmo sem responder
    return { ok: false, detalhe: e instanceof Error ? e.message : `Falha no ${onde}.`, incerto: falhaIncerta(e) };
  }
}

/** Fork: posts no feed do Instagram hoje, por canal (o story nao conta). */
const CFG_FEED_HOJE = "instagram_feed_hoje";

function feedHoje(canalId: string): number {
  try {
    const d = JSON.parse(lerCfg(CFG_FEED_HOJE) || "{}") as { dia?: string; n?: Record<string, number> };
    return d.dia === diaLocal() ? d.n?.[canalId] || 0 : 0;
  } catch {
    return 0;
  }
}

function contarFeed(canalId: string) {
  let d: { dia?: string; n?: Record<string, number> } = {};
  try {
    d = JSON.parse(lerCfg(CFG_FEED_HOJE) || "{}");
  } catch {
    d = {};
  }
  const hoje = diaLocal();
  const n = d.dia === hoje ? d.n || {} : {};
  n[canalId] = (n[canalId] || 0) + 1;
  gravarCfg(CFG_FEED_HOJE, JSON.stringify({ dia: hoje, n }));
}

/** Nota da oferta (a mesma da esteira); 0 se nao der para calcular. */
function notaDaOferta(oferta: Oferta): number {
  try {
    // Mesma conta da esteira (lib/grupos, motivoDescarte): loja pelo link de afiliado
    const o = oferta as Parameters<typeof contextoDaNota>[0];
    return notaOferta({ ...oferta, loja: detectarLoja(oferta.url_afiliado || "") } as Parameters<typeof notaOferta>[0], contextoDaNota(o)).nota;
  } catch {
    return 0;
  }
}

/** O preco da oferta foi conferido (historico ou mercado), e nao so o "de" que a loja informou? */
function precoConferido(oferta: Oferta): boolean {
  try {
    const a = avaliacaoDaOferta(oferta as Parameters<typeof avaliacaoDaOferta>[0]);
    return (a.confianca === "alta" || a.confianca === "media") && !a.maquiado && !a.acima_do_normal;
  } catch {
    return false;
  }
}

/**
 * Fork: no Instagram, toda oferta que chega sai no story (mesmo ritmo do X). As bombas (nota 80+)
 * tambem vao para o feed com a arte do dois pila (4:5) e legenda com "link na bio", poucas por dia.
 * Se um dos dois falhar, o outro segue. A regra fica em lib/instagram-criterio.
 */
async function publicarNoInstagram(
  conta: ContaBuffer,
  base: Record<string, unknown>,
  oferta: Oferta,
  comGancho: OfertaTexto
): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  const ig = lerRegrasInstagram();
  const canalId = String(base.channelId || "");
  const comFeed = vaiProFeed(notaDaOferta(oferta), feedHoje(canalId), ig, precoConferido(oferta));
  let feed: PartePost = null;
  if (comFeed) {
    try {
      const arte = await gerarArteFeedInstagram(oferta, descontoDaArte(oferta));
      const id = await subirImagem(conta, arte);
      feed = await criarPost(
        conta,
        { ...base, text: legendaInstagram(comGancho), assets: [{ image: { id } }], metadata: { instagram: { type: "post", shouldShareToFeed: true } } },
        "post do feed"
      );
    } catch (e) {
      // Sem foto do produto nao ha arte do feed: fica so o story
      feed = { ok: false, detalhe: e instanceof Error ? e.message : "Falha na arte do feed." };
    }
    if (feed.ok) contarFeed(canalId);
  }
  let story: PartePost = null;
  if (ig.story) {
    try {
      // Story: o texto nao aparece, vai so para o historico do Buffer
      const arte = await gerarArteStory(oferta);
      const id = await subirImagem(conta, arte);
      story = await criarPost(
        conta,
        { ...base, text: oferta.titulo.slice(0, 200), assets: [{ image: { id } }], metadata: { instagram: { type: "story", shouldShareToFeed: false } } },
        "story"
      );
    } catch (e) {
      story = { ok: false, detalhe: e instanceof Error ? e.message : "Falha na arte do story." };
    }
  }
  return resultadoInstagram(feed, story);
}

type PartePost = { ok: boolean; detalhe: string; incerto?: boolean } | null;

/** Parte que nao saiu: "falhou" so quando a falha e certa; timeout/5xx "ficou sem confirmação". */
function comoFicou(p: { incerto?: boolean }): string {
  return p.incerto ? "ficou sem confirmação" : "falhou";
}

/**
 * Junta feed e story num resultado so. Timeout ou 5xx no createPost e "incerto": o Buffer pode ter
 * criado o post. Fica ok=false (nao conta como entregue nas metricas) com incerto=true; o disparador
 * grava status 'incerto' e a esteira nao manda a mesma oferta de novo a esse destino
 * (21/12/2026: story deu timeout as 12h02 e a mesma oferta voltou ao story as 14h02).
 * Falha definitiva (inclusive arte/upload) continua erro; outra oferta segue normal.
 */
export function resultadoInstagram(feed: PartePost, story: PartePost): { ok: boolean; detalhe: string; incerto?: boolean } {
  if (!feed && !story) return { ok: false, detalhe: "Instagram sem story e a oferta não é bomba para o feed." };
  if (feed?.ok && story?.ok) return { ok: true, detalhe: "Publicado pelo Buffer (Instagram: story e feed, é bomba)." };
  if (story?.ok) return { ok: true, detalhe: feed ? `Publicado pelo Buffer (Instagram: story; o feed ${comoFicou(feed)}: ${feed.detalhe})` : "Publicado pelo Buffer (Instagram: story)." };
  if (feed?.ok) return { ok: true, detalhe: story ? `Publicado pelo Buffer (Instagram: feed; o story ${comoFicou(story)}: ${story.detalhe})` : "Publicado pelo Buffer (Instagram: feed)." };
  const incerto = [story, feed].find((p) => p?.incerto);
  if (incerto) return { ok: false, incerto: true, detalhe: `Buffer não confirmou o Instagram (${incerto.detalhe}); não repito para não duplicar.` };
  return { ok: false, detalhe: story?.detalhe || feed?.detalhe || "O Instagram não aceitou o post." };
}

/** Publica a oferta agora no canal do Buffer. A rede vem da esteira (salva quando o canal foi ligado). */
export async function publicarOfertaNoBuffer(
  canalId: string,
  rede: string,
  oferta: Oferta,
  mensagem: string,
  /** Fork (BUG): gancho fixo no lugar do escolhido (ex.: "bug de preço! corre"). */
  ganchoForcado?: string
): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  // So vira incerto se a falha veio do createPost: antes dele (conta, foto) nada pode ter sido criado
  let pediuPost = false;
  try {
    if (!(rede in REDES_BUFFER)) return { ok: false, detalhe: `O pega ainda não publica em ${rede} pelo Buffer.` };
    const conta = await contaDoCanal(canalId);

    const input: Record<string, unknown> = { channelId: canalId, schedulingType: "automatic", mode: "shareNow" };
    // Fork: gancho + linhas extras (preco por unidade, pra chegar no valor, loja oficial)
    const condicoes = condicoesDaOferta(oferta.texto_original, oferta.cupom, precoNoPix(oferta.texto_original, oferta.preco));
    // Mesmo gancho dos grupos (mesma escolha) e o titulo limpo (sem emoji colado da fonte)
    const escolha = escolhaDaOferta(oferta);
    const lojaNome = oferta.loja && oferta.loja !== "outra" ? (NOMES_LOJAS[oferta.loja as LojaDetectada] || oferta.loja).toLowerCase() : "";
    const comGancho: OfertaTexto = {
      ...oferta,
      titulo: formatarTituloExibicao(escolha.tituloLimpo),
      loja: lojaNome || undefined,
      gancho: ganchoForcado || escolha.gancho,
      extras: {
        unidade: precoPorUnidade(oferta.titulo, oferta.preco),
        condicoes: linhaChegarNoValor(condicoes),
        selo: seloLojaOficial(oferta.texto_original),
      },
    };
    if (rede === "instagram") {
      return await publicarNoInstagram(conta, input, oferta, comGancho);
    } else {
      input.text = textoParaRede(rede, comGancho, mensagem);
      if (/^https:\/\//i.test(oferta.imagem_url || "")) {
        // Fork: foto com a marca d'agua do dois pila; se nao der, a URL original
        const marcada = await fotoComMarca(oferta.imagem_url);
        let idFoto = "";
        if (marcada) idFoto = await subirImagem(conta, marcada).catch(() => "");
        input.assets = [{ image: idFoto ? { id: idFoto } : { url: oferta.imagem_url } }];
      }
      if (rede === "facebook") input.metadata = { facebook: { type: "post" } };
      if (rede === "threads" && xLinkNaResposta()) {
        // Fork: no Threads, como no X: o 1o post (com foto) sem link e o link na resposta.
        // O topico "Promoções" leva o post a quem acompanha o tema. Se o Buffer recusar, sai o post normal.
        const { post, resposta } = threadThreads(comGancho);
        const primeiro: Record<string, unknown> = { text: post };
        if (input.assets && !threadsSoTexto()) primeiro.assets = input.assets;
        const emThread = { ...input, text: post, metadata: { threads: { type: "post", topic: TOPICO_THREADS, thread: [primeiro, { text: resposta }] } } };
        delete (emThread as Record<string, unknown>).assets;
        try {
          pediuPost = true;
          const d = await graphql<ResultadoPost>(conta.chave, CRIAR_POST, { input: emThread });
          const p = d.createPost?.post;
          if (p && p.status !== "error") return { ok: true, detalhe: "Publicado pelo Buffer (Threads, link na resposta)." };
        } catch (err) {
          if (!erroPermiteFallbackThreadBuffer(err)) throw err;
          // erro explicito de validacao: segue para o post normal, com o link no proprio post
        }
      }
      if (rede === "twitter" && xLinkNaResposta()) {
        // Fork: thread de 2 posts. O 1o (com foto) e o que o X distribui; o link fica no 2o
        const { post, resposta } = threadX(comGancho);
        const primeiro: Record<string, unknown> = { text: post };
        if (input.assets) primeiro.assets = input.assets;
        const emThread = { ...input, text: post, metadata: { twitter: { thread: [primeiro, { text: resposta }] } } };
        delete (emThread as Record<string, unknown>).assets;
        try {
          pediuPost = true;
          const d = await graphql<ResultadoPost>(conta.chave, CRIAR_POST, { input: emThread });
          const p = d.createPost?.post;
          if (p && p.status !== "error") return { ok: true, detalhe: "Publicado pelo Buffer (X, link na resposta)." };
        } catch (err) {
          if (!erroPermiteFallbackThreadBuffer(err)) throw err;
          // erro explicito de validacao: segue para o post normal, com o link no proprio post
        }
      }
    }

    pediuPost = true;
    const d = await graphql<ResultadoPost>(conta.chave, CRIAR_POST, { input });
    const post = d.createPost?.post;
    if (!post) return { ok: false, detalhe: d.createPost?.message || "O Buffer não aceitou o post." };
    if (post.status === "error") return { ok: false, detalhe: "O Buffer aceitou, mas a rede recusou o post." };
    return { ok: true, detalhe: `Publicado pelo Buffer (${REDES_BUFFER[rede]}).` };
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao falar com o Buffer.", incerto: (pediuPost && falhaIncerta(e)) || undefined };
  }
}

/**
 * Fork: publica uma sequencia no X (post principal + respostas), por exemplo o corre do dia.
 * A foto (opcional) vai no primeiro post, com a marca d'agua do dois pila.
 */
export async function publicarSequenciaX(canalId: string, partes: string[], imagem?: string | Buffer): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  let pediuPost = false;
  try {
    if (!partes.length) return { ok: false, detalhe: "Nada para postar." };
    const conta = await contaDoCanal(canalId);
    const primeiro: Record<string, unknown> = { text: partes[0] };
    const imagemUrl = typeof imagem === "string" ? imagem : "";
    if (Buffer.isBuffer(imagem)) {
      // Arte pronta (ex.: arte do corre do dia)
      const id = await subirImagem(conta, imagem).catch(() => "");
      if (id) primeiro.assets = [{ image: { id } }];
    } else if (imagemUrl && /^https:\/\//i.test(imagemUrl)) {
      const marcada = await fotoComMarca(imagemUrl);
      const id = marcada ? await subirImagem(conta, marcada).catch(() => "") : "";
      primeiro.assets = [{ image: id ? { id } : { url: imagemUrl } }];
    }
    const thread = [primeiro, ...partes.slice(1).map((text) => ({ text }))];
    // Uma parte so: post normal (com a foto), sem sequencia
    const input: Record<string, unknown> =
      partes.length > 1
        ? { channelId: canalId, schedulingType: "automatic", mode: "shareNow", text: partes[0], metadata: { twitter: { thread } } }
        : { channelId: canalId, schedulingType: "automatic", mode: "shareNow", text: partes[0], ...(primeiro.assets ? { assets: primeiro.assets } : {}) };
    pediuPost = true;
    const d = await graphql<ResultadoPost>(conta.chave, CRIAR_POST, { input });
    const post = d.createPost?.post;
    if (!post) return { ok: false, detalhe: d.createPost?.message || "O Buffer não aceitou a sequência." };
    if (post.status === "error") return { ok: false, detalhe: "O Buffer aceitou, mas o X recusou a sequência." };
    return { ok: true, detalhe: `Sequência publicada no X (${partes.length} posts).` };
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao falar com o Buffer.", incerto: (pediuPost && falhaIncerta(e)) || undefined };
  }
}

/** Fork: canais (id) que ja tiveram o post de apresentacao, ou em que ele foi pulado. */
const CFG_APRESENTACAO = "buffer_apresentacao";

function apresentacoes(): Record<string, string> {
  try {
    return JSON.parse(lerCfg(CFG_APRESENTACAO) || "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

export function apresentacaoFeita(canalId: string): boolean {
  return !!apresentacoes()[canalId];
}

/** Marca a apresentacao do canal (publicada ou pulada). */
export function marcarApresentacao(canalId: string, como: "publicada" | "pulada") {
  const a = apresentacoes();
  a[canalId] = `${como} ${new Date().toISOString()}`;
  gravarCfg(CFG_APRESENTACAO, JSON.stringify(a));
}

/** O automatico segura ofertas neste canal ate a apresentacao sair? (Threads e Instagram) */
export function esperaApresentacao(canalId: string, rede: string): boolean {
  return precisaApresentacao(rede, apresentacaoFeita(canalId));
}

/** Textos padrao da apresentacao, para a tela mostrar e deixar editar. */
export function textosApresentacao() {
  return { threads: APRESENTACAO_THREADS, instagram: { legenda: LEGENDA_APRESENTACAO_INSTAGRAM } };
}

export { gerarArteApresentacao };

/**
 * Fork: publica o post de apresentacao no canal, pelo botao da tela Redes (o dono decide).
 * Threads: post com a arte e a pergunta, link do grupo na resposta. Instagram: arte de apresentacao
 * no feed com a legenda. Deu certo, marca o canal e o automatico passa a mandar ofertas.
 */
export async function publicarApresentacao(
  canalId: string,
  rede: string,
  textos: { post?: unknown; resposta?: unknown; legenda?: unknown } = {}
): Promise<{ ok: boolean; detalhe: string }> {
  try {
    const conta = await contaDoCanal(canalId);
    const base = { channelId: canalId, schedulingType: "automatic", mode: "shareNow" };
    if (rede === "threads") {
      const post = validarTextoApresentacao(textos.post ?? APRESENTACAO_THREADS.post, LIMITE_TEXTO.threads);
      if ("erro" in post) return { ok: false, detalhe: post.erro };
      const resposta = validarTextoApresentacao(textos.resposta ?? APRESENTACAO_THREADS.resposta, LIMITE_TEXTO.threads);
      if ("erro" in resposta) return { ok: false, detalhe: resposta.erro };
      // Com a arte: no Threads, post com imagem engaja mais que so texto (estudo do Buffer de 2026)
      const primeiro: Record<string, unknown> = { text: post.texto };
      const idArte = await subirImagem(conta, await gerarArteApresentacao("threads")).catch(() => "");
      if (idArte) primeiro.assets = [{ image: { id: idArte } }];
      const r = await criarPost(
        conta,
        { ...base, text: post.texto, metadata: { threads: { type: "post", topic: TOPICO_THREADS, thread: [primeiro, { text: resposta.texto }] } } },
        "post de apresentação"
      );
      if (r.ok) marcarApresentacao(canalId, "publicada");
      return r.ok ? { ok: true, detalhe: "Apresentação publicada no Threads. As ofertas já podem sair nesse canal." } : r;
    }
    if (rede === "instagram") {
      const legenda = validarTextoApresentacao(textos.legenda ?? LEGENDA_APRESENTACAO_INSTAGRAM, LIMITE_TEXTO.instagram);
      if ("erro" in legenda) return { ok: false, detalhe: legenda.erro };
      const id = await subirImagem(conta, await gerarArteApresentacao());
      const r = await criarPost(
        conta,
        { ...base, text: legenda.texto, assets: [{ image: { id } }], metadata: { instagram: { type: "post", shouldShareToFeed: true } } },
        "post de apresentação"
      );
      if (r.ok) marcarApresentacao(canalId, "publicada");
      return r.ok ? { ok: true, detalhe: "Apresentação publicada no Instagram. As ofertas já podem sair nesse canal." } : r;
    }
    return { ok: false, detalhe: "Só Threads e Instagram têm post de apresentação." };
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao publicar a apresentação." };
  }
}

/**
 * Divulgacao cruzada: chama o publico da rede para o grupo do WhatsApp (1 vez por dia, ver posts-especiais).
 * X: post sem link + link na resposta (ou tudo num post, se o link na resposta estiver desligado).
 * Threads: post com a arte e o link na resposta. Instagram: story com a arte (link so na bio).
 * Respeita a cota do Buffer: sem folga no dia, pula (a oferta vale mais que a chamada).
 */
export async function publicarChamadaGrupo(canalId: string, rede: string, semente: number): Promise<{ ok: boolean; detalhe: string; incerto?: boolean }> {
  try {
    const cota = cotaLiberaCanal(canalId, rede);
    if (!cota.ok) return { ok: false, detalhe: `sem cota no Buffer hoje (${cota.motivo})` };
    if (rede === "twitter") {
      if (!xLinkNaResposta()) return publicarSequenciaX(canalId, [textoChamadaUmPost(semente)]);
      const t = textoChamadaComResposta(semente);
      const arte = await gerarArteApresentacao("threads").catch(() => undefined);
      return publicarSequenciaX(canalId, [t.post, t.resposta], arte);
    }
    const conta = await contaDoCanal(canalId);
    const base = { channelId: canalId, schedulingType: "automatic", mode: "shareNow" };
    if (rede === "threads") {
      const t = textoChamadaComResposta(semente);
      const primeiro: Record<string, unknown> = { text: t.post };
      const idArte = await subirImagem(conta, await gerarArteApresentacao("threads")).catch(() => "");
      if (idArte) primeiro.assets = [{ image: { id: idArte } }];
      return criarPost(
        conta,
        { ...base, text: t.post, metadata: { threads: { type: "post", topic: TOPICO_THREADS, thread: [primeiro, { text: t.resposta }] } } },
        "post de chamada"
      );
    }
    if (rede === "instagram") {
      const id = await subirImagem(conta, await gerarArteApresentacao("instagram"));
      return criarPost(
        conta,
        { ...base, text: textoChamadaInstagram(semente), assets: [{ image: { id } }], metadata: { instagram: { type: "story", shouldShareToFeed: false } } },
        "story de chamada"
      );
    }
    return { ok: false, detalhe: `rede sem chamada: ${rede}` };
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao publicar a chamada." };
  }
}

/**
 * Reels do achado do dia: motion graphics de 12s com trilha original (reel-video) e sai como
 * Reels (aparece no feed tambem). O Buffer processa o video depois do upload; se ainda nao estiver
 * pronto, tenta criar o post de novo algumas vezes.
 */
export async function publicarReel(
  canalId: string,
  oferta: OfertaReel & { imagem_url: string },
  semente: number,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(canalId, () => gerarReel(oferta, semente), legendaReel(oferta, semente), "achado-do-dia.mp4", esperar, rede);
}

/** Reels "top 3 do dia" (as ofertas vem do 1o ao 3o lugar). */
export async function publicarReelTop3(
  canalId: string,
  ofertas: Array<OfertaReel & { imagem_url: string }>,
  semente: number,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(canalId, () => gerarReelTop3(ofertas), legendaTop3(ofertas, semente), "top-3-do-dia.mp4", esperar, rede);
}

/** Reels "show da nota": 3 ofertas reveladas da menor para a maior nota. */
export async function publicarReelShowNota(
  canalId: string,
  ofertas: Array<OfertaReel & { imagem_url: string; nota: number; partes?: Array<{ nome: string; pontos: number; max: number }> }>,
  semente: number,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(canalId, () => gerarReelShowNota(ofertas), legendaShowNota(ofertas, semente), "show-da-nota.mp4", esperar, rede);
}

/** Reels "raio-x do preco" (so com prova do historico: ver raiox.ts). */
export async function publicarReelRaioX(
  canalId: string,
  oferta: OfertaReel & { imagem_url: string },
  prova: ProvaRaioX,
  semente: number,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram",
  variante?: "caroubarato"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(
    canalId,
    () => gerarReelRaioX(oferta, prova, { variante }),
    legendaRaioX(oferta, prova, semente, variante),
    variante ? "caro-ou-barato.mp4" : "raio-x-do-preco.mp4",
    esperar,
    rede
  );
}

/** Reels "noticia": a legenda vem pronta (conferida por quem escreveu a noticia). */
export async function publicarReelNoticia(
  canalId: string,
  noticia: NoticiaEntrada,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(canalId, () => gerarReelNoticia(noticia), noticia.legenda, "noticia-dois-pila.mp4", esperar, rede);
}

/** Reels "setup com ofertas de hoje" (3 pecas de grupos diferentes e o total). */
export async function publicarReelSetup(
  canalId: string,
  ofertas: Array<OfertaReel & { imagem_url: string; papel: string }>,
  semente: number,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  return publicarVideoReel(canalId, () => gerarReelSetup(ofertas), legendaSetup(ofertas, semente), "setup-com-ofertas.mp4", esperar, rede);
}

/** Legenda do TikTok: sem quebras de linha (a API junta tudo), em ate 2.200 caracteres. */
export function legendaParaTikTok(legenda: string): string {
  return legenda
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .slice(0, 2200);
}

async function publicarVideoReel(
  canalId: string,
  gerar: () => Promise<VideoReel>,
  legenda: string,
  nomeArquivo: string,
  esperar: (ms: number) => Promise<void>,
  rede: "instagram" | "tiktok" = "instagram"
): Promise<{ ok: boolean; detalhe: string }> {
  try {
    const cota = cotaLiberaCanal(canalId, rede);
    if (!cota.ok) return { ok: false, detalhe: `sem cota no Buffer hoje (${cota.motivo})` };
    const conta = await contaDoCanal(canalId);
    const reel = await gerar();
    // Critica automatica: video com problema grave nao sai (o agendador tenta outro modelo)
    const critica = criticarReel(reel);
    registrarCritica("modelo" in reel.roteiro ? String(reel.roteiro.modelo) : "adivinha", critica);
    if (!critica.aprovado) return { ok: false, detalhe: `crítica reprovou: ${critica.graves.join("; ")}` };
    const id = await subirArquivo(conta, reel.mp4, nomeArquivo);
    const input = {
      channelId: canalId,
      schedulingType: "automatic",
      mode: "shareNow",
      // TikTok pela API nao aceita quebra de linha: a legenda vira um paragrafo so
      text: rede === "tiktok" ? legendaTikTokComSerie(legenda, serieDoReel()) : legenda,
      // capa: o quadro escolhido pelo roteiro (preco revelado, ou o resumo do top 3)
      assets: [{ video: { id, metadata: { thumbnailOffset: reel.roteiro.capaMs } } }],
      metadata:
        rede === "tiktok"
          ? { tiktok: { isAiGenerated: false } } // decisao do dono: sem o selo de IA, mesmo com narracao
          : { instagram: { type: "reel", shouldShareToFeed: true } },
    };
    let r: { ok: boolean; detalhe: string; incerto?: boolean } = { ok: false, detalhe: "" };
    for (let tentativa = 0; tentativa < 8; tentativa++) {
      await esperar(tentativa === 0 ? 10_000 : 20_000);
      r = await criarPost(conta, input, "reels");
      // Sem resposta do Buffer o post pode ter saido: nao repete (16/12/2026 saiu video duplicado no TikTok)
      if (r.incerto) return { ok: true, detalhe: `Buffer não confirmou (${r.detalhe}); não repito para não duplicar.` };
      if (r.ok || !/process|ready|pront|upload|asset/i.test(r.detalhe)) break;
    }
    return r.ok ? { ok: true, detalhe: "Reels publicado pelo Buffer." } : r;
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao publicar o Reels." };
  }
}
