// DP6-2112/P5-TIMEOUT: o envio 'incerto' sobrevive ao reinicio. O processo A recebe timeout/503 e encerra;
// o processo B (memoria vazia) reabre o MESMO banco temporario, com o Buffer ja respondendo, e roda a esteira.
// SIMULACAO: fetch falso (nenhuma rede), chave e canais ficticios. O proprio arquivo e reexecutado como A e B.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fase = process.env.SIM_FASE;
const CASOS = ["twitter", "threads", "facebook"].flatMap((rede) => ["timeout", 503].map((falha) => ({ rede, falha, jid: `buffer:canalSim_${rede}_${falha}`, id: `ofr_sim_${rede}_${falha}`, asin: `B0${rede.slice(0, 4).toUpperCase()}${falha === 503 ? "0503" : "TIME"}` })));

if (fase) {
  let criados = 0;
  let resposta = "ok";
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).startsWith("https://api.buffer.com") || !/createPost/.test(String(init.body))) throw new Error("rede desligada no teste");
    criados++;
    if (resposta === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (resposta === 503) return new Response("{}", { status: 503 });
    return new Response(JSON.stringify({ data: { createPost: { post: { id: `sim${criados}`, status: "sent" } } } }), { status: 200 });
  };
  const { getDb, salvarConfigOperacao } = await import("../src/lib/db.ts");
  const { enviarDoGrupo } = await import("../src/lib/grupos.ts");
  const { lerRegrasRedes, salvarRegrasRedes } = await import("../src/lib/regras-redes.ts");
  const db = getDb();
  const agora = new Date().toISOString();
  if (fase === "A") {
    salvarConfigOperacao({ modo_teste: false, horario_inicio: "00:00", horario_fim: "23:59", limite_diario_envios: 1000, intervalo_envio_min: 0 });
    salvarRegrasRedes({ ...lerRegrasRedes(), nivel: "personalizado", nota_min: 0, horario_inicio: "00:00", horario_fim: "23:59" });
    const cfg = db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
    cfg.run("buffer_contas", JSON.stringify([{ id: "conta_1", nome: "Simulada", chave: "simulada_sem_valor_real_0000", org: "orgSim01", criado_em: agora }]));
    cfg.run("buffer_apresentacao", JSON.stringify(Object.fromEntries(CASOS.map((c) => [c.jid.slice(7), "pulada"]))));
    const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
    db.prepare("UPDATE marcas SET amazon_tag = 'simtag-20' WHERE id = ?").run(marca.id);
    for (const c of CASOS) {
      db.prepare(
        `INSERT INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
         VALUES (?, 'simulado', ?, '', 'auto', 0, 1, ?, '', 0, 0, 0, '', '', 1)`
      ).run(c.jid, c.rede, agora);
    }
    for (const c of CASOS) {
      db.prepare(
        `INSERT INTO ofertas (id, marca_id, titulo, loja, url_original, url_afiliado, hash_dedup, preco, cupom, status, exemplo, criado_em, imagem_url)
         VALUES (?, ?, ?, 'amazon', ?, ?, ?, 49.9, '', 'aprovada', 0, ?, 'https://m.media-amazon.com/images/I/sim.jpg')`
      ).run(c.id, marca.id, `Oferta Simulada ${c.asin}`, `https://www.amazon.com.br/dp/${c.asin}`, `https://www.amazon.com.br/dp/${c.asin}?tag=simtag-20`, `amazon:${c.asin}`, agora);
      // Cada oferta so pertence ao proprio canal: nos outros ela ja nasce descartada
      for (const x of CASOS)
        db.prepare("INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em) VALUES (?, ?, ?, '', 0, ?, ?)").run(x.jid, c.id, x === c ? "fila" : "descartada", agora, agora);
    }
  }
  const estado = [];
  for (const c of CASOS) {
    const ler = () => db.prepare("SELECT status FROM envios WHERE destino = ? AND oferta_id = ? ORDER BY rowid").all(c.jid, c.id).map((r) => r.status);
    const fila = () => db.prepare("SELECT status FROM grupo_esteira WHERE jid = ? AND oferta_id = ?").get(c.jid, c.id)?.status;
    const localizados = db.prepare("SELECT oferta_id FROM envios WHERE destino = ? AND status = 'incerto'").all(c.jid).map((r) => r.oferta_id);
    const antes = { envios: ler(), fila: fila(), localizados };
    const inicio = criados;
    resposta = fase === "A" ? c.falha : "ok";
    await enviarDoGrupo(c.jid);
    const item = { caso: `${c.rede}/${c.falha}`, antes, pedidos: criados - inicio, envios: ler(), fila: fila() };
    if (fase === "B") {
      // Pior caso: a linha da fila some (limpeza). So o envio 'incerto' gravado segura a oferta
      db.prepare("DELETE FROM grupo_esteira WHERE jid = ? AND oferta_id = ?").run(c.jid, c.id);
      const p = criados;
      await enviarDoGrupo(c.jid);
      item.semFila = { pedidos: criados - p, envios: ler() };
    }
    estado.push(item);
  }
  db.close();
  fs.writeFileSync(process.env.SIM_SAIDA, JSON.stringify(estado));
} else {
  test("incerto sobrevive ao reinicio: localizavel por destino e sem nova tentativa", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-reinicio-"));
    try {
      const rodar = (f) => {
        const saida = path.join(dir, `saida-${f}.json`);
        const env = { ...process.env, PEGA_DADOS_DIR: dir, SIM_FASE: f, SIM_SAIDA: saida };
        delete env.NODE_TEST_CONTEXT;
        const r = spawnSync(process.execPath, ["--experimental-strip-types", "--import", "./tests/_register.mjs", fileURLToPath(import.meta.url)], { env, encoding: "utf8", timeout: 120_000 });
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(fs.readFileSync(saida, "utf8"));
      };
      const a = rodar("A");
      const b = rodar("B");
      a.forEach((x, i) => console.log("AMOSTRA " + JSON.stringify({ caso: x.caso, antes_do_reinicio: { tentativas: x.pedidos, envios: x.envios, fila: x.fila }, ao_reabrir: { envios: b[i].antes.envios, fila: b[i].antes.fila, incertos_no_destino: b[i].antes.localizados.length }, rodada_apos_reinicio: { novas_tentativas: b[i].pedidos, envios: b[i].envios, fila: b[i].fila }, sem_linha_na_fila: b[i].semFila })));
      a.forEach((x, i) => {
        assert.deepEqual([x.pedidos, x.envios, x.fila], [1, ["incerto"], "descartada"], x.caso);
        assert.deepEqual(b[i].antes, { envios: ["incerto"], fila: "descartada", localizados: [CASOS[i].id] }, x.caso);
        assert.deepEqual([b[i].pedidos, b[i].envios, b[i].fila], [0, ["incerto"], "descartada"], x.caso);
        assert.deepEqual(b[i].semFila, { pedidos: 0, envios: ["incerto"] }, x.caso);
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
