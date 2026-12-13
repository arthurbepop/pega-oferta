// Divulgacao cruzada: X, Threads e Instagram chamam para o grupo do WhatsApp, 1 vez por dia.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chamadaDoDia, textoChamadaComResposta, textoChamadaInstagram, textoChamadaUmPost, LINK_GRUPO } from "../src/lib/chamada-grupo-texto.ts";
import { pesoX } from "../src/lib/posts-especiais-texto.ts";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-chamada-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { getDb } = await import("../src/lib/db.ts");
const { destinosDaChamada, lerConfigPostsEspeciais } = await import("../src/lib/posts-especiais.ts");
after(() => {
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("textos na voz do dois pila: minusculas, sem travessao, cabem no X, link certo", () => {
  for (let dia = 0; dia < 14; dia++) {
    const { post, resposta } = textoChamadaComResposta(dia);
    for (const t of [post, resposta, textoChamadaUmPost(dia), textoChamadaInstagram(dia)]) {
      assert.doesNotMatch(t, /—/, "sem travessao");
      assert.equal(t, t.toLowerCase(), "tudo minusculo");
    }
    assert.doesNotMatch(post, /bit\.ly/, "post do X/Threads vai sem link");
    assert.match(resposta, new RegExp(LINK_GRUPO.replace(".", "\\.")));
    assert.ok(pesoX(post) <= 280 && pesoX(textoChamadaUmPost(dia)) <= 280);
    assert.match(textoChamadaInstagram(dia), /bio/);
  }
  assert.notEqual(chamadaDoDia(1), chamadaDoDia(2), "gira por dia");
});

test("chamada vai so para X, Threads e Instagram ativos e vem ligada por padrao as 18h", () => {
  const db = getDb();
  const agora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
     VALUES (?, ?, ?, '', 'auto', 10, ?, ?, '', 0, 0, 5, '', '', 1)`
  );
  ins.run("buffer:x1", "X", "twitter", 1, agora);
  ins.run("buffer:th1", "Threads", "threads", 1, agora);
  ins.run("buffer:ig1", "Instagram", "instagram", 1, agora);
  ins.run("buffer:li1", "LinkedIn", "linkedin", 1, agora);
  ins.run("buffer:x2", "X desligado", "twitter", 0, agora);
  ins.run("120363@g.us", "grupo whats", "principal", 1, agora);
  assert.deepEqual(destinosDaChamada().map((d) => d.jid).sort(), ["buffer:ig1", "buffer:th1", "buffer:x1"]);
  const cfg = lerConfigPostsEspeciais();
  assert.equal(cfg.chamada_ligado, true);
  assert.equal(cfg.chamada_hora, "18:00");
});
