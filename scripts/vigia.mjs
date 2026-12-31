/**
 * Vigia independente do pega-oferta (executa a cada 5 min via Agendador de Tarefas, fora do bot).
 *
 * Checa:
 *  1. Painel em 127.0.0.1:3000 (/api/v1/status com segredo interno)
 *  2. WhatsApp em 127.0.0.1:4320 (/status -> estado === "conectado")
 *  3. Coleta ativa no SQLite (ultima_coleta < 15 min) dentro da janela 07h-00h no fuso PEGA_FUSO
 *  4. Link curto abrindo pela internet (tunel ir.doispila.me)
 *
 * Alerta no Telegram operacional na falha e na recuperacao (lendo bot/chat direto do SQLite
 * em modo read-only, funcionando mesmo quando o bot esta completamente morto).
 * Anti-spam: guarda estado em `dados/vigia-estado.json` e nao repete o mesmo alerta a cada 5 min.
 *
 * Uso:
 *   node scripts/vigia.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseDataNoFuso, relogioNoFuso } from "../src/lib/fuso.ts";
import { checarTunel, TUNEL_NOME } from "./tunel.mjs";

const APP_URL = (process.env.APP_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const WA_URL = (process.env.WHATSAPP_URL || "http://127.0.0.1:4320").replace(/\/+$/, "");
export const MAX_ATRASO_COLETA_MIN = 15;
export const MAX_ATRASO_ENVIO_MIN = 120;
export const HORA_INICIO_JANELA_COLETA = 7; // 07:00 - 00:00 (23:59)

export function dentroDaJanelaDeColeta(agora = new Date()) {
  const { h } = relogioNoFuso(agora);
  return h >= HORA_INICIO_JANELA_COLETA; // 07..23 (00..06 fica fora)
}

/**
 * Avalia os 3 sinais vitais do sistema de forma pura e deterministica.
 * Retorna `assinatura` estavel (sem minutos variaveis) para impedir alertas repetidos a cada 5 min.
 */
/** Falhas seguidas no mesmo canal (ex.: Buffer perdeu a autorizacao do Threads) que viram alerta. */
export const FALHAS_SEGUIDAS_ALERTA = 3;

/**
 * Canais cujos ultimos envios falharam todos (o resto do bot pode estar saindo normal, por isso o
 * "sem envios ha 2h" nao pega). `envios`: [{ destino, nome, status, detalhe, criado_em }] mais recentes primeiro.
 */
export function canaisComFalha(envios, minimo = FALHAS_SEGUIDAS_ALERTA) {
  const porDestino = new Map();
  for (const e of envios || []) {
    const lista = porDestino.get(e.destino) || [];
    if (lista.length < minimo) lista.push(e);
    porDestino.set(e.destino, lista);
  }
  const falhando = [];
  for (const [destino, lista] of porDestino) {
    if (lista.length >= minimo && lista.every((e) => e.status === "erro")) {
      falhando.push({ destino, nome: lista[0].nome || destino, detalhe: String(lista[0].detalhe || "").slice(0, 160) });
    }
  }
  return falhando.sort((a, b) => a.destino.localeCompare(b.destino));
}

