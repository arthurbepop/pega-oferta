// Segunda auditoria (Item 3): vigia.mjs alerta se nenhum envio status='enviado' ocorrer em 2h dentro de 07h-00h
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { avaliarSaude } from "../scripts/vigia.mjs";

test("Auditoria 2.3: vigia alerta se nenhum envio com sucesso ocorrer em 2h dentro de 07h-00h, sem falso positivo entre 07h e 09h", () => {
  // 14:00 BRT (17:00 UTC), ultimo envio ha 130 min -> ALERTA sem_envios_2h
  const t14h = new Date("2026-12-13T17:00:00.000Z");
  const parado = avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t14h.getTime() - 2 * 60_000).toISOString(),
    ultimoEnvioIso: new Date(t14h.getTime() - 130 * 60_000).toISOString(),
    agora: t14h,
  });
  assert.equal(parado.ok, false);
  assert.equal(parado.assinatura, "sem_envios_2h");

  // 14:00 BRT, ultimo envio ha 45 min -> OK
  const recente = avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t14h.getTime() - 2 * 60_000).toISOString(),
    ultimoEnvioIso: new Date(t14h.getTime() - 45 * 60_000).toISOString(),
    agora: t14h,
  });
  assert.equal(recente.ok, true);

  // 07:30 BRT (10:30 UTC), ultimo envio foi ontem as 23:50 -> NAO dispara falso positivo antes das 09:00
  const t0730 = new Date("2026-12-13T10:30:00.000Z");
  const manhaCedo = avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t0730.getTime() - 2 * 60_000).toISOString(),
    ultimoEnvioIso: "2026-12-13T02:50:00.000Z", // 23:50 BRT do dia anterior
    agora: t0730,
  });
  assert.equal(manhaCedo.ok, true, "entre 07h e 09h nao deve disparar falso positivo pelo descanso noturno");

  // 09:05 BRT (12:05 UTC), nenhum envio desde ontem -> ALERTA sem_envios_2h
  const t0905 = new Date("2026-12-13T12:05:00.000Z");
  const manhaParada = avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t0905.getTime() - 2 * 60_000).toISOString(),
    ultimoEnvioIso: "2026-12-13T02:50:00.000Z",
    agora: t0905,
  });
  assert.equal(manhaParada.ok, false);
  assert.equal(manhaParada.assinatura, "sem_envios_2h");

  // 03:00 BRT (06:00 UTC), fora da janela 07h-00h -> NAO alerta
  const t0300 = new Date("2026-12-13T06:00:00.000Z");
  const madrugada = avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t0300.getTime() - 60 * 60_000).toISOString(),
    ultimoEnvioIso: null,
    agora: t0300,
  });
  assert.equal(madrugada.ok, true);

  // Confirma consulta SQL em scripts/vigia.mjs filtrando status = 'enviado'
  const src = fs.readFileSync(path.resolve("scripts/vigia.mjs"), "utf8");
  assert.match(src, /FROM envios WHERE status = 'enviado'/i);
});
