// Teste de seguranca (Fase 1 — AUD-01): whatsapp_baileys nao pode fazer SSRF nem vazar segredo-interno
// Usa PEGA_DADOS_DIR temporario e servidores HTTP mock locais — zero disparos reais.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud01-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const { enviarParaConexao } = await import("../src/lib/disparador.ts");
const { segredoInterno } = await import("../src/lib/segredo-interno.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function criarServidorMock() {
  const recebidos = [];
  const srv = http.createServer((req, res) => {
    recebidos.push({
      url: req.url,
      token: req.headers["x-whatsapp-token"] || "",
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  return {
    base: `http://127.0.0.1:${port}`,
    recebidos,
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

function conexaoBaileys(endpoint, token = "") {
  return {
    id: "cnx_teste",
    tipo: "whatsapp_baileys",
    nome: "WA Teste",
    marca_id: "mrc_principal",
    destino: "120363000000@g.us",
    endpoint,
    token,
    instancia: "",
    ativa: 1,
    ultimo_status: "configurada",
    criado_em: new Date().toISOString(),
  };
}

test("AUD-01: whatsapp_baileys com endpoint interno arbitrario e bloqueado por SSRF e nunca recebe segredo-interno", async () => {
  const mock = await criarServidorMock();
  const anteriorPermitir = process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
  delete process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
  try {
    const r = await enviarParaConexao(conexaoBaileys(mock.base, ""), "mensagem de teste");
    assert.equal(r.ok, false, "endpoint arbitrario em 127.0.0.1 deve ser bloqueado");
    assert.equal(mock.recebidos.length, 0, "servidor arbitrario nao pode ser atingido");
  } finally {
    if (anteriorPermitir === undefined) delete process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
    else process.env.PEGA_PERMITIR_ENDPOINT_LOCAL = anteriorPermitir;
    await mock.fechar();
  }
});

test("AUD-01: mesmo com PEGA_PERMITIR_ENDPOINT_LOCAL=1, endpoint customizado nao recebe segredo-interno quando token esta vazio", async () => {
  const mock = await criarServidorMock();
  const anteriorPermitir = process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
  process.env.PEGA_PERMITIR_ENDPOINT_LOCAL = "1";
  try {
    const segredo = segredoInterno();
    await enviarParaConexao(conexaoBaileys(mock.base, ""), "mensagem de teste");
    assert.equal(mock.recebidos.length, 1);
    assert.notEqual(
      mock.recebidos[0].token,
      segredo,
      "segredo-interno jamais pode ser enviado a um endpoint diferente de WHATSAPP_URL"
    );
    assert.equal(mock.recebidos[0].token, "");
  } finally {
    if (anteriorPermitir === undefined) delete process.env.PEGA_PERMITIR_ENDPOINT_LOCAL;
    else process.env.PEGA_PERMITIR_ENDPOINT_LOCAL = anteriorPermitir;
    await mock.fechar();
  }
});

test("AUD-01: endpoint confiavel WHATSAPP_URL continua recebendo o token local normalmente", async () => {
  const mock = await criarServidorMock();
  const anteriorWaUrl = process.env.WHATSAPP_URL;
  process.env.WHATSAPP_URL = mock.base;
  try {
    const segredo = segredoInterno();
    const r = await enviarParaConexao(conexaoBaileys("", ""), "mensagem local");
    assert.equal(r.ok, true);
    assert.equal(mock.recebidos.length, 1);
    assert.equal(mock.recebidos[0].token, segredo);
  } finally {
    if (anteriorWaUrl === undefined) delete process.env.WHATSAPP_URL;
    else process.env.WHATSAPP_URL = anteriorWaUrl;
    await mock.fechar();
  }
});
