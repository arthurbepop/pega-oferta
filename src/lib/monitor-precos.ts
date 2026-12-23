/**
 * Monitor de precos: constroi o historico robusto sem depender de o produto reaparecer nas fontes.
 *
 * A cada volta (1 min):
 * 1. Toda oferta nova vira uma leitura "oferta" na chave do produto (lib/produto-chave).
 * 2. Ate POR_VOLTA produtos do Mercado Livre sao conferidos na API:
 *    - anuncio (mli:) e user product (mlu:) viram o produto de catalogo (mlp:) quando ha um;
 *    - produto de catalogo: preco de cada vendedor novo -> menor/mediana do mercado (mercado_snap)
 *      + leitura "pagina" (preco do vencedor da compra) + leitura "mercado" (mediana);
 *    - anuncio sem catalogo: leitura "pagina" com o preco do anuncio.
 *    Prioridade: ofertas novas sem leitura de mercado; depois produtos postados nos ultimos 14
 *    dias, uma vez por dia (e isso que forma o historico de "preco normal").
 * 3. Com a referencia em maos, o "de" inflado das ofertas recentes do produto e trocado pela
 *    referencia (o "de" da loja fica em ofertas.preco_antigo_loja), para todo texto sair honesto.
 *
 * Situacao da ultima volta em dados/backups/monitor-precos.json (para conferir de fora).
 */
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { appMLConfigurado, appMLRespondendo, erroTokenML, getML, mlDisponivel, ultimoStatusML } from "./ml-api";
import { chavesHistoricas, chaveDoProduto, mesmoProduto, tipoDaChave } from "./produto-chave";
import { avaliarPreco, descontoInformado, type ObsPreco, type SnapMercado, type TipoObs } from "./referencia-preco";
import { buscaPagaLigada, consultarMercadoGoogle, falhouPorCobranca, usarCota } from "./mercado-google";

export const POR_VOLTA = 3;
/** Com o app do ML respondendo, a volta confere mais produtos (a API do app aguenta bem mais). */
export const POR_VOLTA_COM_APP = 6;
const REVISAR_POSTADOS_H = 24;

function agoraIso() {
  return new Date().toISOString();
}

export function registrarObs(chave: string, preco: number, tipo: TipoObs, fonte = "") {
  if (!chave || !(preco > 0)) return;
  getDb()
    .prepare("INSERT INTO precos_obs (chave, preco, tipo, fonte, criado_em) VALUES (?, ?, ?, ?, ?)")
    .run(chave, Math.round(preco * 100) / 100, tipo, fonte.slice(0, 40), agoraIso());
}

/** Chave canonica: anuncio/user product do ML que ja sabemos de qual catalogo e. */
export function chaveCanonica(chave: string): string {
  if (!chave) return chave;
  try {
    const r = getDb().prepare("SELECT canonica FROM produto_alias WHERE origem = ?").get(chave) as { canonica: string } | undefined;
    return r?.canonica || chave;
  } catch {
    return chave;
  }
}

function gravarAlias(origem: string, canonica: string) {
  getDb()
    .prepare("INSERT INTO produto_alias (origem, canonica, atualizado_em) VALUES (?, ?, ?) ON CONFLICT(origem) DO UPDATE SET canonica = excluded.canonica, atualizado_em = excluded.atualizado_em")
    .run(origem, canonica, agoraIso());
}

export function lerObs(chave: string): ObsPreco[] {
  if (!chave) return [];
  const desde = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const chaves = chavesHistoricas(chave);
  const params = chaves.map(() => "?").join(",");
  return getDb()
    .prepare(`SELECT preco, tipo, criado_em FROM precos_obs WHERE chave IN (${params}) AND criado_em >= ? ORDER BY criado_em DESC LIMIT 600`)
    .all(...chaves, desde) as unknown as ObsPreco[];
}

