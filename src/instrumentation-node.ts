import { tickPilotoAutomatico } from "./lib/automacao";
import { getDbGrupos, rodadaDeEnvios } from "./lib/grupos";
import { religarLinksSemLoja } from "./lib/religar-links";
import { tickPostsEspeciais } from "./lib/posts-especiais";
import { tickCuponsAuto } from "./lib/cupons-auto";
import { tickOperacaoRespostas } from "./lib/operacao-respostas";
import { aplicarAjustesAssincronos, aplicarAjustesUnicos } from "./lib/ajustes-unicos";
import { tickPrecoDaLoja } from "./lib/enriquecer-preco";
import { tickRelatorioDiario } from "./lib/relatorio-diario";

// Prepara grupos/nichos e liga as fontes por nicho na primeira vez
try {
  getDbGrupos();
} catch {
  /* banco ainda nao pronto: tenta no proximo uso */
}

// Fork: ajustes de configuracao combinados com o dono (rodam uma vez so)
try {
  const feitos = aplicarAjustesUnicos();
  if (feitos.length) console.log(`[ajustes] aplicados: ${feitos.join(", ")}`);
} catch {
  /* tenta de novo no proximo inicio */
}
// Os que precisam de rede rodam 1 minuto depois (WhatsApp e Telegram ja de pe)
setTimeout(() => {
  aplicarAjustesAssincronos()
    .then((n) => n.length && console.log(`[ajustes] ${n.join(" | ")}`))
    .catch(() => {});
}, 60_000);

const g = globalThis as typeof globalThis & {
  __pilotoTimer?: ReturnType<typeof setInterval>;
  __enviosTimer?: ReturnType<typeof setInterval>;
  __linksTimer?: ReturnType<typeof setInterval>;
  __postsTimer?: ReturnType<typeof setInterval>;
};

// Fork: preco "de" conferido na loja (Amazon; ML com o app) para ofertas que chegaram sem ele
const gp = globalThis as typeof globalThis & { __precoLojaTimer?: ReturnType<typeof setInterval> };
if (!gp.__precoLojaTimer) {
  gp.__precoLojaTimer = setInterval(() => {
    tickPrecoDaLoja()
      .then((n) => n.length && console.log(`[preco-loja] ${n.join(" | ")}`))
      .catch(() => {});
  }, 20_000);
}

// Busca de ofertas: no ritmo que a pessoa configurou
if (!g.__pilotoTimer) {
  g.__pilotoTimer = setInterval(() => {
    tickPilotoAutomatico().catch(() => {});
  }, 30_000);
}

// Envio: relogio proprio, cada grupo no ritmo dele (nao espera a busca terminar)
if (!g.__enviosTimer) {
  g.__enviosTimer = setInterval(() => {
    rodadaDeEnvios()
      .then((r) => {
        if (r.postadas) console.log(`[envios] ${r.notas.join(" | ")}`);
      })
      .catch(() => {});
  }, 20_000);
}

// Ofertas que cairam por link (encurtador novo, vitrine do ML): tenta de novo e devolve pra esteira
if (!g.__linksTimer) {
  g.__linksTimer = setInterval(() => {
    religarLinksSemLoja().catch(() => {});
  }, 60_000);
}

// Fork: corre do dia e convite semanal nos grupos do WhatsApp e no Telegram
if (!g.__postsTimer) {
  g.__postsTimer = setInterval(() => {
    tickPostsEspeciais()
      .then((notas) => {
        if (notas.length) console.log(`[posts-especiais] ${notas.join(" | ")}`);
      })
      .catch(() => {});
    tickCuponsAuto()
      .then((notas) => {
        if (notas.length) console.log(`[cupons] ${notas.join(" | ")}`);
      })
      .catch(() => {});
    tickRelatorioDiario()
      .then((n) => n.length && console.log(`[relatorio] ${n.join(" | ")}`))
      .catch(() => {});
    tickOperacaoRespostas()
      .then((notas) => {
        if (notas.length) console.log(`[operacao-respostas] ${notas.join(" | ")}`);
      })
      .catch(() => {});
  }, 60_000);
}
