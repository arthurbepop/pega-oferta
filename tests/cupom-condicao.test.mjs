// Cupom nunca sai sem condicao de uso (13/12/2026: "cupom no shopee: R$ 100 off" postado sem minimo).
// 1) O minimo e lido nos jeitos que as fontes escrevem (abreviado, barra, sem R$, "gastando", "+R$")
// 2) "sem minimo" explicito vira condicao
// 3) Sem condicao reconhecida, o cupom e descartado em silencio (nao e postado nem avisado)
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-cupom-condicao-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { analisarCupomGeral, temCondicaoDeUso, textoCupom, textoAvisoCupom } = await import("../src/lib/cupom-geral.ts");
const { getDb, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { receberPostDeCupom, tickCuponsAuto } = await import("../src/lib/cupons-auto.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("minimo escrito de jeitos que escapavam", () => {
  const casos = [
    ["Cupom Shopee R$ 100 OFF | Mín. R$ 1.299", 1299],
    ["🎟️ CUPOM SHOPEE R$100 OFF / R$1.299", 1299],
    ["Cupom de R$ 100 off nas compras de 1299 na Shopee", 1299],
    ["Cupom Shopee R$ 100 OFF gastando R$ 999", 999],
    ["Cupom Shopee R$ 100 OFF\nPedido mín: R$ 1.300", 1300],
    ["Cupom Shopee R$ 100 OFF para compras +R$ 899", 899],
    ["Cupom Shopee R$ 100 OFF min R$ 799", 799],
    ["Cupom Shopee R$ 100 OFF em compras acima de 1.499,00", 1499],
    ["Cupom R$ 60 OFF no Mercado Livre (mínimo R$ 399)", 399],
  ];
  for (const [texto, minimo] of casos) {
    const c = analisarCupomGeral(texto);
    assert.ok(c, `deveria ler cupom: ${texto}`);
    assert.equal(c.minimo, minimo, `minimo errado em: ${texto}`);
    assert.equal(temCondicaoDeUso(c), true, texto);
  }
});

test("'em 5 min' continua sendo horario, nao minimo", () => {
  const c = analisarCupomGeral("Cupom 40% Mercado Livre em 5 min! prepara o carrinho");
  assert.equal(c.minimo, null);
  assert.equal(c.em_minutos, 5);
});

test("sem minimo explicito vira condicao e aparece no texto", () => {
  for (const texto of [
    "Cupom Shopee R$ 20 OFF sem valor mínimo",
    "Cupom Shopee R$ 20 OFF sem mínimo",
    "Cupom R$ 15 OFF na Shopee em qualquer valor de compra",
  ]) {
    const c = analisarCupomGeral(texto);
    assert.equal(c.sem_minimo, true, texto);
    assert.equal(temCondicaoDeUso(c), true, texto);
    assert.match(textoCupom(c, "https://s.shopee.com.br/x"), /sem valor mínimo/);
    assert.match(textoAvisoCupom(c, "20:00"), /sem valor mínimo/);
  }
});

test("percentual com teto ou categoria conta como condicao", () => {
  assert.equal(temCondicaoDeUso(analisarCupomGeral("Cupom 20% OFF no Mercado Livre limitado a R$ 50")), true);
  assert.equal(temCondicaoDeUso(analisarCupomGeral("Cupom Shopee R$ 30 OFF em eletrônicos")), true);
});

test("cupom sem nenhuma condicao nao tem condicao de uso", () => {
  const c = analisarCupomGeral("CUPOM SHOPEE R$ 100 OFF\nativa direto na página\nhttps://s.shopee.com.br/9AQwC95SoJ");
  assert.ok(c);
  assert.equal(c.minimo, null);
  assert.equal(temCondicaoDeUso(c), false);
});

function prepararBanco() {
  const db = getDb();
  salvarConfigOperacao({ modo_teste: true, horario_inicio: "00:00", horario_fim: "23:59", limite_diario: 200, intervalo_segundos: 0 });
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  db.prepare("UPDATE marcas SET shopee_id = '18300000000' WHERE id = ?").run(marca.id);
  db.prepare("INSERT OR REPLACE INTO configuracoes (chave, valor) VALUES ('cupom_padrao', ?)").run(
    JSON.stringify({ linksLojas: { shopee: "https://shopee.com.br/m/cupom" } })
  );
  db.prepare(
    `INSERT OR REPLACE INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
     VALUES ('120363000111@g.us', 'Grupo Teste', 'principal', '', 'auto', 10, 1, ?, '', 0, 0, 5, '', '', 1)`
  ).run(new Date().toISOString());
  return db;
}