/** Status da ultima conferencia de mercado do produto (ok, sem_catalogo, sem_vendedores...), ou null se nunca foi conferido. */
export function statusMercado(chave: string): string | null {
  if (!chave) return null;
  try {
    const r = getDb().prepare("SELECT status, detalhe FROM mercado_snap WHERE chave = ?").get(chave) as { status: string; detalhe: string } | undefined;
    return r && !falhouPorCobranca(r) ? r.status || null : null;
  } catch {
    return null;
  }
}

export function lerMercado(chave: string): SnapMercado | null {
  if (!chave) return null;
  const r = getDb()
    .prepare("SELECT vendedores, menor, mediana, checado_em FROM mercado_snap WHERE chave = ? AND status = 'ok'")
    .get(chave) as SnapMercado | undefined;
  return r || null;
}

function gravarSnap(chave: string, s: { vendedores: number; menor: number | null; mediana: number | null; maior: number | null; status: string; detalhe: string }) {
  // API fora (sem app, recusou ou sem rede): nao marca o produto como conferido
  const st = ultimoStatusML();
  if (s.status !== "ok" && s.status !== "cruzado" && (st === 0 || st === 401 || st === 403 || st === 429 || st >= 500)) return;
  getDb()
    .prepare(
      `INSERT INTO mercado_snap (chave, vendedores, menor, mediana, maior, status, detalhe, checado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET vendedores = excluded.vendedores, menor = excluded.menor, mediana = excluded.mediana,
         maior = excluded.maior, status = excluded.status, detalhe = excluded.detalhe, checado_em = excluded.checado_em
       WHERE excluded.status = 'ok' OR mercado_snap.status != 'ok' OR mercado_snap.detalhe NOT LIKE 'google:%'`
    )
    .run(chave, s.vendedores, s.menor, s.mediana, s.maior, s.status, s.detalhe.slice(0, 200), agoraIso());
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Precos dos vendedores de um produto de catalogo (so produto novo). Puro, para teste. */
export function precosDosVendedores(resposta: Record<string, unknown> | null): number[] {
  const lista = (resposta?.results as Array<Record<string, unknown>> | undefined) || [];
  const precos: number[] = [];
  for (const it of lista) {
    if (it.condition && it.condition !== "new") continue;
    const p = Number(it.price);
    if (p > 0) precos.push(p);
  }
  return precos;
}

/** Confere um produto na API do ML. Devolve a chave canonica e o que aconteceu. */
async function conferirML(chave: string): Promise<{ chave: string; nota: string }> {
  const tipo = tipoDaChave(chave);
  const id = chave.slice(4);
  let catalogo = tipo === "mlp" ? id : "";
  let precoAnuncio = 0;
  if (tipo === "mli") {
    const item = await getML(`/items/${id}`);
    if (!item) {
      gravarSnap(chave, { vendedores: 0, menor: null, mediana: null, maior: null, status: "erro", detalhe: "item sem resposta" });
      return { chave, nota: `${chave}: sem resposta` };
    }
    catalogo = String(item.catalog_product_id || "");
    precoAnuncio = Number(item.price) || 0;
  } else if (tipo === "mlu") {
    const up = await getML(`/user-products/${id}`);
    catalogo = String(up?.catalog_product_id || "");
    if (!catalogo) {
      gravarSnap(chave, { vendedores: 0, menor: null, mediana: null, maior: null, status: "sem_catalogo", detalhe: up ? "user product sem catalogo" : "user product sem resposta" });
      return { chave, nota: `${chave}: sem catalogo` };
    }
  }
  if (!catalogo) {
    if (precoAnuncio > 0) registrarObs(chave, precoAnuncio, "pagina", "ml-item");
    gravarSnap(chave, { vendedores: 1, menor: precoAnuncio || null, mediana: precoAnuncio || null, maior: precoAnuncio || null, status: "sem_catalogo", detalhe: "anuncio fora do catalogo" });
    return { chave, nota: `${chave}: anuncio sem catalogo` };
  }
  const canonica = `mlp:${catalogo.toUpperCase()}`;
  if (canonica !== chave) {
    gravarAlias(chave, canonica);
    // Leituras que ja estavam na chave antiga passam para a canonica
    getDb().prepare("UPDATE precos_obs SET chave = ? WHERE chave = ?").run(canonica, chave);
  }
  const resp = await getML(`/products/${catalogo}/items?limit=50`);
  const precos = precosDosVendedores(resp);
  if (!precos.length) {
    gravarSnap(canonica, { vendedores: 0, menor: null, mediana: null, maior: null, status: "sem_vendedores", detalhe: resp ? "catalogo sem vendedores ativos" : "catalogo sem resposta" });
    return { chave: canonica, nota: `${canonica}: sem vendedores` };
  }
  const med = mediana(precos);
  gravarSnap(canonica, { vendedores: precos.length, menor: Math.min(...precos), mediana: med, maior: Math.max(...precos), status: "ok", detalhe: "" });
  // Uma leitura por conferencia: a mediana dos vendedores e o "preco de pagina" do dia. Lida uma
  // vez por dia por 14 dias, vira o historico de preco normal (confianca alta)
  registrarObs(canonica, med, "pagina", "ml-catalogo");
  return { chave: canonica, nota: `${canonica}: ${precos.length} vendedores, mediana ${med.toFixed(2)}` };
}

/**
 * Produto de outra loja (Amazon, Shopee, KaBuM!, titulo): procura o mesmo produto no catalogo
 * do ML para ter o preco de mercado. So liga quando o nome bate com folga (lib/produto-chave).
 */
async function cruzarComCatalogo(chave: string, titulo: string): Promise<{ chave: string; nota: string }> {
  const q = encodeURIComponent(titulo.slice(0, 120));
  const resp = await getML(`/products/search?status=active&site_id=MLB&q=${q}`);
  const lista = (resp?.results as Array<{ id?: string; name?: string }> | undefined) || [];
  const achado = lista.slice(0, 8).find((p) => p.id && p.name && mesmoProduto(titulo, p.name));
  if (!achado) {
    gravarSnap(chave, { vendedores: 0, menor: null, mediana: null, maior: null, status: "sem_match", detalhe: resp ? `nenhum de ${lista.length} bateu` : "busca sem resposta" });
    return { chave, nota: `${chave}: sem par no catalogo` };
  }
  const canonica = `mlp:${String(achado.id).toUpperCase()}`;
  gravarAlias(chave, canonica);
  getDb().prepare("UPDATE precos_obs SET chave = ? WHERE chave = ?").run(canonica, chave);
  gravarSnap(chave, { vendedores: 0, menor: null, mediana: null, maior: null, status: "cruzado", detalhe: canonica });
  const r = await conferirML(canonica);
  return { chave: r.chave, nota: `${chave} -> ${r.nota}` };
}

/**
 * Preco de agora na API do ML, para a conferencia antes de postar (a pagina do ML bloqueia robo).
 * Catalogo: o menor preco entre os vendedores (sem vendedor = esgotado). Anuncio: o preco e o
 * estoque dele. null = sem app, outra loja, ou a API nao respondeu.
 */
export async function leituraNaApiDoML(chaveOriginal: string): Promise<{ precoAtual: number; esgotado?: boolean } | null> {
  const chave = chaveCanonica(chaveOriginal);
  const tipo = tipoDaChave(chave);
  const id = chave.slice(4);
  if (tipo === "mlp") {
    const resp = await getML(`/products/${id}/items?limit=50`);
    if (!resp) return null;
    const precos = precosDosVendedores(resp);
    return precos.length ? { precoAtual: Math.min(...precos) } : { precoAtual: 0, esgotado: true };
  }
  if (tipo === "mli") {
    const item = await getML(`/items/${id}`);
    if (!item) return null;
    const ativo = item.status === "active" && Number(item.available_quantity ?? 1) > 0;
    return { precoAtual: Number(item.price) || 0, esgotado: !ativo };
  }
  return null;
}

interface OfertaRecente {
  id: string;
  titulo: string;
  preco: number;
  preco_antigo: number | null;
  preco_antigo_loja: number | null;
  desconto_pct: number | null;
  url_original: string;
  url_afiliado: string;
  criado_em: string;
}

/**
 * Troca o "de" inflado das ofertas recentes pela referencia (o "de" da loja fica em
 * preco_antigo_loja). Varre as ultimas 48 h a cada volta: pega tambem o "de" que a conferencia
 * da loja (lib/enriquecer-preco) gravou depois da leitura de mercado.
 */
export function corrigirDeInfladoRecentes(limite = 80): number {
  const db = getDb();
  const desde = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const ofertas = db
    .prepare(
      `SELECT id, titulo, preco, preco_antigo, preco_antigo_loja, desconto_pct, url_original, url_afiliado, criado_em FROM ofertas
       WHERE criado_em >= ? AND status != 'descartada' AND exemplo = 0 AND preco > 0 AND preco_antigo_loja IS NULL
         AND preco_antigo IS NOT NULL AND preco_antigo > preco
       ORDER BY criado_em DESC LIMIT ?`
    )
    .all(desde, limite) as unknown as OfertaRecente[];
  let corrigidas = 0;
  for (const o of ofertas) {
    const chave = chaveCanonica(chaveDoProduto(o));
    if (!chave) continue;
    const a = avaliarPreco({ preco: o.preco, de: o.preco_antigo, desconto_pct: o.desconto_pct, obs: lerObs(chave), mercado: lerMercado(chave) });
    if (!a.de_inflado) continue;
    const novoDe = a.de_exibir;
    const novoPct = novoDe ? Math.round((1 - o.preco / novoDe) * 100) : null;
    db.prepare("UPDATE ofertas SET preco_antigo_loja = preco_antigo, preco_antigo = ?, desconto_pct = ? WHERE id = ?").run(novoDe, novoPct, o.id);
    corrigidas++;
  }
  return corrigidas;
}

let marcaRowid = -1;
let rodando = false;

/** Ofertas novas viram leitura "oferta" na chave do produto (pela ordem de chegada, rowid). */
function registrarOfertasNovas(): number {
  const db = getDb();
  if (marcaRowid < 0) {
    const r = db.prepare("SELECT COALESCE(MAX(rowid), 0) AS m FROM ofertas").get() as { m: number };
    marcaRowid = Math.max(0, r.m - 50);
  }
  const novas = db
    .prepare("SELECT rowid AS rid, titulo, preco, url_original, url_afiliado, exemplo FROM ofertas WHERE rowid > ? ORDER BY rowid LIMIT 200")
    .all(marcaRowid) as Array<{ rid: number; titulo: string; preco: number; url_original: string; url_afiliado: string; exemplo: number }>;
  let n = 0;
  for (const o of novas) {
    marcaRowid = o.rid;
    if (o.exemplo || !(o.preco > 0)) continue;
    const chave = chaveCanonica(chaveDoProduto(o));
    if (chave) {
      registrarObs(chave, o.preco, "oferta", "fonte");
      n++;
    }
  }
  return n;
}

/**
 * Proximas chaves a conferir: novas primeiro (ML direto; outras lojas cruzadas com o catalogo do
 * ML), depois as postadas nos ultimos 14 dias uma vez por dia. Sem par no catalogo: tenta de novo
 * em 7 dias.
 */
function proximasChaves(n: number): Array<{ chave: string; titulo: string }> {
  const db = getDb();
  const desdeNovas = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const desdePostadas = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const limiteSnap = new Date(Date.now() - REVISAR_POSTADOS_H * 3_600_000).toISOString();
  const limiteSemPar = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const snap = db.prepare("SELECT status, detalhe, checado_em FROM mercado_snap WHERE chave = ?");
  const escolhidas: Array<{ chave: string; titulo: string }> = [];
  const vistas = new Set<string>();
  const considerar = (rows: Array<{ titulo: string; url_original: string; url_afiliado: string }>) => {
    for (const r of rows) {
      if (escolhidas.length >= n) return;
      const chave = chaveCanonica(chaveDoProduto(r));
      if (!chave || vistas.has(chave)) continue;
      vistas.add(chave);
      const lido = snap.get(chave) as { status: string; detalhe: string; checado_em: string } | undefined;
      const s = lido && !falhouPorCobranca(lido) ? lido : undefined;
      if (s && (s.status === "sem_match" || s.status === "sem_catalogo") && s.checado_em >= limiteSemPar) continue;
      if (s && s.checado_em >= limiteSnap) continue;
      escolhidas.push({ chave, titulo: r.titulo });
    }
  };
  const novas = db
    .prepare("SELECT id, titulo, url_original, url_afiliado FROM ofertas WHERE criado_em >= ? AND exemplo = 0 AND status != 'descartada' ORDER BY criado_em DESC LIMIT 400")
    .all(desdeNovas) as Array<{ id: string; titulo: string; url_original: string; url_afiliado: string }>;
  // Ofertas do ML primeiro: a conferencia delas e direta no catalogo e a triagem espera por ela.
  // Depois as das outras lojas que a triagem das redes deixou esperando (18/12/2026).
  const ehML = (r: { url_original: string; url_afiliado: string; titulo: string }) =>
    ["mlp", "mli", "mlu"].includes(tipoDaChave(chaveCanonica(chaveDoProduto(r))));
  const aguardando = lerAguardandoRedes();
  considerar(novas.filter(ehML));
  considerar(novas.filter((r) => aguardando.has(r.id)));
  considerar(novas.filter((r) => !ehML(r)));
  if (escolhidas.length < n) {
    considerar(
      db
        .prepare(
          `SELECT DISTINCT o.titulo, o.url_original, o.url_afiliado FROM envios e JOIN ofertas o ON o.id = e.oferta_id
           WHERE e.status = 'enviado' AND e.criado_em >= ? ORDER BY e.criado_em DESC LIMIT 800`
        )
        .all(desdePostadas) as Array<{ titulo: string; url_original: string; url_afiliado: string }>
    );
  }
  return escolhidas;
}

function gravarSituacao(s: Record<string, unknown>) {
  try {
    const dir = path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "backups");
    fs.mkdirSync(dir, { recursive: true });
    const arq = path.join(dir, "monitor-precos.json");
    let total = { voltas: 0, conferidos: 0, corrigidas: 0, erros: 0 };
    try {
      total = { ...total, ...(JSON.parse(fs.readFileSync(arq, "utf8")).total || {}) };
    } catch {
      /* primeira vez */
    }
    total.voltas++;
    total.conferidos += Number(s.conferidos) || 0;
    total.corrigidas += Number(s.corrigidas) || 0;
    total.erros += Number(s.erros) || 0;
    fs.writeFileSync(arq, JSON.stringify({ em: agoraIso(), ...s, total }, null, 2));
  } catch {
    /* situacao e so para conferencia */
  }
}

