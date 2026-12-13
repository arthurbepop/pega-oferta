// Vigia: um canal que falha em silencio (Threads sem autorizacao do Buffer, 12/12/2026) vira alerta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canaisComFalha, avaliarSaude } from "../scripts/vigia.mjs";

const erro = (destino, min) => ({ destino, nome: "Threads · doispilaofertas", status: "erro", detalhe: "O Buffer aceitou, mas a rede recusou o post.", criado_em: new Date(Date.now() - min * 60_000).toISOString() });
const ok = (destino, min) => ({ destino, nome: "X · doispilaofertas", status: "enviado", detalhe: "", criado_em: new Date(Date.now() - min * 60_000).toISOString() });

test("3 falhas seguidas no mesmo canal viram alerta, mesmo com outros canais saindo", () => {
  const envios = [erro("buffer:threads", 1), ok("buffer:x", 2), erro("buffer:threads", 30), ok("buffer:x", 31), erro("buffer:threads", 60)];
  const f = canaisComFalha(envios);
  assert.deepEqual(f.map((c) => c.destino), ["buffer:threads"]);
  const s = avaliarSaude({ painel: { ok: true }, whatsapp: { ok: true, conectado: true }, ultimaColetaIso: new Date().toISOString(), ultimoEnvioIso: new Date().toISOString(), canaisFalhando: f });
  assert.equal(s.ok, false);
  assert.match(s.problemas.join(" "), /Threads · doispilaofertas: 3 envios seguidos falharam/);
});

test("falha isolada (story do Instagram com erro desconhecido) nao alerta", () => {
  assert.deepEqual(canaisComFalha([erro("buffer:ig", 1), ok("buffer:ig", 30), ok("buffer:ig", 60)]), []);
  assert.deepEqual(canaisComFalha([erro("buffer:ig", 1), erro("buffer:ig", 30)]), [], "so 2 envios: ainda nao da para concluir");
});

test("canal que voltou a funcionar sai do alerta", () => {
  assert.deepEqual(canaisComFalha([ok("buffer:threads", 1), erro("buffer:threads", 30), erro("buffer:threads", 60), erro("buffer:threads", 90)]), []);
});
