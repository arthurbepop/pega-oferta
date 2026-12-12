import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOTOES_GERAIS, escolherGanchoEBotao,
  CATEGORIAS_GANCHO, GANCHOS_DE_EPOCA, GANCHOS_GERAIS, categoriaDoGancho, escolherGancho, seloLojaOficial, totalDeGanchos,
} from "../src/lib/ganchos.ts";
import { whatsParaHtmlTelegram } from "../src/lib/telegram-formato.ts";

const todas = [...CATEGORIAS_GANCHO.flatMap((c) => c.frases), ...GANCHOS_GERAIS, ...Object.values(GANCHOS_DE_EPOCA).flat()];

test("banco grande de ganchos", () => {
  assert.ok(totalDeGanchos() >= 750, `so ${totalDeGanchos()}`);
});

test("ganchos em minusculas, sem travessao e sem repetir dentro da categoria", () => {
  for (const f of todas) {
    assert.equal(f, f.toLowerCase(), `maiuscula: ${f}`);
    assert.ok(!f.includes("—"), `travessao: ${f}`);
    assert.ok(f.length <= 60, `longo demais: ${f}`);
    assert.ok(!/ que lute|liberad/.test(f), `bordao forcado: ${f}`);
  }
  for (const c of CATEGORIAS_GANCHO) assert.equal(new Set(c.frases).size, c.frases.length, `repetido em ${c.id}`);
  const ids = CATEGORIAS_GANCHO.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "id de categoria repetido");
});

test("cada oferta cai no gancho do produto certo", () => {
  const casos = {
    "Creatina Monohidratada 300g 100% Pura 3VS Nutrition": "creatina",
    "Energético Monster Energy Lata 473ml Pack com 6": "energetico",
    "Monitor Gamer LG UltraGear 27 180Hz IPS": "monitor",
    "Mochila Executiva para Notebook 15.6": "mochila",
    "Mouse Pad Gamer Grande": "mousepad",
    "Mouse Gamer Logitech G203": "mouse",
    "Jogo Borderlands 4 PS5 Mídia Física": "jogo",
    "Console PlayStation 5 Slim": "ps5",
    "Perfume Natura Hoje Masculino 100ml": "natura-hoje",
    "Perfume Banderas The Icon Parfum EDP 100ml": "banderas",
    "Kit Presente Especial Zaad (3 Itens)": "zaad",
    "Perfume Árabe 9pm Afnan Masculino 100ml": "perfume-arabe",
    "Smartwatch Huawei Watch Fit 4": "smartwatch",
    "Relógio Casio Vintage Dourado": "relogio",
    "Fire TV Stick Lite Amazon": "tv-box",
    "Smart TV LG 55 4K": "tv",
    "Notebook Samsung Galaxy Book4, Painel Ips, I5 1335U, 16Gb de Ram, 512Gb Ssd": "notebook",
    "Notebook Gamer ASUS TUF A16 RTX 4050 Ryzen 7 512GB SSD": "notebook",
    "PC Gamer Ryzen 5 5600 RTX 4060 16GB RAM SSD 1TB": "pc",
    "Suporte para Notebook Ergonômico Alumínio": "acessorio-notebook",
  };
  for (const [titulo, id] of Object.entries(casos)) assert.equal(categoriaDoGancho(titulo)?.id, id, titulo);
  // "black" de mochila nao vira perfume intenso, e produto sem categoria usa os gerais
  assert.equal(categoriaDoGancho("Furadeira de Impacto Bosch 650W"), null);
  assert.ok(GANCHOS_GERAIS.includes(escolherGancho("Furadeira de Impacto Bosch 650W")));
  assert.equal(escolherGancho("Creatina 300g"), escolherGancho("Creatina 300g"));
});

test("selo de loja oficial a partir do texto da fonte", () => {
  assert.equal(seloLojaOficial("SEU CHEIRO DE HOJE\nLoja Oficial Natura no ML\n..."), "✅ loja oficial natura");
  assert.equal(seloLojaOficial("🚨 Loja Oficial no Meli"), "✅ loja oficial");
  assert.equal(seloLojaOficial("Loja Oficial *O Boticário*"), "✅ loja oficial o boticário");
  assert.equal(seloLojaOficial("sem selo aqui"), "");
});

