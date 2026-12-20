/**
 * Amostras narradas dos 6 modelos de Reels/TikTok, geradas no PC com a ElevenLabs e salvas numa
 * pasta (dados/amostras-reels/AAAA-MM-DD_HHhMM). Nada e publicado: serve para conferir abertura,
 * ritmo e sincronia da voz antes de ir pro ar. Usa as mesmas ofertas e o mesmo caminho do agendador
 * (versao TikTok, com o "doispila.me" no fim), entao a amostra e o video que sairia hoje.
 */
import fs from "node:fs";
import path from "node:path";
import { criticarReel } from "./reel-critica";
import { definirSerieDoReel, montarSerie, type ModeloReel } from "./reel-serie";
import { gerarReel, gerarReelRaioX, gerarReelSetup, gerarReelShowNota, gerarReelTop3, type VideoReel } from "./reel-video";
import { lerConfigPostsEspeciais, ofertasDoDiaParaReel, pecasDoSetupParaReel } from "./posts-especiais";
import { ofertaParaRaioX } from "./raiox";
import { relogioNoFuso } from "./fuso";
import { marcarAmostrasRodando } from "./reel-trava";
import { clipeDoModelo } from "./clipes-antecipacao";
import type { ClipeAntecipacao } from "./reel-video";

export const MODELOS_AMOSTRA: ModeloReel[] = ["adivinha", "top3", "setup", "raiox", "caroubarato", "shownota"];

export interface ItemAmostra {
  modelo: ModeloReel;
  arquivo?: string;
  /** "ok", ou o motivo de nao ter gerado (sem oferta, erro). */
  status: string;
  /** "ok" ou o motivo de ter saido sem voz. */
  narracao?: string;
  voz?: string;
  segundos?: number;
  bytes?: number;
  critica?: string;
  titulo?: string;
  /** So nas previas com antecipacao: o clipe real usado, de onde veio e a licenca. */
  clipe?: { desfecho: string; pagina: string; autor: string; base: string; licenca: string; corte?: number; auto?: boolean };
  /** Por que a previa saiu sem o clipe (sem chave, download falhou). */
  semClipe?: string;
}

export interface EstadoAmostras {
  rodando: boolean;
  modelo_atual?: ModeloReel;
  pasta?: string;
  /** true quando a rodada abre cada video com o clipe real de antecipacao. */
  antecipacao?: boolean;
  inicio?: string;
  fim?: string;
  itens: ItemAmostra[];
}

const ESTADO: EstadoAmostras = { rodando: false, itens: [] };


export function pastaAmostras(): string {
  return path.join(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "amostras-reels");
}

/** Ultima rodada: a da memoria, ou a mais recente gravada em disco (depois de reiniciar o bot). */
export function estadoAmostras(): EstadoAmostras {
  if (ESTADO.rodando || ESTADO.itens.length) return ESTADO;
  try {
    const pastas = fs
      .readdirSync(pastaAmostras(), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    const ultima = pastas.at(-1);
    if (!ultima) return ESTADO;
    const r = JSON.parse(fs.readFileSync(path.join(pastaAmostras(), ultima, "resumo.json"), "utf8")) as EstadoAmostras;
    return { ...r, rodando: false };
  } catch {
    return ESTADO;
  }
}

/** Caminho de um video de amostra para tocar no painel (so dentro da pasta de amostras, so .mp4). */
export function arquivoDeAmostra(pasta: string, arquivo: string): string | null {
  if (!/^[\w-]+$/.test(pasta) || !/^[\w-]+\.mp4$/.test(arquivo)) return null;
  const p = path.join(pastaAmostras(), pasta, arquivo);
  return fs.existsSync(p) ? p : null;
}

function nomeDaPasta(): string {
  const r = relogioNoFuso();
  return `${r.dia}_${String(r.h).padStart(2, "0")}h${String(r.m).padStart(2, "0")}`;
}

/**
 * Comeca a rodada em segundo plano; devolve false se ja tem uma rodando. Com antecipacao, cada video
 * abre com o clipe real (Pexels/Pixabay) e corta pro dois pila antes do desfecho. So nas amostras:
 * o agendador nao passa clipe nenhum.
 */
export function iniciarAmostrasReels(opcoes: { antecipacao?: boolean } = {}): boolean {
  if (ESTADO.rodando) return false;
  const antecipacao = Boolean(opcoes.antecipacao);
  const pasta = nomeDaPasta() + (antecipacao ? "-antecipacao" : "");
  // o agendador espera as amostras terminarem antes de gerar um Reels (o selo da serie e global)
  marcarAmostrasRodando(true);
  Object.assign(ESTADO, { rodando: true, modelo_atual: undefined, pasta, antecipacao, inicio: new Date().toISOString(), fim: undefined, itens: [] });
  void rodar(pasta, antecipacao).finally(() => {
    marcarAmostrasRodando(false);
    ESTADO.rodando = false;
    ESTADO.modelo_atual = undefined;
    ESTADO.fim = new Date().toISOString();
    gravarResumo(pasta);
  });
  return true;
}

function gravarResumo(pasta: string): void {
  try {
    const dir = path.join(pastaAmostras(), pasta);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "resumo.json"), JSON.stringify(ESTADO, null, 2));
  } catch {
    // o resumo e so para o painel; o video ja esta salvo
  }
}

