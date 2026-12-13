// Fase 5 (Item 4): Vigia independente (5 min) — :3000, :4320, ultima_coleta < 15min (07h-00h), anti-spam e recuperacao
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("Fase 5.4: avaliarSaude checa :3000, :4320 conectado e ultima_coleta < 15min apenas dentro de 07h-00h", async () => {
  const vigia = await import("../scripts/vigia.mjs");
  assert.equal(typeof vigia.avaliarSaude, "function");
  assert.equal(typeof vigia.decidirNotificacaoVigia, "function");

  // 14:00 BRT (17:00 UTC) = dentro da janela 07h-00h
  const dentroJanela = new Date("2026-12-13T17:00:00.000Z");
  // 03:00 BRT (06:00 UTC) = fora da janela 07h-00h
  const madrugada = new Date("2026-12-13T06:00:00.000Z");

  // Tudo OK dentro da janela (coleta ha 5 min)
  const ok = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(dentroJanela.getTime() - 5 * 60_000).toISOString(),
    agora: dentroJanela,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.problemas.length, 0);

  // Coleta ha 20 min dentro da janela -> falha
  const coletaParada = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(dentroJanela.getTime() - 20 * 60_000).toISOString(),
    agora: dentroJanela,
  });
  assert.equal(coletaParada.ok, false);
  assert.equal(coletaParada.assinatura, "coleta_parada");

  // Coleta ha 20 min de madrugada (03:00 BRT) -> NAO alerta (fora da janela 07h-00h)
  const madrugadaOk = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(madrugada.getTime() - 20 * 60_000).toISOString(),
    agora: madrugada,
  });
  assert.equal(madrugadaOk.ok, true);

  // Painel fora + WhatsApp desconectado de madrugada -> ALERTA mesmo de madrugada!
  const quedaMadrugada = vigia.avaliarSaude({
    painel: { ok: false, detalhe: "ECONNREFUSED" },
    whatsapp: { ok: true, conectado: false, estado: "desconectado" },
    ultimaColetaIso: new Date(madrugada.getTime() - 5 * 60_000).toISOString(),
    agora: madrugada,
  });
  assert.equal(quedaMadrugada.ok, false);
  assert.equal(quedaMadrugada.assinatura, "painel_3000|whatsapp_4320");
});

test("Fase 5.4: anti-spam nao repete mesmo alerta a cada 5 min e envia 1 aviso na recuperacao", async () => {
  const vigia = await import("../scripts/vigia.mjs");
  const t0 = new Date("2026-12-13T17:00:00.000Z");
  const t5 = new Date("2026-12-13T17:05:00.000Z");
  const t10 = new Date("2026-12-13T17:10:00.000Z");
  const t15 = new Date("2026-12-13T17:15:00.000Z");

  const falha1 = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t0.getTime() - 16 * 60_000).toISOString(),
    agora: t0,
  });

  // 1) Primeira falha: alerta!
  const d1 = vigia.decidirNotificacaoVigia(null, falha1, t0);
  assert.equal(d1.acao, "alerta");
  assert.match(d1.mensagem, /Coleta parada/i);

  // 2) 5 min depois, mesma falha (agora ha 21 min): SILENCIA (sem repetir a cada 5 min)!
  const falha2 = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t0.getTime() - 16 * 60_000).toISOString(),
    agora: t5,
  });
  const d2 = vigia.decidirNotificacaoVigia(d1.proximoEstado, falha2, t5);
  assert.equal(d2.acao, "silenciar");

  // 3) 10 min depois, caiu tambem o WhatsApp (assinatura mudou): ALERTA atualizado!
  const falha3 = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: false, conectado: false, estado: "offline" },
    ultimaColetaIso: new Date(t0.getTime() - 16 * 60_000).toISOString(),
    agora: t10,
  });
  const d3 = vigia.decidirNotificacaoVigia(d2.proximoEstado, falha3, t10);
  assert.equal(d3.acao, "alerta");
  assert.match(d3.mensagem, /WhatsApp/i);

  // 4) 15 min depois, tudo voltou ao normal: RECUPERACAO!
  const ok = vigia.avaliarSaude({
    painel: { ok: true },
    whatsapp: { ok: true, conectado: true, estado: "conectado" },
    ultimaColetaIso: new Date(t15.getTime() - 1 * 60_000).toISOString(),
    agora: t15,
  });
  const d4 = vigia.decidirNotificacaoVigia(d3.proximoEstado, ok, t15);
  assert.equal(d4.acao, "recuperacao");
  assert.match(d4.mensagem, /normal|recuperad/i);

  // 5) 5 min depois continua OK: nada a notificar
  const d5 = vigia.decidirNotificacaoVigia(d4.proximoEstado, ok, new Date(t15.getTime() + 5 * 60_000));
  assert.equal(d5.acao, "silenciar");
});

test("Fase 5.4: instalar-tarefas-windows.ps1 define PegaOferta-Bot (producao), BackupDiario (03:00) e Vigia (5 min)", () => {
  const ps1 = fs.readFileSync(path.resolve("scripts/instalar-tarefas-windows.ps1"), "utf8");
  assert.match(ps1, /PegaOferta-Bot/);
  assert.match(ps1, /npm run producao/);
  assert.match(ps1, /PegaOferta-BackupDiario/);
  assert.match(ps1, /03:00/);
  assert.match(ps1, /PegaOferta-Vigia/);
  assert.match(ps1, /scripts\/vigia\.mjs|scripts\\vigia\.mjs/);
});
