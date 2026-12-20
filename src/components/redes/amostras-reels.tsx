"use client";

import { useCallback, useEffect, useState } from "react";
import { Clapperboard, Film, Loader2 } from "lucide-react";
import { botao, botaoForte } from "./comum";

interface Item {
  modelo: string;
  arquivo?: string;
  status: string;
  narracao?: string;
  voz?: string;
  segundos?: number;
  critica?: string;
  titulo?: string;
  clipe?: { desfecho: string; pagina: string; autor: string; base: string; licenca: string; corte?: number; auto?: boolean };
  semClipe?: string;
}

interface Estado {
  rodando: boolean;
  modelo_atual?: string;
  pasta?: string;
  antecipacao?: boolean;
  chavesQueFaltam?: string[];
  inicio?: string;
  fim?: string;
  itens: Item[];
}

const NOMES: Record<string, string> = {
  adivinha: "adivinha o preço",
  top3: "top 3 do dia",
  setup: "setup com ofertas",
  raiox: "raio-x do preço",
  caroubarato: "caro ou barato?",
  shownota: "show da nota",
};
const TOTAL = Object.keys(NOMES).length;

/** Botao que gera os 6 modelos de Reels/TikTok com a narracao da ElevenLabs, sem publicar. */
export function AmostrasReels() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    const r = await fetch("/api/reels/amostras", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setEstado(await r.json());
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // enquanto gera, confere o andamento a cada 5 s
  useEffect(() => {
    if (!estado?.rodando) return;
    const t = setInterval(carregar, 5000);
    return () => clearInterval(t);
  }, [estado?.rodando, carregar]);

  async function gerar(antecipacao: boolean) {
    setErro("");
    const r = await fetch("/api/reels/amostras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ antecipacao }),
    }).catch(() => null);
    if (!r) return setErro("Sem resposta do painel. Ele está rodando?");
    const d = await r.json();
    if (!r.ok) return setErro(d.erro || "Não deu certo.");
    setEstado(d);
  }

  const rodando = Boolean(estado?.rodando);
  const feitos = estado?.itens.length || 0;

  return (
    <section className="caixa p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-base font-extrabold tracking-tight text-tinta">Amostras narradas dos vídeos</h2>
          <p className="mt-1 text-sm text-tinta-2">
            Gera os 6 modelos de Reels/TikTok com as ofertas de hoje e a voz da ElevenLabs, do jeito que sairiam no TikTok. Nada é publicado: os vídeos
            ficam aqui e na pasta <code className="text-xs">dados/amostras-reels</code>. Cada rodada gasta caracteres da cota da ElevenLabs.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button type="button" className={botaoForte} onClick={() => gerar(false)} disabled={rodando}>
            {rodando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />}
            {rodando ? `Gerando ${Math.min(feitos + 1, TOTAL)} de ${TOTAL}` : "Gerar amostras narradas"}
          </button>
          <button type="button" className={botao} onClick={() => gerar(true)} disabled={rodando}>
            <Film className="h-4 w-4" />
            Prévias com antecipação
          </button>
        </div>
      </div>

      <p className="mt-3 max-w-xl text-xs text-tinta-3">
        As prévias com antecipação abrem com um clipe real (Pexels ou Pixabay, uso comercial liberado), cortam pro dois pila logo antes do desfecho e
        mostram o desfecho no fim. Os clipes baixam pela API de cada banco e ficam em <code>dados/clipes</code>. Basta uma das chaves: hoje o Pixabay cobre os 6 modelos.
        {estado?.chavesQueFaltam && estado.chavesQueFaltam.length > 0 && (
          <span className="mt-1 block font-semibold text-erro">
            Falta no .env: {estado.chavesQueFaltam.join(" ou ")}. Com uma das duas já dá pra gerar.
          </span>
        )}
      </p>

      {erro && (
        <p role="alert" className="mt-4 rounded-[12px] bg-erro-suave px-4 py-3 text-sm font-medium text-erro">
          {erro}
        </p>
      )}

      {estado && estado.itens.length > 0 && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {estado.itens.map((it) => (
            <figure key={it.modelo} className="overflow-hidden rounded-[14px] border border-linha bg-superficie">
              {it.arquivo && estado.pasta ? (
                <video
                  className="aspect-[9/16] w-full bg-black object-contain"
                  controls
                  preload="metadata"
                  src={`/api/reels/amostras?pasta=${encodeURIComponent(estado.pasta)}&arquivo=${encodeURIComponent(it.arquivo)}`}
                />
              ) : (
                <div className="grid aspect-[9/16] w-full place-items-center bg-rebaixo p-4 text-center text-xs text-tinta-3">{it.status}</div>
              )}
              <figcaption className="space-y-1 p-3 text-xs text-tinta-2">
                <strong className="block text-sm text-tinta">{NOMES[it.modelo] || it.modelo}</strong>
                {it.status === "ok" && (
                  <>
                    <span className={`block font-semibold ${it.narracao === "ok" ? "text-ok" : "text-erro"}`}>
                      {it.narracao === "ok" ? `com voz (${it.voz})` : `sem voz: ${it.narracao}`}
                    </span>
                    <span className="block">
                      {it.segundos?.toFixed(1)} s · crítica: {it.critica}
                    </span>
                  </>
                )}
                {it.clipe && (
                  <span className="block">
                    clipe:{" "}
                    <a className="underline" href={it.clipe.pagina} target="_blank" rel="noreferrer">
                      {it.clipe.desfecho}
                    </a>{" "}
                    · {it.clipe.autor ? `${it.clipe.autor} no ` : ""}
                    {it.clipe.base === "pexels" ? "Pexels" : "Pixabay"}
                    {it.clipe.corte !== undefined && ` · corte em ${it.clipe.corte.toFixed(1)} s${it.clipe.auto ? " (achado sozinho)" : ""}`}
                  </span>
                )}
                {it.semClipe && <span className="block font-semibold text-erro">sem clipe: {it.semClipe}</span>}
                {it.titulo && <span className="block truncate text-tinta-3">{it.titulo}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {rodando && estado?.modelo_atual && (
        <p className="mt-4 text-xs text-tinta-3">Agora: {NOMES[estado.modelo_atual] || estado.modelo_atual}. Cada vídeo leva uns minutos.</p>
      )}
    </section>
  );
}
