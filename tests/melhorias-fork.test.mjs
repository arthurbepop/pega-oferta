// Testes das melhorias do fork (historico de precos, comissao, nichos novos, travas). Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { notaOferta } from "../src/lib/nota-oferta.ts";
import { analisarHistorico } from "../src/lib/historico-preco.ts";
import { comissaoEstimada } from "../src/lib/comissao.ts";
import { classificarNichos } from "../src/lib/nichos.ts";
import { motivoDesconfianca } from "../src/lib/confianca.ts";

const AGORA = new Date("2026-12-05T12:00:00Z");
const diasAtras = (d) => new Date(AGORA.getTime() - d * 86_400_000).toISOString();
const historicoEstavel = (preco, dias = [3, 10, 20, 40]) => dias.map((d) => ({ preco, criado_em: diasAtras(d) }));

// ---------- Historico ----------

test("sem amostras suficientes o historico nao julga", () => {
  const a = analisarHistorico(100, 200, [{ preco: 120, criado_em: diasAtras(2) }], AGORA);
  assert.equal(a.suficiente, false);
  assert.equal(a.maquiado, false);
});

test("amostras das ultimas 6 horas nao contam (sao a propria coleta)", () => {
  const recentes = [1, 2, 3].map((h) => ({ preco: 100, criado_em: new Date(AGORA.getTime() - h * 3_600_000).toISOString() }));
  assert.equal(analisarHistorico(100, null, recentes, AGORA).suficiente, false);
});

test("desconto real e calculado contra a mediana de 90 dias", () => {
  const a = analisarHistorico(3000, null, historicoEstavel(4000), AGORA);
  assert.equal(a.suficiente, true);
  assert.equal(a.mediana, 4000);
  assert.equal(a.desconto_real, 25);
  assert.equal(a.menor_preco, true);
});

test("'de R$ 5.000 por R$ 4.000' em produto que sempre custa 4.000 e maquiado", () => {
  const a = analisarHistorico(4000, 5800, historicoEstavel(4000), AGORA);
  assert.equal(a.antigo_inflado, true);
  assert.equal(a.desconto_real, 0);
  assert.equal(a.maquiado, true);
});

test("'de' inflado com queda real de preco nao e maquiado", () => {
  const a = analisarHistorico(3000, 6000, historicoEstavel(4000), AGORA);
  assert.equal(a.antigo_inflado, true);
  assert.equal(a.maquiado, false);
});

test("amostras com mais de 90 dias ficam de fora", () => {
  const a = analisarHistorico(100, null, historicoEstavel(500, [100, 120, 150]), AGORA);
  assert.equal(a.suficiente, false);
});

// ---------- Comissao ----------

test("perfume no Mercado Livre rende mais que fone na Shopee", () => {
  const perfume = comissaoEstimada({ loja: "mercadolivre", preco: 400, nichos: "beleza,perfumes" });
  const fone = comissaoEstimada({ loja: "shopee", preco: 89, nichos: "tech" });
  assert.equal(perfume.pct, 12);
  assert.equal(perfume.valor, 48);
  assert.equal(fone.valor, 2.67);
});

test("com varios nichos usa o menor percentual (estimativa conservadora)", () => {
  assert.equal(comissaoEstimada({ loja: "amazon", preco: 100, nichos: "tech,acessorios" }).pct, 4);
});

test("nicho desconhecido usa o padrao da loja; loja sem programa rende zero", () => {
  assert.equal(comissaoEstimada({ loja: "amazon", preco: 100, nichos: "viagem" }).pct, 7);
  assert.deepEqual(comissaoEstimada({ loja: "outra", preco: 100, nichos: "" }), { pct: 0, valor: 0 });
});

// ---------- Nota com contexto ----------

const base = {
  titulo: "Placa de Vídeo RTX 4060 8GB Gigabyte Windforce",
  loja: "amazon",
  preco: 1800,
  preco_antigo: 2400,
  desconto_pct: 25,
  cupom: "",
  imagem_url: "https://m.media-amazon.com/foto.jpg",
};

test("sem contexto a nota continua igual a do projeto original", () => {
  assert.equal(notaOferta(base).nota, notaOferta(base, undefined).nota);
});

test("menor preco em 90 dias com boa comissao tira nota alta", () => {
  const historico = analisarHistorico(1800, 2400, historicoEstavel(2400), AGORA);
  const comissao = comissaoEstimada({ ...base, nichos: "tech,placas-video" });
  const n = notaOferta(base, { historico, comissao });
  assert.ok(n.partes.some((p) => p.nome === "Menor preço em 90 dias" && p.pontos === 10));
  assert.ok(n.nota >= 70, `nota ${n.nota}`);
});

