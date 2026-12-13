// Fase 5 (Item 3): Backup externo criptografado (AES-256-GCM + scrypt) e rotacao dos 7 mais recentes
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("Fase 5.3: criptografar e descriptografar pasta de backup com AES-256-GCM, rejeitando senha errada e adulteracao", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  assert.equal(typeof mod.criptografarPastaBackup, "function");
  assert.equal(typeof mod.descriptografarBackup, "function");
  assert.equal(typeof mod.rotacionarBackupsNuvem, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-enc-"));
  try {
    const origem = path.join(tmp, "bkp-origem");
    fs.mkdirSync(path.join(origem, "dados"), { recursive: true });
    fs.mkdirSync(path.join(origem, "servicos", "whatsapp", ".sessao"), { recursive: true });
    fs.writeFileSync(path.join(origem, "dados", "pega-oferta.db"), Buffer.from("SQLITE-BINARIO-TESTE-123456"));
    fs.writeFileSync(path.join(origem, ".env"), "SEGREDO_TESTE=valor-confidencial\n", "utf8");
    fs.writeFileSync(path.join(origem, "servicos", "whatsapp", ".sessao", "creds.json"), '{"ok":true}', "utf8");

    const senhaForte = "SenhaTesteSuperForte#2026!";
    const arquivoEnc = path.join(tmp, "pega-oferta-2026-12-13_03-00-00.enc");

    // Senha curta deve ser rejeitada
    assert.throws(() => mod.criptografarPastaBackup(origem, arquivoEnc, "curta"), /12/);

    // Criptografa
    const info = mod.criptografarPastaBackup(origem, arquivoEnc, senhaForte);
    assert.ok(fs.existsSync(arquivoEnc));
    assert.equal(info.arquivos, 3);

    // Conteudo confidencial NAO pode aparecer em texto claro no arquivo .enc
    const brutoEnc = fs.readFileSync(arquivoEnc);
    assert.equal(brutoEnc.subarray(0, 8).toString("ascii"), "PEGAENC1");
    assert.equal(brutoEnc.includes(Buffer.from("valor-confidencial")), false, "segredo nao pode vazar em texto claro");
    assert.equal(brutoEnc.includes(Buffer.from(senhaForte)), false, "senha nao pode aparecer no arquivo");

    // Descriptografia com senha errada deve falhar (GCM auth tag)
    const destinoErrado = path.join(tmp, "rest-errado");
    assert.throws(() => mod.descriptografarBackup(arquivoEnc, "OutraSenhaErrada#2026!", destinoErrado));

    // Descriptografia com senha correta restaura todos os arquivos identicos
    const destinoOk = path.join(tmp, "rest-ok");
    const rest = mod.descriptografarBackup(arquivoEnc, senhaForte, destinoOk);
    assert.equal(rest.arquivos, 3);
    assert.equal(
      fs.readFileSync(path.join(destinoOk, "dados", "pega-oferta.db")).toString(),
      "SQLITE-BINARIO-TESTE-123456"
    );
    assert.equal(fs.readFileSync(path.join(destinoOk, ".env"), "utf8"), "SEGREDO_TESTE=valor-confidencial\n");
    assert.equal(
      fs.readFileSync(path.join(destinoOk, "servicos", "whatsapp", ".sessao", "creds.json"), "utf8"),
      '{"ok":true}'
    );

    // Arquivo adulterado (1 bit invertido no ciphertext) deve falhar na autenticacao GCM
    const adulterado = Buffer.from(brutoEnc);
    adulterado[adulterado.length - 1] ^= 0xff;
    const arquivoRuim = path.join(tmp, "adulterado.enc");
    fs.writeFileSync(arquivoRuim, adulterado);
    assert.throws(() => mod.descriptografarBackup(arquivoRuim, senhaForte, path.join(tmp, "rest-adulterado")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.3: rotacionarBackupsNuvem mantem os 7 .enc mais recentes sem apagar outros arquivos da pasta", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-nuvem-rot-"));
  try {
    for (let d = 1; d <= 10; d++) {
      const dd = String(d).padStart(2, "0");
      fs.writeFileSync(path.join(tmp, `pega-oferta-2026-12-${dd}_03-00-00.enc`), "x");
    }
    fs.writeFileSync(path.join(tmp, "documento-pessoal.pdf"), "nao-apagar");

    const removidos = mod.rotacionarBackupsNuvem(tmp, 7);
    assert.equal(removidos.length, 3);
    const restantes = fs.readdirSync(tmp);
    const encs = restantes.filter((n) => n.endsWith(".enc")).sort();
    assert.equal(encs.length, 7);
    assert.equal(encs[0], "pega-oferta-2026-12-04_03-00-00.enc");
    assert.equal(encs[6], "pega-oferta-2026-12-10_03-00-00.enc");
    assert.ok(restantes.includes("documento-pessoal.pdf"), "arquivos de terceiros na nuvem nunca podem ser apagados");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.3 (rclone): envia .enc via rclone copyto, rotaciona mantendo 7 mais recentes no Drive e limpa arquivo temporario", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  assert.equal(typeof mod.enviarBackupViaRclone, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-rclone-"));
  try {
    const origem = path.join(tmp, "bkp");
    fs.mkdirSync(path.join(origem, "dados"), { recursive: true });
    fs.writeFileSync(path.join(origem, "dados", "pega-oferta.db"), "db-bytes");

    const chamadas = [];
    let tmpEncCriado = "";
    const arquivosNoDrive = [
      "pega-oferta-2026-12-01_03-00-00.enc",
      "pega-oferta-2026-12-02_03-00-00.enc",
      "pega-oferta-2026-12-03_03-00-00.enc",
      "pega-oferta-2026-12-04_03-00-00.enc",
      "pega-oferta-2026-12-05_03-00-00.enc",
      "pega-oferta-2026-12-06_03-00-00.enc",
      "pega-oferta-2026-12-07_03-00-00.enc",
      "pega-oferta-2026-12-08_03-00-00.enc",
      "pega-oferta-2026-12-13_03-00-00.enc",
      "arquivo-usuario.txt",
    ];

    const executar = (_bin, args) => {
      chamadas.push(args);
      if (args[0] === "copyto") {
        tmpEncCriado = args[1];
        assert.ok(fs.existsSync(tmpEncCriado), "arquivo .enc temporario deve existir na hora do upload");
        assert.equal(args[2], "gdrive:pega-oferta-backups/pega-oferta-2026-12-13_03-00-00.enc");
        return { status: 0, stdout: "", stderr: "" };
      }
      if (args[0] === "lsf") {
        return { status: 0, stdout: arquivosNoDrive.join("\n") + "\n", stderr: "" };
      }
      if (args[0] === "deletefile") {
        return { status: 0, stdout: "", stderr: "" };
      }
      return { status: 0, stdout: "", stderr: "" };
    };

    const res = mod.enviarBackupViaRclone(origem, {
      remote: "gdrive:pega-oferta-backups",
      senha: "SenhaForteRclone#2026!",
      agora: new Date("2026-12-13T06:00:00.000Z"), // 03:00 BRT
      manter: 7,
      executar,
      binario: "rclone",
    });

    assert.equal(res.enviado, true);
    assert.equal(res.remoto, "gdrive:pega-oferta-backups/pega-oferta-2026-12-13_03-00-00.enc");
    // 9 arquivos .enc -> remove os 2 mais antigos (01 e 02), nunca remove arquivo-usuario.txt
    assert.deepEqual(res.removidos, [
      "pega-oferta-2026-12-01_03-00-00.enc",
      "pega-oferta-2026-12-02_03-00-00.enc",
    ]);
    assert.equal(fs.existsSync(tmpEncCriado), false, "arquivo .enc temporario deve ser removido apos upload");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.3 (rclone): falha no envio avisa no Telegram (sem vazar senha) e nao derruba backup local", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-rclone-fail-"));
  try {
    const origem = path.join(tmp, "bkp");
    fs.mkdirSync(origem, { recursive: true });
    fs.writeFileSync(path.join(origem, "manifesto.json"), "{}");

    const senhaSecreta = "SenhaUltraSecreta#2026!";
    const avisos = [];

    const out = await mod.enviarBackupParaNuvemSeConfigurado(origem, {
      env: {
        PEGA_BACKUP_SENHA: senhaSecreta,
        PEGA_BACKUP_RCLONE_REMOTE: "gdrive:pega-oferta-backups",
      },
      agora: new Date("2026-12-13T06:00:00.000Z"),
      log: () => {},
      executar: () => ({ status: 1, stdout: "", stderr: `oauth2 token expired (${senhaSecreta})` }),
      binario: "rclone",
      notificarTelegram: async (msg) => {
        avisos.push(msg);
        return { ok: true };
      },
    });

    assert.equal(out.enviado, false, "falha deve retornar enviado=false sem lancar excecao");
    assert.equal(avisos.length, 1, "deve avisar no Telegram operacional quando envio ao Drive falhar");
    assert.match(avisos[0], /Google Drive|rclone|backup/i);
    assert.equal(avisos[0].includes(senhaSecreta), false, "alerta no Telegram nunca pode conter a senha");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.3 (Telegram): envia .enc via sendDocument quando <= 45 MB, limpa temp e arquivo enviado descriptografa integro", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  assert.equal(typeof mod.enviarBackupViaTelegram, "function");
  assert.equal(mod.LIMITE_TELEGRAM_BYTES, 45 * 1024 * 1024);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-tg-"));
  try {
    const origem = path.join(tmp, "bkp");
    fs.mkdirSync(path.join(origem, "dados"), { recursive: true });
    fs.writeFileSync(path.join(origem, "dados", "pega-oferta.db"), "conteudo-sqlite-teste-tg");

    let urlChamada = "";
    let chatEnviado = "";
    let captionEnviada = "";
    let arquivoRecebidoBuf = null;
    let nomeEnviado = "";

    const fetchMock = async (url, init) => {
      urlChamada = String(url);
      const fd = init.body;
      chatEnviado = String(fd.get("chat_id") || "");
      captionEnviada = String(fd.get("caption") || "");
      const doc = fd.get("document");
      nomeEnviado = doc.name;
      arquivoRecebidoBuf = Buffer.from(await doc.arrayBuffer());
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 777, document: { file_id: "FILE_ID_TESTE_777" } } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const senha = "SenhaTelegramBackup#2026!";
    const res = await mod.enviarBackupViaTelegram(origem, {
      token: "123456:FAKE_TOKEN_TEST",
      chatId: "-100999888777",
      senha,
      agora: new Date("2026-12-13T06:00:00.000Z"),
      fetchImpl: fetchMock,
    });

    assert.equal(res.enviado, true);
    assert.equal(res.modo, "telegram");
    assert.equal(res.messageId, 777);
    assert.equal(res.fileId, "FILE_ID_TESTE_777");
    assert.match(urlChamada, /\/sendDocument$/);
    assert.equal(chatEnviado, "-100999888777");
    assert.equal(nomeEnviado, "pega-oferta-2026-12-13_03-00-00.enc");
    assert.equal(captionEnviada.includes(senha), false, "caption nunca pode conter a senha");

    // Baixando o arquivo enviado do Telegram, deve descriptografar identico
    const encBaixado = path.join(tmp, "baixado.enc");
    fs.writeFileSync(encBaixado, arquivoRecebidoBuf);
    const dirRest = path.join(tmp, "restaurado");
    mod.descriptografarBackup(encBaixado, senha, dirRest);
    assert.equal(fs.readFileSync(path.join(dirRest, "dados", "pega-oferta.db"), "utf8"), "conteudo-sqlite-teste-tg");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fase 5.3 (Telegram): acima de 45 MB NAO envia sendDocument, alerta no Telegram operacional e preserva backup local", async () => {
  const mod = await import("../scripts/backup-nuvem.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-f5-tg-big-"));
  try {
    const origem = path.join(tmp, "bkp");
    fs.mkdirSync(origem, { recursive: true });
    fs.writeFileSync(path.join(origem, "dados.bin"), Buffer.alloc(1024, 0x41));

    let chamouSendDocument = false;
    const avisos = [];
    const senha = "SenhaLimite45MB#2026!";

    const out = await mod.enviarBackupParaNuvemSeConfigurado(origem, {
      env: {
        PEGA_BACKUP_SENHA: senha,
        PEGA_BACKUP_TELEGRAM_CHAT_ID: "-100111222333",
      },
      dadosDir: tmp,
      agora: new Date("2026-12-13T06:00:00.000Z"),
      log: () => {},
      executar: () => ({ status: 1, stdout: "", stderr: "rclone off" }),
      telegramConfig: { token: "123456:FAKE_TOKEN_TEST", chatId: "-100111222333" },
      limiteTelegramBytes: 50, // teto artificial para testar comportamento > 45 MB rapidamente
      fetchImpl: async () => {
        chamouSendDocument = true;
        return new Response("{}", { status: 200 });
      },
      notificarTelegram: async (msg) => {
        avisos.push(msg);
        return { ok: true };
      },
    });

    assert.equal(out.enviado, false);
    assert.equal(out.motivo, "acima_do_limite");
    assert.equal(chamouSendDocument, false, "acima do limite nao pode chamar sendDocument");
    assert.equal(avisos.length, 1, "deve alertar no Telegram operacional quando passar de 45 MB");
    assert.match(avisos[0], /45\s*MB|limite/i);
    assert.equal(avisos[0].includes(senha), false, "alerta nunca pode conter a senha");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
