// Abertura de impacto dos Reels: gancho (pergunta ou numero absurdo) no quadro 0, tirado dos dados reais.
import test from "node:test";
import assert from "node:assert/strict";
import { montarRoteiro, montarRoteiroTop3, montarRoteiroRaioX, montarRoteiroShowNota, montarRoteiroSetup } from "../src/lib/reel-roteiro.ts";
import { falasDoRoteiro, planejarFalas, marcasPadrao } from "../src/lib/reel-narracao.ts";

const of = (titulo, preco, preco_antigo, extra = {}) => ({ titulo, loja: "amazon", preco, preco_antigo, desconto_pct: null, cupom: null, ...extra });
const prova = { serie: [300, 310, 305, 299, 320, 315, 308, 312], referencia: 310, inflado: true, menor30: true, dias: 30, leituras: 40 };

function todas() {
  return [
    montarRoteiro(of("Fone JBL Tune 520BT", 199, 349), 1),
    montarRoteiro(of("Fone JBL Tune 520BT", 199, null), 1),
    montarRoteiro(of("Fone JBL Tune 520BT", 199, null, { cupom: "JBL10" }), 1),
    montarRoteiroTop3([of("Mouse Logitech G203", 89, 159), of("SSD Kingston 1TB", 349, 499), of("Teclado Redragon Kumara", 179, 259)]),
    montarRoteiroTop3([of("Mouse Logitech G203", 89, null), of("SSD Kingston 1TB", 349, null), of("Teclado Redragon Kumara", 179, null)]),
    montarRoteiroRaioX(of("Monitor LG 27", 799.9, 1599), prova),
    montarRoteiroRaioX(of("Monitor LG 27", 799.9, 1599), { ...prova, inflado: false }),
    montarRoteiroRaioX(of("Monitor LG 27", 799.9, 1599), prova, "caroubarato"),
    montarRoteiroShowNota([{ ...of("Mouse Logitech G203", 89, 159), nota: 91 }, { ...of("SSD", 349, 499), nota: 97.4 }, { ...of("Teclado", 179, 259), nota: 80 }]),
    montarRoteiroSetup([{ ...of("Monitor LG 27", 799, 999), papel: "a tela" }, { ...of("Mouse G203", 89, 159), papel: "o periférico" }, { ...of("Headset HyperX", 199, 299), papel: "o som" }]),
  ];
}

test("todo modelo tem abertura curta, em minusculas e sem travessao", () => {
  for (const r of todas()) {
    const a = r.abertura;
    assert.ok(a && a.topo && a.numero && a.base, JSON.stringify(r).slice(0, 80));
    for (const t of [a.topo, a.base, ...a.fala]) {
      assert.doesNotMatch(t, /—|–/);
      assert.equal(t.replace(/\[[^\]]*\]/g, ""), t.replace(/\[[^\]]*\]/g, "").toLowerCase());
    }
    assert.ok(a.topo.length <= 26 && a.base.length <= 24, `${a.topo} / ${a.base}`);
  }
});

test("numero da abertura vem dos dados reais, nunca inventado", () => {
  const [com, sem, cupom, top3, top3SemDe, raiox, raioxReal, caro, show, setup] = todas();
  assert.equal(com.abertura.numero, "43%");
  assert.equal(sem.abertura.numero, "R$ 199");
  assert.equal(cupom.abertura.numero, "?");
  assert.equal(top3.abertura.numero, "R$ 300", "economia somada: 70 + 150 + 80");
  assert.equal(top3SemDe.abertura.valor.tipo, "misterio");
  assert.equal(raiox.abertura.numero, "-50%");
  assert.equal(raiox.abertura.base, "é de verdade?");
  assert.equal(raioxReal.abertura.base, "pra ser verdade?");
  assert.match(caro.abertura.numero, /^R\$ 799,90$/);
  assert.ok(caro.abertura.foto);
  assert.equal(show.abertura.numero, "97");
  assert.equal(show.abertura.sufixo, "/100");
  assert.equal(setup.abertura.numero, "R$ ?", "o total do setup e o final do video");
});

test("narracao abre com a mesma pergunta da tela, ja no comeco", () => {
  for (const r of todas()) {
    const g = falasDoRoteiro(r).find((f) => f.marca === "gancho");
    assert.ok(g);
    for (const t of g.opcoes) assert.doesNotMatch(t, /\{n\}/);
    const padrao = marcasPadrao(r);
    const marcas = Object.keys(padrao).length ? padrao : { gancho: 0, scan: 2, prova: 4.5, veredito: 11, chamada: 15 };
    const plano = planejarFalas(r, marcas, r.segundos, "instagram");
    assert.equal(plano[0].marca, "gancho");
    assert.ok(plano[0].inicio <= 0.1);
  }
  const show = todas()[8];
  assert.match(falasDoRoteiro(show)[0].opcoes[0], /noventa e sete de cem/);
});

test("sem camera lenta: pausas em multiplos de 0,5s (musica no compasso) e duracoes de ~20s", async () => {
  const R = await import("../src/lib/reel-roteiro.ts");
  for (const p of [R.PAUSAS_ACHADO, R.PAUSAS_TOP3, R.PAUSAS_RAIOX, R.PAUSAS_SHOWNOTA]) {
    for (const [, s] of p) assert.equal((s * 2) % 1, 0);
    for (let i = 1; i < p.length; i++) assert.ok(p[i][0] > p[i - 1][0]);
  }
  assert.equal(R.SEGUNDOS, 19);
  assert.equal(R.SEGUNDOS_TOP3, 21);
  assert.equal(R.SEGUNDOS_RAIOX, 24.5);
  assert.equal(R.SEGUNDOS_SHOWNOTA, 21);
  // fora das pausas a batida anda 0,5s: 2 batidas antes da 1a pausa = 1s
  assert.equal(R.segundosAte(2, R.PAUSAS_ACHADO), 1);
  assert.equal(R.segundosAte(3.4, R.PAUSAS_ACHADO), 1.7);
  assert.equal(R.segundosAte(3.44, R.PAUSAS_ACHADO), 2.72);
});

test("motor, roteiro e trilha usam as mesmas pausas", async () => {
  const fs = await import("node:fs");
  const R = await import("../src/lib/reel-roteiro.ts");
  const motor = fs.readFileSync("assets/reel/motor.js", "utf8");
  const py = fs.readFileSync("scripts/trilha-reels.py", "utf8");
  const nomes = { PAUSAS_ACHADO: "achado", PAUSAS_TOP3: "top3", PAUSAS_RAIOX: "raiox", PAUSAS_SHOWNOTA: "shownota" };
  for (const [k, m] of Object.entries(nomes)) {
    const js = JSON.stringify(R[k]);
    const noMotor = motor.match(new RegExp(`const ${k} = (\\[.*\\]);`))[1].replace(/\s/g, "");
    assert.equal(noMotor, js, k);
    const noPy = py.match(new RegExp(`"${m}": (\\[.*\\]),`))[1].replace(/\(/g, "[").replace(/\)/g, "]").replace(/\s/g, "");
    assert.equal(noPy, js, `${k} no python`);
  }
});
