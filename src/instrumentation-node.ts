import { tickPilotoAutomatico } from "./lib/automacao";
import { INTERVALO_LEITURA_BUG_MS } from "./lib/bug-alerta";
import { tickCanaisBugTelegram } from "./lib/coletor";
import { getDbGrupos, rodadaDeEnvios } from "./lib/grupos";
import { religarLinksSemLoja } from "./lib/religar-links";
import { tickPostsEspeciais } from "./lib/posts-especiais";
import { tickCuponsAuto } from "./lib/cupons-auto";
import { tickOperacaoRespostas } from "./lib/operacao-respostas";
import { aplicarAjustesAssincronos, aplicarAjustesUnicos } from "./lib/ajustes-unicos";
import { tickPrecoDaLoja } from "./lib/enriquecer-preco";
import { tickMonitorPrecos } from "./lib/monitor-precos";
import { tickRepostQueda } from "./lib/repost-queda";
import { tickRelatorioDiario } from "./lib/relatorio-diario";
import { tickRelatorioRetencaoSemanal } from "./lib/retencao-relatorio";

function logarErroJob(nome: string, err: unknown) {
  console.error(`[${nome}] falha:`, err instanceof Error ? err.message : String(err));
}

// Prepara grupos/nichos e liga as fontes por nicho na primeira vez
try {
  getDbGrupos();
} catch (err) {
  logarErroJob("boot-grupos", err);
}

// Fork: ajustes de configuracao combinados com o dono (rodam uma vez so)
try {
  const feitos = aplicarAjustesUnicos();
  if (feitos.length) console.log(`[ajustes] aplicados: ${feitos.join(", ")}`);
} catch (err) {
  logarErroJob("ajustes", err);
}

const g = globalThis as typeof globalThis & {
  __ajustesAsyncTimer?: ReturnType<typeof setTimeout>;
  __pilotoTimer?: ReturnType<typeof setInterval>;
  __bugTelegramTimer?: ReturnType<typeof setInterval>;
  __enviosTimer?: ReturnType<typeof setInterval>;
  __linksTimer?: ReturnType<typeof setInterval>;
  __postsTimer?: ReturnType<typeof setInterval>;
  __precoLojaTimer?: ReturnType<typeof setInterval>;
  __monitorPrecosTimer?: ReturnType<typeof setInterval>;
  __repostQuedaTimer?: ReturnType<typeof setInterval>;
};

// Os que precisam de rede rodam 1 minuto depois (WhatsApp e Telegram ja de pe)
if (!g.__ajustesAsyncTimer) {
  g.__ajustesAsyncTimer = setTimeout(() => {
    aplicarAjustesAssincronos()
      .then((n) => n.length && console.log(`[ajustes] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("ajustes-async", err));
  }, 60_000);
}

// Fork: preco "de" conferido na loja (Amazon; ML com o app) para ofertas que chegaram sem ele
if (!g.__precoLojaTimer) {
  g.__precoLojaTimer = setInterval(() => {
    tickPrecoDaLoja()
      .then((n) => n.length && console.log(`[preco-loja] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("preco-loja", err));
  }, 20_000);
}

// Historico robusto: leitura de mercado no catalogo do ML e "de" inflado corrigido (lib/monitor-precos)
if (!g.__monitorPrecosTimer) {
  g.__monitorPrecosTimer = setInterval(() => {
    tickMonitorPrecos()
      .then((n) => n.length && console.log(`[monitor-precos] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("monitor-precos", err));
  }, 60_000);
}

// Repost quando o preco cai: confere na loja o que saiu nas ultimas 48 h (lib/repost-queda)
if (!g.__repostQuedaTimer) {
  g.__repostQuedaTimer = setInterval(() => {
    tickRepostQueda()
      .then((n) => n.length && console.log(`[repost-queda] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("repost-queda", err));
  }, 5 * 60_000);
}

// Busca de ofertas: no ritmo que a pessoa configurou
if (!g.__pilotoTimer) {
  g.__pilotoTimer = setInterval(() => {
    tickPilotoAutomatico().catch((err) => logarErroJob("piloto", err));
  }, 30_000);
}

// Canais de BUG no Telegram (EconoMister / LaPromotion): leitura própria com recuo por canal,
// independente do intervalo do piloto automatico
if (!g.__bugTelegramTimer) {
  g.__bugTelegramTimer = setInterval(() => {
    tickCanaisBugTelegram().catch((err) => logarErroJob("bug-telegram", err));
  }, INTERVALO_LEITURA_BUG_MS);
}

// Envio: relogio proprio, cada grupo no ritmo dele (nao espera a busca terminar)
if (!g.__enviosTimer) {
  g.__enviosTimer = setInterval(() => {
    rodadaDeEnvios()
      .then((r) => {
        if (r.postadas) console.log(`[envios] ${r.notas.join(" | ")}`);
      })
      .catch((err) => logarErroJob("envios", err));
  }, 20_000);
}

// Ofertas que cairam por link (encurtador novo, vitrine do ML): tenta de novo e devolve pra esteira
if (!g.__linksTimer) {
  g.__linksTimer = setInterval(() => {
    religarLinksSemLoja().catch((err) => logarErroJob("links", err));
  }, 60_000);
}

// Fork: corre do dia e convite semanal nos grupos do WhatsApp e no Telegram
if (!g.__postsTimer) {
  g.__postsTimer = setInterval(() => {
    tickPostsEspeciais()
      .then((notas) => {
        if (notas.length) console.log(`[posts-especiais] ${notas.join(" | ")}`);
      })
      .catch((err) => logarErroJob("posts-especiais", err));
    tickCuponsAuto()
      .then((notas) => {
        if (notas.length) console.log(`[cupons] ${notas.join(" | ")}`);
      })
      .catch((err) => logarErroJob("cupons", err));
    tickRelatorioDiario()
      .then((n) => n.length && console.log(`[relatorio] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("relatorio", err));
    tickRelatorioRetencaoSemanal()
      .then((n) => n.length && console.log(`[retencao] ${n.join(" | ")}`))
      .catch((err) => logarErroJob("retencao", err));
    tickOperacaoRespostas()
      .then((notas) => {
        if (notas.length) console.log(`[operacao-respostas] ${notas.join(" | ")}`);
      })
      .catch((err) => logarErroJob("operacao-respostas", err));
  }, 60_000);
}
