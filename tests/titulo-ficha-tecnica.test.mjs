import { test } from "node:test";
import assert from "node:assert/strict";
import { extrairTitulo, parsearTextoOferta } from "../src/lib/parser.ts";
import { classificarNichos } from "../src/lib/nichos.ts";
import { avaliarPreco } from "../src/lib/referencia-preco.ts";

const FICHA = "Monitor 27 Aoc Gamer 27b30h3/57\n\n- Full Hd\n- Ips\n- 120hz\n- 1ms Cor Preto\n\n💵 R$ 513 no PIX\n\n🎟️ Cupom: CUPOMTESTE";
const NOME = "Monitor 27 Aoc Gamer 27b30h3/57";

test("ficha com marcador nao vira titulo: modelo e nicho preservados", () => {
  assert.equal(extrairTitulo(FICHA), NOME);
  assert.ok(classificarNichos(extrairTitulo(FICHA)).includes("monitores"));
});

test("ficha com outro marcador, chamada antes e preco na lista", () => {
  assert.equal(extrairTitulo(FICHA.replace(/^- /gm, "• ")), NOME);
  assert.equal(extrairTitulo("CORRE QUE ACABA RAPIDO\n" + FICHA), NOME);
  assert.equal(extrairTitulo(`${NOME}\n- Full Hd\n- 1ms Cor Preto\n- R$ 513 no PIX`), NOME);
});

test("qualquer marcador, sem marcador, item unico e blocos separados", () => {
  const itens = ["Full Hd", "Ips", "120hz", "1ms Cor Preto"];
  for (const m of ["- ", "-", "– ", "• ", "· ", "▪️ ", "● ", "◦ ", "* ", "✅ ", "✔️ ", "🔹 ", "➡️ ", "1) ", ""])
    assert.equal(extrairTitulo(`${NOME}\n${itens.map((x) => m + x).join("\n")}\nR$ 513 no PIX`), NOME, `marcador "${m}"`);
  assert.equal(extrairTitulo(`${NOME}\n- Full Hd\n• Ips\n– 1ms Cor Preto\nR$ 513`), NOME);
  assert.equal(extrairTitulo(`${NOME}\n- 1ms Cor Preto\nR$ 513`), NOME);
  assert.equal(extrairTitulo(`${NOME}\n- Full Hd\n- Ips\nDestaques\n- 120hz\n- 1ms Cor Preto\nR$ 513`), NOME);
  assert.equal(extrairTitulo(`- ${NOME}\n${itens.map((x) => "- " + x).join("\n")}\nR$ 513`), NOME);
});

test("titulos equivalentes do mesmo monitor", () => {
  for (const nome of ['Monitor Gamer AOC 27" 27B30H3/57', "AOC 27B30H3/57 Monitor Gamer 27 Polegadas", "Aoc 27b30h3/57", "Monitor Aoc Gamer Preto"])
    assert.equal(extrairTitulo(`${nome}\n- Full Hd\n- 120hz\n- 1ms Cor Preto\nR$ 513`), nome);
});

test("linha expressa e normal leem o mesmo modelo, preco e cupom", async () => {
  const marca = { template_mensagem: "{titulo} {preco}" };
  for (const expresso of [true, false]) {
    const o = await parsearTextoOferta(FICHA, marca, true, expresso);
    assert.deepEqual([o.titulo, o.preco, o.cupom], [NOME, 513, "CUPOMTESTE"], `expresso=${expresso}`);
  }
});

test("controle: textos que ja funcionavam nao mudam", () => {
  const casos = [
    ["O YARA TROPICAL DE MANGA\nLattafa Yara Tous EDP Feminino 100ml\nDe R$ 258 por R$ 151", "Lattafa Yara Tous EDP Feminino 100ml"],
    ["CORRE QUE TA BARATO\n- Fone Bluetooth JBL Tune 520BT\nR$ 179", "Fone Bluetooth JBL Tune 520BT"],
    ["Olha essas 2 ofertas\n- Mouse Gamer Logitech G203 Lightsync\n- Fone Bluetooth JBL Tune 520BT\nR$ 179", "Fone Bluetooth JBL Tune 520BT"],
    ["Olha so essas 2 ofertas incriveis que voltaram hoje\n- Mouse Logitech G203\n- Fone JBL Tune 520BT\nR$ 179", "Fone JBL Tune 520BT"],
    ["Full Hd\n1ms Cor Preto\nR$ 49", "Full Hd"],
    ["- Creatina Monohidratada 300g Growth\n- Sabor Natural\nR$ 49", "Creatina Monohidratada 300g Growth"],
    ["Smartphone Moto G86 512GB\nDe R$ 2.799 por R$ 1.649", "Smartphone Moto G86 512GB"],
  ];
  for (const [texto, esperado] of casos) assert.equal(extrairTitulo(texto), esperado);
});

test("caracterizacao do 'de': leitura vencida nao confere; a fresca tolera ate 15%", () => {
  const agora = new Date("2026-12-22T12:00:00Z");
  const ler = (de, horas) => avaliarPreco({ preco: 317.2, de, obs: [], agora, mercado: { vendedores: 4, menor: 300, mediana: 345.79, checado_em: new Date(+agora - horas * 36e5).toISOString() } });
  const vencida = ler(389.9, 63);
  assert.deepEqual([vencida.confianca, vencida.referencia, vencida.de_exibir], ["baixa", null, 389.9]);
  const fresca = ler(389.9, 2);
  assert.deepEqual([fresca.confianca, fresca.desconto_verificado, fresca.de_inflado, fresca.de_exibir], ["media", 8, false, 389.9]);
  const acima = ler(400, 2);
  assert.deepEqual([acima.de_inflado, acima.maquiado, acima.de_exibir], [true, true, 345.79]);
});
