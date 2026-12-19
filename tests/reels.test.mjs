// Reels do achado do dia: motion graphics montado sem ffmpeg, legenda pesquisavel, ligado as 20h.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { montarMp4, caixasDoTopo } from "../src/lib/mp4-simples.ts";
import { zoomDoQuadro } from "../src/lib/reel-video.ts";
import { legendaReel } from "../src/lib/reel-texto.ts";
import { montarRoteiro } from "../src/lib/reel-roteiro.ts";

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

test("legenda: produto + promoção + loja na primeira frase, sem travessao, 3 a 5 hashtags", () => {
  const l = legendaReel({ titulo: "Fone JBL Tune 520BT — Bluetooth", loja: "mercadolivre", preco: 199.9, preco_antigo: 349, desconto_pct: null, cupom: "pila10" }, 3);
  const [primeira] = l.split("\n");
  assert.match(primeira, /^fone jbl tune 520bt - bluetooth em promoção na mercado livre: de R\$ 349 por R\$ 199,90 \(43% off\)\.$/);
  assert.doesNotMatch(l, /—/);
  assert.match(l, /cupom PILA10/);
  assert.match(l, /link da bio/);
  assert.match(l, /manda pra quem vive caçando desconto/);
  const tags = l.split("\n").at(-1).split(" ");
  assert.ok(tags.length >= 3 && tags.length <= 5 && tags.every((t) => t.startsWith("#")));
  assert.doesNotMatch(l, /\n\n\n/);
  const semAntigo = legendaReel({ titulo: "Perfume X", loja: "amazon", preco: 89, preco_antigo: null, desconto_pct: null, cupom: null }, 0);
  assert.match(semAntigo, /^perfume x em promoção na amazon: por R\$ 89\./);
  assert.doesNotMatch(semAntigo, /cupom/);
});

test("roteiro: gancho verdadeiro, selo pelo desconto, prova com cupom ou urgencia, capa no preco", () => {
  const base = { titulo: "Perfume Bleu Eau de Parfum Masculino 100ml Original Lacrado e Mais Coisas Longas", loja: "amazon", preco: 349.9, preco_antigo: 629, desconto_pct: null, cupom: null };
  const r = montarRoteiro(base, 1);
  assert.equal(r.pct, 44);
  assert.equal(r.economia, 279);
  assert.equal(r.seloGancho, "ta-valendo");
  assert.equal(r.prova.tipo, "urgencia");
  assert.ok(r.titulo.length <= 60 && r.titulo === r.titulo.toLowerCase());
  assert.ok(r.capaMs > 10_000 && r.capaMs < 12_000, "capa depois do preco bater (~11s, video de ~19s)");
  // ~19s: animacao na velocidade real + pausas (scripts/trilha-reels.py monta a trilha nessa duracao)
  assert.ok(r.segundos > 18 && r.segundos < 20);
  for (let i = 0; i < 6; i++) for (const t of montarRoteiro(base, i).gancho) assert.doesNotMatch(t, /—/);
  assert.equal(montarRoteiro({ ...base, preco: 300, preco_antigo: 700 }, 0).seloGancho, "achadao");
  const c = montarRoteiro({ ...base, cupom: " pila10 " }, 0);
  assert.deepEqual(c.prova, { tipo: "cupom", codigo: "PILA10", selo: "cupom" });
  const semPreco = montarRoteiro({ ...base, preco_antigo: null }, 0);
  assert.equal(semPreco.pct, 0);
  assert.deepEqual(semPreco.gancho, ["adivinha o", "achado de hoje"]);
  assert.match(r.gancho[1], /44%/, "a pergunta ja traz o desconto real");
});

test("mp4 com audio AAC: duas faixas, esds com o ASC, stco do audio depois do video", () => {
  const quadros = [{ dados: Buffer.from([0, 0, 0, 2, 0x65, 0xaa]), chave: true }];
  const audio = { asc: Buffer.from([0x11, 0x90]), quadros: [Buffer.from([1, 2, 3]), Buffer.from([4, 5])], taxa: 48000, canais: 2 };
  const mp4 = montarMp4({ avcC: Buffer.from([1, 0x42, 0xe0, 0x28, 0xff, 0xe0, 0x00]), quadros, largura: 1080, altura: 1920, fps: 30, audio });
  assert.deepEqual(caixasDoTopo(mp4), ["ftyp", "moov", "mdat"]);
  assert.equal(mp4.toString("latin1").split("trak").length - 1, 2);
  assert.ok(mp4.includes(Buffer.from([0x05, 0x80, 0x80, 0x80, 0x02, 0x11, 0x90])), "ASC dentro do esds");
  const ultimoStco = mp4.lastIndexOf(Buffer.from("stco"));
  const off = mp4.readUInt32BE(ultimoStco + 12);
  assert.deepEqual([...mp4.subarray(off, off + 5)], [1, 2, 3, 4, 5]);
});

test("reels vem ligado as 20h e a busca do achado roda no banco vazio", () => {
  const cfg = lerConfigPostsEspeciais();
  assert.equal(cfg.reels_ligado, true);
  assert.equal(cfg.reels_hora, "20:00");
  assert.deepEqual(cfg.reels_usados, []);
  assert.equal(cfg.reels_amostra, "");
  assert.equal(achadoDoDiaParaReel([]), null);
});

