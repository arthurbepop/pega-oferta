// Pauta do dia (ponte OpenBot -> agendador dos Reels). Banco temporario: nunca toca dados/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-pauta-"));
process.env.PEGA_DADOS_DIR = tmpDir;
const { getDb } = await import("../src/lib/db.ts");
const P = await import("../src/lib/pauta.ts");
// Windows pode manter o banco aberto ate o processo sair: limpeza best-effort, nunca derruba o teste.
after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {} });

const HOJE = "2026-12-20";
const AGORA = new Date("2026-12-20T13:00:00-03:00");
const HORAS = ["12:00", "18:00"];

test("validacao: horario fora da grade, modelo novo e dia passado sao recusados", () => {
  assert.equal(P.validarNovaPauta({ horario: "20:00", oferta_id: "o1", modelo: "adivinha" }, HORAS, HOJE, AGORA).ok, false);
  const novo = P.validarNovaPauta({ horario: "18:00", oferta_id: "o1", modelo: "danca-do-pilinha" }, HORAS, HOJE, AGORA);
  assert.equal(novo.ok, false);
  assert.match(novo.erro, /arthur/);
  assert.equal(P.validarNovaPauta({ horario: "18:00", oferta_id: "o1", modelo: "adivinha", dia: "2026-12-19" }, HORAS, HOJE, AGORA).ok, false);
});

test("validacao: limpa texto, padrao vale ate 1h depois do horario", () => {
  const v = P.validarNovaPauta({ horario: "18:00", oferta_id: " o1 ", modelo: "raiox", gancho: "esse preço\n tá certo?", agente: "diretor" }, HORAS, HOJE, AGORA);
  assert.equal(v.ok, true);
  assert.equal(v.campos.gancho, "esse preço tá certo?");
  assert.equal(v.campos.oferta_id, "o1");
  assert.equal(v.campos.valida_ate, new Date("2026-12-20T19:00:00-03:00").toISOString());
});

test("avaliacao: vencida, de outro dia ou oferta fora dos filtros cai no fluxo atual", () => {
  const ok = { estado: "aprovada", dia: HOJE, oferta_id: "o1", valida_ate: "2026-12-20T22:00:00Z" };
  assert.equal(P.avaliarPauta(ok, [{ id: "o1" }], HOJE, AGORA).usar, true);
  assert.equal(P.avaliarPauta({ ...ok, valida_ate: "2026-12-20T10:00:00Z" }, [{ id: "o1" }], HOJE, AGORA).usar, false);
  assert.equal(P.avaliarPauta({ ...ok, dia: "2026-12-19" }, [{ id: "o1" }], HOJE, AGORA).usar, false);
  assert.equal(P.avaliarPauta(ok, [{ id: "o2" }], HOJE, AGORA).usar, false);
  assert.equal(P.avaliarPauta(null, [{ id: "o1" }], HOJE, AGORA).usar, false);
});

test("simulacao (padrao) registra e nao muda o video; ativo usa uma vez so", () => {
  getDb();
  assert.equal(P.lerModoPauta(), "simulacao");
  const agora = new Date();
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
  const valida = new Date(agora.getTime() + 3600_000).toISOString();
  const nova = (id) => P.criarPauta({ dia: hoje, horario: "18:00", rede: "tiktok", oferta_id: id, modelo: "adivinha", gancho: "g", agente: "diretor", experimento: "e1", origem: "", referencia: "", valida_ate: valida }, "teste");
  const a = nova("o1");
  assert.equal(P.pautaParaVideo("tiktok", "18:00", hoje, [{ id: "o1" }], agora), null);
  assert.equal(P.listarPautas(hoje).find((x) => x.id === a.id).estado, "simulada");

  P.definirModoPauta("ativo");
  const b = nova("o1");
  const r = P.pautaParaVideo("tiktok", "18:00", hoje, [{ id: "o1" }], agora);
  assert.equal(r.pauta.id, b.id);
  assert.equal(P.pautaParaVideo("tiktok", "18:00", hoje, [{ id: "o1" }], agora), null, "a mesma pauta nao gera dois videos");
  P.registrarResultadoPauta(b.id, true, { modelo: "adivinha" });
  assert.match(P.listarPautas(hoje).find((x) => x.id === b.id).resultado, /publicado_em/);

  const c = nova("sumiu");
  assert.equal(P.pautaParaVideo("tiktok", "18:00", hoje, [{ id: "o1" }], agora), null);
  assert.equal(P.listarPautas(hoje).find((x) => x.id === c.id).estado, "invalida");

  P.definirModoPauta("desligado");
  nova("o1");
  assert.equal(P.pautaParaVideo("tiktok", "18:00", hoje, [{ id: "o1" }], agora), null);
});

test("nova pauta no mesmo horario substitui a anterior", () => {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const valida = new Date(Date.now() + 3600_000).toISOString();
  const base = { dia: hoje, horario: "12:00", rede: "tiktok", modelo: "adivinha", gancho: "", agente: "", experimento: "", origem: "", referencia: "", valida_ate: valida };
  const x = P.criarPauta({ ...base, oferta_id: "a" }, "t");
  P.criarPauta({ ...base, oferta_id: "b" }, "t");
  const lista = P.listarPautas(hoje).filter((p) => p.horario === "12:00");
  assert.equal(lista.find((p) => p.id === x.id).estado, "invalida");
  assert.equal(lista.filter((p) => p.estado === "aprovada").length, 1);
});
