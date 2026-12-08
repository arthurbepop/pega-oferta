// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { semMarcacao, textoCurto, textoParaRede } from "../src/lib/texto-redes.ts";

const LINK_ML = "https://www.mercadolivre.com.br/p/MLB123?matt_word=minha_tag&matt_tool=987654";

test("tira a marcacao do WhatsApp mas nao mexe no link", () => {
  assert.equal(semMarcacao(`🔥 *Fone XYZ* _novo_ ~R$ 199~\n🛒 ${LINK_ML}`), `🔥 Fone XYZ novo R$ 199\n🛒 ${LINK_ML}`);
});

test("link com _ e * continua igual", () => {
  const link = "https://s.shopee.com.br/x_y_z?a=*b*";
  assert.equal(semMarcacao(`_oi_ ${link} *fim*`), `oi ${link} fim`);
});

const longa = {
  titulo: "Kit Lavagem Automotiva Completa V-floc Intense Hidracouro Higicouro Sintra Tok Final Vonixx Acessórios Yamase ".repeat(3),
  preco: 132.92,
  desconto_pct: 17,
  cupom: "LAVA10",
  url_afiliado: LINK_ML,
};

test("X: cabe em 280 contando o link como 23", () => {
  const t = textoParaRede("twitter", longa, "");
  const semLink = [...t.replace(LINK_ML, "")].length;
  assert.ok(semLink + 23 <= 280, `ficou com ${semLink + 23}`);
  assert.ok(t.endsWith(LINK_ML), "o link inteiro fica no fim");
  assert.match(t, /R\$ 132,92 \(-17%\) · cupom LAVA10/);
  assert.match(t, /…/);
});

test("Bluesky: cabe em 300 contando o link inteiro", () => {
  const t = textoParaRede("bluesky", longa, "");
  assert.ok([...t].length <= 300, `ficou com ${[...t].length}`);
  assert.ok(t.endsWith(LINK_ML));
});

test("titulo curto nao e cortado", () => {
  const t = textoCurto({ ...longa, titulo: "Fone XYZ" }, 280, 23);
  assert.equal(t, `🔥 Fone XYZ\n💰 R$ 132,92 (-17%) · cupom LAVA10\n🛒 ${LINK_ML}`);
});

test("Threads usa a mensagem do grupo, sem marcacao", () => {
  assert.equal(textoParaRede("threads", longa, `*Fone*\n${LINK_ML}`), `Fone\n${LINK_ML}`);
});

test("fork: com gancho, o X sai na voz do dois pila e cabe em 280", () => {
  const t = textoCurto({ titulo: "Cadeira Gamer ThunderX3", preco: 849, desconto_pct: 35, cupom: "", url_afiliado: LINK_ML, gancho: "sua coluna agradece 🪑" }, 280, 23);
  assert.equal(t, `sua coluna agradece 🪑\n\n𝗖𝗮𝗱𝗲𝗶𝗿𝗮 𝗚𝗮𝗺𝗲𝗿 𝗧𝗵𝘂𝗻𝗱𝗲𝗿𝗫𝟯\nR$ 849 (-35%)\n👉 ${LINK_ML}`);
  const longo = textoCurto({ titulo: "x".repeat(400), preco: 10, desconto_pct: null, cupom: "A", url_afiliado: LINK_ML, gancho: "achado do dia 🔎" }, 280, 23);
  assert.ok([...longo.replace(LINK_ML, "")].length + 23 <= 280);
});

test("X com link na resposta: post sem link, resposta com o link inteiro", async () => {
  const { threadX } = await import("../src/lib/texto-redes.ts");
  const { post, resposta } = threadX({ ...longa, gancho: "seu carro agradece 🚗" });
  const { pesoX } = await import("../src/lib/texto-redes.ts");
  assert.ok(!post.includes("http"), "post principal sem link");
  assert.ok(pesoX(post) <= 280, `post pesa ${pesoX(post)} no X`);
  assert.ok(post.endsWith("👇 link na resposta"));
  assert.match(post, /^seu carro agradece 🚗\n\n/);
  assert.match(post, /R\$ 133 \(-17%\) · cupom LAVA10/);
  assert.equal(resposta, `👉 pega aqui: ${LINK_ML}`);
});

test("negrito: letras, numeros e acentos; pontuacao intacta", async () => {
  const { negrito } = await import("../src/lib/texto-redes.ts");
  assert.equal(negrito("Perfume 100ml"), "𝗣𝗲𝗿𝗳𝘂𝗺𝗲 𝟭𝟬𝟬𝗺𝗹");
  assert.equal(negrito("Ação - É").normalize("NFC").length > 0, true);
  assert.equal(negrito("Ação").replace(/[\u0300-\u036f]/g, ""), "𝗔𝗰𝗮𝗼");
});

test("X: titulo longo em negrito cabe em 280 pelo peso do X", async () => {
  const { pesoX } = await import("../src/lib/texto-redes.ts");
  const t = textoParaRede("twitter", { ...longa, gancho: "seu carro agradece 🚗" }, "");
  assert.ok(pesoX(t.replace(LINK_ML, "")) + 23 <= 280, `pesa ${pesoX(t.replace(LINK_ML, "")) + 23}`);
  assert.match(t, /…\nR\$ 133/);
});