test("cupom sem condicao e descartado e nao e postado", async () => {
  const db = prepararBanco();
  const era = await receberPostDeCupom("CUPOM SHOPEE R$ 100 OFF\nativa direto na página\nhttps://s.shopee.com.br/9AQwC95SoJ", "Telegram teste");
  assert.equal(era, true, "continua sendo reconhecido como cupom (nao vira oferta)");
  const linha = db.prepare("SELECT status, detalhe, postado_em, dados FROM cupons_auto ORDER BY criado_em DESC LIMIT 1").get();
  assert.equal(linha.status, "ignorado");
  assert.equal(linha.detalhe, "sem condicao de uso");
  assert.equal(linha.postado_em, null);
  assert.match(JSON.parse(linha.dados).texto, /R\$ 100 OFF/, "texto original guardado para virar caso de teste");
});

test("cupom agendado antigo sem condicao tambem nao sai na hora de liberar", async () => {
  const db = prepararBanco();
  const dados = { loja: "shopee", codigo: "", percentual: null, valor_off: 100, teto: null, minimo: null, hora: null, em_minutos: null, na_pagina: true, categoria: null };
  db.prepare(
    `INSERT INTO cupons_auto (id, chave, loja, codigo, dados, fonte, libera_em, status, detalhe, criado_em)
     VALUES ('cpa_sem_cond', 'shopee::100:::', 'shopee', '', ?, 'Telegram', ?, 'agendado', '', ?)`
  ).run(JSON.stringify(dados), new Date(Date.now() - 60_000).toISOString(), new Date().toISOString());
  await tickCuponsAuto();
  const linha = db.prepare("SELECT status, detalhe, postado_em FROM cupons_auto WHERE id = 'cpa_sem_cond'").get();
  assert.equal(linha.status, "ignorado");
  assert.equal(linha.detalhe, "sem condicao de uso");
  assert.equal(linha.postado_em, null);
});

test("mesmo cupom chegando depois com condicao (outra fonte) sai normalmente", async () => {
  const db = prepararBanco();
  db.prepare("DELETE FROM cupons_auto").run();
  await receberPostDeCupom("CUPOM SHOPEE R$ 80 OFF ativa na pagina https://s.shopee.com.br/abc", "fonte A");
  await receberPostDeCupom("Cupom Shopee R$ 80 OFF acima de R$ 599 https://s.shopee.com.br/abc", "fonte B");
  const linhas = db.prepare("SELECT status, detalhe, fonte FROM cupons_auto ORDER BY fonte").all();
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].detalhe, "sem condicao de uso");
  assert.equal(linhas[1].status, "postado", `com condicao deveria sair (detalhe=${linhas[1].detalhe})`);
});

test("textos reais do banco (13/12/2026) que saiam sem condicao", () => {
  const fraguas = analisarCupomGeral("Novo Cupom Mercado Livre\n\n🏷 12% OFF em R$ 129, Limite de R$ 50 OFF: PARABABYS");
  assert.equal(fraguas.percentual, 12);
  assert.equal(fraguas.minimo, 129);
  assert.equal(fraguas.teto, 50);
  assert.equal(temCondicaoDeUso(fraguas), true);

  const semEspaco = analisarCupomGeral("Novo Cupom Mercado Livre\n\n🏷 10% OFF em R$ 129, Limite de R$ 50OFF: EQUILIBRIOML");
  assert.equal(semEspaco.minimo, 129);
  assert.equal(semEspaco.teto, 50);

  const todoSite = analisarCupomGeral("*CUPOM DE R$40 OFF EM TODO SITE*\n\n🎟️ RESGATE PARA PODER USAR A PARTIR DA MEIA NOITE\nhttps://meli.la/2Bwnv2K");
  assert.equal(todoSite.categoria, "todo o site");
  assert.equal(temCondicaoDeUso(todoSite), true);

  // A propria fonte nao escreveu condicao nenhuma: nao da para saber, nao sai
  const semNada = analisarCupomGeral("🔥 Próximo Cupom 20% OFF Mercado Livre\n\n⚠️ Resgate agora e use MEIA-NOITE\n\n1. Entre no APP do Meli aqui: https://meli.la/33zrdJu");
  assert.equal(temCondicaoDeUso(semNada), false);
});
