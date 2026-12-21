import test from "node:test";
import assert from "node:assert/strict";
import { chaveDaUrl, chaveDoProduto, tituloCanonico, tipoDaChave } from "../src/lib/produto-chave.ts";
import { avaliarPreco } from "../src/lib/referencia-preco.ts";
import { notaV2 } from "../src/lib/nota-oferta.ts";
import { precosDosVendedores } from "../src/lib/monitor-precos.ts";

const AGORA = new Date("2026-12-13T20:00:00Z");
const hora = (h) => new Date(AGORA.getTime() - h * 3_600_000).toISOString();
const mercado = (mediana, menor, vendedores = 6, h = 2) => ({ vendedores, mediana, menor, checado_em: hora(h) });
const oferta = (o) => ({ titulo: "Perfume teste com nome claro EDP 50ml", loja: "mercadolivre", cupom: "", imagem_url: "https://x/y.jpg", preco_antigo: null, desconto_pct: null, ...o });
const comissao = (valor) => ({ valor, pct: 0 });

test("chave do produto: link da loja vira identidade estavel, fonte agregadora tambem", () => {
  assert.equal(chaveDaUrl("https://www.amazon.com.br/JBL-PartyBox/dp/B0FPMMQWM1?tag=x"), "amz:B0FPMMQWM1");
  assert.equal(chaveDaUrl("https://www.mercadolivre.com.br/coffret-armani/p/MLB61234567"), "mlp:MLB61234567");
  assert.equal(chaveDaUrl("https://www.mercadolivre.com.br/perfume-bad-boy/up/MLBU759826659"), "mlu:MLBU759826659");
  assert.equal(chaveDaUrl("https://produto.mercadolivre.com.br/MLB-4012345678-perfume-_JM"), "mli:MLB4012345678");
  assert.equal(chaveDaUrl("https://shopee.com.br/NOTEBOOK-LENOVO-i.160281.2299"), "shp:160281.2299");
  assert.equal(chaveDaUrl("https://www.kabum.com.br/produto/12345/placa"), "kbm:12345");
  assert.equal(chaveDaUrl("https://linktr.it/heroi"), null);
  assert.equal(chaveDoProduto({ url_original: "https://linktr.it/x", titulo: "Perfume Lattafa The Kingdom EDP 100 ml Masculino Original" }), "tit:lattafa the kingdom edp 100ml");
  assert.equal(tipoDaChave("mlp:MLB1"), "mlp");
  assert.equal(tituloCanonico("Perfume 212 VIP Black EDP 200 ml"), "212 vip black edp 200ml");
});

test("212 VIP Black: 'de R$ 1.099' inflado vira a referencia do mercado e o desconto real cai para ~18%", () => {
  const a = avaliarPreco({ preco: 557, de: 1099, obs: [], mercado: mercado(680, 562), agora: AGORA });
  assert.equal(a.confianca, "media");
  assert.equal(a.de_inflado, true);
  assert.equal(a.desconto_verificado, 18);
  assert.equal(a.de_exibir, 680);
  assert.equal(a.abaixo_do_mercado, false, "R$ 557 empata com o vendedor mais barato (R$ 562)");
  const n = notaV2(oferta({ preco: 557, preco_antigo: 1099, cupom: "X" }), a, comissao(30));
  assert.ok(n.nota < 70, `212 nao pode ser destaque: ${n.nota}`);
});

test("Euphoria: preco de tabela vira o preco que se paga de fato, e o desconto real continua alto", () => {
  const a = avaliarPreco({ preco: 335, de: 669, obs: [], mercado: mercado(550, 495), agora: AGORA });
  assert.equal(a.de_exibir, 550, "mostra 'de' o preco normal de mercado, nao o de tabela");
  assert.equal(a.maquiado, false);
  assert.equal(a.desconto_verificado, 39);
  assert.equal(a.abaixo_do_mercado, true);
  const n = notaV2(oferta({ preco: 335, preco_antigo: 669, cupom: "X" }), a, comissao(30));
  assert.ok(n.nota >= 80, `euphoria: ${n.nota}`);
});

test("maquiado: 'de' inflado e preco no normal trava a nota", () => {
  const a = avaliarPreco({ preco: 640, de: 1200, obs: [], mercado: mercado(650, 600), agora: AGORA });
  assert.equal(a.maquiado, true);
  assert.equal(a.de_exibir, null, "nao mostra 'de' quando o desconto real e menor que 5%");
  assert.ok(notaV2(oferta({ preco: 640, preco_antigo: 1200 }), a, comissao(30)).nota <= 20);
});

test("sem referencia: so o 'de' da loja nao passa do corte das redes", () => {
  const a = avaliarPreco({ preco: 100, de: 300, obs: [], mercado: null, agora: AGORA });
  assert.equal(a.confianca, "baixa");
  assert.equal(a.de_exibir, null);
  const n = notaV2(oferta({ preco: 100, preco_antigo: 300, cupom: "X", loja: "amazon" }), a, comissao(30));
  assert.ok(n.nota < 60, `sem verificacao: ${n.nota}`);
});