/**
 * O app do Mercado Livre esta aprovado e respondendo? Enquanto nao, o preco de mercado vem da
 * busca do Google (lib/mercado-google) para todas as lojas; depois, so para o que o ML nao achou.
 */
export function mlFuncionando(): boolean {
  const app = appMLConfigurado();
  return Boolean(app.client_id && app.tem_secret) && appMLRespondendo();
}

/** Status do catalogo do ML que deixam o produto para a busca do Google. */
export const STATUS_SEM_ML = ["sem_match", "sem_catalogo", "sem_vendedores"];

const CHAVE_AGUARDANDO_REDES = "redes_aguardando_conferencia";

/**
 * Ofertas que a triagem das redes deixou esperando a conferencia de preco (id -> criado_em).
 * Fica no banco (configuracoes) para o monitor dar prioridade a elas na fila e no Google.
 */
export function lerAguardandoRedes(): Map<string, string> {
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE_AGUARDANDO_REDES) as { valor: string } | undefined;
    const obj = r ? (JSON.parse(r.valor) as Record<string, string>) : {};
    return new Map(Object.entries(obj).filter(([, em]) => typeof em === "string"));
  } catch {
    return new Map();
  }
}

/** Junta as ofertas que estao esperando agora e tira as que passaram de `janelaMin` desde que chegaram. */
export function marcarAguardandoRedes(ofertas: Array<{ id: string; criado_em: string }>, janelaMin: number) {
  const mapa = lerAguardandoRedes();
  for (const o of ofertas) mapa.set(o.id, o.criado_em);
  const limite = Date.now() - janelaMin * 60_000;
  for (const [id, em] of mapa) if (!(Date.parse(em) >= limite)) mapa.delete(id);
  try {
    getDb()
      .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
      .run(CHAVE_AGUARDANDO_REDES, JSON.stringify(Object.fromEntries(mapa)));
  } catch {
    /* sem banco (teste) */
  }
}

