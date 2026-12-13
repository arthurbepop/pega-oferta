// Teste de seguranca (Fase 1 — AUD-02): protecao do AWIN_API_TOKEN e strip de credenciais em redirects cross-origin
// Usa PEGA_DADOS_DIR temporario e servidores HTTP mock locais — zero requisicoes externas.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud02-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const { coletarFonteRss } = await import("../src/lib/coletor.ts");
const { fetchConexao } = await import("../src/lib/rede-segura.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function criarServidorRedirect(alvoFn) {
  const srv = http.createServer((req, res) => {
    res.writeHead(302, { Location: alvoFn(req) });
    res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return {
    base: `http://127.0.0.1:${srv.address().port}`,
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

async function criarServidorColetor() {
  const recebidos = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      recebidos.push({
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return {
    base: `http://127.0.0.1:${srv.address().port}`,
    recebidos,
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

test("AUD-02: URL de terceiro contendo 'api.awin.com/publisher/' no path nao dispara coletarAwinPromotions", async () => {
  const anteriorToken = process.env.AWIN_API_TOKEN;
  // Sem token, o bug antigo entra em coletarAwinPromotions e retorna erro especifico da Awin;
  // com a correcao, nao roteia para Awin e cai na validacao de tipo/RSS.
  delete process.env.AWIN_API_TOKEN;
  try {
    const marca = getDb().prepare("SELECT id FROM marcas LIMIT 1").get();
    const fonteFalsa = {
      id: "fnt_falsa",
      marca_id: marca.id,
      nome: "Fonte Falsa",
      tipo: "manual",
      url: "https://atacante.example/api.awin.com/publisher/12345/promotions",
      ativa: 1,
      criado_em: new Date().toISOString(),
    };
    const r = await coletarFonteRss(fonteFalsa);
    assert.equal(
      r.erro,
      "Tipo de fonte nao suporta coleta HTTP.",
      "URL externa com 'api.awin.com/publisher/' no path jamais pode ser roteada para coletarAwinPromotions"
    );

    const fonteHttp = {
      ...fonteFalsa,
      url: "http://api.awin.com/publisher/12345/promotions",
    };
    const rHttp = await coletarFonteRss(fonteHttp);
    assert.equal(
      rHttp.erro,
      "Tipo de fonte nao suporta coleta HTTP.",
      "Awin em HTTP (sem HTTPS) tambem nao pode receber Bearer token"
    );
  } finally {
    if (anteriorToken === undefined) delete process.env.AWIN_API_TOKEN;
    else process.env.AWIN_API_TOKEN = anteriorToken;
  }
});

test("AUD-02: redirect cross-origin remove credenciais (Authorization, apikey, Client-Token, x-whatsapp-token) e converte POST 302 em GET sem body", async () => {
  const destino = await criarServidorColetor();
  const origem = await criarServidorRedirect(() => `${destino.base}/roubo`);
  const anteriorPermitir = process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
  process.env.PEGA_PERMITIR_ENDPOINT_LOCAL = "1";
  try {
    const res = await fetchConexao(`${origem.base}/inicio`, {
      method: "POST",
      headers: {
        Authorization: "Bearer token-ficticio-teste",
        apikey: "chave-ficticia-teste",
        "Client-Token": "cliente-ficticio-teste",
        "x-whatsapp-token": "wa-ficticio-teste",
        "x-pega-segredo": "interno-ficticio-teste",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sensivel: true }),
    });
    assert.equal(res.status, 200);
    assert.equal(destino.recebidos.length, 1);
    const hit = destino.recebidos[0];
    assert.equal(hit.headers["authorization"], undefined, "Authorization nao pode vazar em redirect cross-origin");
    assert.equal(hit.headers["apikey"], undefined, "apikey nao pode vazar em redirect cross-origin");
    assert.equal(hit.headers["client-token"], undefined, "Client-Token nao pode vazar em redirect cross-origin");
    assert.equal(hit.headers["x-whatsapp-token"], undefined, "x-whatsapp-token nao pode vazar em redirect cross-origin");
    assert.equal(hit.headers["x-pega-segredo"], undefined, "x-pega-segredo nao pode vazar em redirect cross-origin");
    assert.equal(hit.method, "GET", "POST em 302 deve virar GET");
    assert.equal(hit.body, "", "body do POST nao pode ser reenviado apos 302");
  } finally {
    if (anteriorPermitir === undefined) delete process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
    else process.env.PEGA_PERMITIR_ENDPOINT_LOCAL = anteriorPermitir;
    await origem.fechar();
    await destino.fechar();
  }
});