test("navegador: no Windows procura Chrome, Edge e Brave tambem sem as variaveis de ambiente", async () => {
  const { caminhosDoNavegador } = await import("../src/lib/navegador-local.ts");
  const semEnv = caminhosDoNavegador("msedge", "win32", {});
  assert.ok(semEnv.includes("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"));
  const brave = caminhosDoNavegador("brave", "win32", { LOCALAPPDATA: "C:\\Users\\A\\AppData\\Local" });
  assert.ok(brave.includes("C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"));
  assert.ok(brave.includes("C:\\Users\\A\\AppData\\Local\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"));
  assert.deepEqual(caminhosDoNavegador("firefox", "win32", {}), []);
});

test("nome do produto na tela: curto, sem reticencias e sem palavra de enfeite", async () => {
  const { nomeCurto } = await import("../src/lib/reel-roteiro.ts");
  assert.equal(nomeCurto("Carolina Herrera Bad Boy Extreme EDP Masculino 50ml"), "carolina herrera bad boy extreme edp 50ml");
  assert.equal(nomeCurto("Fone de Ouvido Bluetooth JBL Tune 520BT, Azul, Sem Fio - Original com Garantia"), "fone de ouvido bluetooth jbl tune 520bt");
  assert.equal(nomeCurto("Air Fryer Mondial 4L Preta 1500W 127V | Promoção"), "air fryer mondial 4l preta 1500w 127v");
  for (const t of ["Smartphone Samsung Galaxy A55 5G 256GB 8GB RAM Câmera Tripla de 50MP Tela 6.6 Azul Escuro", "Kit 3 Camisetas Básicas Masculinas Algodão Premium (P ao GG) Envio Imediato"]) {
    const n = nomeCurto(t);
    assert.ok(n.length <= 42, n);
    assert.doesNotMatch(n, /…|\.\.\.|\s(de|com|e)$/);
  }
});

test("trilha pronta: as duas versoes (com e sem o 'de R$') viram quadros AAC-LC 48 kHz estereo de ~19s", async () => {
  const { lerAdts } = await import("../src/lib/reel-video.ts");
  for (const nome of ["trilha-com-de.aac", "trilha-sem-de.aac"]) {
    const a = lerAdts(fs.readFileSync(path.join("assets", "reel", nome)));
    assert.equal(a.taxa, 48000);
    assert.equal(a.canais, 2);
    assert.deepEqual([...a.asc], [0x11, 0x90]);
    const segundos = (a.quadros.length * 1024) / a.taxa;
    assert.ok(segundos > 18.9 && segundos < 19.4, `${nome}: ${segundos}s`);
  }
  assert.throws(() => lerAdts(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])), /inválida/);
});

test("top 3: roteiro de 21s com os 3 lugares, legenda com a lista e trilha de 21s", async () => {
  const { montarRoteiroTop3 } = await import("../src/lib/reel-roteiro.ts");
  const { legendaTop3 } = await import("../src/lib/reel-texto.ts");
  const { lerAdts } = await import("../src/lib/reel-video.ts");
  const ofertas = [
    { titulo: "Fone JBL Tune 520BT Bluetooth Sem Fio", loja: "amazon", preco: 189.9, preco_antigo: 349, desconto_pct: null, cupom: null },
    { titulo: "Perfume Bad Boy Extreme EDP 50ml", loja: "mercadolivre", preco: 364.9, preco_antigo: 659, desconto_pct: null, cupom: null },
    { titulo: "Mouse Gamer Logitech G203", loja: "shopee", preco: 99.9, preco_antigo: null, desconto_pct: 20, cupom: null },
  ];
  const r = montarRoteiroTop3(ofertas);
  assert.equal(r.modelo, "top3");
  assert.equal(r.segundos, 21);
  assert.equal(r.itens.length, 3);
  assert.equal(r.itens[0].pct, 46);
  assert.equal(r.itens[2].precoAntigo, null);
  assert.ok(r.capaMs > 16_000 && r.capaMs < 21_000);
  assert.throws(() => montarRoteiroTop3(ofertas.slice(0, 2)));
  const l = legendaTop3(ofertas, 1);
  assert.match(l.split("\n")[0], /top 3 promoções de hoje/);
  assert.match(l, /1º fone jbl/);
  assert.match(l, /3º mouse gamer/);
  assert.doesNotMatch(l, /[—–]/);
  const tags = l.match(/#\S+/g) || [];
  assert.ok(tags.length >= 3 && tags.length <= 5);
  const a = lerAdts(fs.readFileSync(new URL("../assets/reel/trilha-top3.aac", import.meta.url)));
  const s = (a.quadros.length * 1024) / a.taxa;
  assert.ok(s > 20.8 && s < 21.3, `duracao ${s}`);
});

test("modelo do dia: top 3 na quarta e no domingo so com 3 ofertas", async () => {
  const { modeloDoReel, ofertasDoDiaParaReel } = await import("../src/lib/posts-especiais.ts");
  assert.equal(modeloDoReel(3, 3), "top3");
  assert.equal(modeloDoReel(0, 5), "top3");
  assert.equal(modeloDoReel(3, 2), "adivinha");
  assert.equal(modeloDoReel(1, 3), "adivinha");
  assert.deepEqual(ofertasDoDiaParaReel([], 3), []);
});
