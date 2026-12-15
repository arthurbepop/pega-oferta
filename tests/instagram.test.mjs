// Rode com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTAGRAM_PADRAO, NOTA_BOMBA, limiteDoDiaDaRede, motivoForaDoInstagram, vaiProFeed, validarRegrasInstagram } from "../src/lib/instagram-criterio.ts";
import { HASHTAGS_INSTAGRAM, legendaInstagram } from "../src/lib/texto-redes.ts";

test("instagram: padrao e feed com 4 bombas por dia (nota 80) e story de tudo", () => {
  assert.deepEqual(INSTAGRAM_PADRAO, { limite_dia: 4, nota_min: 80, story: true });
  assert.equal(NOTA_BOMBA, 80);
  assert.deepEqual(validarRegrasInstagram(null), INSTAGRAM_PADRAO);
  assert.deepEqual(validarRegrasInstagram({ limite_dia: 99, nota_min: -3, story: false }), { limite_dia: 20, nota_min: 0, story: false });
});

test("instagram: com story, segue o limite geral como o X", () => {
  const ig = { ...INSTAGRAM_PADRAO };
  assert.equal(limiteDoDiaDaRede("instagram", 30, ig), 30);
  assert.equal(limiteDoDiaDaRede("twitter", 30, ig), 30, "as outras redes nao mudam");
  assert.equal(limiteDoDiaDaRede("threads", 30, ig), 6, "threads tem teto proprio (spam)");
  assert.equal(limiteDoDiaDaRede("threads", 0, ig), 6);
  assert.equal(limiteDoDiaDaRede("threads", 4, ig), 4);
  const semStory = { ...ig, story: false };
  assert.equal(limiteDoDiaDaRede("instagram", 30, semStory), 4, "sem story, so o feed: vale o limite do feed");
  assert.equal(limiteDoDiaDaRede("instagram", 0, semStory), 4);
});

test("instagram: feed so para bomba e com vaga no dia", () => {
  assert.equal(vaiProFeed(85, 0, INSTAGRAM_PADRAO), true);
  assert.equal(vaiProFeed(80, 3, INSTAGRAM_PADRAO), true);
  assert.equal(vaiProFeed(79, 0, INSTAGRAM_PADRAO), false, "boa, mas nao e bomba: so story");
  assert.equal(vaiProFeed(95, 4, INSTAGRAM_PADRAO), false, "feed do dia cheio: so story");
});

test("instagram: com story toda oferta serve; sem story, so bomba", () => {
  assert.equal(motivoForaDoInstagram(50, INSTAGRAM_PADRAO), null);
  const semStory = { ...INSTAGRAM_PADRAO, story: false };
  assert.equal(motivoForaDoInstagram(80, semStory), null);
  assert.match(motivoForaDoInstagram(70, semStory), /nota 70 \(mínimo 80\)/);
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

test("feed so com preco conferido (15/12/2026)", () => {
  assert.equal(vaiProFeed(95, 0, INSTAGRAM_PADRAO, false), false, "bomba sem preco conferido: so story");
  assert.equal(vaiProFeed(95, 0, INSTAGRAM_PADRAO, true), true);
});
