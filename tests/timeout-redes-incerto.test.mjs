// DP6-2112/P5-TIMEOUT: timeout ou 5xx no createPost em X, Threads e Facebook. O Buffer pode ter criado
// o post: exige UMA tentativa, estado 'incerto', saida da fila e nenhum reenvio na rodada seguinte.
// SIMULACAO: fetch falso (nenhuma rede), chave ficticia, banco temporario (PEGA_DADOS_DIR).
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-timeout-redes-"));
process.env.PEGA_DADOS_DIR = tmpDir;

let criados = 0; // pedidos createPost que chegaram ao "Buffer"
let resposta = "ok";
let ultimoTexto = ""; // texto do post principal pedido ao Buffer
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith("https://api.buffer.com")) throw new Error("rede desligada no teste");
  const { query = "", variables = {} } = JSON.parse(String(init.body || "{}"));
  if (!/createPost/.test(query)) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  criados++;
  ultimoTexto = variables.input?.text || "";
  if (resposta === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  if (resposta === "validacao") return json({ errors: [{ message: "campo invalido", extensions: { code: "BAD_USER_INPUT" } }] });
  if (typeof resposta === "number") return json({}, resposta);
  return json({ data: { createPost: { post: { id: `sim${criados}`, status: "sent" } } } });
};