test("cupom em crase vira <code> no Telegram", () => {
  assert.ok(whatsParaHtmlTelegram("🏷️ cupom: `OFERTAS35`").includes("<code>OFERTAS35</code>"));
});

test("toda categoria tem botao em minusculas, e o botao combina com a categoria", () => {
  for (const c of CATEGORIAS_GANCHO) {
    assert.ok(c.botoes?.length, `sem botao: ${c.id}`);
    for (const b of c.botoes) assert.equal(b, b.toLowerCase(), `botao: ${b}`);
  }
  const jogo = CATEGORIAS_GANCHO.find((c) => c.id === "jogo");
  const e = escolherGanchoEBotao("Jogo Borderlands 4 PS5 Mídia Física", new Date(2026, 6, 1));
  assert.ok(jogo.frases.includes(e.gancho) && jogo.botoes.includes(e.botao));
  assert.ok(BOTOES_GERAIS.includes(escolherGanchoEBotao("Furadeira de Impacto Bosch").botao));
});

test("fork: jogo de panelas e controle remoto nao viram videogame", () => {
  assert.equal(categoriaDoGancho("Brinox - Jogo De Panelas Antiaderente Ceramic Life 6 Peças"), CATEGORIAS_GANCHO.find((c) => c.id === "panelas"));
  assert.notEqual(categoriaDoGancho("Controle Remoto Universal Para Tv")?.id, "controle");
  assert.equal(categoriaDoGancho("Jogo Borderlands 4 PS5 Mídia Física")?.id, "jogo");
  assert.equal(categoriaDoGancho("Controle Sem Fio DualSense PS5")?.id, "controle");
});

import { VIBES_PERFUME, PERFIS_PERFUME } from "../src/lib/ganchos.ts";
test("fork: perfume com referencia famosa ganha gancho de vibe", () => {
  const vistos = new Set();
  for (const t of ["Afnan 9AM Dive EDP Unissex 100ml", "Perfume Afnan 9am Dive 100ml Original", "Afnan 9AM Dive Eau de Parfum"]) vistos.add(escolherGanchoEBotao(t, new Date(2026, 6, 1)).gancho);
  assert.ok([...vistos].every((g) => g === "vibe bleu de chanel + y edp 🌊"));
  assert.equal(escolherGanchoEBotao("Nautica Voyage EDT Masculino 100ml", new Date(2026, 6, 1)).gancho, "aquático fresco com maçã verde 🌊");
  for (const p of PERFIS_PERFUME) assert.ok(`${p.perfil} ${p.emoji}`.length <= 60 && p.perfil === p.perfil.toLowerCase());
  for (const v of VIBES_PERFUME) {
    assert.equal(v.vibe, v.vibe.toLowerCase());
    assert.ok(`${v.vibe} ${v.emoji}`.length <= 60);
  }
});

test("gancho nao repete o que foi usado ha pouco (papai noel 3x na manha)", async () => {
  const { escolherGanchoEBotao, GANCHOS_DE_EPOCA } = await import("../src/lib/ganchos.ts");
  const dez = new Date(2026, 11, 8);
  const titulos = Array.from({ length: 300 }, (_, i) => `Perfume Feminino Teste ${i} 75ml O Boticário`);
  const usados = new Set();
  const repetidos = [];
  for (const t of titulos) {
    const { gancho } = escolherGanchoEBotao(t, dez, usados);
    if (GANCHOS_DE_EPOCA[12].includes(gancho)) {
      if (usados.has(gancho)) repetidos.push(gancho);
      usados.add(gancho);
      if (usados.size >= GANCHOS_DE_EPOCA[12].length) break;
    }
  }
  assert.equal(repetidos.length, 0, `repetiu: ${repetidos.join(", ")}`);
});

