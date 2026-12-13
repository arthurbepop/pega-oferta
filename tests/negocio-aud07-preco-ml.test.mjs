// Regressao AUD-07: cupom confundido com preco em preco.ts e scraper-og zerando preco do ML
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpDir = mkdtempSync(join(tmpdir(), "pega-aud07-ml-"));
process.env.PEGA_DADOS_DIR = tmpDir;

import { extrairPrecos, parseNumeroBR } from "../src/lib/preco.ts";
const { getDb } = await import("../src/lib/db.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-07: cupom de R$ 50 OFF nao pode ser confundido com o preco do produto", () => {
  const r1 = extrairPrecos("AirFryer Mondial 4L - R$ 299,90 usando cupom de R$ 50 OFF");
  assert.equal(r1.preco, 299.9);
  assert.equal(r1.precoAntigo, null);
  assert.equal(r1.descontoPct, null);

  const r2 = extrairPrecos("Fone JBL R$ 199,90 (desconto de R$ 30 no cupom)");
  assert.equal(r2.preco, 199.9);
  assert.equal(r2.precoAntigo, null);

  const r3 = extrairPrecos("Cafeteira R$ 249,00 - cupom de até R$ 40 (limite de R$ 40)");
  assert.equal(r3.preco, 249);
  assert.equal(r3.precoAntigo, null);

  const r4 = extrairPrecos("Tênis Nike R$ 349,90 + bônus de R$ 50 na carteira");
  assert.equal(r4.preco, 349.9);
  assert.equal(r4.precoAntigo, null);

  const r5 = extrairPrecos("Mouse Logitech R$ 159,90 com R$ 20 de desconto");
  assert.equal(r5.preco, 159.9);
  assert.equal(r5.precoAntigo, null);

  // Preco anunciado com "com cupom" continua sendo o preco final do produto
  const r6 = extrairPrecos("AirFryer Mondial 4L com cupom por R$ 249,90");
  assert.equal(r6.preco, 249.9);
  assert.equal(r6.precoAntigo, null);

  const r7 = extrairPrecos("AirFryer Mondial 4L com cupom R$ 249,90");
  assert.equal(r7.preco, 249.9);
  assert.equal(r7.precoAntigo, null);
});

test("AUD-07: especificacao tecnica 'SSD de 512 por R$ 289' nao vira precoAntigo", () => {
  const r1 = extrairPrecos("SSD de 512 por R$ 289");
  assert.equal(r1.preco, 289);
  assert.equal(r1.precoAntigo, null);
  assert.equal(r1.descontoPct, null);

  const r2 = extrairPrecos("Pacote de 500 por R$ 89,90");
  assert.equal(r2.preco, 89.9);
  assert.equal(r2.precoAntigo, null);

  // "De: 562 | Por: R$287" e "De 1.299 por R$ 899" no inicio de linha continuam funcionando
  const r3 = extrairPrecos("De: 562 | Por: R$287 pix");
  assert.equal(r3.preco, 287);
  assert.equal(r3.precoAntigo, 562);

  const r4 = extrairPrecos("AirFryer Mondial\nDe 599 por R$ 299");
  assert.equal(r4.preco, 299);
  assert.equal(r4.precoAntigo, 599);
});

test("AUD-07: parseNumeroBR trata ponto decimal (15.90) sem multiplicar por 100", () => {
  assert.equal(parseNumeroBR("15.90"), 15.9);
  assert.equal(parseNumeroBR("299.90"), 299.9);
  assert.equal(parseNumeroBR("1.299,90"), 1299.9);
  assert.equal(parseNumeroBR("1.299"), 1299);
  assert.equal(parseNumeroBR("12.500"), 12500);

  const r = extrairPrecos("Cabo USB-C R$ 15.90");
  assert.equal(r.preco, 15.9);
});

test("AUD-07: scraper-og nao zera precoAtual do Mercado Livre quando existe foto na API", async () => {
  const oldFetch = globalThis.fetch;

  try {
    const { salvarAppML } = await import("../src/lib/ml-api.ts");
    salvarAppML("client-test-aud07", "secret-test-aud07");

    // Mock da API oficial do ML (token + /items/MLB123456789)
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes("/oauth/token")) {
        return new Response(JSON.stringify({ access_token: "tok-test", expires_in: 3600 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (s.includes("/items/MLB123456789")) {
        return new Response(
          JSON.stringify({
            id: "MLB123456789",
            title: "AirFryer Mondial 4L",
            price: 399.9,
            original_price: 549.9,
            status: "active",
            available_quantity: 12,
            pictures: [{ secure_url: "https://http2.mlstatic.com/D_NQ_NP_123456-MLA.jpg" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (s.includes("/items/MLB987654321")) {
        return new Response(
          JSON.stringify({
            id: "MLB987654321",
            title: "Fone Esgotado",
            price: 199.9,
            original_price: 299.9,
            status: "paused",
            available_quantity: 0,
            pictures: [{ secure_url: "https://http2.mlstatic.com/D_NQ_NP_999999-MLA.jpg" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    };

    const { extrairMetadadosUrl } = await import("../src/lib/scraper-og.ts");

    const ativo = await extrairMetadadosUrl("https://produto.mercadolivre.com.br/MLB-123456789-airfryer");
    assert.equal(ativo.imagemUrl, "https://http2.mlstatic.com/D_NQ_NP_123456-MLA.jpg");
    assert.equal(ativo.precoAtual, 399.9);
    assert.equal(ativo.precoAntigo, 549.9);
    assert.equal(ativo.tituloPagina, "AirFryer Mondial 4L");
    assert.equal(ativo.esgotado, false);

    const esgotado = await extrairMetadadosUrl("https://produto.mercadolivre.com.br/MLB-987654321-fone");
    assert.equal(esgotado.precoAtual, 199.9);
    assert.equal(esgotado.esgotado, true);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
