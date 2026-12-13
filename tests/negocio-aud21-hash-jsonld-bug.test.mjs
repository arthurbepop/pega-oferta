// Regressao AUD-21:
// 1) hash_dedup de Promobit/Pechinchou pela URL da loja + promobitBloqueadoAte na listagem
// 2) scraper-og: parseNumeroPreco("12.500"), JSON-LD Product e sem fallback generico /R$/
// 3) conferir-preco: guarda de piso antes de registrar no historico_precos
// 4) timer proprio de 30s para canais de BUG do Telegram (tickCanaisBugTelegram + instrumentation-node)
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud21-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId } = await import("../src/lib/db.ts");
const scraper = await import("../src/lib/scraper-og.ts");
const conferir = await import("../src/lib/conferir-preco.ts");
const coletor = await import("../src/lib/coletor.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-21: scraper-og corrige parseNumeroPreco('12.500'), le JSON-LD Product e nao captura frete/Prime por regex generica", () => {
  assert.equal(typeof scraper.parseNumeroPreco, "function", "parseNumeroPreco deve ser exportada");
  assert.equal(typeof scraper.extrairPrecosDoHtml, "function", "extrairPrecosDoHtml deve ser exportada");

  assert.equal(scraper.parseNumeroPreco("12.500"), 12500);
  assert.equal(scraper.parseNumeroPreco("1.299"), 1299);
  assert.equal(scraper.parseNumeroPreco("1.299,90"), 1299.9);
  assert.equal(scraper.parseNumeroPreco("1299.90"), 1299.9);

  // HTML com frete gratis e assinatura Prime no topo, mas preco real no JSON-LD Product
  const htmlComJsonLd = `
    <html><body>
      <div>Frete grátis acima de R$ 79,00! Assine Prime por R$ 19,90/mês</div>
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"TV OLED","offers":{"@type":"Offer","price":"3499.90","highPrice":"4999.90","availability":"https://schema.org/InStock"}}
      </script>
    </body></html>
  `;
  const p1 = scraper.extrairPrecosDoHtml(htmlComJsonLd);
  assert.equal(p1.precoAtual, 3499.9);
  assert.equal(p1.precoAntigo, 4999.9);

  // HTML sem JSON-LD e sem meta tags de preco, apenas banner de frete/Prime: nunca deve virar precoAtual
  const htmlSoBanner = `
    <html><body>
      <header>Frete grátis acima de R$ 79,00 | Assine Prime por R$ 19,90</header>
      <main>Produto temporariamente sem estrutura de preço</main>
    </body></html>
  `;
  const p2 = scraper.extrairPrecosDoHtml(htmlSoBanner);
  assert.equal(p2.precoAtual, 0);
});

test("AUD-21: conferir-preco recusa gravar leitura absurdamente baixa (< 25%) no historico_precos", () => {
  assert.equal(typeof conferir.leituraPlausivelParaHistorico, "function", "leituraPlausivelParaHistorico deve ser exportada");
  // Oferta de R$ 2.500 e leitura de R$ 19,90 (banner Prime) -> rejeita
  assert.equal(conferir.leituraPlausivelParaHistorico(2500, 19.9), false);
  // Oferta de R$ 2.500 e leitura de R$ 2.399 -> aceita
  assert.equal(conferir.leituraPlausivelParaHistorico(2500, 2399), true);
  // Oferta de R$ 100 e leitura de R$ 400 (>= 3x) -> rejeita
  assert.equal(conferir.leituraPlausivelParaHistorico(100, 400), false);
});

test("AUD-21: Promobit e Pechinchou usam extrairHashDedup(urlLoja) e Promobit ativa bloqueio em 429/403 na listagem", () => {
  const srcColetor = fs.readFileSync(path.resolve("src/lib/coletor.ts"), "utf8");

  // Promobit deve recalcular hash_dedup a partir de link.urlLoja apos expandir
  const blocoPromobit = srcColetor.slice(
    srcColetor.indexOf("async function coletarPromobit"),
    srcColetor.indexOf("interface PechinchouPromo")
  );
  assert.match(blocoPromobit, /extrairHashDedup\(\s*link\.urlLoja/, "coletarPromobit deve calcular hash_dedup a partir de link.urlLoja");
  assert.match(blocoPromobit, /promobitBloqueadoAte/, "coletarPromobit deve respeitar e ativar promobitBloqueadoAte na listagem");

  // Pechinchou tambem deve recalcular hash_dedup a partir de urlLoja apos expandir
  const blocoPechinchou = srcColetor.slice(
    srcColetor.indexOf("async function coletarPechinchou"),
    srcColetor.indexOf("const ultimaLeituraTelegram")
  );
  assert.match(blocoPechinchou, /extrairHashDedup\(\s*urlLoja/, "coletarPechinchou deve calcular hash_dedup a partir de urlLoja");
});

test("AUD-21: tickCanaisBugTelegram coleta apenas canais de BUG e instrumentation-node registra timer proprio de 30s", async () => {
  assert.equal(typeof coletor.tickCanaisBugTelegram, "function", "tickCanaisBugTelegram deve ser exportada");

  const db = getDb();
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  // Limpa fontes anteriores de teste e insere 1 canal BUG (EconoMister) + 1 canal normal + 1 RSS
  db.prepare("DELETE FROM fontes").run();
  const fBug = gerarId("fnt");
  const fNormal = gerarId("fnt");
  const fRss = gerarId("fnt");
  const ins = db.prepare(
    "INSERT INTO fontes (id, marca_id, nome, tipo, url, ativa, total_coletadas, criado_em) VALUES (?, ?, ?, 'rss', ?, 1, 0, ?)"
  );
  const agora = new Date().toISOString();
  ins.run(fBug, marca.id, "EconoMister", "https://t.me/s/economister", agora);
  ins.run(fNormal, marca.id, "Outro Telegram", "https://t.me/s/canalqualquer", agora);
  ins.run(fRss, marca.id, "Promobit", "https://www.promobit.com.br/", agora);

  const coletadas = [];
  await coletor.tickCanaisBugTelegram({
    coletor: async (fonte) => {
      coletadas.push(fonte.id);
      return { fonte_id: fonte.id, fonte_nome: fonte.nome, lidas: 0, novas: 0, duplicadas: 0, filtradas: 0 };
    },
  });
  assert.deepEqual(coletadas, [fBug], "tickCanaisBugTelegram deve coletar exclusivamente canais de BUG");

  // instrumentation-node deve registrar timer proprio de 30s
  const srcInstr = fs.readFileSync(path.resolve("src/instrumentation-node.ts"), "utf8");
  assert.match(srcInstr, /tickCanaisBugTelegram/, "instrumentation-node deve chamar tickCanaisBugTelegram");
  assert.match(srcInstr, /__bugTelegramTimer/, "instrumentation-node deve ancorar __bugTelegramTimer em globalThis");
});
