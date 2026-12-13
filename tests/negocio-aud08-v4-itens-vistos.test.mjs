// Regressao AUD-08 + AUD-21 (revisao Fase 4):
// - Migracao aditiva v4 cria tabela fonte_itens_vistos (fonte_id, item_id, visto_em, PRIMARY KEY (fonte_id, item_id))
// - Na primeira execucao, Promobit, Pechinchou e RSS populam fonte_itens_vistos com os itens atuais SEM importa-los
// - Mesmo offerId da Promobit 25h depois NAO reimporta
// - Post novo (offerId diferente) do mesmo produto com preco 15% menor ENTRA (dedup de produto 24h + queda >= 10%)
// - Pechinchou (id) e RSS (guid/link) tambem nunca reimportam item ja visto
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud08-v4-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const migrations = await import("../src/lib/migrations.ts");
const coletor = await import("../src/lib/coletor.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-08/v4: migracao aditiva v4 cria tabela fonte_itens_vistos e eleva VERSAO_SCHEMA para 4", () => {
  assert.ok(migrations.VERSAO_SCHEMA >= 4, `VERSAO_SCHEMA esperado >= 4, recebido ${migrations.VERSAO_SCHEMA}`);
  const db = getDb();
  const ver = db.prepare("PRAGMA user_version").get().user_version;
  assert.equal(ver, migrations.VERSAO_SCHEMA);

  const cols = db.prepare('PRAGMA table_info("fonte_itens_vistos")').all();
  const nomes = cols.map((c) => c.name);
  assert.deepEqual(nomes, ["fonte_id", "item_id", "visto_em"]);
  const pks = cols.filter((c) => c.pk > 0).map((c) => c.name);
  assert.deepEqual(pks, ["fonte_id", "item_id"]);
});

