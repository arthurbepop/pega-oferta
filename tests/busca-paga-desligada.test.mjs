// Busca paga de precos (Gemini) desligada por padrao; HTTP 402 vale como "nao conferido" (23/12/2026).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-busca-paga-"));
process.env.PEGA_DADOS_DIR = tmp;
process.env.GEMINI_API_KEY = "teste";
delete process.env.PEGA_MERCADO_GOOGLE;
const pedidos = [];
globalThis.fetch = async (url) => {
  pedidos.push(String(url));
  return new Response("{}", { status: 402 });
};
const { getDb } = await import("../src/lib/db.ts");
const { getDbGrupos } = await import("../src/lib/grupos.ts");
const { googleConfereAgora, cotaLiberadaAgora } = await import("../src/lib/mercado-google.ts");
const { statusMercado, tickMonitorPrecos } = await import("../src/lib/monitor-precos.ts");
const { chaveDaOferta } = await import("../src/lib/contexto-nota.ts");
const db = getDb();
getDbGrupos();
after(() => { db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const gemini = () => pedidos.filter((u) => u.includes("generativelanguage")).length;
const ligar = (v) => (v === undefined ? delete process.env.PEGA_MERCADO_GOOGLE : (process.env.PEGA_MERCADO_GOOGLE = v));

const url = "https://www.kabum.com.br/produto/778/placa";
const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get().id;
db.prepare("INSERT INTO ofertas (id, marca_id, titulo, loja, preco, url_original, url_afiliado, hash_dedup, status, criado_em) VALUES ('of1', ?, 'Placa de video teste RTX', 'kabum', 1500, ?, ?, 'h1', 'nova', ?)")
  .run(marca, url, url, new Date().toISOString());
db.prepare("INSERT INTO grupo_esteira (jid, oferta_id, status, criado_em, atualizado_em) VALUES ('g@g.us', 'of1', 'fila', ?, ?)").run(new Date().toISOString(), new Date().toISOString());
const chave = chaveDaOferta(db.prepare("SELECT * FROM ofertas WHERE id = 'of1'").get());
const gravar = (status, detalhe) =>
  db.prepare("INSERT INTO mercado_snap (chave, status, detalhe, checado_em) VALUES (?, ?, ?, ?) ON CONFLICT(chave) DO UPDATE SET status = excluded.status, detalhe = excluded.detalhe")
    .run(chave, status, detalhe, new Date().toISOString());

test("desligada por padrao: nao confere, nao chama o Gemini; so PEGA_MERCADO_GOOGLE=1 religa", async () => {
  for (const v of [undefined, "", "0", "sim"]) {
    ligar(v);
    assert.equal(googleConfereAgora(), false, `valor ${v}`);
    await tickMonitorPrecos();
  }
  assert.equal(gemini(), 0);
  ligar("1");
  assert.equal(googleConfereAgora(), cotaLiberadaAgora() > 0);
  await tickMonitorPrecos();
  assert.equal(gemini(), cotaLiberadaAgora() > 0 ? 1 : 0);
  ligar(undefined);
});

test("HTTP 402 vale como nao conferido: volta para a conferencia do ML e a linha continua no banco", async () => {
  gravar("sem_google", "google: gemini HTTP 402");
  assert.equal(statusMercado(chave), null);
  assert.equal(db.prepare("SELECT detalhe FROM mercado_snap WHERE chave = ?").get(chave).detalhe, "google: gemini HTTP 402", "nada foi apagado");
  pedidos.length = 0;
  await tickMonitorPrecos();
  assert.ok(pedidos.some((u) => /mercadoli(bre|vre)/.test(u)), "confere de novo no catalogo do ML");
  assert.equal(gemini(), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM mercado_snap WHERE chave = ?").get(chave).n, 1);
  // Resposta de verdade do Google continua valendo e nao e refeita no mesmo dia
  gravar("sem_google", "google: só 2 link(s) válido(s) de 5");
  assert.equal(statusMercado(chave), "sem_google");
  pedidos.length = 0;
  await tickMonitorPrecos();
  assert.equal(pedidos.length, 0);
});
