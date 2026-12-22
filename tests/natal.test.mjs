import test from "node:test";
import assert from "node:assert/strict";
import { precoKgNatal, ehPanetone, motivoNatal, travaNatal, ofertaNatal } from "../src/lib/natal.ts";
import { classificarNichos } from "../src/lib/nichos.ts";

const dez = Date.parse("2027-01-01T02:59:59.999Z");
const grupo = "dois pila · ofertas";
test("Natal: produtos reais e peso líquido", () => {
  for (const [titulo, preco, kg] of [
    ["Casa Suíça Panetones Casa Suiça Gotas 400G",28.95,72.38],
    ["Panettone Recheado Doce De Leite Com Gotas De Chocolate Santa Edwiges 500g",34,68],
    ["Panettone Lindt Gotas de Chocolate 400g",63,157.5],
    ["Chocottone 1,2 kg",36,30], ["mini chocotone 100 g",39,390],
    ["Kit 2 x 400g panetone",40,50], ["panetone 1.000 g",319,319],
  ]) {
    assert.ok(classificarNichos(titulo,dez).includes("panetones"));
    assert.equal(precoKgNatal(titulo,preco,dez),kg);
  }
  for (const t of ["forma para panetone 500g","essência de panetone 50g","chocolate 100g","Carmed Chocotone 10g","caixa para chocotone 400g"]) assert.equal(ehPanetone(t),false);
  for (const t of ["panetone 400g + 100g","panetone 0 g","kit 3 panetones 400g","panetone 2 unidades 500g","panetone"]) assert.equal(precoKgNatal(t,50,dez),null);
});
test("Natal: limite, destino e virada de Brasília com fila antiga", () => {
  assert.equal(motivoNatal(grupo,2,dez),null);
  assert.ok(motivoNatal(grupo,3,dez));
  assert.ok(motivoNatal("dois pila · perfumes",0,dez));
  assert.ok(motivoNatal("tech",0,dez));
  assert.ok(motivoNatal(grupo,0,dez+1));
  assert.ok(!classificarNichos("Panetone 400g",dez+1).includes("panetones"));
  assert.equal(precoKgNatal("Panetone 400g",40,dez+1),null);
});

import { DatabaseSync } from "node:sqlite";
test("Natal: só conta envios do dia para o mesmo destino e trava pendências após a virada", t => {
  t.mock.timers.enable({ apis: ["Date"], now: dez });
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE ofertas(id INTEGER, titulo TEXT); CREATE TABLE envios(oferta_id INTEGER, destino TEXT, criado_em TEXT, status TEXT)");
  const add = (id, destino, hora, status) => {
    db.prepare("INSERT INTO ofertas VALUES(?,?)").run(id, "Panetone 400g");
    db.prepare("INSERT INTO envios VALUES(?,?,?,?)").run(id, destino, new Date(hora).toISOString(), status);
  };
  add(1,"a",dez-86400000,"enviado");
  add(2,"b",dez,"enviado");
  add(3,"a",dez,"erro");
  add(4,"a",dez,"enviado");
  add(5,"a",dez,"incerto");
  assert.equal(travaNatal(db,"a",grupo),null);
  add(6,"a",dez,"enviado");
  assert.match(travaNatal(db,"a",grupo),/Limite/);
  t.mock.timers.tick(1);
  assert.equal(ofertaNatal({titulo:"Panetone 400g",nichos:"panetones"}),true);
  assert.match(travaNatal(db,"a",grupo),/encerrada/);
});
