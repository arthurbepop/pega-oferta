// Teste de confiabilidade (Fase 3 — AUD-24): hardening do servico WhatsApp
// (pararInstancia, gravacao atomica, fila FIFO limitada, validacao de id, shutdown limpo e remocao do zod@3)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const waDir = path.join(process.cwd(), "servicos", "whatsapp");
const waSrcPath = path.join(waDir, "src", "index.ts");
const waHelpersPath = path.join(waDir, "src", "helpers.ts");
const waPkgPath = path.join(waDir, "package.json");

test("AUD-24: helpers do WhatsApp validam id de instancia, gravam JSON atomicamente e limitam fila FIFO", async () => {
  assert.equal(fs.existsSync(waHelpersPath), true, "servicos/whatsapp/src/helpers.ts deve existir");
  const helpers = await import("../servicos/whatsapp/src/helpers.ts");

  // 1. Validacao estrita de id de instancia
  assert.equal(helpers.validarIdInstancia("principal"), "principal");
  assert.equal(helpers.validarIdInstancia("wa_abc-123"), "wa_abc-123");
  assert.equal(helpers.validarIdInstancia("../foo"), null, "path traversal deve ser rejeitado");
  assert.equal(helpers.validarIdInstancia("a/b"), null);
  assert.equal(helpers.validarIdInstancia("id com espaco"), null);
  assert.equal(helpers.validarIdInstancia(""), null);
  assert.equal(helpers.validarIdInstancia("a".repeat(41)), null);

  // 2. Gravacao atomica de JSON (sem deixar .tmp)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-wa-atomico-"));
  try {
    const destino = path.join(tmp, ".espelho.json");
    await helpers.escreverJsonAtomico(destino, ["123@g.us", "456@g.us"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(destino, "utf8")), ["123@g.us", "456@g.us"]);
    const sobras = fs.readdirSync(tmp).filter((f) => f.endsWith(".tmp"));
    assert.deepEqual(sobras, [], "nao deve sobrar arquivo .tmp apos rename atomico");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 3. Fila FIFO limitada com concorrencia controlada e teto de itens
  let emVoo = 0;
  let maxEmVoo = 0;
  const ordem = [];
  const fila = helpers.criarFilaFifo({
    maxItens: 5,
    concorrencia: 2,
    processar: async (item) => {
      emVoo++;
      maxEmVoo = Math.max(maxEmVoo, emVoo);
      await new Promise((r) => setTimeout(r, 15));
      ordem.push(item);
      emVoo--;
    },
  });

  // Enfileira 10 itens: fila limita tamanho maximo e mantem concorrencia <= 2
  for (let i = 1; i <= 10; i++) fila.enfileirar(i);
  await fila.aguardarVazia();
  assert.ok(maxEmVoo <= 2, `concorrencia excedeu limite 2: ${maxEmVoo}`);
  assert.ok(ordem.length <= 7, `fila deveria descartar excesso alem de maxItens=5 (processou ${ordem.length})`);
});

test("AUD-24: servico WhatsApp implementa pararInstancia no /desconectar, POST /espelho validado, shutdown limpo e remove zod@3", () => {
  const pkg = JSON.parse(fs.readFileSync(waPkgPath, "utf8"));
  assert.equal(pkg.dependencies?.zod, undefined, "zod@3 nao utilizado deve ser removido de servicos/whatsapp/package.json");

  const src = fs.readFileSync(waSrcPath, "utf8");
  assert.match(src, /function pararInstancia\(/, "deve implementar pararInstancia limpando timers e socket");
  assert.match(src, /escreverJsonAtomico\(/, "salvarInstancias e salvarEspelho devem usar gravacao atomica");
  assert.match(src, /validarIdInstancia\(/, "rotas devem validar id de instancia estritamente");
  assert.match(src, /criarFilaFifo(?:<[^>]+>)?\(/, "espelhamento deve usar fila FIFO limitada");
  assert.match(src, /!Array\.isArray\(body\.grupos\)/, "POST /espelho sem array grupos deve retornar 400 em vez de zerar");
  assert.match(src, /process\.on\("SIGINT"/, "servico deve implementar encerramento limpo em SIGINT");
  assert.match(src, /process\.on\("SIGTERM"/, "servico deve implementar encerramento limpo em SIGTERM");
});
