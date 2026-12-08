// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { respostasSemOferta, buscasDaOferta, categoriaDoTitulo, produtoCurto, respostasDaOferta, termosDoProduto, textoDoKit } from "../src/lib/operacao-respostas-texto.ts";

const fone = { titulo: "Fone de Ouvido JBL Tune 520BT Bluetooth Preto", preco: 199.9, desconto_pct: 40, loja: "mercadolivre", link: "https://meli.la/abc" };

test("categoria e termos do produto", () => {
  assert.equal(categoriaDoTitulo(fone.titulo).nome, "fone");
  assert.equal(categoriaDoTitulo("Perfume Lattafa Khamrah EDP 100ml").nome, "perfume");
  assert.equal(categoriaDoTitulo("Smart TV 50\" 4K Samsung").nome, "tv");
  assert.equal(categoriaDoTitulo("Garrafa térmica"), null);
  assert.deepEqual(termosDoProduto(fone.titulo), ["jbl", "tune"]);
  assert.deepEqual(termosDoProduto("Perfume Lattafa Khamrah Eau de Parfum 100ml"), ["lattafa", "khamrah"]);
});

test("buscas no X: recentes, em portugues, sem post de link", () => {
  const b = buscasDaOferta(fone.titulo);
  assert.equal(b.length, 2);
  assert.match(b[0].rotulo, /indicação de fone/);
  const q = decodeURIComponent(b[0].url.split("q=")[1].split("&")[0]);
  assert.match(q, /lang:pt/);
  assert.match(q, /-filter:links/);
  assert.match(q, /indica OR recomenda/);
  assert.match(b[0].url, /&f=live$/);
  assert.match(decodeURIComponent(b[1].url), /"jbl" "tune"/);
});

test("respostas: com link avisa que e afiliado, sem link chama para o perfil, sem travessao", () => {
  const r = respostasDaOferta(fone, 0);
  assert.match(r.comLink, /R\$ 200 \(-40%\)/);
  assert.match(r.comLink, /https:\/\/meli\.la\/abc\n\(link de afiliado\)$/);
  assert.ok(!r.semLink.includes("http"));
  assert.match(r.semLink, /perfil/);
  assert.notEqual(respostasDaOferta(fone, 0).comLink, respostasDaOferta(fone, 1).comLink);
  for (const t of [r.comLink, r.semLink]) assert.ok(!t.includes("—"));
  assert.ok(produtoCurto(fone.titulo).length <= 34);
  assert.match(r.comLink, /no mercado livre/);
  assert.equal(produtoCurto("Perfume Lattafa Khamrah Eau de Parfum 100ml Unissex"), "perfume lattafa khamrah");
});

test("kit: html do telegram, respostas em code, quebra em mensagens de ate 3800", () => {
  const msgs = textoDoKit(Array.from({ length: 6 }, (_, i) => ({ ...fone, titulo: `<b> ${i} ${fone.titulo}` })), "12h", 3);
  assert.ok(msgs.length >= 1);
  for (const m of msgs) assert.ok(m.length <= 4096);
  const tudo = msgs.join("\n");
  assert.match(tudo, /^🎯 <b>operação respostas · 12h<\/b>/);
  assert.match(tudo, /<code>[^<]*\(link de afiliado\)<\/code>/);
  assert.ok(tudo.includes("&lt;b&gt;"), "escapa html do titulo");
  assert.match(tudo, /<a href="https:\/\/x\.com\/search\?q=/);
});

test("respostas sem oferta: sem link, chamam para seguir, variam e aparecem no kit", () => {
  const a = respostasSemOferta(0);
  assert.equal(a.length, 2);
  assert.notEqual(a[0], a[1]);
  for (const t of a) {
    assert.ok(!t.includes("http"));
    assert.match(t, /segue|perfil|página|aqui/);
    assert.ok(!t.includes("—"));
  }
  assert.notDeepEqual(respostasSemOferta(0), respostasSemOferta(1));
  const kit = textoDoKit([fone], "19h", 0).join("\n");
  assert.match(kit, /pediu algo que não saiu hoje\?/);
  assert.ok(kit.includes(`<code>${a[0]}</code>`));
});