const { getDb, gerarId, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { enviarDoGrupo } = await import("../src/lib/grupos.ts");
const { lerRegrasRedes, salvarRegrasRedes } = await import("../src/lib/regras-redes.ts");
const { tickPostsEspeciais, salvarConfigPostsEspeciais, lerConfigPostsEspeciais, previaCorreX } = await import("../src/lib/posts-especiais.ts");
after(() => {
  globalThis.fetch = fetchOriginal;
  try { getDb().close(); } catch { /* ok */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const db = getDb();
salvarConfigOperacao({ modo_teste: false, horario_inicio: "00:00", horario_fim: "23:59", limite_diario_envios: 1000, intervalo_envio_min: 0 });
salvarRegrasRedes({ ...lerRegrasRedes(), nivel: "personalizado", nota_min: 0, horario_inicio: "00:00", horario_fim: "23:59" });
const contas = (n) =>
  db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('buffer_contas', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(
    JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: `conta_${i + 1}`, nome: `Simulada ${i + 1}`, chave: `simulada_sem_valor_real_000${i}`, org: `orgSim0${i}`, criado_em: new Date().toISOString() })))
  );
const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
db.prepare("UPDATE marcas SET amazon_tag = 'simtag-20' WHERE id = ?").run(marca.id);

let n = 0;
function oferta() {
  const id = gerarId("ofr");
  const asin = `B0SIMTO${String(++n).padStart(3, "0")}`;
  db.prepare(
    `INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, cupom, status, exemplo, criado_em, imagem_url)
     VALUES (?, ?, ?, 'amazon', ?, ?, ?, 49.9, '', 'aprovada', 0, ?, 'https://m.media-amazon.com/images/I/sim.jpg')`
  ).run(id, marca.id, `Oferta Simulada ${asin}`, `https://www.amazon.com.br/dp/${asin}`, `https://www.amazon.com.br/dp/${asin}?tag=simtag-20`, `amazon:${asin}`, new Date().toISOString());
  return id;
}
function canal(rede) {
  const jid = `buffer:canalSim${String(++n).padStart(4, "0")}`;
  db.prepare(
    `INSERT INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
     VALUES (?, ?, ?, '', 'auto', 0, 1, ?, '', 0, 0, 0, '', '', 1)`
  ).run(jid, `${rede} simulado`, rede, new Date().toISOString());
  db.prepare("INSERT INTO configuracoes (chave, valor) VALUES ('buffer_apresentacao', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(JSON.stringify({ [jid.slice(7)]: "pulada" }));
  return jid;
}
function cenario(rede) {
  const jid = canal(rede);
  const id = oferta();
  const agora = new Date().toISOString();
  db.prepare("INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em) VALUES (?, ?, 'fila', '', 0, ?, ?)").run(jid, id, agora, agora);
  return {
    jid,
    id,
    envios: () => db.prepare("SELECT status FROM envios WHERE oferta_id = ? AND destino = ? ORDER BY rowid").all(id, jid).map((r) => r.status),
    fila: () => db.prepare("SELECT status FROM grupo_esteira WHERE jid = ? AND oferta_id = ?").get(jid, id)?.status,
  };
}

beforeEach(() => {
  contas(1);
  criados = 0;
  resposta = "ok";
  db.exec("DELETE FROM grupo_esteira; DELETE FROM envios; DELETE FROM grupos_auto; DELETE FROM ofertas;");
});

for (const rede of ["twitter", "threads", "facebook"]) {
  for (const falha of ["timeout", 503]) {
    test(`${rede} · ${falha}: uma tentativa, incerto, fora da fila, sem reenvio`, async () => {
      const c = cenario(rede);
      resposta = falha;
      await enviarDoGrupo(c.jid);
      const primeira = { criados, envios: c.envios(), fila: c.fila() };
      resposta = "ok"; // Buffer voltou: se a oferta ainda estiver na fila, sai de novo
      await enviarDoGrupo(c.jid);
      // Estado gravado, lido por outra conexao somente leitura: e o que a conciliacao encontraria
      const arq = db.prepare("PRAGMA database_list").all().find((x) => x.name === "main").file;
      const leitor = new DatabaseSync(arq, { readOnly: true });
      const incertos = leitor.prepare("SELECT oferta_id, criado_em, detalhe, mensagem FROM envios WHERE destino = ? AND status = 'incerto'").all(c.jid);
      const outroDestino = leitor.prepare("SELECT COUNT(*) AS n FROM envios WHERE destino <> ? AND status = 'incerto'").get(c.jid).n;
      const persistido = {
        envios: leitor.prepare("SELECT status FROM envios WHERE destino = ? ORDER BY rowid").all(c.jid).map((r) => r.status),
        fila: leitor.prepare("SELECT status FROM grupo_esteira WHERE jid = ? AND oferta_id = ?").get(c.jid, c.id)?.status,
      };
      leitor.close();
      console.log("AMOSTRA " + JSON.stringify({ rede, falha, tentativas: criados, ...persistido, incertos_no_destino: incertos.length, tem_hora: Boolean(incertos[0]?.criado_em), tem_link_na_mensagem: /https:\/\/\S+/.test(incertos[0]?.mensagem || ""), texto_igual_ao_enviado: incertos[0] ? incertos[0].mensagem === ultimoTexto : null, link_no_post_principal: incertos[0] ? /https:\/\//.test(ultimoTexto) : null }));
      assert.deepEqual(
        { primeira, segunda: { criados, envios: c.envios(), fila: c.fila() } },
        { primeira: { criados: 1, envios: ["incerto"], fila: "descartada" }, segunda: { criados: 1, envios: ["incerto"], fila: "descartada" } }
      );
      assert.deepEqual({ persistido, achados: incertos.map((x) => x.oferta_id), outroDestino }, { persistido: { envios: ["incerto"], fila: "descartada" }, achados: [c.id], outroDestino: 0 });
    });
  }
  for (const falha of [429, 401, "validacao"]) {
    test(`${rede} · ${falha}: erro definitivo, nunca incerto`, async () => {
      const c = cenario(rede);
      resposta = falha;
      await enviarDoGrupo(c.jid);
      assert.ok(criados >= 1);
      assert.deepEqual({ envios: c.envios(), fila: c.fila() }, { envios: ["erro"], fila: "fila" });
    });
  }
  test(`${rede} · sucesso: sai uma vez`, async () => {
    const c = cenario(rede);
    await enviarDoGrupo(c.jid);
    await enviarDoGrupo(c.jid);
    assert.deepEqual({ criados, envios: c.envios(), fila: c.fila() }, { criados: 1, envios: ["enviado"], fila: "enviada" });
  });
  test(`${rede} · timeout ao achar a conta, antes do createPost: nada criado, nao e incerto`, async () => {
    contas(2); // com 2 contas o canal e procurado na API, e essa consulta da timeout
    const c = cenario(rede);
    await enviarDoGrupo(c.jid);
    assert.deepEqual({ criados, envios: c.envios(), fila: c.fila() }, { criados: 0, envios: ["erro"], fila: "fila" });
  });
}

for (const falha of ["timeout", 503]) {
  test(`corre do X · ${falha}: uma tentativa, sem plano B nem repeticao no minuto seguinte`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-21T15:00:00Z") });
    const jid = canal("twitter");
    for (let i = 0; i < 4; i++) {
      db.prepare("INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, NULL, 'buffer', ?, 'enviado', '', ?, ?)").run(gerarId("env"), oferta(), jid, `oferta https://www.amazon.com.br/dp/B0SIM${i}?tag=simtag-20`, new Date().toISOString());
    }
    assert.ok(!("motivo" in previaCorreX()), "o cenario precisa ter corre para postar");
    resposta = falha;
    salvarConfigPostsEspeciais({ ...lerConfigPostsEspeciais(), corre_ligado: false, convite_ligado: false, reels_ligado: false, chamada_ligado: false, corre_x_ligado: true, corre_x_horario: "12:00" });
    db.prepare("UPDATE configuracoes SET valor = json_set(valor, '$.feitos', json('{}')) WHERE chave = 'posts_especiais'").run();
    await tickPostsEspeciais();
    const primeiroMinuto = criados;
    t.mock.timers.tick(60_000);
    await tickPostsEspeciais();
    assert.deepEqual({ primeiroMinuto, segundoMinuto: criados }, { primeiroMinuto: 1, segundoMinuto: 1 });
  });

  test(`chamada diaria do X · ${falha}: nao repete no minuto seguinte`, async (t) => {
    canal("twitter");
    // Hora fixa (meio-dia de Brasilia) para o teste nao depender do relogio
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-21T15:00:00Z") });
    salvarConfigPostsEspeciais({ ...lerConfigPostsEspeciais(), corre_ligado: false, convite_ligado: false, corre_x_ligado: false, reels_ligado: false, chamada_ligado: true, chamada_hora: "12:00" });
    db.prepare("UPDATE configuracoes SET valor = json_set(valor, '$.feitos', json('{}')) WHERE chave = 'posts_especiais'").run();
    resposta = falha;
    const n1 = await tickPostsEspeciais();
    assert.equal(criados, 1, JSON.stringify(n1));
    t.mock.timers.tick(60_000);
    await tickPostsEspeciais();
    assert.equal(criados, 1);
  });
}
