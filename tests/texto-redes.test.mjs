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
  assert.match(post, /^seu carro agradece\u00a0🚗\n\n/);
  assert.match(post, /R\$ 133 \(-17%\) · cupom LAVA10/);
  assert.equal(resposta, `👉 pega aqui: ${LINK_ML}`);
});

test("negrito: letras, numeros e acentos; pontuacao intacta", async () => {
  const { negrito } = await import("../src/lib/texto-redes.ts");
  assert.equal(negrito("Perfume 100ml"), "𝗣𝗲𝗿𝗳𝘂𝗺𝗲 𝟭𝟬𝟬𝗺𝗹");
  assert.equal(negrito("Ação - É").normalize("NFC").length > 0, true);
  assert.equal(negrito("Ação").replace(/[\u0300-\u036f]/g, ""), "𝗔𝗰𝗮𝗼");
});

test("X: titulo longo cabe em 280 pelo peso do X", async () => {
  const { pesoX } = await import("../src/lib/texto-redes.ts");
  const t = textoParaRede("twitter", { ...longa, gancho: "seu carro agradece 🚗" }, "");
  assert.ok(pesoX(t.replace(LINK_ML, "")) + 23 <= 280, `pesa ${pesoX(t.replace(LINK_ML, "")) + 23}`);
  assert.match(t, /…\n\nR\$ 133/);
});

test("X: produto em texto normal e linha em branco antes das infos; Bluesky segue em negrito", async () => {
  const { threadX } = await import("../src/lib/texto-redes.ts");
  const o = { titulo: "Cadeira Gamer ThunderX3", preco: 849, preco_antigo: 1299, desconto_pct: 35, cupom: "", url_afiliado: LINK_ML, gancho: "sua coluna agradece 🪑" };
  const { post } = threadX(o);
  assert.equal(post, "sua coluna agradece\u00a0🪑\n\nCadeira Gamer ThunderX3\n\nde R$ 1.299 por R$ 849 (-35%)\n👇 link na resposta");
  assert.doesNotMatch(post, /[\u{1D400}-\u{1D7FF}]/u, "sem letra em negrito do Unicode");
  assert.match(textoParaRede("bluesky", o, ""), /𝗖𝗮𝗱𝗲𝗶𝗿𝗮/);
});

test("X com gancho: preco de/por, cada, pra chegar no valor e loja oficial", async () => {
  const { threadX, pesoX } = await import("../src/lib/texto-redes.ts");
  const o = {
    titulo: "Kit com 2 Chinelos Antiderrapantes Polo Wear",
    preco: 44, preco_antigo: 119, desconto_pct: 63, cupom: "LOOKDODIA", url_afiliado: LINK_ML,
    gancho: "melhor que andar descalço 🩴",
    extras: { unidade: "R$ 22 cada", condicoes: "pra chegar no valor: cupom LOOKDODIA + pix", selo: "✅ loja oficial polo wear" },
  };
  const { post } = threadX(o);
  assert.match(post, /de R\$ 119 por R\$ 44 \(-63%\) · R\$ 22 cada\n/);
  assert.match(post, /pra chegar no valor: cupom LOOKDODIA \+ pix\n✅ loja oficial polo wear\n👇 link na resposta$/);
  assert.doesNotMatch(post, /· cupom/);
  assert.ok(pesoX(post) <= 280);
});

test("X com titulo enorme: tira as linhas extras e continua cabendo", async () => {
  const { threadX, pesoX } = await import("../src/lib/texto-redes.ts");
  const o = { ...longa, preco_antigo: 299, gancho: "seu carro agradece 🚗", extras: { unidade: "R$ 44 cada", condicoes: "pra chegar no valor: cupom LAVA10 + pix + app + programe e poupe", selo: "✅ loja oficial vonixx" } };
  const { post } = threadX(o);
  assert.ok(pesoX(post) <= 280, `peso ${pesoX(post)}`);
  assert.match(post, /R\$ 133/);
});