export function avaliarSaude({ painel, whatsapp, ultimaColetaIso, ultimoEnvioIso, canaisFalhando = [], tunel, agora = new Date() }) {
  const chaves = [];
  const problemas = [];

  if (!painel?.ok) {
    chaves.push("painel_3000");
    problemas.push(`Painel :3000 fora do ar (${painel?.detalhe || "sem resposta"})`);
  }

  if (!whatsapp?.ok || !whatsapp?.conectado) {
    chaves.push("whatsapp_4320");
    problemas.push(`WhatsApp :4320 desconectado (estado=${whatsapp?.estado || "offline"})`);
  }

  // Com o painel fora o link tambem nao abre: um alerta so, o do painel
  if (tunel && !tunel.ok && painel?.ok) {
    chaves.push("link_curto");
    problemas.push(`Links dos posts não abrem (${tunel.detalhe || "sem resposta"})`);
  }

  if (dentroDaJanelaDeColeta(agora)) {
    const ts = ultimaColetaIso ? Date.parse(ultimaColetaIso) : NaN;
    if (!Number.isFinite(ts)) {
      chaves.push("coleta_parada");
      problemas.push("Coleta parada (nenhuma ultima_coleta registrada)");
    } else {
      const atrasoMin = Math.floor((agora.getTime() - ts) / 60_000);
      if (atrasoMin >= MAX_ATRASO_COLETA_MIN) {
        chaves.push("coleta_parada");
        problemas.push(`Coleta parada há ${atrasoMin} min (limite ${MAX_ATRASO_COLETA_MIN} min)`);
      }
    }

    if (ultimoEnvioIso !== undefined) {
      const { dia } = relogioNoFuso(agora);
      const hhIni = String(HORA_INICIO_JANELA_COLETA).padStart(2, "0");
      const inicioJanelaMs = Date.parse(parseDataNoFuso(`${dia} ${hhIni}:00:00`));
      const envioTs = ultimoEnvioIso ? Date.parse(ultimoEnvioIso) : NaN;
      const refMs = Number.isFinite(envioTs) ? Math.max(envioTs, inicioJanelaMs) : inicioJanelaMs;
      const semEnvioMin = Math.floor((agora.getTime() - refMs) / 60_000);
      if (semEnvioMin >= MAX_ATRASO_ENVIO_MIN) {
        chaves.push("sem_envios_2h");
        const detalhe = Number.isFinite(envioTs)
          ? `Nenhum envio com sucesso há ${Math.floor((agora.getTime() - envioTs) / 60_000)} min (limite 2h)`
          : "Nenhum envio com sucesso nas últimas 2h dentro da janela 07h–00h";
        problemas.push(detalhe);
      }
    }
  }

  for (const c of canaisFalhando) {
    chaves.push(`canal_falhando:${c.destino}`);
    problemas.push(`${c.nome}: ${FALHAS_SEGUIDAS_ALERTA} envios seguidos falharam (${c.detalhe || "sem detalhe"})`);
  }

  chaves.sort();
  return {
    ok: chaves.length === 0,
    assinatura: chaves.join("|"),
    problemas,
  };
}

function formatarDuracao(ms) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${h}h${String(resto).padStart(2, "0")}` : `${h}h`;
}

/**
 * Maquina de estados anti-spam do vigia:
 * - ok -> falha: envia alerta
 * - falha -> mesma assinatura: silencia (nao repete a cada 5 min)
 * - falha -> nova assinatura (outro servico caiu ou recuperou parcialmente): envia alerta atualizado
 * - falha -> ok: envia aviso de recuperacao
 * - ok -> ok: silencia
 */
export function decidirNotificacaoVigia(estadoAnterior, avaliacao, agora = new Date()) {
  const agoraIso = agora.toISOString();
  const estavaEmAlerta = estadoAnterior?.status === "alerta";

  if (avaliacao.ok) {
    const proximoEstado = {
      status: "ok",
      assinatura: "",
      problemas: [],
      desde: "",
      ultimo_alerta_em: estadoAnterior?.ultimo_alerta_em || "",
      checado_em: agoraIso,
    };
    if (estavaEmAlerta) {
      const duracao = estadoAnterior.desde ? formatarDuracao(agora.getTime() - Date.parse(estadoAnterior.desde)) : "";
      const mensagem = [
        "✅ Vigia Pega-Oferta: tudo voltou ao normal.",
        duracao ? `• Tempo fora: ${duracao}` : null,
        "• Painel :3000 OK | WhatsApp :4320 conectado | Coleta ativa",
      ]
        .filter(Boolean)
        .join("\n");
      return { acao: "recuperacao", mensagem, proximoEstado };
    }
    return { acao: "silenciar", mensagem: "", proximoEstado };
  }

  const mesmaFalha = estavaEmAlerta && estadoAnterior.assinatura === avaliacao.assinatura;
  const desde = estavaEmAlerta && estadoAnterior.desde ? estadoAnterior.desde : agoraIso;

  if (mesmaFalha) {
    return {
      acao: "silenciar",
      mensagem: "",
      proximoEstado: {
        ...estadoAnterior,
        problemas: avaliacao.problemas,
        checado_em: agoraIso,
      },
    };
  }

  const proximoEstado = {
    status: "alerta",
    assinatura: avaliacao.assinatura,
    problemas: avaliacao.problemas,
    desde,
    ultimo_alerta_em: agoraIso,
    checado_em: agoraIso,
  };
  const mensagem = [
    "🚨 Vigia Pega-Oferta: problema detectado!",
    ...avaliacao.problemas.map((p) => `• ${p}`),
  ].join("\n");

  return { acao: "alerta", mensagem, proximoEstado };
}

function lerEstado(caminho) {
  try {
    if (!fs.existsSync(caminho)) return null;
    return JSON.parse(fs.readFileSync(caminho, "utf8"));
  } catch {
    return null;
  }
}

function gravarEstadoAtomico(caminho, estado) {
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  const tmp = `${caminho}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(estado, null, 2), "utf8");
  fs.renameSync(tmp, caminho);
}

