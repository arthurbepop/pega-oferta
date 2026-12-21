import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

test("a central pode omitir só a mensagem das descartadas sem mudar a API padrão", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-esteira-"));
  const anterior = process.env.PEGA_DADOS_DIR;
  process.env.PEGA_DADOS_DIR = tmp;
  let db;
  try {
    const { getDbGrupos } = await import("../src/lib/grupos.ts");
    db = getDbGrupos();
    const { GET, POST } = await import("../src/app/api/grupos/route.ts");
    db.exec("INSERT INTO grupos_auto (jid,criado_em) VALUES ('g','2026-01-01')");
    const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get().id;
    for (const id of ["fila", "enviada", "descartada"]) {
      db.prepare(`INSERT INTO ofertas(id,marca_id,titulo,loja,preco,url_original,url_afiliado,hash_dedup,criado_em)
                  VALUES (?,?,'Fone Bluetooth','amazon',55,'https://example.org','https://example.org',?,?)`)
        .run(id, marca, id, new Date().toISOString());
      db.prepare("INSERT INTO grupo_esteira (jid,oferta_id,status,criado_em,atualizado_em) VALUES ('g',?,?,'hoje','hoje')").run(id, id);
    }
    const carregar = async (sufixo) =>
      (await GET(new Request("http://localhost/api/grupos?esteira=g" + sufixo))).json();
    const completo = await carregar("");
    assert.ok(completo.descartadas[0].mensagem);
    assert.ok(completo.fila[0].mensagem);
    assert.ok(completo.enviadas[0].mensagem);
    const esperado = structuredClone(completo);
    esperado.descartadas[0].mensagem = "";
    assert.deepEqual(await carregar("&resumirDescartadas=1"), esperado);
    assert.deepEqual(await carregar("&resumirDescartadas=0"), completo);
    assert.deepEqual(await carregar(""), completo);
    const resposta = await POST(new Request("http://localhost/api/grupos", {
      method: "POST",
      body: JSON.stringify({ acao: "voltar", jid: "g", oferta_id: "descartada" }),
    }));
    assert.equal(resposta.status, 200);
    const apos = await carregar("&resumirDescartadas=1");
    assert.equal(apos.descartadas.length, 0);
    assert.equal(apos.fila.find(i => i.oferta_id === "descartada")?.mensagem, completo.descartadas[0].mensagem);
  } finally {
    db?.close();
    if (anterior === undefined) delete process.env.PEGA_DADOS_DIR;
    else process.env.PEGA_DADOS_DIR = anterior;
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
});