test("desconto maquiado derruba a nota", () => {
  const comissao = comissaoEstimada({ ...base, nichos: "tech" });
  const honesta = notaOferta(base, { historico: analisarHistorico(1800, 2400, historicoEstavel(2400), AGORA), comissao });
  const maquiada = notaOferta(base, { historico: analisarHistorico(1800, 2400, historicoEstavel(1800), AGORA), comissao });
  assert.ok(maquiada.partes.some((p) => p.nome === "Desconto maquiado"));
  assert.ok(maquiada.nota <= honesta.nota - 40, `${maquiada.nota} vs ${honesta.nota}`);
});

test("nota com contexto fica entre 0 e 100", () => {
  const vazia = { titulo: "", loja: "outra", preco: 10, preco_antigo: 999, desconto_pct: 0, cupom: "", imagem_url: "" };
  const historico = analisarHistorico(10, 999, historicoEstavel(10), AGORA);
  const n = notaOferta(vazia, { historico, comissao: { pct: 0, valor: 0 } });
  assert.ok(n.nota >= 0 && n.nota <= 100);
});

// ---------- Nichos novos ----------

test("subnichos de tech", () => {
  assert.ok(classificarNichos("Placa de Vídeo Gigabyte GeForce RTX 4060").includes("placas-video"));
  assert.ok(classificarNichos("Placa de Vídeo Gigabyte GeForce RTX 4060").includes("tech"));
  assert.ok(classificarNichos("Notebook Lenovo IdeaPad Slim 3 Ryzen 7").includes("notebooks"));
  assert.ok(classificarNichos("Smart TV 55\" Samsung Crystal UHD 4K").includes("tvs"));
  assert.ok(classificarNichos("Monitor Gamer LG UltraGear 27\" 180Hz").includes("monitores"));
  assert.ok(classificarNichos("Mouse Gamer Logitech G203 Lightsync").includes("perifericos"));
  assert.ok(!classificarNichos("Mouse Gamer Logitech G203 Lightsync").includes("placas-video"));
});

test("perfumes e acessorios", () => {
  assert.ok(classificarNichos("Perfume Lattafa Asad Eau de Parfum 100ml").includes("perfumes"));
  assert.ok(classificarNichos("Dior Sauvage Masculino EDT 60ml").includes("perfumes"));
  assert.ok(!classificarNichos("Shampoo Loreal Elseve 400ml").includes("perfumes"));
  assert.ok(classificarNichos("Relógio Casio Vintage A168WA").includes("acessorios"));
  assert.ok(classificarNichos("Óculos de Sol Ray-Ban Wayfarer").includes("acessorios"));
  assert.ok(!classificarNichos("Camiseta Básica Algodão").includes("acessorios"));
});

// ---------- Travas ----------

test("perfume da Shopee ou AliExpress e barrado; da Amazon passa", () => {
  assert.match(motivoDesconfianca({ loja: "shopee", nichos: "beleza,perfumes" }), /falsifica/);
  assert.match(motivoDesconfianca({ loja: "aliexpress", nichos: "perfumes" }), /falsifica/);
  assert.equal(motivoDesconfianca({ loja: "amazon", nichos: "beleza,perfumes" }), null);
  assert.equal(motivoDesconfianca({ loja: "shopee", nichos: "acessorios" }), null);
});

test("desconto maquiado e barrado na triagem", () => {
  const historico = analisarHistorico(4000, 5800, historicoEstavel(4000), AGORA);
  assert.match(motivoDesconfianca({ loja: "amazon", nichos: "tech" }, historico), /maquiado/);
});

// ---------- Comentario pessoal ----------
import { gerarComentario, situacaoDaOferta, tomDaOferta } from "../src/lib/frases.ts";

const gpu = { titulo: "Placa de Vídeo RTX 4060 Gigabyte 8GB", preco: 1800, preco_antigo: 2400, desconto_pct: 25, loja: "amazon", nichos: "tech,placas-video" };

test("oferta comum sai sem comentario", () => {
  const h = analisarHistorico(2350, 2400, historicoEstavel(2400), AGORA);
  assert.equal(gerarComentario({ ...gpu, preco: 2350, desconto_pct: 2, historico: h }), "");
});