test("AUD-08/v4: Promobit semeia na 1a execucao sem importar, nao reimporta mesmo offerId 25h depois, mas aceita post novo -15%", async () => {
  assert.equal(typeof coletor.processarListaPromobit, "function", "processarListaPromobit deve ser exportada");

  salvarConfigOperacao({ janela_dedup_horas: 24 });
  const db = getDb();
  const marca = db.prepare("SELECT * FROM marcas LIMIT 1").get();
  db.prepare("UPDATE marcas SET amazon_tag = 'meutag-20', preco_min = 0, preco_max = 0, palavras_bloqueadas = '' WHERE id = ?").run(marca.id);
  const marcaAtual = db.prepare("SELECT * FROM marcas WHERE id = ?").get(marca.id);

  const fonteId = gerarId("fnt");
  const agora = new Date().toISOString();
  db.prepare(
    "INSERT INTO fontes (id, nome, tipo, url, loja_padrao, marca_id, ativa, intervalo_min, ultima_coleta, total_coletadas, criado_em, nicho) VALUES (?, 'Promobit Teste', 'rss', 'https://www.promobit.com.br/', 'outra', ?, 1, 15, NULL, 0, ?, '')"
  ).run(fonteId, marcaAtual.id, agora);
  const fonte = db.prepare("SELECT * FROM fontes WHERE id = ?").get(fonteId);

  const urlLoja = "https://www.amazon.com.br/dp/B0REPOST01";
  const deps = {
    resolverDestino: async () => urlLoja,
    resolverLink: async () => ({
      urlLoja,
      urlAfiliado: `${urlLoja}?tag=meutag-20`,
      loja: "amazon",
    }),
  };

  // 1) Primeira execucao: listagem inicial com oferta antiga (offerId 9001) -> popula fonte_itens_vistos SEM importar
  const rSeed = await coletor.processarListaPromobit(
    fonte,
    marcaAtual,
    [
      {
        offerId: 9001,
        offerTitle: "AirFryer Antiga na Vitrine",
        offerPrice: 299.9,
        offerOldPrice: 499.9,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
    ],
    deps
  );
  assert.equal(rSeed.novas, 0, "Primeira execucao nao deve importar itens ja presentes na listagem");
  const qtdOfertasPosSeed = db.prepare("SELECT COUNT(*) AS n FROM ofertas WHERE fonte_id = ?").get(fonteId).n;
  assert.equal(qtdOfertasPosSeed, 0);
  const vistoSeed = db.prepare("SELECT 1 FROM fonte_itens_vistos WHERE fonte_id = ? AND item_id = '9001'").get(fonteId);
  assert.ok(vistoSeed, "Item 9001 deve estar registrado em fonte_itens_vistos apos a 1a execucao");

  // 2) Segunda execucao: surge post novo (offerId 9002) -> deve importar normalmente com hash amazon:B0REPOST001
  const rNova = await coletor.processarListaPromobit(
    fonte,
    marcaAtual,
    [
      {
        offerId: 9001,
        offerTitle: "AirFryer Antiga na Vitrine",
        offerPrice: 299.9,
        offerOldPrice: 499.9,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
      {
        offerId: 9002,
        offerTitle: "Cafeteira Expresso Oster",
        offerPrice: 500,
        offerOldPrice: 700,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
    ],
    deps
  );
  assert.equal(rNova.novas, 1);
  const oferta9002 = db.prepare("SELECT id, hash_dedup, preco FROM ofertas WHERE fonte_id = ? ORDER BY criado_em DESC LIMIT 1").get(fonteId);
  assert.equal(oferta9002.hash_dedup, "amazon:B0REPOST01");
  assert.equal(oferta9002.preco, 500);

  // 3) Simula 25h depois: oferta 9002 passa da janela de 24h, mas continua listada na Promobit com mesmo offerId 9002 -> NAO reimporta!
  const ha25h = new Date(Date.now() - 25 * 3600_000).toISOString();
  db.prepare("UPDATE ofertas SET criado_em = ? WHERE id = ?").run(ha25h, oferta9002.id);

  let chamouRedePara9002 = false;
  const r25h = await coletor.processarListaPromobit(
    fonte,
    marcaAtual,
    [
      {
        offerId: 9002,
        offerTitle: "Cafeteira Expresso Oster",
        offerPrice: 500,
        offerOldPrice: 700,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
    ],
    {
      resolverDestino: async () => {
        chamouRedePara9002 = true;
        return urlLoja;
      },
      resolverLink: deps.resolverLink,
    }
  );
  assert.equal(r25h.novas, 0, "Mesmo offerId 25h depois NAO pode ser reimportado");
  assert.equal(chamouRedePara9002, false, "Item ja visto deve ser pulado ANTES de chamar rede");

  // 4) Agora traz a oferta 9002 de volta para 2h atras (dentro da janela de 24h) e simula POST NOVO (offerId 9003)
  //    do mesmo produto com preco 15% menor (R$ 425 vs R$ 500) -> DEVE ENTRAR!
  const ha2h = new Date(Date.now() - 2 * 3600_000).toISOString();
  db.prepare("UPDATE ofertas SET criado_em = ? WHERE id = ?").run(ha2h, oferta9002.id);

  // Post novo com mesmo preco dentro de 24h e barrado pelo dedup de produto
  const rMesmoPreco = await coletor.processarListaPromobit(
    fonte,
    marcaAtual,
    [
      {
        offerId: 9003,
        offerTitle: "Cafeteira Expresso Oster",
        offerPrice: 500,
        offerOldPrice: 700,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
    ],
    deps
  );
  assert.equal(rMesmoPreco.novas, 0, "Post novo com mesmo preco dentro de 24h continua barrado pelo dedup de produto");

  // Post novo (offerId 9004) com preco 15% menor (R$ 425) -> ENTRA!
  const rQueda15 = await coletor.processarListaPromobit(
    fonte,
    marcaAtual,
    [
      {
        offerId: 9004,
        offerTitle: "Cafeteira Expresso Oster",
        offerPrice: 425,
        offerOldPrice: 700,
        storeDomain: "amazon.com.br",
        storeName: "Amazon",
      },
    ],
    deps
  );
  assert.equal(rQueda15.novas, 1, "Post novo do mesmo produto com preco 15% menor deve entrar");
});

test("AUD-08/v4: Pechinchou e RSS semeiam na 1a execucao sem importar e pulam itens ja vistos", async () => {
  assert.equal(typeof coletor.processarListaPechinchou, "function", "processarListaPechinchou deve ser exportada");
  assert.equal(typeof coletor.processarItensRss, "function", "processarItensRss deve ser exportada");

  const db = getDb();
  const marca = db.prepare("SELECT * FROM marcas LIMIT 1").get();
  const agora = new Date().toISOString();

  // --- Pechinchou ---
  const fPechId = gerarId("fnt");
  db.prepare(
    "INSERT INTO fontes (id, nome, tipo, url, loja_padrao, marca_id, ativa, intervalo_min, ultima_coleta, total_coletadas, criado_em, nicho) VALUES (?, 'Pechinchou Teste', 'rss', 'https://pechinchou.com.br/', 'outra', ?, 1, 15, NULL, 0, ?, '')"
  ).run(fPechId, marca.id, agora);
  const fPech = db.prepare("SELECT * FROM fontes WHERE id = ?").get(fPechId);

  const itemPech = {
    id: 7701,
    title: "Mouse Gamer Logitech G203",
    price: 129.9,
    old_price: 199.9,
    long_url: "https://www.amazon.com.br/dp/B0PECH7701",
    status: "ACTIVE",
  };
  const depsPech = {
    resolverLink: async () => ({
      urlLoja: "https://www.amazon.com.br/dp/B0PECH7701",
      urlAfiliado: "https://www.amazon.com.br/dp/B0PECH7701?tag=meutag-20",
      loja: "amazon",
    }),
  };

  const p1 = await coletor.processarListaPechinchou(fPech, marca, [itemPech], depsPech);
  assert.equal(p1.novas, 0, "Pechinchou deve semear na 1a execucao sem importar");
  const p2 = await coletor.processarListaPechinchou(fPech, marca, [itemPech], depsPech);
  assert.equal(p2.novas, 0, "Pechinchou nao deve reimportar item ja visto");

  // --- RSS ---
  const fRssId = gerarId("fnt");
  db.prepare(
    "INSERT INTO fontes (id, nome, tipo, url, loja_padrao, marca_id, ativa, intervalo_min, ultima_coleta, total_coletadas, criado_em, nicho) VALUES (?, 'RSS Teste', 'rss', 'https://feed.exemplo.com/rss', 'outra', ?, 1, 15, NULL, 0, ?, '')"
  ).run(fRssId, marca.id, agora);
  const fRss = db.prepare("SELECT * FROM fontes WHERE id = ?").get(fRssId);

  const blocoRss = `
    <item>
      <guid>rss-guid-5501</guid>
      <title>Teclado Mecanico Redragon - R$ 199,90</title>
      <link>https://www.amazon.com.br/dp/B0RSS5501</link>
      <description>De R$ 299,90 por R$ 199,90</description>
    </item>
  `;
  const depsRss = {
    desencurtar: async (u) => u,
    extrairMeta: async () => ({ imagemUrl: "https://img.exemplo.com/1.jpg", tituloPagina: "", precoAtual: 0, precoAntigo: 0 }),
  };

  const r1 = await coletor.processarItensRss(fRss, marca, [blocoRss], depsRss);
  assert.equal(r1.novas, 0, "RSS deve semear na 1a execucao sem importar");
  const r2 = await coletor.processarItensRss(fRss, marca, [blocoRss], depsRss);
  assert.equal(r2.novas, 0, "RSS nao deve reimportar guid ja visto");

  // Novo guid no RSS -> importa
  const blocoRssNovo = `
    <item>
      <guid>rss-guid-5502</guid>
      <title>Headset HyperX Cloud - R$ 249,90</title>
      <link>https://www.amazon.com.br/dp/B0RSS5502</link>
      <description>De R$ 399,90 por R$ 249,90</description>
    </item>
  `;
  const r3 = await coletor.processarItensRss(fRss, marca, [blocoRss, blocoRssNovo], depsRss);
  assert.equal(r3.novas, 1, "RSS deve importar apenas o guid novo");
});