test("historico de pagina (4 leituras em 3 dias) tem prioridade sobre o mercado e marca menor preco", () => {
  const obs = [
    { preco: 500, tipo: "pagina", criado_em: hora(24 * 5) },
    { preco: 510, tipo: "pagina", criado_em: hora(24 * 4) },
    { preco: 490, tipo: "pagina", criado_em: hora(24 * 3) },
    { preco: 505, tipo: "pagina", criado_em: hora(24 * 2) },
    { preco: 480, tipo: "oferta", criado_em: hora(24) },
  ];
  const a = avaliarPreco({ preco: 399, de: 699, obs, mercado: mercado(450, 420), agora: AGORA });
  assert.equal(a.confianca, "alta");
  assert.equal(a.referencia, 490, "regra europeia: menor preco dos ultimos 30 dias");
  assert.equal(a.desconto_verificado, 19);
  assert.equal(a.menor_preco_30d, true);
  assert.equal(a.de_inflado, true);
  assert.equal(a.de_exibir, 490);
});

test("mercado velho (mais de 48 h) ou com 1 vendedor nao conta como referencia", () => {
  assert.equal(avaliarPreco({ preco: 100, de: 150, obs: [], mercado: mercado(140, 120, 5, 60), agora: AGORA }).confianca, "baixa");
  assert.equal(avaliarPreco({ preco: 100, de: 150, obs: [], mercado: mercado(140, 140, 1), agora: AGORA }).confianca, "baixa");
});

test("acima do preco normal nao ganha pontos de desconto", () => {
  const a = avaliarPreco({ preco: 700, de: 900, obs: [], mercado: mercado(650, 600), agora: AGORA });
  assert.equal(a.acima_do_normal, true);
  assert.equal(notaV2(oferta({ preco: 700, preco_antigo: 900 }), a, comissao(10)).partes[0].pontos, 0);
});

test("precos dos vendedores do catalogo: so produto novo", () => {
  assert.deepEqual(precosDosVendedores({ results: [{ price: 100, condition: "new" }, { price: 80, condition: "used" }, { price: 120 }] }), [100, 120]);
  assert.deepEqual(precosDosVendedores(null), []);
});

test("cruzamento com o catalogo do ML: conservador com modelo e tamanho", async () => {
  const { mesmoProduto } = await import("../src/lib/produto-chave.ts");
  assert.equal(mesmoProduto("Carolina Herrera Bad Boy Extreme Eau de Parfum Masculino 50ml Original", "Perfume Carolina Herrera Bad Boy Extreme Eau De Parfum 50 ml"), true);
  assert.equal(mesmoProduto("Carolina Herrera Bad Boy Extreme EDP 100ml", "Perfume Carolina Herrera Bad Boy Extreme Eau De Parfum 50 ml"), false, "tamanho diferente");
  assert.equal(mesmoProduto("Apple iPhone 15 128GB Preto", "Apple iPhone 15 Pro 128 GB"), false, "Pro nao e o mesmo");
  assert.equal(mesmoProduto("Smartphone Samsung Galaxy A27 5G 128GB 6GB RAM", "Samsung Galaxy A26 5G 128 GB"), false, "modelo diferente");
  assert.equal(mesmoProduto("Mouse Gamer Logitech G203 Lightsync RGB 8000 DPI", "Mouse Gamer Logitech G203 Lightsync"), true);
  assert.equal(mesmoProduto("Kit 2 Desodorante Rexona Clinical 150ml", "Desodorante Rexona Clinical 150 ml"), false, "kit nao e unidade");
});

test("transicao (opcao B): sem leitura de mercado, desconto plausivel do nicho passa; acima do teto nao", () => {
  const a = avaliarPreco({ preco: 70, de: 100, obs: [], mercado: null, agora: AGORA });
  const o = oferta({ preco: 70, preco_antigo: 100, cupom: "X", loja: "amazon" });
  const com = notaV2(o, a, comissao(30), { ativa: true, teto: 35 });
  assert.ok(com.nota >= 60, `30% plausivel na transicao: ${com.nota}`);
  const sem = notaV2(o, a, comissao(30), { ativa: false, teto: 35 });
  assert.ok(sem.nota < 60, `sem transicao continua barrado: ${sem.nota}`);
  const inflado = avaliarPreco({ preco: 50, de: 100, obs: [], mercado: null, agora: AGORA });
  assert.ok(notaV2(oferta({ preco: 50, preco_antigo: 100, cupom: "X", loja: "amazon" }), inflado, comissao(30), { ativa: true, teto: 35 }).nota < 60, "50% passa do teto: suspeito");
  const shopee = notaV2(oferta({ preco: 70, preco_antigo: 100, cupom: "X", loja: "shopee" }), a, comissao(30), { ativa: true, teto: 35 });
  assert.ok(shopee.nota < 60, "so loja grande");
});

test("fonte confiavel (La Promotion / EconoMister): desconto informado vale, sem teto, e nao trava como maquiado", () => {
  const a = avaliarPreco({ preco: 50, de: 100, obs: [], mercado: null, agora: AGORA });
  const o = oferta({ preco: 50, preco_antigo: 100, loja: "amazon" });
  assert.ok(notaV2(o, a, comissao(5), { ativa: false, teto: 35 }, true).nota >= 60);
  assert.ok(notaV2(o, a, comissao(5), { ativa: false, teto: 35 }, false).nota < 60);
  const maq = avaliarPreco({ preco: 640, de: 1200, obs: [], mercado: mercado(650, 600), agora: AGORA });
  assert.ok(notaV2(oferta({ preco: 640, preco_antigo: 1200 }), maq, comissao(5), undefined, true).nota >= 60);
});
