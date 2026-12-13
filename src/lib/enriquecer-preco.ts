/**
 * Fork: confere na loja o preco "de" das ofertas que chegaram sem ele (a fonte so mandou o preco
 * final). Roda em segundo plano, poucas por vez. Achou: grava preco_antigo e desconto na oferta e
 * devolve para a esteira as que tinham caido por desconto ou nota.
 *
 * - Amazon: pagina do produto (amazon.com.br/dp/ASIN)
 * - Mercado Livre: API oficial com o app do dono (a pagina bloqueia robo); sem app, pula
 * - Shopee e outras: pula (a esteira usa o historico de precos do bot)
 *
 * Enquanto a conferencia nao roda (ate 30 min depois de chegar), a esteira espera em vez de
 * descartar (lib/grupos: ofertaAguardandoPrecoDaLoja).
 */
import { getDb } from "./db";
import { fetchSeguro, lerTextoTruncadoComLimite } from "./rede-segura";
import { appMLConfigurado, dadosDePrecoML } from "./ml-api";
import { credenciaisShopee, dadosDePrecoShopee } from "./shopee-api";
import { avaliacaoDaOferta } from "./contexto-nota";
import {
  asinDaUrl,
  paginaBloqueada,
  precoAnteriorAmazon,
  precoAnteriorML,
  precoAnteriorShopee,
} from "./preco-loja";

/** Quanto tempo a esteira espera a conferencia de uma oferta nova antes de seguir sem ela. */
export const ESPERA_MAX_MIN = 30;
const POR_RODADA = 3;

export function garantirTabelaPrecoLoja() {
  // Tabela preco_loja ja e criada na migracao centralizada (src/lib/migrations.ts)
  getDb();
}

/**
 * Lojas que o bot consegue conferir agora. Amazon fica de fora: a pagina devolve captcha para o
 * bot (testado em 08/12/2026, 100% das tentativas); o caminho certo la e a API de afiliados
 * (PA-API), liberada depois das primeiras vendas. ML so com o app configurado.
 */
export const CONFERIR_AMAZON_PELA_PAGINA = false;
export function lojasConferiveis(): string[] {
  const app = appMLConfigurado();
  const lojas: string[] = [];
  if (CONFERIR_AMAZON_PELA_PAGINA) lojas.push("amazon");
  if (app.client_id && app.tem_secret) lojas.push("mercadolivre");
  if (credenciaisShopee()) lojas.push("shopee");
  return lojas;
}

interface Pendente {
  id: string;
  loja: string;
  preco: number;
  url_original: string;
  url_afiliado: string;
}

function marcar(id: string, status: string, anterior: number | null, detalhe: string) {
  getDb()
    .prepare(
      "INSERT INTO preco_loja (oferta_id, status, anterior, detalhe, checado_em) VALUES (?, ?, ?, ?, ?) ON CONFLICT(oferta_id) DO UPDATE SET status = excluded.status, anterior = excluded.anterior, detalhe = excluded.detalhe, checado_em = excluded.checado_em"
    )
    .run(id, status, anterior, detalhe.slice(0, 200), new Date().toISOString());
}

async function anteriorNaAmazon(o: Pendente): Promise<{ anterior: number | null; status: string; detalhe: string }> {
  const asin = asinDaUrl(o.url_original) || asinDaUrl(o.url_afiliado);
  if (!asin) return { anterior: null, status: "sem_id", detalhe: "link sem ASIN" };
  const res = await fetchSeguro(`https://www.amazon.com.br/dp/${asin}`, {
    signal: AbortSignal.timeout(15_000),
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "pt-BR,pt;q=0.9",
    },
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return { anterior: null, status: "erro", detalhe: `HTTP ${res.status}` };
  }
  const html = (await lerTextoTruncadoComLimite(res, 4 * 1024 * 1024)).slice(0, 1_500_000);
  if (paginaBloqueada(html)) return { anterior: null, status: "bloqueado", detalhe: "amazon pediu verificação" };
  const anterior = precoAnteriorAmazon(html, o.preco);
  return { anterior, status: anterior ? "achou" : "sem_desconto", detalhe: anterior ? `de R$ ${anterior}` : "página sem preço riscado" };
}

async function anteriorNoML(o: Pendente): Promise<{ anterior: number | null; status: string; detalhe: string }> {
  const dados = await dadosDePrecoML(o.url_original || o.url_afiliado);
  if (!dados) return { anterior: null, status: "erro", detalhe: "API do ML não respondeu" };
  const anterior = precoAnteriorML(dados, o.preco);
  return { anterior, status: anterior ? "achou" : "sem_desconto", detalhe: anterior ? `de R$ ${anterior}` : "anúncio sem preço original" };
}

async function anteriorNaShopee(o: Pendente): Promise<{ anterior: number | null; status: string; detalhe: string }> {
  const dados = (await dadosDePrecoShopee(o.url_original)) || (await dadosDePrecoShopee(o.url_afiliado));
  if (!dados) return { anterior: null, status: "sem_desconto", detalhe: "Open API Shopee sem dados do item" };
  const anterior = precoAnteriorShopee(dados, o.preco);
  return { anterior, status: anterior ? "achou" : "sem_desconto", detalhe: anterior ? `de R$ ${anterior}` : "anúncio Shopee sem desconto" };
}