function lerSegredoInterno(dadosDir) {
  const doEnv = (process.env.PEGA_SEGREDO_INTERNO || "").trim();
  if (doEnv) return doEnv;
  const arq = path.join(dadosDir, "segredo-interno");
  return fs.existsSync(arq) ? fs.readFileSync(arq, "utf8").trim() : "";
}

function lerDadosSqlite(dbPath) {
  if (!fs.existsSync(dbPath)) {
    return { ultimaColetaIso: null, ultimoEnvioIso: null, canaisFalhando: [], telegram: { token: "", chatId: "" } };
  }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    let ultimaColetaIso = null;
    try {
      const row = db.prepare("SELECT MAX(ultima_coleta) AS u FROM fontes WHERE ativa = 1").get();
      ultimaColetaIso = row?.u || null;
    } catch {
      /* tabela ausente */
    }
    let ultimoEnvioIso = null;
    try {
      const row = db.prepare("SELECT MAX(criado_em) AS u FROM envios WHERE status = 'enviado'").get();
      ultimoEnvioIso = row?.u || null;
    } catch {
      /* tabela ausente */
    }
    let token = "";
    let chatId = "";
    try {
      const bot = db
        .prepare("SELECT token FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1")
        .get();
      token = String(bot?.token || "").trim();
      const cfg = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'operacao_respostas'").get();
      if (cfg?.valor) {
        const parsed = JSON.parse(cfg.valor);
        chatId = String(parsed?.chat_id || "").trim();
      }
    } catch {
      /* sem telegram operacional */
    }
    let canaisFalhando = [];
    try {
      const desde = new Date(Date.now() - 3 * 3600_000).toISOString();
      const envios = db
        .prepare(
          `SELECT e.destino, COALESCE(g.nome, e.destino) AS nome, e.status, e.detalhe, e.criado_em
             FROM envios e LEFT JOIN grupos_auto g ON g.jid = e.destino
            WHERE e.criado_em >= ? AND e.status IN ('enviado', 'erro') AND e.canal != 'sistema'
            ORDER BY e.criado_em DESC LIMIT 500`
        )
        .all(desde);
      canaisFalhando = canaisComFalha(envios);
    } catch {
      /* tabela ausente */
    }
    return { ultimaColetaIso, ultimoEnvioIso, canaisFalhando, telegram: { token, chatId } };
  } finally {
    db.close();
  }
}

async function checarPainel(segredo) {
  try {
    const res = await fetch(`${APP_URL}/api/v1/status`, {
      headers: segredo ? { "x-pega-segredo": segredo } : {},
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, detalhe: `HTTP ${res.status}` };
    return { ok: true, detalhe: "OK" };
  } catch (err) {
    return { ok: false, detalhe: err instanceof Error ? err.message : String(err) };
  }
}

async function checarWhatsapp(segredo) {
  try {
    const res = await fetch(`${WA_URL}/status`, {
      headers: segredo ? { "x-whatsapp-token": segredo } : {},
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ok: false, conectado: false, estado: `HTTP ${res.status}` };
    const d = await res.json().catch(() => ({}));
    const estado = String(d?.estado || "desconhecido");
    return { ok: true, conectado: estado === "conectado", estado };
  } catch (err) {
    return { ok: false, conectado: false, estado: err instanceof Error ? err.message : "offline" };
  }
}

async function enviarTelegram(tg, texto) {
  if (!tg?.token || !tg?.chatId) return { ok: false, motivo: "Telegram operacional nao configurado" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: tg.chatId, text: texto }),
      signal: AbortSignal.timeout(10_000),
    });
    const d = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && d?.ok), motivo: d?.description || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

