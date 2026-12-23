// Redes: ofertas do ML, Amazon, KaBuM!, AliExpress e Acer esperam a conferencia de preco (18/12/2026).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-espera-"));
process.env.PEGA_DADOS_DIR = tmpDir;
delete process.env.GEMINI_API_KEY;
delete process.env.PEGA_MERCADO_GOOGLE;
const { getDb } = await import("../src/lib/db.ts");
const { aguardandoConferencia, ESPERA_CONFERENCIA_OUTRAS_MIN } = await import("../src/lib/contexto-nota.ts");
const { lerAguardandoRedes, marcarAguardandoRedes } = await import("../src/lib/monitor-precos.ts");
const { cotaLiberadaAgora } = await import("../src/lib/mercado-google.ts");
after(() => {
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const minAtras = (m) => new Date(Date.now() - m * 60_000).toISOString();
const snap = (chave, status, detalhe = "") =>
  getDb()
    .prepare(
      `INSERT INTO mercado_snap (chave, vendedores, menor, mediana, maior, status, detalhe, checado_em) VALUES (?, 0, NULL, NULL, NULL, ?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET status = excluded.status, detalhe = excluded.detalhe, checado_em = excluded.checado_em`
    )
    .run(chave, status, detalhe, new Date().toISOString());
const oferta = (o) => ({ titulo: "Placa de video teste", preco: 1500, preco_antigo: 2500, origem_label: "Canal X", ...o });

test("KaBuM!, Amazon, AliExpress e Acer esperam a conferencia; o ML continua igual; Magalu e Shopee nao", () => {
  snap("mlp:MLB999", "ok"); // catalogo do ML respondendo
  const kabum = oferta({ loja: "kabum", url_original: "https://www.kabum.com.br/produto/12345/placa", criado_em: minAtras(2) });
  assert.equal(aguardandoConferencia(kabum), true, "sem conferencia ainda: espera o cruzamento com o catalogo");
  const amazon = oferta({ loja: "amazon", url_original: "https://www.amazon.com.br/x/dp/B0FPMMQWM1", criado_em: minAtras(2) });
  assert.equal(aguardandoConferencia(amazon), true);
  assert.equal(aguardandoConferencia({ ...kabum, criado_em: minAtras(ESPERA_CONFERENCIA_OUTRAS_MIN + 1) }), false, "passou do tempo: julga");
  assert.equal(aguardandoConferencia({ ...kabum, origem_label: "La Promotion" }), false, "fonte confiavel nao espera");
  assert.equal(aguardandoConferencia(oferta({ loja: "shopee", url_original: "https://shopee.com.br/x-i.1.2", criado_em: minAtras(2) })), false);
  assert.equal(aguardandoConferencia(oferta({ loja: "awin", url_original: "https://www.magazineluiza.com.br/x/p/1", criado_em: minAtras(2) })), false);
  const ml = oferta({ loja: "mercadolivre", url_original: "https://www.mercadolivre.com.br/x/p/MLB111", criado_em: minAtras(5) });
  assert.equal(aguardandoConferencia(ml), true);
  assert.equal(aguardandoConferencia({ ...ml, criado_em: minAtras(11) }), false, "ML segue com 10 min");
});

test("sem par no catalogo: so espera o Google quando ele pode rodar agora", () => {
  const kabum = oferta({ loja: "kabum", url_original: "https://www.kabum.com.br/produto/777/placa", criado_em: minAtras(3) });
  snap("kbm:777", "sem_match");
  assert.equal(aguardandoConferencia(kabum), false, "Google sem chave: julga na hora");
  process.env.GEMINI_API_KEY = "teste";
  assert.equal(aguardandoConferencia(kabum), false, "busca paga desligada por padrao: julga na hora");
  process.env.PEGA_MERCADO_GOOGLE = "1";
  try {
    assert.equal(aguardandoConferencia(kabum), cotaLiberadaAgora() > 0, "com cota liberada, espera o Google");
    snap("kbm:777", "sem_google", "google: menos de 3 fontes");
    assert.equal(aguardandoConferencia(kabum), false, "Google ja tentou: julga");
    snap("kbm:777", "ok", "google: 4 fontes");
    assert.equal(aguardandoConferencia(kabum), false, "conferida: julga");
  } finally {
    delete process.env.GEMINI_API_KEY;
    delete process.env.PEGA_MERCADO_GOOGLE;
  }
});

test("lista de espera das redes no banco: junta e tira as vencidas", () => {
  marcarAguardandoRedes([{ id: "a", criado_em: minAtras(1) }, { id: "velha", criado_em: minAtras(40) }], 25);
  marcarAguardandoRedes([{ id: "b", criado_em: minAtras(2) }], 25);
  assert.deepEqual([...lerAguardandoRedes().keys()].sort(), ["a", "b"]);
});
