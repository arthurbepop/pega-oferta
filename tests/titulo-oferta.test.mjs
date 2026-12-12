import { test } from "node:test";
import assert from "node:assert/strict";
import { indiceDoTitulo } from "../src/lib/titulo-oferta.ts";

const pegar = (linhas) => linhas[indiceDoTitulo(linhas)];

test("chamada em caixa alta nao vira titulo: pega o produto antes do preco", () => {
  const l = ["O YARA TROPICAL DE MANGA", "Loja Oficial Lipx no ML", "Lattafa Yara Tous EDP Feminino 100ml", "De R$ 258 por R$ 151 no Pix"];
  assert.equal(pegar(l), "Lattafa Yara Tous EDP Feminino 100ml");
});

test("mensagem simples continua pegando a primeira linha", () => {
  assert.equal(pegar(["Fone Bluetooth JBL Tune 520BT", "R$ 179,90", "cupom JBL15"]), "Fone Bluetooth JBL Tune 520BT");
  assert.equal(pegar(["Smartphone Moto G86 512GB", "De R$ 2.799 por R$ 1.649"]), "Smartphone Moto G86 512GB");
});

test("sem preco, pega a linha com cara de produto", () => {
  assert.equal(pegar(["CORRE QUE TA BARATO", "Creatina Monohidratada 300g Growth"]), "Creatina Monohidratada 300g Growth");
});

import { linkBateComTitulo } from "../src/lib/titulo-oferta.ts";
test("fork: link de vitrine com outro produto e barrado", () => {
  assert.equal(linkBateComTitulo("O Boticário Coffee Man Spicy 100ml", "https://www.mercadolivre.com.br/colonia-coffee-woman-addictive-100ml-o-boticario/p/MLB39289433?matt_word=x"), false);
  assert.equal(linkBateComTitulo("Afnan 9AM Dive EDP Unissex 100ml", "https://www.mercadolivre.com.br/afnan-9am-dive-edp-100-ml-e/p/MLB23565778"), true);
  assert.equal(linkBateComTitulo("Nautica Voyage EDT Masculino 100ml", "https://www.mercadolivre.com.br/perfume-nautica-blue-eau-de-toilette-masculino-100ml/p/MLB5454354"), true);
  assert.equal(linkBateComTitulo("Natura Homem Nós Deo Parfum 100ml", "https://www.mercadolivre.com.br/deo-parfum-natura-homem-nos-100-ml/p/MLB37406429"), true);
  assert.equal(linkBateComTitulo("Smart TV LG 55 4K", "https://www.mercadolivre.com.br/geladeira-brastemp-frost-free/p/MLB1"), false);
});

test("fork: palavra de categoria nao prova que e o mesmo produto", () => {
  assert.equal(linkBateComTitulo("Perfume O Boticário Arbo 100ml", "https://www.mercadolivre.com.br/natura-deo-parfum-essencial-masculino-100ml/p/MLB1"), false);
  assert.equal(linkBateComTitulo("Kit 2 Body Splash Amber Royale + Baccarah Rosé 100ml", "https://www.mercadolivre.com.br/body-splash-rosental-vibrant-200ml/p/MLB2"), false);
  assert.equal(linkBateComTitulo("Kit 4 Body Splash de Luxo Iza Colônia Feminino 200ml", "https://www.mercadolivre.com.br/kit-4-body-splash-feminino-iza-200ml/p/MLB3"), true);
  assert.equal(linkBateComTitulo("Club de Nuit Elite Armaf Masculino EDP 100ml", "https://www.mercadolivre.com.br/perfume-armaf-club-de-nuit-elite-edp-100ml/p/MLB4"), true);
});

import { formatarTituloExibicao } from "../src/lib/titulo-oferta.ts";
test("formatarTituloExibicao: corrige siglas, tira parenteses burocraticos e corta limpo", () => {
  assert.equal(
    formatarTituloExibicao("Celular Samsung Galaxy A37 5G 128Gb 6Gb Ram Câmera Tripla 50Mp Branco"),
    "Celular Samsung Galaxy A37 5G 128GB 6GB RAM Câmera Tripla 50MP Branco"
  );
  const nb = formatarTituloExibicao(
    "Notebook Samsung Galaxy Book4, Painel Ips, I5 1335U, 16Gb de Ram (Não Expansível), 512Gb Ssd (Expansível), Construção em Metal, W11"
  );
  assert.ok(nb.length <= 92, `ficou com ${nb.length}: ${nb}`);
  assert.ok(!nb.includes("Não Expansível"));
  assert.ok(nb.includes("IPS") && nb.includes("16GB") && nb.includes("512GB SSD"));
  assert.ok(!nb.includes("—"));
});