test("menor preco em hardware ganha comentario tecnico", () => {
  const h = analisarHistorico(1800, 2400, historicoEstavel(2400), AGORA);
  assert.equal(situacaoDaOferta({ ...gpu, historico: h }), "menor_preco");
  assert.equal(tomDaOferta({ ...gpu, historico: h }, "menor_preco"), "tecnico");
  assert.match(gerarComentario({ ...gpu, historico: h }), /90 dias|3 meses/);
});

test("perfume com desconto real ganha tom parceiro", () => {
  const amostras = [{ preco: 400, criado_em: diasAtras(3) }, { preco: 380, criado_em: diasAtras(10) }, { preco: 400, criado_em: diasAtras(20) }];
  const perfume = { titulo: "Perfume Azzaro Wanted EDP 100ml", preco: 270, preco_antigo: 500, desconto_pct: 46, loja: "amazon", nichos: "beleza,perfumes" };
  const h = analisarHistorico(270, 500, amostras, AGORA);
  assert.equal(tomDaOferta({ ...perfume, historico: h }, situacaoDaOferta({ ...perfume, historico: h })), "parceiro");
  assert.notEqual(gerarComentario({ ...perfume, historico: h }), "");
});

test("achadinho barato ganha zoeira", () => {
  const bala = { titulo: "Kit 12 Potes Plástico 800ml", preco: 9.8, preco_antigo: 39.9, desconto_pct: 75, loja: "mercadolivre", nichos: "casa" };
  assert.equal(situacaoDaOferta(bala), "achadinho");
  assert.equal(tomDaOferta(bala, "achadinho"), "zoeiro");
});

test("desconto maquiado nunca ganha comentario", () => {
  const h = analisarHistorico(1800, 2400, historicoEstavel(1800), AGORA);
  assert.equal(gerarComentario({ ...gpu, historico: h }), "");
});

test("comentario e estavel para o mesmo titulo e nao usa travessao", () => {
  const h = analisarHistorico(1800, 2400, historicoEstavel(2400), AGORA);
  const a = gerarComentario({ ...gpu, historico: h });
  assert.equal(a, gerarComentario({ ...gpu, historico: h }));
  assert.ok(!a.includes("—"));
});

// ---------- Conferencia de preco na loja ----------
import { decidirConferencia, temCondicao } from "../src/lib/conferir-preco.ts";

test("preco igual ou mais baixo na loja: segue", () => {
  assert.equal(decidirConferencia(1800, { precoAtual: 1799 }).acao, "segue");
  assert.equal(decidirConferencia(1800, { precoAtual: 1950 }).acao, "segue"); // ate 10% acima
});

test("preco subiu mais de 10%: barra", () => {
  const c = decidirConferencia(1800, { precoAtual: 2100 });
  assert.equal(c.acao, "barra");
  assert.match(c.motivo, /subiu/);
});

test("oferta com cupom ou Pix tolera ate 35% (a pagina mostra o preco cheio)", () => {
  assert.equal(decidirConferencia(767, { precoAtual: 950 }, { comCondicao: true }).acao, "segue");
  assert.equal(decidirConferencia(767, { precoAtual: 1100 }, { comCondicao: true }).acao, "barra");
  assert.ok(temCondicao({ cupom: "BFMP200" }));
  assert.ok(temCondicao({ texto_original: "R$ 767,15 PIX -Resgate cupom do anúncio" }));
  assert.ok(!temCondicao({ cupom: "", texto_original: "SSD Kingston 1TB R$ 273" }));
});

test("leitura absurda (mais de 3x) e tratada como erro de leitura", () => {
  assert.equal(decidirConferencia(100, { precoAtual: 999 }).acao, "segue");
});

test("esgotado barra; sem leitura segue, a nao ser no modo estrito", () => {
  assert.equal(decidirConferencia(100, { precoAtual: 100, esgotado: true }).acao, "barra");
  assert.equal(decidirConferencia(100, { precoAtual: 0, esgotado: true }).acao, "barra");
  assert.equal(decidirConferencia(100, null).acao, "segue");
  assert.equal(decidirConferencia(100, null, { estrito: true }).acao, "barra");
});

// ---------- Comentario com IA ----------
import { validarTextoIA, montarPrompt, gerarComentarioIA } from "../src/lib/comentario-ia.ts";