function gravarPrecoAnterior(ofertaId: string, precoAtual: number, anterior: number) {
  const db = getDb();
  const desconto = Math.round(((anterior - precoAtual) / anterior) * 100);
  db.prepare("UPDATE ofertas SET preco_antigo = ?, desconto_pct = ? WHERE id = ?").run(anterior, desconto, ofertaId);
  // Volta para a esteira onde tinha caido so por desconto ou nota
  db.prepare(
    "DELETE FROM grupo_esteira WHERE oferta_id = ? AND status = 'descartada' AND (motivo LIKE 'Desconto%' OR motivo LIKE 'Nota%')"
  ).run(ofertaId);
}

/**
 * Fallback local (sem rede): oferta sem preco "de" ganha a referencia verificada do produto
 * (historico de pagina ou mediana do mercado, ver lib/referencia-preco) quando ela existe.
 */
function enriquecerComHistorico(desde: string): string[] {
  const db = getDb();
  const semAntigo = db
    .prepare(
      `SELECT id, titulo, loja, preco, hash_dedup, url_original, url_afiliado FROM ofertas
       WHERE preco > 0 AND status != 'descartada'
         AND (preco_antigo IS NULL OR preco_antigo <= preco)
         AND criado_em >= ?
       ORDER BY criado_em DESC LIMIT 15`
    )
    .all(desde) as Array<{ id: string; titulo: string; loja: string; preco: number; hash_dedup: string; url_original: string; url_afiliado: string }>;
  const notas: string[] = [];
  for (const o of semAntigo) {
    const a = avaliacaoDaOferta({ ...o, preco_antigo: null });
    if (!(a.confianca === "alta" || a.confianca === "media") || !a.referencia || a.referencia <= o.preco * 1.05) continue;
    gravarPrecoAnterior(o.id, o.preco, a.referencia);
    marcar(o.id, "historico", a.referencia, `referência ${a.confianca} R$ ${a.referencia}`);
    notas.push(`${o.loja} ${o.id}: referência ${a.confianca} R$ ${a.referencia}`);
  }
  return notas;
}

const gTickPreco = globalThis as typeof globalThis & { __pegaTickPrecoRodando?: boolean };

export function tickPrecoDaLojaEmAndamento(): boolean {
  return Boolean(gTickPreco.__pegaTickPrecoRodando);
}

/** Uma rodada: confere ate 3 ofertas recentes sem preco "de". Devolve notas para o log. */
export async function tickPrecoDaLoja(): Promise<string[]> {
  if (gTickPreco.__pegaTickPrecoRodando) return [];
  gTickPreco.__pegaTickPrecoRodando = true;
  try {
    garantirTabelaPrecoLoja();
    const db = getDb();
    const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
    const notas = enriquecerComHistorico(desde);
    const lojas = lojasConferiveis();
    if (!lojas.length) return notas;
    const pendentes = db
      .prepare(
        `SELECT o.id, o.loja, o.preco, o.url_original, o.url_afiliado FROM ofertas o
         WHERE o.loja IN (${lojas.map(() => "?").join(",")}) AND o.preco > 0 AND o.status != 'descartada'
           AND (o.preco_antigo IS NULL OR o.preco_antigo <= o.preco) AND COALESCE(o.desconto_pct, 0) = 0
           AND o.criado_em >= ? AND NOT EXISTS (SELECT 1 FROM preco_loja p WHERE p.oferta_id = o.id)
         ORDER BY o.criado_em DESC LIMIT ?`
      )
      .all(...lojas, desde, POR_RODADA) as unknown as Pendente[];
    for (const o of pendentes) {
      try {
        const r =
          o.loja === "amazon"
            ? await anteriorNaAmazon(o)
            : o.loja === "shopee"
              ? await anteriorNaShopee(o)
              : await anteriorNoML(o);
        marcar(o.id, r.status, r.anterior, r.detalhe);
        if (r.anterior) gravarPrecoAnterior(o.id, o.preco, r.anterior);
        notas.push(`${o.loja} ${o.id}: ${r.detalhe}`);
      } catch (e) {
        marcar(o.id, "erro", null, e instanceof Error ? e.message : String(e));
      }
    }
    return notas;
  } finally {
    gTickPreco.__pegaTickPrecoRodando = false;
  }
}

/** A esteira deve esperar esta oferta? (loja conferivel, sem preco "de", chegou ha pouco e ainda nao conferida) */
export function sqlAguardandoPrecoDaLoja(): { sql: string; args: string[] } {
  garantirTabelaPrecoLoja();
  const lojas = lojasConferiveis();
  if (!lojas.length) return { sql: "", args: [] };
  return {
    sql: `AND NOT (o.loja IN (${lojas.map(() => "?").join(",")}) AND o.preco > 0
            AND (o.preco_antigo IS NULL OR o.preco_antigo <= o.preco) AND COALESCE(o.desconto_pct, 0) = 0
            AND o.criado_em >= ? AND NOT EXISTS (SELECT 1 FROM preco_loja p WHERE p.oferta_id = o.id))`,
    args: [...lojas, new Date(Date.now() - ESPERA_MAX_MIN * 60_000).toISOString()],
  };
}
