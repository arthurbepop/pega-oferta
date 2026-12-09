// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canalDeBug,
  ehPostDeBug,
  ehSoMarcaDeBug,
  falaEmBug,
  linhaDoAlerta,
  mensagemAlertaDeLoja,
  postsDeBug,
  tituloSemBug,
} from "../src/lib/bug-alerta.ts";

test("so La Promotion e EconoMister disparam BUG na hora", () => {
  assert.ok(canalDeBug("LaPromotion"));
  assert.ok(canalDeBug("economister"));
  assert.ok(!canalDeBug("Fraguas84Oficial"));
  assert.ok(!canalDeBug(""));
});

test("posts reais de BUG com link", () => {
  for (const t of [
    "🔥 BUG - KIT 04 PNEUS ARO 14 175/75R14 86T HF261 HIFLY\n\nPreço: R$ 240\nhttps://link.amazon/B0jdobaGN",
    "BUG - Lava Louças 8 Serviços Branco Touch Plus Midea 220V - R$ 579,00\n\nhttps://amzn.to/4ottZjy\n\nanúncio",
    "🔥 Whey Isolado New Millen Zero Lactose Pote 900 + Creatina - R$ 19\n\nhttps://www.netshoes.com.br/p/whey\n\nBUG",
    "🔥 Loja com BUG em Bikes\n\nhttps://link.amazon/B08YNSjaV",
    "🔥 Loja com bugs em Eletro\n\nhttps://link.amazon/B0ifLK5tC",
    "Bug Loja Shopee\n\nhttps://s.shopee.com.br/2qVpJjvOt2",
    "Regional/Bug - Kit Air Fryer PhilcoPAF16A 110V - R$ 159,00\n\nhttps://www.carrefour.com.br/produto/kit",
  ]) {
    assert.ok(ehPostDeBug(t), t);
  }
});

test("oferta comum, debug no link e Bugatti nao sao BUG", () => {
  assert.ok(!ehPostDeBug("Monitor Gamer TCL 25 - R$ 854\nhttps://link.amazon/B0FPDW9PLB"));
  assert.ok(!ehPostDeBug("Carrinho Bugatti Chiron 1:24 - R$ 99\nhttps://link.amazon/abc"));
  assert.ok(!ehPostDeBug("Kit ferramentas - R$ 50\nhttps://www.loja.com.br/debug-bug/p"));
  assert.ok(!falaEmBug("undefined"));
});

test("BUG sozinho marca o post anterior", () => {
  assert.ok(ehSoMarcaDeBug("BUG"));
  assert.ok(ehSoMarcaDeBug("🔥 Bug!"));
  assert.ok(!ehSoMarcaDeBug("BUG https://link.amazon/x"));
  assert.ok(!ehSoMarcaDeBug("Bug Loja Shopee"));
  const posts = [
    { id: 11652, texto: "Lava Louças Midea - R$ 579\nhttps://amzn.to/4ottZjy", data: "2026-06-15T14:00:43+00:00" },
    { id: 11653, texto: "BUG", data: "2026-06-15T14:01:19+00:00" },
  ];
  assert.deepEqual([...postsDeBug(posts, new Set([11652, 11653])).bug], [11652]);
  // O anterior ja tinha sido lido na volta passada
  const r = postsDeBug(posts, new Set([11653]));
  assert.equal(r.bug.size, 0);
  assert.deepEqual(r.anterioresJaLidos, [11652]);
});

test("BUG sozinho muito depois do post nao marca nada", () => {
  const posts = [
    { id: 1, texto: "Teclado - R$ 99\nhttps://link.amazon/x", data: "2026-12-09T10:00:00+00:00" },
    { id: 2, texto: "BUG", data: "2026-12-09T10:20:00+00:00" },
  ];
  const r = postsDeBug(posts, new Set([1, 2]));
  assert.equal(r.bug.size, 0);
  assert.equal(r.anterioresJaLidos.length, 0);
});

test("titulo sai sem o BUG da fonte", () => {
  assert.equal(tituloSemBug("🔥 BUG - KIT 04 PNEUS ARO 14"), "KIT 04 PNEUS ARO 14");
  assert.equal(tituloSemBug("Regional/Bug - Kit Air Fryer Philco"), "Kit Air Fryer Philco");
  assert.equal(tituloSemBug("BUG - Caiu R$20 -Guarda-roupa Modulado Neo"), "Guarda-roupa Modulado Neo");
  assert.equal(tituloSemBug("Monitor Gamer TCL 25"), "Monitor Gamer TCL 25");
});

test("BUG de loja inteira vira uma mensagem curta com o nosso link", () => {
  assert.equal(linhaDoAlerta("🔥 Loja com BUG em Bikes\n\nhttps://link.amazon/B08YNSjaV"), "Loja com BUG em Bikes");
  assert.equal(
    mensagemAlertaDeLoja("🔥 Loja com BUG em Bikes\n\nhttps://link.amazon/B08YNSjaV", "https://www.amazon.com.br/s?tag=doispila-20"),
    "loja com bug em bikes\n\n👉 garimpa aqui: https://www.amazon.com.br/s?tag=doispila-20"
  );
});
