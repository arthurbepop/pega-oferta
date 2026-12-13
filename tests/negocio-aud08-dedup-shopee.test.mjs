// Teste de regressao (Fase 4 — AUD-08):
// 1) jaExisteRecente respeita janela_dedup_horas (produtos antigos voltam a entrar) e libera re-entrada se preco cair >= 10%
// 2) produtoShopee / ehUrlProdutoShopeeValida rejeita /unsupported.html, /verify/captcha e /buyer/login
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud08-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { jaExisteRecente } = await import("../src/lib/coletor.ts");
const rastreio = await import("../src/lib/rastreio.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function inserirOferta({ hash, titulo, url, preco = 1000, status = "enviada", criadoEm = new Date().toISOString() }) {
  const db = getDb();
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  db.prepare(`
    INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, status, exemplo, criado_em)
    VALUES (?, ?, ?, 'amazon', ?, ?, ?, ?, ?, 0, ?)
  `).run(gerarId("ofr"), marca.id, titulo, url, url, hash, preco, status, criadoEm);
}

test("AUD-08: jaExisteRecente respeita janela_dedup_horas para hash e URL (nao bloqueia produto para sempre)", () => {
  salvarConfigOperacao({ janela_dedup_horas: 24 });
  const ha5Dias = new Date(Date.now() - 5 * 24 * 3600_000).toISOString();
  inserirOferta({
    hash: "amazon:B0IPHONE15X",
    titulo: "iPhone 15 128GB Preto",
    url: "https://www.amazon.com.br/dp/B0IPHONE15X",
    preco: 4500,
    criadoEm: ha5Dias,
  });

  // Passou da janela de 24h -> deve voltar a ser aceito por hash e por URL!
  assert.equal(
    jaExisteRecente("amazon:B0IPHONE15X", "iPhone 15 128GB Preto", "https://www.amazon.com.br/dp/B0IPHONE15X", 4500),
    false,
    "produto enviado ha 5 dias nao deve ficar bloqueado para sempre"
  );
});

test("AUD-08: dentro da janela de dedup, re-entrada e permitida quando o preco cai >= 10%", () => {
  salvarConfigOperacao({ janela_dedup_horas: 24 });
  inserirOferta({
    hash: "amazon:B0AIRFRYER1",
    titulo: "AirFryer Mondial 4L Preta",
    url: "https://www.amazon.com.br/dp/B0AIRFRYER1",
    preco: 300,
  });

  // Mesmo preco ou queda pequena (5%: R$ 285) -> ainda e duplicata
  assert.equal(jaExisteRecente("amazon:B0AIRFRYER1", "AirFryer Mondial 4L Preta", "https://www.amazon.com.br/dp/B0AIRFRYER1", 300), true);
  assert.equal(jaExisteRecente("amazon:B0AIRFRYER1", "AirFryer Mondial 4L Preta", "https://www.amazon.com.br/dp/B0AIRFRYER1", 285), true);

  // Queda >= 10% (R$ 270 ou R$ 250) -> permite re-entrada!
  assert.equal(
    jaExisteRecente("amazon:B0AIRFRYER1", "AirFryer Mondial 4L Preta", "https://www.amazon.com.br/dp/B0AIRFRYER1", 270),
    false,
    "queda de 10% deve liberar re-entrada dentro da janela"
  );
  assert.equal(
    jaExisteRecente("amazon:B0AIRFRYER1", "AirFryer Mondial 4L Preta", "https://www.amazon.com.br/dp/B0AIRFRYER1", 250),
    false,
    "queda >10% deve liberar re-entrada dentro da janela"
  );
});

test("AUD-08: rastreio rejeita links Shopee de unsupported.html, captcha e login", () => {
  assert.equal(
    typeof rastreio.ehUrlProdutoShopeeValida,
    "function",
    "rastreio.ts deve expor ehUrlProdutoShopeeValida"
  );

  // Paginas de erro/anti-bot devem ser rejeitadas
  assert.equal(rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/unsupported.html"), false);
  assert.equal(rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/verify/captcha?next=foo"), false);
  assert.equal(rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/buyer/login?next=https%3A%2F%2Fshopee.com.br"), false);
  assert.equal(rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/"), false);
  assert.equal(rastreio.ehUrlProdutoShopeeValida("https://outro.com.br/product/123/456"), false);

  // Pagina real de produto Shopee deve ser aceita
  assert.equal(
    rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/Fone-Bluetooth-i.123456.789012345"),
    true
  );
  assert.equal(
    rastreio.ehUrlProdutoShopeeValida("https://shopee.com.br/product/123456/789012345"),
    true
  );
});