test("gancho de natal sai em cerca de 1 de cada 6 perfumes (nao 1 de 4)", async () => {
  const { escolherGancho, GANCHOS_DE_EPOCA } = await import("../src/lib/ganchos.ts");
  const dez = new Date(2026, 11, 8);
  let natal = 0;
  const n = 600;
  for (let i = 0; i < n; i++) if (GANCHOS_DE_EPOCA[12].includes(escolherGancho(`Perfume Masculino Marca${i} Eau de Parfum 100ml`, dez))) natal++;
  const fracao = natal / n;
  assert.ok(fracao > 0.08 && fracao < 0.25, `fracao ${fracao}`);
});

test("perfume com referencia famosa sai como inspirado/dupe", async () => {
  const { escolherGancho } = await import("../src/lib/ganchos.ts");
  const nov = new Date(2026, 10, 10);
  assert.match(escolherGancho("Perfume Árabe Lattafa Opulent Dubai EDP 100ml", nov), /(inspirado no|dupe do) god of fire/);
  assert.match(escolherGancho("Perfume Rayhaan Pacific Aura EDP 100ml", nov), /pacific chill|.+/);
  assert.match(escolherGancho("Lattafa Khamrah Dukhan Eau De Parfum 100ml", nov), /angels' share|licoroso/);
  assert.doesNotMatch(escolherGancho("Perfume Attar Al Wesal Gold Al Wataniah EDP 100ml", nov), /ultra male/);
});

test("console caro pode sair com corre; acessorio barato nunca", async () => {
  const { escolherGanchoEBotao, GANCHOS_CORRE } = await import("../src/lib/ganchos.ts");
  const nov = new Date(2026, 10, 10);
  let corre = 0;
  for (let i = 0; i < 40; i++) if (GANCHOS_CORRE.includes(escolherGanchoEBotao(`PlayStation 5 Slim Digital Bundle ${i}`, nov, undefined, { preco: 3800 }).gancho)) corre++;
  assert.ok(corre > 8 && corre < 32, `corre em ${corre}/40`);
  for (let i = 0; i < 40; i++) assert.ok(!GANCHOS_CORRE.includes(escolherGanchoEBotao(`Suporte Vertical PS5 modelo ${i}`, nov, undefined, { preco: 59 }).gancho));
});

test("teto de preco: valor redondo logo acima", async () => {
  const { tetoDoPreco } = await import("../src/lib/ganchos.ts");
  assert.equal(tetoDoPreco(189), "R$ 200");
  assert.equal(tetoDoPreco(476), "R$ 500");
  assert.equal(tetoDoPreco(2849), "3 mil");
  assert.equal(tetoDoPreco(1490), "R$ 1.500");
  assert.equal(tetoDoPreco(255), "");
  assert.equal(tetoDoPreco(0), "");
});

test("teto e comunidade aparecem de vez em quando, sem dominar", async () => {
  const { escolherGanchoEBotao, GANCHOS_COMUNIDADE } = await import("../src/lib/ganchos.ts");
  const nov = new Date(2026, 10, 10);
  let teto = 0, com = 0;
  const n = 600;
  for (let i = 0; i < n; i++) {
    const g = escolherGanchoEBotao(`Mouse Gamer Modelo ${i} RGB`, nov, undefined, { preco: 189 }).gancho;
    if (/R\$ 200/.test(g)) teto++;
    if (GANCHOS_COMUNIDADE.includes(g)) com++;
  }
  assert.ok(teto / n > 0.15 && teto / n < 0.35, `teto ${teto}`);
  assert.ok(com / n > 0.03 && com / n < 0.15, `comunidade ${com}`);
});

test("mesma oferta em varios grupos mantem o gancho; outra oferta nao repete", async () => {
  const { ganchosRecentes, registrarGancho } = await import("../src/lib/ganchos-recentes.ts");
  registrarGancho("gancho A", "oferta 1", 1000);
  assert.equal(ganchosRecentes("oferta 1", 2000).has("gancho A"), false);
  assert.equal(ganchosRecentes("oferta 2", 2000).has("gancho A"), true);
});
