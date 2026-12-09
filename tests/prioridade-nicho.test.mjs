// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ehAcessorio, ehPrioritario, marcaConhecida, motivoAcessorio, pesoNaFila } from "../src/lib/prioridade-nicho.ts";
import { classificarNichos } from "../src/lib/nichos.ts";

const oferta = (titulo, desconto = 0) => ({ titulo, nichos: classificarNichos(titulo), desconto });

test("hardware de peso e prioritario", () => {
  for (const t of [
    "Monitor Gamer TCL 25 Polegadas QD-Mini LED Full HD G64 300Hz 1ms (GtG) Freesync HDR 600 nits 25G64",
    "2K 165Hz Monitor Gamer de 27 Polegadas 2K 165Hz 25601440P 100% sRGB IPS HDR QHD",
    "Apple iPhone 15 (128GB) — Preto",
    "Placa de Video Palit GeForce RTX 5060 Ti Dual, 8GB, GDDR7, 128-bit",
    "Notebook Samsung Galaxy Book4 Intel U300 Windows 11 8GB 256GB 15.6'' Full HD",
    "Smartphone Motorola Edge 70 Pro 5g - 256GB 12GB Ram+12GB Ram",
    "Console Nintendo Switch 2 com EA FC 27 256GB",
    "Processador Amd Ryzen 7 5700x Oem",
    "Hisense Smart TV FHD 40\" Polegadas 40A4N",
  ]) {
    assert.ok(ehPrioritario(oferta(t)), t);
    assert.equal(pesoNaFila(oferta(t)), 15, t);
  }
});

test("produto que so cita um aparelho nao vira prioritario", () => {
  assert.ok(!ehPrioritario(oferta("Samsung Galaxy Fit3 Smartwatch Tela Amoled 1.6 Bluetooth Monitor Cardíaco")));
  assert.ok(!ehPrioritario(oferta("Mochila Notebook Impermeável")));
  assert.ok(ehAcessorio(oferta("Mochila Notebook Impermeável")));
  assert.ok(!ehPrioritario(oferta("Teclado Mecânico Gamer Kg87 Rgb Switch Silver Machenike Preto")));
});

test("acessorio sem marca e sem erro de preco nao entra", () => {
  for (const t of [
    "Mochila Tatica Militar Grande 50l",
    "Opk Relógio Masculino Quartz Original Em Aço Inoxidável 6026",
    "Óculos De Sol Masculino Redondo Uv400 Steampunk",
    "Relógio Anel Euro Dourado Unique Eu2035yyi/4d Em Aço Com Aro",
  ]) {
    assert.equal(motivoAcessorio(oferta(t, 60)), "Acessório sem marca conhecida", t);
    assert.equal(pesoNaFila(oferta(t)), -10, t);
  }
});

test("acessorio de marca conhecida entra", () => {
  for (const t of [
    "Relogio Casio Vintage Digital Mini Retro",
    "Brinco Solitário Banhado A Ouro 18k Pérolas Rommanel 525624",
    "Mochila 25L Lenovo B210 15,6\"",
    "Mochila Cut Logo Letter Fila",
    "Kit Relógio Condor Feminino Prata Aço",
    "Óculos de Sol Ray-Ban Aviator",
  ]) {
    assert.ok(marcaConhecida(t), t);
    assert.equal(motivoAcessorio(oferta(t)), null, t);
  }
});

test("erro de preco libera acessorio sem marca", () => {
  assert.equal(motivoAcessorio(oferta("Mochila Tatica Militar Grande 50l", 70)), null);
  assert.equal(motivoAcessorio(oferta("Mochila Tatica Militar Grande 50l", 69)), "Acessório sem marca conhecida");
});

test("o que nao e acessorio nem hardware de peso fica neutro", () => {
  for (const t of ["Creatina Integralmédica Monohidratada Hardcore em pó Sem sabor x 300g", "Fone JBL Tune 730BT Over-Ear"]) {
    assert.equal(motivoAcessorio(oferta(t)), null, t);
    assert.equal(pesoNaFila(oferta(t)), 0, t);
  }
});

test("marca curta so casa a palavra inteira", () => {
  assert.ok(!marcaConhecida("Mochila Escolar Filadelfia Grande"));
  assert.ok(marcaConhecida("Mochila Fila Classic"));
});
