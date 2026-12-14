/**
 * Prova do Reels "raio-x do preco": monta, a partir do historico robusto, a serie de 30 dias e diz
 * se a historia tem final verdadeiro (hoje e o menor preco do mes e esta abaixo do normal).
 * Sem prova, o modelo nao roda: a finta do video precisa ser verdade.
 */
import { avaliacaoDaOferta, chaveDaOferta, type OfertaComContexto } from "./contexto-nota";
import { lerObs } from "./monitor-precos";
import { cabeRaioX, type ProvaRaioX } from "./reel-roteiro";

const DIA = 86_400_000;

/** Mediana de cada dia (pagina/anuncio), dos ultimos 30 dias, sem as ultimas 6h (que sao "hoje"). */
export function serieDiaria(obs: Array<{ preco: number; tipo: string; criado_em: string }>, agora = Date.now()): number[] {
  const desde = agora - 30 * DIA;
  const ate = agora - 6 * 3_600_000;
  const porDia = new Map<string, number[]>();
  for (const o of obs) {
    const t = Date.parse(o.criado_em);
    if (!(t >= desde && t <= ate) || !(o.preco > 0)) continue;
    const d = new Date(t).toISOString().slice(0, 10);
    porDia.set(d, [...(porDia.get(d) || []), o.preco]);
  }
  return [...porDia.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, ps]) => {
      const s = [...ps].sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    });
}

export function provaRaioX(o: OfertaComContexto): ProvaRaioX | null {
  try {
    const obs = lerObs(chaveDaOferta(o));
    const serie = serieDiaria(obs);
    const a = avaliacaoDaOferta(o);
    if (!a.referencia || a.confianca !== "alta") return null;
    return {
      serie,
      referencia: a.referencia,
      inflado: a.de_inflado,
      menor30: a.menor_preco_30d,
      dias: Math.min(30, serie.length),
      leituras: a.leituras,
    };
  } catch {
    return null;
  }
}

/** A primeira oferta do dia que tem prova para o raio-x (na ordem da nota), ou null. */
export function ofertaParaRaioX<T extends OfertaComContexto>(ofertas: T[]): { oferta: T; prova: ProvaRaioX } | null {
  for (const o of ofertas) {
    const prova = provaRaioX(o);
    if (prova && cabeRaioX(o, prova)) return { oferta: o, prova };
  }
  return null;
}
