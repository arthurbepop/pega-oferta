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
