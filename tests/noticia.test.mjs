// Formato "noticia" (plantao do dois pila): validacao, roteiro e marcas da narracao. Sem banco nem navegador.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const N = await import("../src/lib/reel-noticia.ts");
const nar = await import("../src/lib/reel-narracao.ts");
const exemplo = JSON.parse(fs.readFileSync(new URL("../docs/noticias/2026-12-20-malbec.json", import.meta.url), "utf8")).noticia;

test("o exemplo do malbec passa na validacao e vira roteiro de ~22s", () => {
  const v = N.validarNoticia(exemplo);
  assert.equal(v.ok, true);
  const r = N.montarRoteiroNoticia(v.noticia);
  assert.equal(r.modelo, "noticia");
  assert.ok(r.segundos > 20 && r.segundos < 25, `segundos: ${r.segundos}`);
});

test("sem fonte, sem foto ou com manchete longa nao passa", () => {
  const sem = N.validarNoticia({ ...exemplo, fonte: "", foto_url: "x", manchete: ["a".repeat(40), "b"] });
  assert.equal(sem.ok, false);
  assert.ok(sem.problemas.some((p) => /fonte/.test(p)));
  assert.ok(sem.problemas.some((p) => /foto_url/.test(p)));
  assert.ok(sem.problemas.some((p) => /manchete linha 1/.test(p)));
});

test("travessao vira virgula (identidade da marca)", () => {
  const v = N.validarNoticia({ ...exemplo, curiosidade: { titulo: "o segredo \u2014 vinho", texto: "x" } });
  assert.equal(v.ok, true);
  assert.ok(!v.noticia.curiosidade.titulo.includes("\u2014"));
});

test("narracao: uma fala por cena, nas marcas do motor, sem passar da cena", () => {
  const v = N.validarNoticia(exemplo);
  const r = N.montarRoteiroNoticia(v.noticia);
  const marcas = N.marcasNoticia();
  assert.deepEqual(Object.keys(marcas), ["gancho", "numero", "ranking", "curiosidade", "chamada"]);
  const plano = nar.planejarFalas(r, marcas, r.segundos, "instagram");
  assert.ok(plano.length >= 4, `falas: ${plano.length}`);
  for (const p of plano) assert.ok(p.inicio >= marcas[p.marca], p.marca);
});
