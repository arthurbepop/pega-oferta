// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkDaMensagem, textoConvite, textoCorreDoDia, tituloCurto } from "../src/lib/posts-especiais-texto.ts";

test("pega o ultimo link da mensagem postada (o do rastreio do grupo)", () => {
  const msg = "🔥 *Perfume X*\n\nvia https://loja.com/a\n\n👉 *pega aqui*: https://meli.la/2abc?x=1_2";
  assert.equal(linkDaMensagem(msg), "https://meli.la/2abc?x=1_2");
  assert.equal(linkDaMensagem("sem link"), "");
});

test("titulo curto corta em palavra inteira", () => {
  const t = tituloCurto("Perfume Lattafa Khamrah Eau de Parfum 100ml Unissex Âmbar Oriental Especiado Original Lacrado");
  assert.ok(t.length <= 61, t);
  assert.ok(t.endsWith("…"));
  assert.ok(!/\s…$/.test(t));
  assert.equal(tituloCurto("Fone JBL"), "Fone JBL");
});

test("corre do dia: lista numerada, preco do dois pila e convite no fim", () => {
  const t = textoCorreDoDia(
    [
      { titulo: "Fone JBL Tune 520BT", preco: 199.9, desconto_pct: 40, link: "https://meli.la/a" },
      { titulo: "Air Fryer Mondial 4L", preco: 289, desconto_pct: null, link: "https://amzn.to/b" },
      { titulo: "Caneca Térmica", preco: 39.9, desconto_pct: 15, link: "https://s.shopee.com.br/c" },
    ],
    "https://chat.whatsapp.com/XYZ",
    0
  );
  assert.match(t, /^🏃 \*corre do dia\*/);
  assert.match(t, /1️⃣ \*Fone JBL Tune 520BT\*\nR\$ 200 \(-40%\)\n👉 https:\/\/meli\.la\/a/);
  assert.match(t, /2️⃣ \*Air Fryer Mondial 4L\*\nR\$ 289\n👉/);
  assert.match(t, /3️⃣ \*Caneca Térmica\*\nR\$ 39,90 \(-15%\)/);
  assert.ok(t.endsWith("https://chat.whatsapp.com/XYZ"));
  assert.ok(!t.includes("—"));
});

test("corre do dia sem link de convite nao deixa linha solta", () => {
  const t = textoCorreDoDia([{ titulo: "A", preco: 10, desconto_pct: null, link: "https://x.co/1" }], "", 1);
  assert.ok(!t.includes("manda o grupo"));
});

test("convite varia por semana e termina com o link", () => {
  const a = textoConvite("https://t.me/doispila", 0);
  const b = textoConvite("https://t.me/doispila", 1);
  assert.notEqual(a, b);
  assert.ok(a.endsWith("\nhttps://t.me/doispila"));
  assert.match(a, /^📣 \*/);
});
