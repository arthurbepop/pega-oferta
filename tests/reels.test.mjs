// Reels do achado do dia: video montado sem ffmpeg, legenda na voz do dois pila, ligado as 20h.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { montarMp4, caixasDoTopo } from "../src/lib/mp4-simples.ts";
import { zoomDoQuadro } from "../src/lib/reel-video.ts";
import { legendaReel } from "../src/lib/reel-texto.ts";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-reels-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { getDb } = await import("../src/lib/db.ts");
const { achadoDoDiaParaReel, lerConfigPostsEspeciais } = await import("../src/lib/posts-especiais.ts");
after(() => {
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("mp4: moov antes do mdat (faststart), stco aponta para o primeiro quadro", () => {
  const quadros = [
    { dados: Buffer.from([0, 0, 0, 2, 0x65, 0xaa]), chave: true },
    { dados: Buffer.from([0, 0, 0, 2, 0x41, 0xbb]), chave: false },
    { dados: Buffer.from([0, 0, 0, 2, 0x41, 0xcc]), chave: false },
  ];
  const mp4 = montarMp4({ avcC: Buffer.from([1, 0x42, 0xe0, 0x28, 0xff, 0xe0, 0x00]), quadros, largura: 1080, altura: 1920, fps: 30 });
  assert.deepEqual(caixasDoTopo(mp4), ["ftyp", "moov", "mdat"]);
  const i = mp4.indexOf(Buffer.from("stco"));
  const deslocamento = mp4.readUInt32BE(i + 12);
  assert.deepEqual([...mp4.subarray(deslocamento, deslocamento + 6)], [0, 0, 0, 2, 0x65, 0xaa]);
  assert.throws(() => montarMp4({ avcC: Buffer.alloc(7), quadros: [quadros[1]], largura: 1080, altura: 1920, fps: 30 }), /quadro-chave/);
});

test("zoom vai de 1.00 a 1.08 sem pular", () => {
  assert.equal(zoomDoQuadro(0, 210), 1);
  assert.ok(Math.abs(zoomDoQuadro(209, 210) - 1.08) < 1e-9);
  for (let i = 1; i < 210; i++) assert.ok(zoomDoQuadro(i, 210) >= zoomDoQuadro(i - 1, 210));
});

test("legenda: minuscula no texto, sem travessao, preco de/por, chamada para o grupo e hashtags", () => {
  const l = legendaReel({ titulo: "Fone JBL Tune 520BT — Bluetooth", loja: "mercadolivre", preco: 199.9, preco_antigo: 349, desconto_pct: null, cupom: "PILA10" }, 3);
  assert.doesNotMatch(l, /—/);
  assert.match(l, /fone jbl tune 520bt/);
  assert.match(l, /de R\$ 349 por R\$ 199,90 \(43% off\) na mercado livre/);
  assert.match(l, /cupom: PILA10/);
  assert.match(l, /grupo do whats, link na bio/);
  assert.match(l, /#achadinhos .*#mercadolivre/);
  assert.doesNotMatch(l, /\n\n\n/);
  const semAntigo = legendaReel({ titulo: "Perfume X", loja: "amazon", preco: 89, preco_antigo: null, desconto_pct: null, cupom: null }, 0);
  assert.match(semAntigo, /por R\$ 89 na amazon/);
  assert.doesNotMatch(semAntigo, /cupom/);
});

test("reels vem ligado as 20h e a busca do achado roda no banco vazio", () => {
  const cfg = lerConfigPostsEspeciais();
  assert.equal(cfg.reels_ligado, true);
  assert.equal(cfg.reels_hora, "20:00");
  assert.deepEqual(cfg.reels_usados, []);
  assert.equal(achadoDoDiaParaReel([]), null);
});