async function rodar(pasta: string, antecipacao: boolean): Promise<void> {
  const dir = path.join(pastaAmostras(), pasta);
  fs.mkdirSync(dir, { recursive: true });
  // as ofertas de hoje, sem descontar as que ja foram ao ar (amostra nao gasta oferta)
  const ofertas = ofertasDoDiaParaReel([], 3);
  const raiox = ofertas.length ? ofertaParaRaioX(ofertas) : null;
  const setup = pecasDoSetupParaReel([]);
  const series = lerConfigPostsEspeciais().reels_series || {};
  const semente = relogioNoFuso().diaDoAno;

  type Gerador = (clipe?: ClipeAntecipacao) => Promise<VideoReel>;
  const comClipe = (clipe?: ClipeAntecipacao) => (clipe ? { clipe } : {});
  const gerar: Record<ModeloReel, () => { titulo: string; video: Gerador } | string> = {
    adivinha: () => (ofertas[0] ? { titulo: ofertas[0].titulo, video: (c) => gerarReel(ofertas[0], semente, comClipe(c)) } : "nenhuma oferta com foto hoje"),
    top3: () => (ofertas.length >= 3 ? { titulo: ofertas[0].titulo, video: (c) => gerarReelTop3(ofertas, comClipe(c)) } : "menos de 3 ofertas hoje"),
    setup: () => (setup ? { titulo: setup[0].titulo, video: (c) => gerarReelSetup(setup, comClipe(c)) } : "sem 3 peças de setup hoje"),
    raiox: () =>
      raiox ? { titulo: raiox.oferta.titulo, video: (c) => gerarReelRaioX(raiox.oferta, raiox.prova, comClipe(c)) } : "nenhuma oferta com histórico para o raio-x hoje",
    caroubarato: () =>
      raiox
        ? { titulo: raiox.oferta.titulo, video: (c) => gerarReelRaioX(raiox.oferta, raiox.prova, { variante: "caroubarato", ...comClipe(c) }) }
        : "nenhuma oferta com histórico para o caro ou barato hoje",
    noticia: () => "notícia sai pela API /api/v1/noticia (precisa da notícia conferida)",
    shownota: () => (ofertas.length >= 3 ? { titulo: ofertas[0].titulo, video: (c) => gerarReelShowNota(ofertas, comClipe(c)) } : "menos de 3 ofertas hoje"),
  };

  for (const modelo of MODELOS_AMOSTRA) {
    ESTADO.modelo_atual = modelo;
    const plano = gerar[modelo]();
    if (typeof plano === "string") {
      ESTADO.itens.push({ modelo, status: `pulado: ${plano}` });
      gravarResumo(pasta);
      continue;
    }
    try {
      // versao do TikTok (selo da serie e o "doispila.me" digitado no fim), como o agendador faz
      let clipe: ClipeAntecipacao | undefined;
      let infoClipe: ItemAmostra["clipe"];
      let semClipe: string | undefined;
      if (antecipacao) {
        const c = await clipeDoModelo(modelo);
        if ("motivo" in c) semClipe = c.motivo;
        else {
          clipe = c.clipe;
          infoClipe = { desfecho: c.info.desfecho, pagina: c.info.pagina, autor: c.info.autor, base: c.info.base, licenca: c.licenca };
        }
      }
      definirSerieDoReel({ ...montarSerie(modelo, (series[modelo] || 0) + 1, plano.titulo), rede: "tiktok" });
      const v = await plano.video(clipe);
      const arquivo = `${modelo}.mp4`;
      fs.writeFileSync(path.join(dir, arquivo), v.mp4);
      const c = criticarReel(v);
      ESTADO.itens.push({
        modelo,
        arquivo,
        status: "ok",
        narracao: v.narracao,
        voz: v.voz,
        segundos: v.roteiro.segundos,
        bytes: v.mp4.length,
        critica: c.graves.length ? c.graves.join("; ") : "aprovado",
        titulo: plano.titulo,
        ...(infoClipe ? { clipe: { ...infoClipe, corte: v.corteClipe, auto: v.corteAuto } } : {}),
        ...(semClipe ? { semClipe } : {}),
      });
    } catch (e) {
      ESTADO.itens.push({ modelo, status: `erro: ${e instanceof Error ? e.message : String(e)}`, titulo: plano.titulo });
    } finally {
      definirSerieDoReel(null);
      gravarResumo(pasta);
    }
  }
}
