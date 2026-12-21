// Banco temporario: este teste grava eventos e nao pode tocar o dados/ real.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-landing-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { origemDe, destinoDe, registrarEvento, resumoLanding } = await import("../src/lib/landing-eventos.ts");
// Windows pode manter o banco aberto ate o processo sair: limpeza best-effort, nunca derruba o teste.
after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {} });

test("origem vem do ?o= ou do referrer", () => {
  assert.equal(origemDe("ig", ""), "instagram");
  assert.equal(origemDe("meta", ""), "meta-ads");
  assert.equal(origemDe("", "https://l.instagram.com/"), "instagram");
  assert.equal(origemDe("", "https://www.tiktok.com/@doispilaofertas"), "tiktok");
  assert.equal(origemDe("", ""), "direto");
  assert.equal(origemDe("", "https://doispila.me/#ofertas"), "direto");
});

test("destino vem do link clicado", () => {
  assert.equal(destinoDe("https://t.me/doispila"), "telegram");
  assert.equal(destinoDe("https://bit.ly/doispila-whats"), "whats-tech");
  assert.equal(destinoDe("https://bit.ly/doispila-perfumes"), "whats-perfumes");
});

test("contagem por origem e destino", () => {
  const agora = new Date("2026-12-14T22:00:00Z");
  registrarEvento("visita", "tiktok", "", agora);
  registrarEvento("visita", "tiktok", "", agora);
  registrarEvento("clique", "tiktok", "telegram", agora);
  const r = resumoLanding(30, agora);
  assert.equal(r.porOrigem.tiktok.visitas, 2);
  assert.equal(r.porOrigem.tiktok.cliques, 1);
  assert.equal(r.porOrigem.tiktok.taxa, 50);
  assert.equal(r.porDestino.telegram, 1);
});