/**
 * Proximo produto para a busca do Google: ofertas das ultimas 24 h sem preco de mercado valido,
 * as suspeitas primeiro (desconto informado alto ou produto caro). Sem resultado: tenta de novo
 * em 3 dias.
 */
function proximaChaveGoogle(): { chave: string; titulo: string } | null {
  const db = getDb();
  const desde = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const validade = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const retentar = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const snap = db.prepare("SELECT status, detalhe, checado_em FROM mercado_snap WHERE chave = ?");
  // So o que algum canal vai (ou acabou de) postar: na fila de um grupo ou enviada. Oferta que todo
  // canal descartou (fora do nicho, cueca, camiseta de time) nao gasta busca (15/12/2026).
  // Tambem as que a triagem das redes deixou esperando a conferencia (18/12/2026): passaram no
  // filtro basico das redes (loja, nicho, foto) e so faltam o preco conferido. Essas vem primeiro.
  const aguardando = JSON.stringify([...lerAguardandoRedes().keys()]);
  const ofertas = db
    .prepare(
      `SELECT o.titulo, o.preco, o.preco_antigo, o.desconto_pct, o.url_original, o.url_afiliado,
              EXISTS (SELECT 1 FROM grupo_esteira x WHERE x.oferta_id = o.id AND x.status = 'fila') AS na_fila,
              o.id IN (SELECT value FROM json_each(?)) AS aguardando_redes
       FROM ofertas o
       WHERE o.criado_em >= ? AND o.exemplo = 0 AND o.status != 'descartada' AND o.preco > 0
         AND (EXISTS (SELECT 1 FROM grupo_esteira x WHERE x.oferta_id = o.id AND x.status IN ('fila', 'enviada'))
              OR o.id IN (SELECT value FROM json_each(?)))
       ORDER BY o.criado_em DESC LIMIT 400`
    )
    .all(aguardando, desde, aguardando) as Array<{ titulo: string; preco: number; preco_antigo: number | null; desconto_pct: number | null; url_original: string; url_afiliado: string; na_fila: number; aguardando_redes: number }>;
  const ml = mlFuncionando();
  const candidatas: Array<{ chave: string; titulo: string; peso: number }> = [];
  const vistas = new Set<string>();
  for (const o of ofertas) {
    const chave = chaveCanonica(chaveDoProduto(o));
    if (!chave || vistas.has(chave)) continue;
    vistas.add(chave);
    const lido = snap.get(chave) as { status: string; detalhe: string; checado_em: string } | undefined;
    const s = lido && !falhouPorCobranca(lido) ? lido : undefined;
    if (s && s.status === "ok" && s.checado_em >= validade) continue;
    if (s && s.status === "sem_google" && s.checado_em >= retentar) continue;
    // com o ML funcionando, o catalogo dele vem antes; o Google so cobre o que o ML nao achou
    if (ml && !(s && STATUS_SEM_ML.includes(s.status))) continue;
    const informado = descontoInformado(o.preco, o.preco_antigo, o.desconto_pct);
    const peso = (o.aguardando_redes ? 8 : 0) + (o.na_fila ? 4 : 0) + (informado >= 25 ? 2 : 0) + (o.preco >= 300 ? 1 : 0);
    candidatas.push({ chave, titulo: o.titulo, peso });
  }
  candidatas.sort((a, b) => b.peso - a.peso);
  return candidatas[0] || null;
}