test("X: emoji do fim do gancho fica colado na ultima palavra", async () => {
  const { colarEmojiFinal } = await import("../src/lib/texto-redes.ts");
  assert.equal(colarEmojiFinal("só mais uma partida, juro 🕹️"), "só mais uma partida, juro\u00a0🕹️");
  assert.equal(colarEmojiFinal("chama o duo 🎧"), "chama o duo\u00a0🎧");
  assert.equal(colarEmojiFinal("🚨 bug de preço! corre"), "🚨 bug de preço! corre");
  assert.equal(colarEmojiFinal("sem emoji"), "sem emoji");
});

test("Threads: post sem link e sem negrito, link na resposta, cabe em 500", async () => {
  const { threadThreads } = await import("../src/lib/texto-redes.ts");
  const o = { titulo: "Cadeira Gamer ThunderX3", preco: 849, preco_antigo: 1299, desconto_pct: 35, cupom: "", url_afiliado: LINK_ML, gancho: "sua coluna agradece 🪑" };
  const { post, resposta } = threadThreads(o);
  const { perguntaThreads } = await import("../src/lib/texto-redes.ts");
  assert.equal(post, `sua coluna agradece\u00a0🪑\n\ncadeira gamer thunderx3\nde R$ 1.299 por R$ 849 (-35%)\n\n${perguntaThreads(o.titulo)}\n👇 link na resposta`);
  assert.equal(resposta, `👉 pega aqui: ${LINK_ML}`);
  const { post: longo } = threadThreads({ ...longa, gancho: "seu carro agradece 🚗" });
  assert.ok([...longo].length <= 500, `ficou com ${[...longo].length}`);
  assert.ok(!longo.includes("http"));
  assert.doesNotMatch(longo, /[\u{1D400}-\u{1D7FF}]/u);
});

test("Threads: conversa, com extras e pergunta que varia entre produtos", async () => {
  const { threadThreads, perguntaThreads, PERGUNTAS_THREADS } = await import("../src/lib/texto-redes.ts");
  const o = {
    titulo: "Chinelo Polo Wear Slide Masculino Original Conforto Verão",
    preco: 44, preco_antigo: 119, desconto_pct: 63, cupom: "LOOKDODIA", url_afiliado: LINK_ML,
    gancho: "melhor que andar descalço 🩴",
    extras: { unidade: "R$ 22 cada", condicoes: "pra chegar no valor: cupom LOOKDODIA + pix", selo: "✅ loja oficial polo wear" },
  };
  const { post } = threadThreads(o);
  assert.match(post, /^melhor que andar descalço\u00a0🩴\n\nchinelo polo wear slide masculino original conforto verão\n/);
  assert.match(post, /de R\$ 119 por R\$ 44 \(-63%\) · R\$ 22 cada\npra chegar no valor: cupom LOOKDODIA \+ pix\n✅ loja oficial polo wear\n\n/);
  assert.ok(post.endsWith(`${perguntaThreads(o.titulo)}\n👇 link na resposta`));
  assert.ok(PERGUNTAS_THREADS.includes(perguntaThreads(o.titulo)));
  assert.equal(perguntaThreads(o.titulo), perguntaThreads(o.titulo), "mesmo produto, mesma pergunta");
  const varias = new Set(["Mouse Logitech G203", "Monitor LG 27", "Fone JBL Tune 520", "Teclado Redragon Kumara", "SSD Kingston 1TB", "Air Fryer Mondial"].map(perguntaThreads));
  assert.ok(varias.size >= 3, "a pergunta varia entre produtos");
  assert.doesNotMatch(post, /\n{3,}/);
});

test("X e Threads incluem nome da loja na linha do preco quando informado", async () => {
  const { threadX, threadThreads, pesoX } = await import("../src/lib/texto-redes.ts");
  const o = {
    titulo: "Monitor Gamer Acer Nitro 23.8 200Hz Full HD",
    preco: 549,
    desconto_pct: null,
    cupom: "7KMELIMAIS",
    loja: "mercado livre",
    url_afiliado: LINK_ML,
    gancho: "60hz? a gente precisa conversar 🫠",
  };
  const x = threadX(o);
  assert.match(x.post, /R\$ 549 · mercado livre · cupom 7KMELIMAIS/);
  assert.ok(pesoX(x.post) <= 280);
  const th = threadThreads(o);
  assert.match(th.post, /R\$ 549 · mercado livre · cupom 7KMELIMAIS/);
  assert.ok([...th.post].length <= 500);
});
