// Feed publico para a operacao de respostas no X: so ofertas postadas nas ultimas horas, sem segredos.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-feed-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { getDb } = await import("../src/lib/db.ts");
const { ofertasDoFeed, limparCacheFeed, canalDoFeed, JANELA_HORAS } = await import("../src/lib/feed-publico.ts");

after(() => {
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function oferta(id, titulo, preco, criadoHaHoras, status = "enviado") {
  const db = getDb();
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  const quando = new Date(Date.now() - criadoHaHoras * 3600_000).toISOString();
  db.prepare(
    `INSERT INTO ofertas (id, marca_id, titulo, loja, preco, preco_antigo, desconto_pct, url_original, url_afiliado, hash_dedup, status, criado_em, nichos)
     VALUES (?, ?, ?, 'amazon', ?, ?, 40, 'https://www.amazon.com.br/dp/B0X', 'https://www.amazon.com.br/dp/B0X?tag=doispila-20', ?, 'enviada', ?, 'perifericos')`
  ).run(id, marca.id, titulo, preco, preco * 2, `h:${id}`, quando);
  db.prepare(
    `INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em)
     VALUES (?, ?, NULL, 'telegram', 'telegram:x', ?, '', 'msg', ?)`
  ).run(`env_${id}`, id, status, quando);
}

test("lista so ofertas postadas com sucesso dentro da janela, mais recentes primeiro", () => {
  oferta("ofr_nova", "Headset HyperX Cloud Stinger 2", 199, 1);
  oferta("ofr_mais_nova", "Mouse Logitech G203", 89, 0.2);
  oferta("ofr_velha", "Teclado antigo", 150, JANELA_HORAS + 1);
  oferta("ofr_erro", "Monitor com erro de envio", 700, 1, "erro");
  limparCacheFeed();
  const f = ofertasDoFeed();
  assert.deepEqual(f.ofertas.map((o) => o.titulo), ["Mouse Logitech G203", "Headset HyperX Cloud Stinger 2"]);
  const o = f.ofertas[0];
  assert.equal(o.preco, 89);
  assert.equal(o.preco_antigo, 178);
  assert.deepEqual(o.nichos, ["perifericos"]);
  assert.match(o.link, /tag=doispila-20/);
});

test("nao expoe ids internos, texto original nem nada alem do que ja foi publicado", () => {
  limparCacheFeed();
  const chaves = Object.keys(ofertasDoFeed().ofertas[0]).sort();
  assert.deepEqual(chaves, ["cupom", "desconto_pct", "imagem", "link", "loja", "nichos", "postado_em", "preco", "preco_antigo", "titulo"]);
});

test("canal do feed: so os conhecidos; qualquer outro cai no padrao", () => {
  assert.equal(canalDoFeed("landing"), "landing");
  assert.equal(canalDoFeed("x-respostas"), "x-respostas");
  assert.equal(canalDoFeed("'; DROP TABLE"), "x-respostas");
  assert.equal(canalDoFeed(null), "x-respostas");
});
