import test from "node:test";
import assert from "node:assert/strict";
import { termoDeBusca, montarSerie, legendaTikTokComSerie } from "../src/lib/reel-serie.ts";

test("termo de busca vem da categoria do produto", () => {
  assert.equal(termoDeBusca("Fone de Ouvido Bluetooth JBL Tune 520BT"), "fone bluetooth");
  assert.equal(termoDeBusca("Perfume Malbec Desodorante Colônia 100ml"), "perfume");
  assert.equal(termoDeBusca("Coisa sem categoria nenhuma"), "");
});

test("legenda do tiktok abre com a busca e fecha com pergunta e hashtags", () => {
  const s = montarSerie("raiox", 12, "Fone de Ouvido Bluetooth JBL Tune 520BT");
  assert.equal(s.selo, "raio-x do preço #12");
  const l = legendaTikTokComSerie("corpo do modelo\n\n#velha", s);
  assert.match(l, /^fone bluetooth em promoção hoje · raio-x do preço #12\. corpo do modelo /);
  assert.ok(!l.includes("#velha"));
  assert.match(l, /#fonebluetooth #achadinhos #promoção$/);
  assert.ok(!l.includes("\n"));
});
