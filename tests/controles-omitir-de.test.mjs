// "De" e percentual so aparecem com referencia vigente. Vetos comerciais e linha expressa nao mudam.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-omitir-"));
process.env.PEGA_DADOS_DIR = tmp;
globalThis.fetch = async () => { throw new Error("rede proibida"); };
const { getDb, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { dispararOfertaEmGrupos, dispararOferta } = await import("../src/lib/disparador.ts");
const { motivoDescarte, getDbGrupos } = await import("../src/lib/grupos.ts");
const { chaveDaOferta } = await import("../src/lib/contexto-nota.ts");
const db = getDb();
getDbGrupos();
after(() => { db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const marca = db.prepare("select id from marcas limit 1").get().id;
salvarConfigOperacao({ modo_teste: true, intervalo_segundos: 0, horario_inicio: "00:00", horario_fim: "23:59" }); // passa a qualquer hora
db.prepare("update marcas set amazon_tag='minhatag-20' where id=?").run(marca);
const JID = "12345@g.us";
const horas = (h) => new Date(Date.now() - h * 36e5).toISOString();
let n = 0;

function criar({ preco = 317.2, de = 389.9, pct = 19, mercado, obs = [], origem = "Canal comum" } = {}) {
  const asin = "B0TESTE" + String(++n).padStart(3, "0");
  const url = `https://www.amazon.com.br/dp/${asin}?tag=minhatag-20`;
  db.prepare("insert into ofertas(id,marca_id,titulo,loja,preco,preco_antigo,desconto_pct,url_original,url_afiliado,imagem_url,hash_dedup,status,nichos,origem_label,criado_em) values (?,?,?,'amazon',?,?,?,?,?,'https://example.org/f.jpg',?,'nova','tech,notebooks,monitores',?,?)")
    .run(asin, marca, "Antuvi Monitor Portátil 15.6''+ Case, 1080p", preco, de, pct, url, url, "amazon:" + asin, origem, new Date().toISOString());
  const o = db.prepare("select * from ofertas where id=?").get(asin);
  const chave = chaveDaOferta(o);
  if (mercado) db.prepare("insert into mercado_snap(chave,vendedores,menor,mediana,maior,status,checado_em) values (?,4,300,?,450,'ok',?)").run(chave, mercado.mediana ?? 345.79, horas(mercado.horas));
  for (const [p, dias] of obs) db.prepare("insert into precos_obs(chave,preco,tipo,criado_em) values (?,?,'oferta',?)").run(chave, p, horas(24 * dias));
  return o;
}
const linhaPreco = (m) => m.split("\n").filter((l) => /R\$|%/.test(l)).join(" / ") || "(nada)";
const triagem = (o) => motivoDescarte({ jid: JID, nichos: [], lojas: [], desconto_min: 15 }, o);
const triagemRede = (o) => motivoDescarte({ jid: "buffer:teste", instancia: "twitter", nichos: [], lojas: [], desconto_min: 0 }, o, { nota_min: 60, nao_repetir_dias: 7 });
const ler = (id) => db.prepare("select preco,preco_antigo,desconto_pct from ofertas where id=?").get(id);

async function enviar(caso, esperado, o, opcoes) {
  const antes = JSON.stringify(ler(o.id));
  const r = await dispararOfertaEmGrupos(o.id, [JID], opcoes);
  const saida = r.status === "bloqueado" ? r.detalhe : linhaPreco(r.mensagem);
  console.log(`CASO | ${caso} | R$ ${o.preco}, de ${o.preco_antigo ?? "sem"}, ${o.desconto_pct ?? "sem"}% | esperado: ${esperado} | obtido: ${saida}`);
  assert.equal(JSON.stringify(ler(o.id)), antes, "o banco nao muda");
  return r;
}

test("mediana vencida: sai so o preco", async () => {
  for (const h of [48.1, 63]) {
    const r = await enviar(`Antuvi, mediana de ${h} h`, "so o preco", criar({ mercado: { horas: h } }));
    assert.match(r.mensagem, /317/);
    assert.doesNotMatch(r.mensagem, /390|%/);
  }
});
test("mediana fresca: de e percentual continuam", async () => {
  for (const h of [2, 47.9]) {
    const r = await enviar(`Antuvi, mediana de ${h} h`, "de 389,90 e 19%", criar({ mercado: { horas: h } }));
    assert.match(r.mensagem, /390.*19%/);
  }
});
test("mediana fresca e de acima da folga: mostra a mediana", async () => {
  const r = await enviar("Antuvi, mediana fresca, de 400", "de 345,79", criar({ de: 400, pct: 21, mercado: { horas: 2 } }));
  assert.match(r.mensagem, /346.*8%/);
  assert.doesNotMatch(r.mensagem, /R\$ 400/);
});
test("nenhuma leitura de mercado: sai so o preco, tambem no disparo avulso", async () => {
  const o = criar();
  const r = await enviar("sem nenhuma leitura", "so o preco", o);
  assert.doesNotMatch(r.mensagem, /390|%/);
  assert.doesNotMatch((await dispararOferta(o.id, true)).mensagem, /390|%/);
});
test("sem de na origem: nada muda", async () => {
  const r = await enviar("fonte sem de", "so o preco", criar({ de: null, pct: null }));
  assert.match(r.mensagem, /317/);
});
test("La Promotion na linha normal: continua saindo, so sem de sem referencia", async () => {
  const o = criar({ origem: "Telegram · LaPromotion" });
  assert.equal(triagem(o), null);
  const r = await enviar("La Promotion, sem referencia", "envia, so o preco", o);
  assert.equal(r.enviados, 1);
  assert.doesNotMatch(r.mensagem, /390|%/);
});
test("vetos comerciais continuam vendo o de original", async () => {
  const caro = await enviar("preco pior que em 2 dias recentes", "bloqueia", criar({ obs: [[280, 10], [285, 6]] }));
  assert.match(caro.detalhe, /dois dias recentes/);
  const dobro = criar({ de: 700, pct: 55 });
  assert.match((await enviar("de acima do dobro, sem referencia", "bloqueia", dobro)).detalhe, /sem referência/);
  assert.match(triagem(dobro), /sem referência/);
  const pouco = criar({ de: 340, pct: 7 });
  console.log(`CASO | desconto de 7%, minimo de 15% | R$ 317.2, de 340 | esperado: triagem barra | obtido: ${triagem(pouco)}`);
  assert.match(triagem(pouco), /mínimo 15%/);
  // Omitir na exibicao nao pode virar atalho: a oferta enviada segue com a mesma triagem e a mesma nota
  const vencida = criar({ mercado: { horas: 63 } });
  const nota = triagemRede(vencida);
  await dispararOfertaEmGrupos(vencida.id, [JID]);
  const depois = triagemRede(db.prepare("select * from ofertas where id=?").get(vencida.id));
  console.log(`CASO | Antuvi vencida, triagem das redes | minimo 60 | esperado: igual antes e depois | obtido: ${nota} / ${depois}`);
  assert.equal(depois, nota);
  assert.match(nota, /mínimo 60/);
});
test("linha expressa: mesma mensagem com e sem referencia, sem veto", async () => {
  const op = { bugExpresso: true, juntos: true, ignorarTravas: true, prefixo: "BUG " };
  for (const [c, x] of [["fresca", { mercado: { horas: 2 } }], ["vencida", { mercado: { horas: 63 } }], ["de acima do dobro", { de: 700, pct: 55 }]]) {
    const r = await enviar(`expressa, ${c}`, "envia, so o preco", criar(x), op);
    assert.equal(r.enviados, 1);
    assert.doesNotMatch(r.mensagem, /390|700|%/);
  }
});