async function conferirNoGoogle(): Promise<string | null> {
  if (!buscaPagaLigada()) return null;
  const alvo = proximaChaveGoogle();
  if (!alvo || !usarCota()) return null;
  const { mercado, nota } = await consultarMercadoGoogle(alvo.titulo);
  usarCota({ chave: alvo.chave, titulo: alvo.titulo.slice(0, 80), nota, fontes: mercado?.fontes.map((f) => `${f.loja} ${f.preco} ${f.destino.slice(0, 80)}`) });
  getDb()
    .prepare(
      `INSERT INTO mercado_snap (chave, vendedores, menor, mediana, maior, status, detalhe, checado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET vendedores = excluded.vendedores, menor = excluded.menor, mediana = excluded.mediana,
         maior = excluded.maior, status = excluded.status, detalhe = excluded.detalhe, checado_em = excluded.checado_em`
    )
    .run(
      alvo.chave,
      mercado ? mercado.fontes.length : 0,
      mercado?.menor ?? null,
      mercado?.mediana ?? null,
      mercado?.maior ?? null,
      mercado ? "ok" : "sem_google",
      `google: ${nota}`.slice(0, 200),
      agoraIso()
    );
  return `${alvo.chave} (google): ${nota}`;
}

export async function tickMonitorPrecos(): Promise<string[]> {
  if (rodando || process.env.PEGA_MONITOR_PRECOS === "0") return [];
  rodando = true;
  const notas: string[] = [];
  let conferidos = 0;
  let corrigidas = 0;
  let erros = 0;
  try {
    const novas = registrarOfertasNovas();
    {
      for (const { chave, titulo } of proximasChaves(mlFuncionando() ? POR_VOLTA_COM_APP : POR_VOLTA)) {
        if (!mlDisponivel()) {
          notas.push(`API do ML pede app configurado (HTTP ${ultimoStatusML()})`);
          break;
        }
        try {
          const r = ["mlp", "mli", "mlu"].includes(tipoDaChave(chave)) ? await conferirML(chave) : await cruzarComCatalogo(chave, titulo);
          conferidos++;
          notas.push(r.nota);
        } catch (err) {
          erros++;
          notas.push(`${chave}: erro ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    try {
      const g = await conferirNoGoogle();
      if (g) {
        conferidos++;
        notas.push(g);
      }
    } catch (err) {
      erros++;
      notas.push(`google: erro ${err instanceof Error ? err.message : String(err)}`);
    }
    corrigidas = corrigirDeInfladoRecentes();
    gravarSituacao({ novas, conferidos, corrigidas, erros, status_api_ml: ultimoStatusML(),
      app_ml_cadastrado: Boolean(appMLConfigurado().client_id && appMLConfigurado().tem_secret),
      erro_token_ml: erroTokenML(), notas: notas.slice(0, 5) });
  } finally {
    rodando = false;
  }
  return corrigidas ? [`${corrigidas} "de" inflado corrigido(s)`] : [];
}
