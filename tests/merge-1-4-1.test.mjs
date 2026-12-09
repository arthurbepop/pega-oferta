// Rode com: npm test
// Fork + 1.4.1 do original: o frete novo do original convive com o "De: 562 | Por" e o Pix do fork.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extrairPrecos, precoNoPix } from "../src/lib/preco.ts";

/** [mensagem, preco, precoAntigo] */
const casos = [
  ["De: 562 | Por: R$287\nfrete para SP: a partir de R$ 15", 287, 562],
  ["Perfume X\nDe: 562 | Por: R$ 287\nFrete Full por R$ 287", 287, 562],
  ["Fone R$ 99,90 no Pix\nfrete para o Rio de Janeiro R$ 15,00", 99.9, null],
  ["Kit De R$ 199 por R$ 149\nfrete R$ 20", 149, 199],
];

for (const [msg, preco, antigo] of casos) {
  test(`fork + 1.4.1: ${msg.replace(/\n/g, " / ")}`, () => {
    const r = extrairPrecos(msg);
    assert.equal(r.preco, preco);
    assert.equal(r.precoAntigo, antigo);
  });
}

test("fork + 1.4.1: preco no Pix nao confunde com o frete", () => {
  assert.equal(precoNoPix("Fone R$ 99,90 no Pix\nfrete para o Rio de Janeiro R$ 15,00", 99.9), true);
  assert.equal(precoNoPix("Fone R$ 99,90 no Pix\nfrete para o Rio de Janeiro R$ 15,00", 15), false);
});