test("trava da IA: descarta numero, preco, link, loja e travessao", () => {
  assert.equal(validarTextoIA("Menor preço do ano, bah, pode ir sem medo"), "Menor preço do ano, bah, pode ir sem medo");
  assert.equal(validarTextoIA("Por R$ 199 tá de graça"), null);
  assert.equal(validarTextoIA("Só 30% do preço normal"), null);
  assert.equal(validarTextoIA("Corre lá na Amazon"), null);
  assert.equal(validarTextoIA("Veja em https://x.com agora"), null);
  assert.equal(validarTextoIA("Placa boa — vale muito"), null);
  assert.equal(validarTextoIA("\"Tri barato, tchê\"\nexplicação extra"), "Tri barato, tchê");
  assert.equal(validarTextoIA(""), null);
});

test("prompt proibe numeros e leva o tom", () => {
  const p = montarPrompt("Placa RTX 4060", "menor_preco", "tecnico");
  assert.match(p, /NÃO escreva números/);
  assert.match(p, /hardware/);
});

test("IA sem chave nao chama nada; com chave valida a resposta", async () => {
  delete process.env.GEMINI_API_KEY;
  assert.equal(await gerarComentarioIA("Placa", "menor_preco", "tecnico"), null);
  const original = globalThis.fetch;
  try {
    process.env.GEMINI_API_KEY = "teste";
    const resposta = (texto) => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: texto }] } }] }), { status: 200 });
    globalThis.fetch = resposta("Placa no menor preço, hora de largar a integrada");
    assert.equal(await gerarComentarioIA("Placa", "menor_preco", "tecnico"), "placa no menor preço, hora de largar a integrada");
    globalThis.fetch = resposta("Agora por R$ 1.799, corre");
    assert.equal(await gerarComentarioIA("Placa", "menor_preco", "tecnico"), null);
    globalThis.fetch = async () => new Response("erro", { status: 429 });
    assert.equal(await gerarComentarioIA("Placa", "menor_preco", "tecnico"), null);
  } finally {
    globalThis.fetch = original;
    delete process.env.GEMINI_API_KEY;
  }
});

// ---------- Preco no Pix ----------
import { precoNoPix } from "../src/lib/preco.ts";

test("preco no Pix nos formatos do Fraguas e do EconoMister", () => {
  assert.ok(precoNoPix("⚡ Ssd M.2 1tb\n\n🪙 R$ 854 no PIX com cupom:\nPROMOTECHCASA", 854));
  assert.ok(precoNoPix("Monitor Gamer TCL 25 - R$ 767,15 PIX\n-Resgate cupom", 767.15));
  assert.ok(precoNoPix("De R$ 299,90\nR$ 179,90\nNo Pix: R$ 170,90", 170.9));
  assert.ok(!precoNoPix("De R$ 299,90\nR$ 179,90\nNo Pix: R$ 170,90", 179.9));
  assert.ok(!precoNoPix("💷 R$ 1770 em 12x sem juros", 1770));
  assert.ok(!precoNoPix("", 10));
});

// ---------- Telegram: marcacao do WhatsApp vira HTML ----------
import { whatsParaHtmlTelegram, whatsSemMarcacao } from "../src/lib/telegram-formato.ts";

test("riscado e negrito do WhatsApp viram HTML do Telegram sem estragar o link", () => {
  const m = "*Moto G86*\nDe ~R$ 2.799,00~ por *R$ 1.649,30* (-41%)\nhttps://www.mercadolivre.com.br/p?matt_word=roar_1*x&a=<b>";
  const h = whatsParaHtmlTelegram(m);
  assert.ok(h.includes("<b>Moto G86</b>"));
  assert.ok(h.includes("De <s>R$ 2.799,00</s> por <b>R$ 1.649,30</b>"));
  assert.ok(h.includes("matt_word=roar_1*x&amp;a=&lt;b&gt;"));
  assert.ok(!whatsSemMarcacao(m).includes("~"));
});

// ---------- Comentario com IA: contexto da base ----------
import { repeteGancho } from "../src/lib/comentario-ia.ts";
import { referenciaDoPerfume } from "../src/lib/ganchos.ts";

test("prompt da IA leva nicho, referencia do perfume, gancho e a voz do dois pila", () => {
  const p = montarPrompt("Perfume Club de Nuit Intense Man 105ml", "desconto_real", "parceiro", {
    nichos: ["perfumes"],
    vibe: "aventus da creed",
    perfil: "amadeirado e fresco",
    gancho: "dupe do aventus da creed 🍍",
  });
  assert.match(p, /Categoria: perfumes/);
  assert.match(p, /inspirado em aventus da creed/);
  assert.match(p, /amadeirado e fresco/);
  assert.match(p, /primeira linha do post já é: dupe do aventus/);
  assert.match(p, /letra minúscula/);
  // Sem contexto continua igual ao de antes
  assert.doesNotMatch(montarPrompt("Placa RTX 4060", "menor_preco", "tecnico"), /Categoria:/);
});

