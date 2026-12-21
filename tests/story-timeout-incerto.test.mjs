// DP2112-1504/D: story do Instagram com timeout no createPost do Buffer (21/12/2026 12h02)
// ficava como erro e a mesma oferta voltou ao story as 14h02 (possivel duplicado).
// Revisao do engenheiro-qa: aceite incerto NAO pode virar entrega confirmada (metricas).
// Agora: status 'incerto', fora das metricas, mas trava repetir a mesma oferta no mesmo destino.
// Banco temporario (PEGA_DADOS_DIR): nunca toca dados/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-incerto-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { getDb, gerarId } = await import("../src/lib/db.ts");
const { resultadoInstagram, falhaIncerta, ErroBufferGraphql } = await import("../src/lib/buffer.ts");
const { statusDoBuffer } = await import("../src/lib/disparador.ts");
const { triarGrupo, ficouIncerto, MOTIVO_INCERTO } = await import("../src/lib/grupos.ts");
const { dadosDoDia } = await import("../src/lib/relatorio-diario.ts");
after(() => {
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const TIMEOUT = { ok: false, detalhe: "The operation was aborted due to timeout", incerto: true };
const RECUSA = { ok: false, detalhe: "O Buffer não aceitou o story." };
const ARTE = { ok: false, detalhe: "Falha na arte do story." };
const UPLOAD = { ok: false, detalhe: "Falha no upload da imagem." };
const OK = { ok: true, detalhe: "" };

test("classificacao do erro: timeout/rede e 5xx sao incertos; 4xx, auth, limite e validacao sao definitivos", () => {
  assert.equal(falhaIncerta(new ErroBufferGraphql("rede", "The operation was aborted due to timeout")), true);
  assert.equal(falhaIncerta(new ErroBufferGraphql("http", "Buffer respondeu HTTP 502.", 502)), true);
  assert.equal(falhaIncerta(new ErroBufferGraphql("http", "Buffer respondeu HTTP 503.", 503)), true);
  assert.equal(falhaIncerta(new ErroBufferGraphql("http", "Buffer respondeu HTTP 400.", 400)), false);
  assert.equal(falhaIncerta(new ErroBufferGraphql("auth", "chave", 401)), false);
  assert.equal(falhaIncerta(new ErroBufferGraphql("rate_limit", "limite", 429)), false);
  assert.equal(falhaIncerta(new ErroBufferGraphql("validacao", "schema")), false);
  assert.equal(falhaIncerta(new Error("arte quebrou")), false, "erro fora do createPost (arte/upload) e definitivo");
});

test("story com timeout fica incerto, nao entregue", () => {
  const r = resultadoInstagram(null, TIMEOUT);
  assert.equal(r.ok, false, "incerto nao conta como entrega");
  assert.equal(r.incerto, true);
  assert.match(r.detalhe, /não confirmou/);
  assert.equal(statusDoBuffer(r), "incerto");
});

test("feed incerto sem story tambem fica incerto", () => {
  const r = resultadoInstagram(TIMEOUT, null);
  assert.equal(statusDoBuffer(r), "incerto");
});

test("falha definitiva (recusa, arte ou upload) continua erro", () => {
  for (const falha of [RECUSA, ARTE, UPLOAD]) {
    const r = resultadoInstagram(null, falha);
    assert.equal(r.ok, false);
    assert.equal(r.incerto, undefined);
    assert.equal(statusDoBuffer(r), "erro");
  }
  assert.equal(statusDoBuffer(resultadoInstagram(UPLOAD, ARTE)), "erro");
});

test("feed recusado e story incerto: incerto vence (nao repetir)", () => {
  assert.equal(statusDoBuffer(resultadoInstagram(RECUSA, TIMEOUT)), "incerto");
  assert.equal(statusDoBuffer(resultadoInstagram(TIMEOUT, UPLOAD)), "incerto");
});

test("feed confirmado com story incerto: entrega real do feed, incerteza do story fica no detalhe", () => {
  const r = resultadoInstagram(OK, TIMEOUT);
  assert.equal(r.ok, true, "o feed saiu de fato");
  assert.equal(statusDoBuffer(r), "enviado");
  assert.match(r.detalhe, /o story ficou sem confirmação: The operation was aborted due to timeout/, "parte incerta nao fica escondida nem vira falha certa");
  const s = resultadoInstagram(TIMEOUT, OK);
  assert.equal(s.ok, true);
  assert.match(s.detalhe, /o feed ficou sem confirmação: The operation was aborted/);
  assert.doesNotMatch(r.detalhe + s.detalhe, /falhou/, "incerto nao e afirmado como falha");
  assert.match(resultadoInstagram(OK, RECUSA).detalhe, /o story falhou: O Buffer não aceitou/, "falha certa continua 'falhou'");
});

test("sucesso nao muda e e o unico que vira 'enviado'", () => {
  const r = resultadoInstagram(null, OK);
  assert.deepEqual(r, { ok: true, detalhe: "Publicado pelo Buffer (Instagram: story)." });
  assert.equal(statusDoBuffer(r), "enviado");
  assert.equal(statusDoBuffer({ ok: false }), "erro");
  assert.equal(resultadoInstagram(null, null).ok, false);
});

test("esteira: incerto so descarta o destino que ficou incerto", () => {
  const res = [
    { destino: "buffer:ig1", ok: false, incerto: true },
    { destino: "buffer:x1", ok: true },
    { destino: "buffer:th1", ok: false },
  ];
  assert.equal(ficouIncerto(res, "buffer:ig1"), true);
  assert.equal(ficouIncerto(res, "buffer:x1"), false, "outro destino segue normal");
  assert.equal(ficouIncerto(res, "buffer:th1"), false, "erro definitivo nao descarta como incerto");
  assert.equal(ficouIncerto([], "buffer:ig1"), false);
  assert.match(MOTIVO_INCERTO, /não repito/);
});

let n = 1000;
function novaOferta(db, titulo) {
  n++;
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  const id = gerarId("ofr");
  db.prepare(
    `INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, status, exemplo, criado_em, imagem_url)
     VALUES (?, ?, ?, 'shopee', ?, ?, ?, 49.9, 'aprovada', 0, ?, 'https://cf.shopee.com.br/file/foto-teste')`
  ).run(id, marca.id, titulo, `https://shopee.com.br/produto-i.1.${n}`, `https://s.shopee.com.br/${id}`, `t:${id}`, new Date().toISOString());
  return id;
}
function envio(db, ofertaId, destino, status) {
  db.prepare(
    "INSERT INTO envios (id, oferta_id, canal, destino, mensagem, status, detalhe, criado_em) VALUES (?, ?, 'buffer', ?, 'msg', ?, '', ?)"
  ).run(gerarId("env"), ofertaId, destino, status, new Date().toISOString());
}
const naEsteira = (db, jid, id) => db.prepare("SELECT status FROM grupo_esteira WHERE jid = ? AND oferta_id = ?").get(jid, id)?.status;

test("triagem real: oferta 'incerto' nao volta ao mesmo destino; mesma oferta em outro destino e outra oferta seguem", () => {
  const db = getDb();
  const agora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
     VALUES (?, ?, 'principal', '', 'auto', 0, 1, ?, '', 0, 0, 5, '', '', 1)`
  );
  ins.run("120363000001@g.us", "grupo A", agora);
  ins.run("120363000002@g.us", "grupo B", agora);
  const A = "120363000001@g.us";
  const B = "120363000002@g.us";
  const repetida = novaOferta(db, "Fone Teste Incerto");
  const distinta = novaOferta(db, "Mouse Teste Distinto");
  const comErro = novaOferta(db, "Teclado Teste Erro");
  envio(db, repetida, A, "incerto");
  envio(db, comErro, A, "erro");

  triarGrupo(A);
  triarGrupo(B);
  assert.equal(naEsteira(db, A, repetida), "enviada", "incerto trava a repeticao no mesmo destino");
  assert.equal(naEsteira(db, A, distinta), "fila", "oferta distinta elegivel entra na fila");
  assert.equal(naEsteira(db, A, comErro), "fila", "erro definitivo nao trava (volta a fila)");
  assert.equal(naEsteira(db, B, repetida), "fila", "mesma oferta em outro destino entra na fila");
});

test("metricas: 'incerto' fica fora do relatorio, so 'enviado' conta", () => {
  const db = getDb();
  const antes = dadosDoDia();
  const o = novaOferta(db, "Cabo Teste Metrica");
  envio(db, o, "buffer:qualquer", "incerto");
  const depois = dadosDoDia();
  assert.equal(depois.postadas, antes.postadas, "incerto nao soma em postadas");
  assert.deepEqual(depois.canais.map((c) => c.enviados), antes.canais.map((c) => c.enviados));
  envio(db, o, "buffer:qualquer", "enviado");
  assert.equal(dadosDoDia().postadas, antes.postadas + 1, "controle: enviado soma");
});
