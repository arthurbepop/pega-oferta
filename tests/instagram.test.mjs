// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTAGRAM_PADRAO, limiteDoDiaDaRede, motivoForaDoInstagram, validarRegrasInstagram } from "../src/lib/instagram-criterio.ts";
import { HASHTAGS_INSTAGRAM, legendaInstagram } from "../src/lib/texto-redes.ts";

test("instagram: padrao e 4 por dia, nota 75 e story junto", () => {
  assert.deepEqual(INSTAGRAM_PADRAO, { limite_dia: 4, nota_min: 75, story: true });
  assert.deepEqual(validarRegrasInstagram(null), INSTAGRAM_PADRAO);
  assert.deepEqual(validarRegrasInstagram({ limite_dia: 99, nota_min: -3, story: false }), { limite_dia: 20, nota_min: 0, story: false });
});

test("instagram: limite do dia e o menor entre o geral e o do instagram", () => {
  const ig = { ...INSTAGRAM_PADRAO };
  assert.equal(limiteDoDiaDaRede("instagram", 30, ig), 4);
  assert.equal(limiteDoDiaDaRede("instagram", 2, ig), 2);
  assert.equal(limiteDoDiaDaRede("instagram", 0, ig), 4, "sem limite geral, vale o do instagram");
  assert.equal(limiteDoDiaDaRede("twitter", 30, ig), 30, "as outras redes nao mudam");
});

test("instagram: so passam as melhores ofertas", () => {
  assert.equal(motivoForaDoInstagram(80, INSTAGRAM_PADRAO), null);
  assert.equal(motivoForaDoInstagram(75, INSTAGRAM_PADRAO), null);
  assert.match(motivoForaDoInstagram(70, INSTAGRAM_PADRAO), /nota 70 \(mínimo 75\)/);
});

test("instagram: legenda na voz da marca, sem link e com o link da bio", () => {
  const legenda = legendaInstagram({
    titulo: "Cadeira Gamer ThunderX3",
    preco: 899,
    preco_antigo: 1499,
    desconto_pct: 40,
    cupom: "",
    url_afiliado: "https://amzn.to/abc",
    gancho: "sua coluna agradece 🪑",
  });
  assert.ok(legenda.startsWith("sua coluna agradece 🪑\n\nCadeira Gamer ThunderX3\n\n"));
  assert.match(legenda, /R\$ 1\.499 por R\$ 899 \(-40%\)/);
  assert.ok(!/https?:\/\//.test(legenda), "link na legenda nao e clicavel no instagram");
  assert.ok(legenda.includes("link na bio"));
  assert.ok(legenda.includes("salva pra não perder"));
  assert.ok(legenda.endsWith(HASHTAGS_INSTAGRAM));
  assert.ok([...legenda].length <= 2200);
});