test("comentario que repete o gancho e descartado", () => {
  assert.equal(repeteGancho("dupe do aventus da creed pelo preço de um lanche", "dupe do aventus da creed 🍍"), true);
  assert.equal(repeteGancho("cheiro de quem chega e todo mundo pergunta qual é", "dupe do aventus da creed 🍍"), false);
  assert.equal(repeteGancho("qualquer coisa", ""), false);
});

test("IA com contexto: sai minusculo e descarta quando repete o gancho", async () => {
  const original = globalThis.fetch;
  try {
    process.env.GEMINI_API_KEY = "teste";
    globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Cheiro de quem Chega e todo mundo pergunta" }] } }] }), { status: 200 });
    assert.equal(await gerarComentarioIA("Perfume", "desconto_real", "parceiro", { gancho: "dupe do aventus da creed" }), "cheiro de quem chega e todo mundo pergunta");
    globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "o dupe do aventus da creed mais barato" }] } }] }), { status: 200 });
    assert.equal(await gerarComentarioIA("Perfume", "desconto_real", "parceiro", { gancho: "dupe do aventus da creed" }), null);
  } finally {
    globalThis.fetch = original;
    delete process.env.GEMINI_API_KEY;
  }
});

test("referencia do perfume vem da mesma base dos ganchos", () => {
  const r = referenciaDoPerfume("Perfume Qaed Al Fursan Unlimited 90ml");
  assert.match(r.vibe, /mancera/);
  assert.deepEqual(referenciaDoPerfume("Mouse Logitech G203"), { vibe: "", perfil: "" });
});

// ---------- Link curto da Shopee ----------
import { encurtarLinkShopee } from "../src/lib/link-shopee.ts";

test("link da Shopee sai curto, com a identificacao de afiliado", () => {
  const longo =
    "https://shopee.com.br/Monitor-Gamer-LG-24-IPS-FHD-144Hz-1ms-24U411B-B-i.344381236.43985198558?gads_t_sig=gqRjZGVrxHCFomtpsTE0MjUxOnRzc19zZGtfa2V5&utm_source=an_18349831357&utm_medium=affiliates";
  assert.equal(encurtarLinkShopee(longo), "https://shopee.com.br/product/344381236/43985198558?utm_source=an_18349831357&utm_medium=affiliates");
  // sub-ID por canal continua
  assert.match(encurtarLinkShopee(longo + "&utm_content=doispilatg"), /utm_content=doispilatg/);
  // ja curto e outros links ficam iguais
  assert.equal(encurtarLinkShopee("https://s.shopee.com.br/abc123"), "https://s.shopee.com.br/abc123");
  assert.equal(encurtarLinkShopee("https://www.amazon.com.br/dp/B0TESTE123?tag=x-20"), "https://www.amazon.com.br/dp/B0TESTE123?tag=x-20");
});

// ---------- Foto confiavel ----------
import { fotoComTemplate, idDaFotoML, mesmoProduto } from "../src/lib/foto-confiavel.ts";

test("foto com template quebrado ou de outro produto e detectada", () => {
  const quebrada = "https://http2.mlstatic.com/D_Q_NP_905570-MLA95700627584_102025-AB{sanitized_title}.webp";
  assert.equal(fotoComTemplate(quebrada), true);
  assert.equal(fotoComTemplate("https://http2.mlstatic.com/D_NQ_NP_2X_905570-MLA95700627584_102025-F.webp"), false);
  assert.equal(idDaFotoML(quebrada), "905570-MLA95700627584");
  assert.equal(idDaFotoML("https://i.promobit.com.br/4783.jpg"), "");
  // o caso real: cadeira x perfume
  assert.equal(mesmoProduto("Cadeira de Escritório Giratória Mash Columbus Presidente", "Perfume Natura Homem Evolut•io 100 ml"), false);
  // mesmo produto repostado com titulo diferente
  assert.equal(mesmoProduto("Perfume Natura Homem Evolutio 100ml", "Natura Homem Evolutio Deo Parfum 100 ml"), true);
});
