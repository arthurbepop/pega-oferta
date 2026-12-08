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

test("corre do dia no X: post sem link cabe em 280 e cada oferta vira resposta com link", async () => {
  const { textoCorreDoDiaX, pesoX } = await import("../src/lib/posts-especiais-texto.ts");
  const itens = [
    { titulo: "Smartphone Motorola Moto G86 512GB 8GB RAM+12GB Ram Boost, Tela 1.5K pOLED, 50MP Sony", preco: 1609, desconto_pct: 37, link: "https://amzn.to/a" },
    { titulo: "Caixa De Som JBL Partybox 120 Com 160W RMS Bluetooth", preco: 1545, desconto_pct: 32, link: "https://meli.la/b" },
    { titulo: "Perfume Banderas The Secret EDT 200ml", preco: 187, desconto_pct: 49, link: "https://meli.la/c" },
    { titulo: "Conjunto Fitness Roupa Academia Legging Zero Transparência Biocompatível", preco: 73, desconto_pct: 51, link: "https://meli.la/d" },
    { titulo: "Starlink Mini X Internet Via Satélite Com Antena Mini E Roteador Wi-fi 6", preco: 339, desconto_pct: 34, link: "https://meli.la/e" },
  ];
  const { post, respostas } = textoCorreDoDiaX(itens, 0);
  assert.ok(pesoX(post) <= 280, `peso ${pesoX(post)}`);
  assert.doesNotMatch(post, /https?:/);
  assert.match(post, /^🏃 corre do dia/);
  assert.match(post, /\n1\. .+ · R\$ 1\.609\n/);
  assert.equal(respostas.length, 5);
  assert.match(respostas[0], /^1\. .+\nR\$ 1\.609 \(-37%\)\n👉 https:\/\/amzn\.to\/a$/);
});

test("plano B do corre no X: troca o 'aqui embaixo' pelo grupo na bio", async () => {
  const { textoCorreDoDiaX, textoCorreDoDiaXSemRespostas, pesoX } = await import("../src/lib/posts-especiais-texto.ts");
  const itens = [1, 2, 3].map((i) => ({ titulo: `Produto de teste numero ${i}`, preco: 100 * i, desconto_pct: 30, link: `https://x/${i}` }));
  const b = textoCorreDoDiaXSemRespostas(textoCorreDoDiaX(itens, 0).post);
  assert.doesNotMatch(b, /aqui embaixo/);
  assert.match(b, /link na bio 👆$/);
  assert.ok(pesoX(b) <= 280);
});
