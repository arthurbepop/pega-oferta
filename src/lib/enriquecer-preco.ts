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
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { fetchSeguro } from "./rede-segura";
import { appMLConfigurado, dadosDePrecoML } from "./ml-api";
import { asinDaUrl, paginaBloqueada, precoAnteriorAmazon, precoAnteriorML } from "./preco-loja";

/** Quanto tempo a esteira espera a conferencia de uma oferta nova antes de seguir sem ela. */
export const ESPERA_MAX_MIN = 30;
const POR_RODADA = 3;

let tabelaPronta = false;
export function garantirTabelaPrecoLoja() {
  if (tabelaPronta) return;
  getDb().exec(`CREATE TABLE IF NOT EXISTS preco_loja (
    oferta_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    anterior REAL,
    detalhe TEXT NOT NULL DEFAULT '',
    checado_em TEXT NOT NULL
  )`);
  tabelaPronta = true;
}

/** Lojas que o bot consegue conferir agora (ML so com o app configurado). */
export function lojasConferiveis(): string[] {
  const app = appMLConfigurado();
  return app.client_id && app.tem_secret ? ["amazon", "mercadolivre"] : ["amazon"];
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

/** Guarda a ultima pagina recebida da Amazon (dados/preco-loja-amostra.html) para conferir os padroes. */
function amostraParaConferir(html: string) {
  try {
    const dir = process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados");
    fs.writeFileSync(path.join(dir, "preco-loja-amostra.html"), html.slice(0, 2_000_000));
  } catch {
    /* so diagnostico */
  }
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
  if (!res.ok) return { anterior: null, status: "erro", detalhe: `HTTP ${res.status}` };
  const html = (await res.text()).slice(0, 1_500_000);
  amostraParaConferir(html);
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

/** Uma rodada: confere ate 3 ofertas recentes sem preco "de". Devolve notas para o log. */
export async function tickPrecoDaLoja(): Promise<string[]> {
  garantirTabelaPrecoLoja();
  const db = getDb();
  const lojas = lojasConferiveis();
  const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
  const pendentes = db
    .prepare(
      `SELECT o.id, o.loja, o.preco, o.url_original, o.url_afiliado FROM ofertas o
       WHERE o.loja IN (${lojas.map(() => "?").join(",")}) AND o.preco > 0 AND o.status != 'descartada'
         AND (o.preco_antigo IS NULL OR o.preco_antigo <= o.preco) AND COALESCE(o.desconto_pct, 0) = 0
         AND o.criado_em >= ? AND NOT EXISTS (SELECT 1 FROM preco_loja p WHERE p.oferta_id = o.id)
       ORDER BY o.criado_em DESC LIMIT ?`
    )
    .all(...lojas, desde, POR_RODADA) as unknown as Pendente[];
  const notas: string[] = [];
  for (const o of pendentes) {
    try {
      const r = o.loja === "amazon" ? await anteriorNaAmazon(o) : await anteriorNoML(o);
      marcar(o.id, r.status, r.anterior, r.detalhe);
      if (r.anterior) {
        const desconto = Math.round(((r.anterior - o.preco) / r.anterior) * 100);
        db.prepare("UPDATE ofertas SET preco_antigo = ?, desconto_pct = ? WHERE id = ?").run(r.anterior, desconto, o.id);
        // Volta para a esteira onde tinha caido so por desconto ou nota
        db.prepare(
          "DELETE FROM grupo_esteira WHERE oferta_id = ? AND status = 'descartada' AND (motivo LIKE 'Desconto%' OR motivo LIKE 'Nota%')"
        ).run(o.id);
      }
      notas.push(`${o.loja} ${o.id}: ${r.detalhe}`);
    } catch (e) {
      marcar(o.id, "erro", null, e instanceof Error ? e.message : String(e));
    }
  }
  return notas;
}

/** A esteira deve esperar esta oferta? (loja conferivel, sem preco "de", chegou ha pouco e ainda nao conferida) */
export function sqlAguardandoPrecoDaLoja(): { sql: string; args: string[] } {
  garantirTabelaPrecoLoja();
  const lojas = lojasConferiveis();
  return {
    sql: `AND NOT (o.loja IN (${lojas.map(() => "?").join(",")}) AND o.preco > 0
            AND (o.preco_antigo IS NULL OR o.preco_antigo <= o.preco) AND COALESCE(o.desconto_pct, 0) = 0
            AND o.criado_em >= ? AND NOT EXISTS (SELECT 1 FROM preco_loja p WHERE p.oferta_id = o.id))`,
    args: [...lojas, new Date(Date.now() - ESPERA_MAX_MIN * 60_000).toISOString()],
  };
}
