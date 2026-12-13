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
