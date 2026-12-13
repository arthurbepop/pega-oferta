// Tarefas agendadas sem janela piscando (conhost --headless), feito uma vez pelo vigia.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { interpretarSaida, ocultarJanelas, scriptOcultar, TAREFAS } from "../scripts/ocultar-janelas.mjs";

test("script testa o headless antes e so troca tarefa que roda em cmd.exe", () => {
  const s = scriptOcultar();
  assert.ok(s.indexOf("SEM_HEADLESS") < s.indexOf("Set-ScheduledTask"));
  assert.match(s, /-ine 'cmd\.exe'/);
  assert.match(s, /'--headless cmd\.exe ' \+ \$a\.Arguments/);
  for (const t of TAREFAS) assert.match(s, new RegExp(`'${t}'`));
});

test("interpreta a saida: sem headless nao mexe; erro tenta de novo; ok conclui", () => {
  assert.deepEqual(interpretarSaida("SEM_HEADLESS"), { concluido: true, mudou: false, resumo: "conhost --headless indisponivel; tarefas mantidas" });
  const ok = interpretarSaida("PegaOferta-Vigia:ok\r\nPegaOferta-BackupDiario:ja\r\nPegaOferta-Bot:ok");
  assert.equal(ok.concluido, true);
  assert.equal(ok.mudou, true);
  const erro = interpretarSaida("PegaOferta-Vigia:ok\nPegaOferta-Bot:erro Acesso negado");
  assert.equal(erro.concluido, false);
  assert.equal(interpretarSaida("").concluido, false);
});

test("faz uma vez so e desiste depois de 3 falhas", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-janelas-"));
  let chamadas = 0;
  const falha = () => { chamadas++; return { stdout: "PegaOferta-Bot:erro x", stderr: "" }; };
  for (let i = 0; i < 5; i++) ocultarJanelas({ dadosDir: dir, plataforma: "win32", executar: falha, log: () => {} });
  assert.equal(chamadas, 3);
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "pega-janelas-"));
  let n2 = 0;
  const ok = (_c, _a, opts) => { n2++; assert.equal(opts.windowsHide, true); return { stdout: "PegaOferta-Bot:ok", stderr: "" }; };
  ocultarJanelas({ dadosDir: dir2, plataforma: "win32", executar: ok, log: () => {} });
  ocultarJanelas({ dadosDir: dir2, plataforma: "win32", executar: ok, log: () => {} });
  assert.equal(n2, 1);
  assert.equal(ocultarJanelas({ dadosDir: dir2, plataforma: "linux", executar: ok }).motivo, "so no Windows");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
});
