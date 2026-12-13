// Teste de caracterizacao (Fase 0): registra o comportamento atual das travas e modo teste em src/lib/disparador.ts
// Usa PEGA_DADOS_DIR temporario — nunca toca o banco real em dados/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-disp-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const {
  canalDoDestino,
  checarTravas,
  dentroDaJanela,
  dispararOferta,
  linkDeAgregador,
  motivoBloqueioLink,
} = await import("../src/lib/disparador.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("disparador: classificacao de canal, agregador e motivoBloqueioLink", () => {
  assert.equal(canalDoDestino("120363000000@g.us"), "whatsapp_baileys");
  assert.equal(canalDoDestino("telegram:cnx_123"), "telegram");
  assert.equal(canalDoDestino("buffer:ch_123"), "buffer");

  assert.equal(linkDeAgregador("https://www.promobit.com.br/oferta/123"), true);
  assert.equal(linkDeAgregador("https://www.amazon.com.br/dp/B0BSHF7WHW?tag=eu-20"), false);
  assert.equal(dentroDaJanela("00:00", "23:59"), true);

  const marca = {
    id: "m1",
    nome: "Teste",
    slug: "teste",
    nichos: "",
    amazon_tag: "minhatag-20",
    shopee_id: "",
    mercadolivre_tag: "",
    aliexpress_id: "",
    awin_id: "",
    template_mensagem: "{{titulo}}\n{{link}}",
    criado_em: new Date().toISOString(),
  };

  // Bloqueia link de agregador
  assert.ok(
    motivoBloqueioLink({ url_afiliado: "https://www.promobit.com.br/oferta/123", url_original: "" }, marca)
  );
  // Bloqueia link da Amazon sem a tag da marca
  assert.ok(
    motivoBloqueioLink({ url_afiliado: "https://www.amazon.com.br/dp/B0BSHF7WHW?tag=outro-20", url_original: "" }, marca)
  );
  // Libera link da Amazon com a tag da marca
  assert.equal(
    motivoBloqueioLink({ url_afiliado: "https://www.amazon.com.br/dp/B0BSHF7WHW?tag=minhatag-20", url_original: "" }, marca),
    null
  );
});

test("disparador: checarTravas respeita intervalo minimo, limite diario e modo_teste registra simulado sem rede", async () => {
  const db = getDb();
  salvarConfigOperacao({
    modo_teste: true,
    horario_inicio: "00:00",
    horario_fim: "23:59",
    limite_diario_envios: 2,
    intervalo_envio_min: 10,
  });

  const marca = db.prepare("SELECT * FROM marcas LIMIT 1").get();
  db.prepare("UPDATE marcas SET amazon_tag = 'minhatag-20' WHERE id = ?").run(marca.id);

  // Sem envios ainda: liberado
  assert.equal(checarTravas("ofr_1", "msg teste", ["telegram:cnx_1"]), null);

  // Inserir oferta valida e disparar em modo_teste
  const ofrId = gerarId("ofr");
  db.prepare(`
    INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, status, exemplo, criado_em)
    VALUES (?, ?, 'Mouse Gamer Teste', 'amazon', 'https://www.amazon.com.br/dp/B0TESTE1234', 'https://www.amazon.com.br/dp/B0TESTE1234?tag=minhatag-20', 'amazon:B0TESTE1234', 99.9, 'aprovada', 0, ?)
  `).run(ofrId, marca.id, new Date().toISOString());

  const res = await dispararOferta(ofrId);
  assert.equal(res.ok, true);
  assert.equal(res.status, "simulado");
  assert.equal(res.enviosCriados, 1);

  // Com intervalo de 10 min e envio acabado de acontecer no canal whatsapp_baileys -> trava intervalo
  db.prepare(`
    INSERT INTO envios (id, oferta_id, canal, destino, mensagem, status, detalhe, criado_em)
    VALUES (?, ?, 'telegram', 'telegram:cnx_1', 'msg', 'enviado', 'ok', ?)
  `).run(gerarId("env"), ofrId, new Date().toISOString());
  const travaIntervalo = checarTravas("ofr_2", "msg 2", ["telegram:cnx_1"]);
  assert.equal(travaIntervalo?.status, "bloqueado");

  // Com limite diario = 2 atingido (1 simulado + 1 enviado, ou 2 no canal telegram) -> trava limite
  db.prepare(`
    INSERT INTO envios (id, oferta_id, canal, destino, mensagem, status, detalhe, criado_em)
    VALUES (?, ?, 'telegram', 'telegram:cnx_1', 'msg 2', 'enviado', 'ok', ?)
  `).run(gerarId("env"), ofrId, new Date(Date.now() - 20 * 60_000).toISOString());
  salvarConfigOperacao({ intervalo_envio_min: 0, limite_diario_envios: 2 });
  const travaLimite = checarTravas("ofr_3", "msg 3", ["telegram:cnx_1"]);
  assert.equal(travaLimite?.status, "bloqueado");
});
