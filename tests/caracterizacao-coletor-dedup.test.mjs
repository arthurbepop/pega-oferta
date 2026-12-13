// Teste de caracterizacao (Fase 0): registra o comportamento atual da deduplicacao em src/lib/coletor.ts
// Usa PEGA_DADOS_DIR temporario — nunca toca o banco real em dados/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-coletor-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, gerarId } = await import("../src/lib/db.ts");
const { jaExisteRecente } = await import("../src/lib/coletor.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function inserirOferta({ hash, titulo, url, status = "enviada", criadoEm = new Date().toISOString() }) {
  const db = getDb();
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  db.prepare(`
    INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, status, exemplo, criado_em)
    VALUES (?, ?, ?, 'amazon', ?, ?, ?, 199.9, ?, 0, ?)
  `).run(gerarId("ofr"), marca.id, titulo, url, url, hash, status, criadoEm);
}

test("coletor dedup (estado atual): detecta duplicata por hash, URL exata e titulo recente", () => {
  assert.equal(jaExisteRecente("amazon:B0TESTE0001", "Mouse Gamer Logitech G203 RGB", "https://www.amazon.com.br/dp/B0TESTE0001"), false);

  inserirOferta({
    hash: "amazon:B0TESTE0001",
    titulo: "Mouse Gamer Logitech G203 RGB",
    url: "https://www.amazon.com.br/dp/B0TESTE0001",
  });

  // Mesmo hash_dedup
  assert.equal(jaExisteRecente("amazon:B0TESTE0001", "Outro titulo qualquer", "https://www.amazon.com.br/dp/B0OUTRO"), true);
  // Mesma URL original
  assert.equal(jaExisteRecente("amazon:B0OUTROHASH", "Outro titulo qualquer", "https://www.amazon.com.br/dp/B0TESTE0001"), true);
  // Mesmo titulo (case-insensitive) dentro da janela de 24h
  assert.equal(jaExisteRecente("amazon:B0OUTROHASH", "  mouse gamer logitech g203 rgb  ", "https://www.amazon.com.br/dp/B0OUTRO"), true);
  // Produto completamente diferente passa
  assert.equal(jaExisteRecente("amazon:B0NOVO99999", "Teclado Mecanico Keychron K2", "https://www.amazon.com.br/dp/B0NOVO99999"), false);
});

test("coletor dedup (caracterizacao de AUD-08): titulo antigo (>24h) libera, mas hash antigo hoje ainda bloqueia", () => {
  const ha10Dias = new Date(Date.now() - 10 * 24 * 3600_000).toISOString();
  inserirOferta({
    hash: "amazon:B0ANTIGO001",
    titulo: "Fone Bluetooth Antigo 10 Dias",
    url: "https://www.amazon.com.br/dp/B0ANTIGO001",
    criadoEm: ha10Dias,
  });

  // Titulo antigo (>24h) com outro hash/URL nao bloqueia
  assert.equal(jaExisteRecente("amazon:B0DIFERENTE", "Fone Bluetooth Antigo 10 Dias", "https://www.amazon.com.br/dp/B0DIFERENTE"), false);
  // Comportamento atual (a ser corrigido na Fase 4 — AUD-08): hash antigo ainda retorna true
  assert.equal(jaExisteRecente("amazon:B0ANTIGO001", "Outro titulo", "https://www.amazon.com.br/dp/B0OUTRO2"), true);
});
