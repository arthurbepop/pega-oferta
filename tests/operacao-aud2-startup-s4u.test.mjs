// Segunda auditoria (Item 1): AtStartup + S4U nas tarefas Windows e fallback seguro de PEGA_BACKUP_SENHA
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { lerSenhaBackup } from "../scripts/backup-nuvem.mjs";

test("Auditoria 2.1: instalar-tarefas-windows.ps1 configura AtStartup e LogonType S4U + verifica PEGA_BACKUP_SENHA", () => {
  const ps1 = fs.readFileSync(path.resolve("scripts/instalar-tarefas-windows.ps1"), "utf8");
  assert.match(ps1, /-LogonType\s+S4U/, "principal deve usar LogonType S4U (roda mesmo sem usuario logado)");
  assert.match(ps1, /-AtStartup/, "PegaOferta-Bot e Vigia devem usar gatilho AtStartup");
  assert.match(ps1, /PEGA_BACKUP_SENHA/, "script deve confirmar presenca de PEGA_BACKUP_SENHA");

  // lerSenhaBackup prioriza env direto
  assert.equal(lerSenhaBackup({ PEGA_BACKUP_SENHA: "SenhaDireta#123456" }), "SenhaDireta#123456");
  // Sem env customizado, devolve vazio quando nao e process.env (nao vaza env do host em testes)
  assert.equal(lerSenhaBackup({}), "");
  // Sob S4U no Windows (sem herdar env), consulta Registro de Usuario quando autorizado
  let consultou = false;
  const fallback = lerSenhaBackup(
    {},
    {
      platform: "win32",
      consultarRegistro: true,
      executar: () => {
        consultou = true;
        return { status: 0, stdout: "SenhaRegistro#123456\r\n" };
      },
    }
  );
  assert.equal(consultou, true);
  assert.equal(fallback, "SenhaRegistro#123456");
});
