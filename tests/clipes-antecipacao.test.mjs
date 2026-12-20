// Clipes reais do gancho de antecipacao: so as previas do painel usam; o agendador segue sem clipe.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-clipes-"));
process.env.PEGA_DADOS_DIR = tmp;
delete process.env.PEXELS_API_KEY;
delete process.env.PIXABAY_API_KEY;
const { configClipes, escolherArquivoPexels, chaveQueFalta, clipeDoModelo, escolherClipe } = await import("../src/lib/clipes-antecipacao.ts");
const { MODELOS_AMOSTRA } = await import("../src/lib/reel-amostras.ts");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("cada modelo tem um clipe do Pixabay (o Pexels pausou chaves novas), com licenca comercial", () => {
  const c = configClipes();
  for (const m of MODELOS_AMOSTRA) {
    const lista = c.modelos[m];
    assert.ok(lista?.length, `sem clipe para ${m}`);
    assert.ok(lista.some((x) => x.base === "pixabay"), `${m} sem opcao do Pixabay`);
    for (const x of lista) {
      assert.ok(["pexels", "pixabay"].includes(x.base));
      assert.match(x.pagina, x.base === "pexels" ? /^https:\/\/www\.pexels\.com\/video\// : /^https:\/\/pixabay\.com\/videos\//);
      assert.ok(x.pagina.includes(String(x.numero)), `${m}: numero fora da pagina`);
      assert.ok(x.corte === null || x.corte > 0);
      assert.ok(x.desfecho && c.licencas[x.base]);
    }
  }
  assert.ok(c.intro >= 0.8 && c.intro <= 2 && c.outro >= 0.5 && c.outro <= 2);
});

test("vale o primeiro clipe cujo banco tem chave; o ja baixado ganha de todos", () => {
  const pex = { id: "a", base: "pexels" };
  const pix = { id: "b", base: "pixabay" };
  assert.deepEqual(escolherClipe([pex, pix], () => false), { motivo: "falta a chave PEXELS_API_KEY ou PIXABAY_API_KEY no .env" });
  process.env.PIXABAY_API_KEY = "x";
  assert.equal(escolherClipe([pex, pix], () => false), pix);
  assert.equal(escolherClipe([pex, pix], (c) => c.id === "a"), pex);
  delete process.env.PIXABAY_API_KEY;
});

test("do Pexels pega o mp4 mais perto de 1080p", () => {
  const link = escolherArquivoPexels([
    { link: "a", file_type: "video/mp4", width: 3840, height: 2160 },
    { link: "b", file_type: "video/mp4", width: 1080, height: 1920 },
    { link: "c", file_type: "video/mp4", width: 540, height: 960 },
    { link: "d", file_type: "video/webm", width: 1080, height: 1920 },
  ]);
  assert.equal(link, "b");
  assert.equal(escolherArquivoPexels([]), null);
});

test("sem chave no .env a previa sai sem clipe e diz qual chave falta", async () => {
  assert.equal(chaveQueFalta("pexels"), "PEXELS_API_KEY");
  assert.equal(chaveQueFalta("pixabay"), "PIXABAY_API_KEY");
  const r = await clipeDoModelo("top3");
  assert.deepEqual(r, { motivo: "falta a chave PEXELS_API_KEY ou PIXABAY_API_KEY no .env" });
});

test("clipe ja baixado vem do cache, com entrada ate o corte", async () => {
  const c = configClipes().modelos.setup.find((x) => x.corte);
  fs.mkdirSync(path.join(tmp, "clipes"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "clipes", `${c.id}.mp4`), Buffer.from("mp4"));
  const r = await clipeDoModelo("setup");
  assert.ok("clipe" in r);
  assert.equal(r.clipe.corte, c.corte);
  assert.ok(Math.abs(r.clipe.inicio + r.clipe.intro - c.corte) < 1e-9);
});

test("sem corte marcado, o motor acha o desfecho sozinho", async () => {
  const c = configClipes().modelos.shownota.find((x) => x.corte === null);
  assert.ok(c);
  fs.writeFileSync(path.join(tmp, "clipes", `${c.id}.mp4`), Buffer.from("mp4"));
  const r = await clipeDoModelo("shownota");
  assert.ok("clipe" in r);
  assert.equal(r.clipe.corte, 0);
  assert.ok(r.clipe.intro > 0);
  assert.match(fs.readFileSync("assets/reel/motor.js", "utf8"), /async function acharDesfecho/);
});

test("o agendador nao passa clipe: so as previas usam", () => {
  for (const f of ["src/lib/posts-especiais.ts", "src/lib/buffer.ts"]) {
    if (!fs.existsSync(f)) continue;
    assert.doesNotMatch(fs.readFileSync(f, "utf8"), /clipe/i, `${f} nao deveria usar clipe`);
  }
});