export async function executarVigia({
  raiz = process.cwd(),
  dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados"),
  agora = new Date(),
  naoEnviarTelegram = process.argv.includes("--sem-telegram"),
} = {}) {
  const dbPath = path.join(dadosDir, "pega-oferta.db");
  const estadoPath = path.join(dadosDir, "vigia-estado.json");
  const segredo = lerSegredoInterno(dadosDir);

  // Reinicio/deploy em andamento: o bot fica fora por ~1 min de proposito, nao e queda
  if (fs.existsSync(path.join(dadosDir, "backups", ".reinicio-agendado.lock"))) {
    console.log(`[${agora.toISOString()}] [vigia] reinicio em andamento, checagem pulada`);
    return { avaliacao: null, decisao: { acao: "nada" }, telegramOk: true };
  }

  const [painel, whatsapp, tunel] = await Promise.all([
    checarPainel(segredo),
    checarWhatsapp(segredo),
    !TUNEL_NOME || TUNEL_NOME === "desligado" ? undefined : checarTunel(),
  ]);
  const { ultimaColetaIso, ultimoEnvioIso, canaisFalhando, telegram } = lerDadosSqlite(dbPath);

  const avaliacao = avaliarSaude({ painel, whatsapp, ultimaColetaIso, ultimoEnvioIso, canaisFalhando, tunel, agora });
  const anterior = lerEstado(estadoPath);
  const decisao = decidirNotificacaoVigia(anterior, avaliacao, agora);

  if ((decisao.acao === "alerta" || decisao.acao === "recuperacao") && !naoEnviarTelegram) {
    const env = await enviarTelegram(telegram, decisao.mensagem);
    if (!env.ok) {
      console.error(`[vigia] Falha ao enviar ${decisao.acao} no Telegram: ${env.motivo}`);
      // Nao grava estado como alertado se o alerta nao saiu (tenta novamente em 5 min)
      if (decisao.acao === "alerta") return { avaliacao, decisao, telegramOk: false };
    }
  }

  gravarEstadoAtomico(estadoPath, decisao.proximoEstado);
  const carimbo = agora.toISOString();
  console.log(
    `[${carimbo}] [vigia] status=${decisao.proximoEstado.status} acao=${decisao.acao}` +
      (avaliacao.problemas.length ? ` problemas="${avaliacao.problemas.join(" | ")}"` : "")
  );
  return { avaliacao, decisao, telegramOk: true };
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  executarVigia()
    .catch((err) => {
      console.error("[vigia] ERRO:", err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    })
    .finally(async () => {
      // Tarefas sem janela (uma vez so): nada de cmd piscando na tela a cada 5 min
      try {
        const { ocultarJanelas } = await import("./ocultar-janelas.mjs");
        ocultarJanelas();
      } catch (err) {
        console.error("[vigia] janelas:", err instanceof Error ? err.message : String(err));
      }
      // Linha de producao do minidoc: supervisor isolado (fila, retomada, alertas). Falha aqui nunca afeta o bot.
      try {
        const { supervisionarMinidoc } = await import("./minidoc-supervisor.mjs");
        await supervisionarMinidoc();
      } catch (err) {
        console.error("[vigia] minidoc:", err instanceof Error ? err.message : String(err));
      }
      // Deploy automatico: commit novo na main do GitHub vai para producao sozinho
      try {
        const { verificarDeploy } = await import("./deploy-auto.mjs");
        verificarDeploy();
      } catch (err) {
        console.error("[vigia] deploy-auto:", err instanceof Error ? err.message : String(err));
      }
    });
}
