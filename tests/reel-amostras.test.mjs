// Amostras narradas dos Reels (botao do painel): nada publicado, so arquivos da pasta de amostras.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-amostras-"));
process.env.PEGA_DADOS_DIR = tmp;
const { arquivoDeAmostra, estadoAmostras, pastaAmostras, MODELOS_AMOSTRA } = await import("../src/lib/reel-amostras.ts");
const { gerandoAmostrasReels } = await import("../src/lib/reel-trava.ts");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("os 6 modelos entram na rodada de amostras", () => {
  assert.deepEqual([...MODELOS_AMOSTRA].sort(), ["adivinha", "caroubarato", "raiox", "setup", "shownota", "top3"]);
  assert.equal(gerandoAmostrasReels(), false);
});

test("o painel so toca .mp4 de dentro da pasta de amostras", () => {
  const dir = path.join(pastaAmostras(), "2026-12-19_14h05");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "adivinha.mp4"), "x");
  assert.equal(arquivoDeAmostra("2026-12-19_14h05", "adivinha.mp4"), path.join(dir, "adivinha.mp4"));
  assert.equal(arquivoDeAmostra("..", "adivinha.mp4"), null);
  assert.equal(arquivoDeAmostra("2026-12-19_14h05", "../../segredo.mp4"), null);
  assert.equal(arquivoDeAmostra("2026-12-19_14h05", "resumo.json"), null);
  assert.equal(arquivoDeAmostra("2026-12-19_14h05", "top3.mp4"), null);
});

test("depois de reiniciar, o painel mostra a ultima rodada gravada", () => {
  const dir = path.join(pastaAmostras(), "2026-12-19_15h00");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "resumo.json"), JSON.stringify({ rodando: true, pasta: "2026-12-19_15h00", itens: [{ modelo: "adivinha", status: "ok", narracao: "ok" }] }));
  const e = estadoAmostras();
  assert.equal(e.pasta, "2026-12-19_15h00");
  assert.equal(e.rodando, false);
  assert.equal(e.itens[0].narracao, "ok");
});
