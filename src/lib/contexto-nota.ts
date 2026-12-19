/**
 * Monta o contexto da nota de uma oferta: avaliacao do preco (referencia verificada, ver
 * lib/referencia-preco e lib/monitor-precos) + comissao estimada.
 * Fica separado da nota (que e pura) para a nota continuar testavel sem banco.
 *
 * `historico` (formato antigo, AnalisePreco) continua sendo entregue, agora derivado da
 * avaliacao nova: quem ja usava (grupos, comentario, achado, frases) passa a ver o desconto
 * verificado sem mudar nada.
 */
import { getDb } from "./db";
import { comissaoEstimada } from "./comissao";
import type { AnalisePreco } from "./historico-preco";
import { chaveDoProduto } from "./produto-chave";
import { avaliarPreco, type AvaliacaoPreco } from "./referencia-preco";
import { STATUS_SEM_ML, chaveCanonica, lerMercado, lerObs, mlFuncionando, statusMercado } from "./monitor-precos";
import { googleConfereAgora } from "./mercado-google";
import type { ContextoNota } from "./nota-oferta";

export interface OfertaComContexto {
  hash_dedup?: string | null;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct?: number | null;
  nichos?: string | null;
  titulo?: string | null;
  url_original?: string | null;
  url_afiliado?: string | null;
  id?: string | null;
  origem_label?: string | null;
}

/**
 * Fontes confiaveis (decisao do dono em 13/12/2026): o La Promotion e o EconoMister sao curados por
 * gente e continuam sendo copiados. Nao caem pela verificacao de preco (nota, maquiado, desconto
 * minimo); o texto ainda sai com o "de" corrigido quando o monitor tem a referencia.
 */
export const RE_FONTE_CONFIAVEL = /la\s*promotion|economister/i;

export function fonteConfiavel(o: OfertaComContexto): boolean {
  let rotulo = o.origem_label || "";
  if (!rotulo && (o.id || o.hash_dedup)) {
    try {
      const r = (o.id
        ? getDb().prepare("SELECT origem_label FROM ofertas WHERE id = ?").get(o.id)
        : getDb().prepare("SELECT origem_label FROM ofertas WHERE hash_dedup = ? ORDER BY criado_em DESC LIMIT 1").get(o.hash_dedup || "")) as
        | { origem_label: string }
        | undefined;
      rotulo = r?.origem_label || "";
    } catch {
      rotulo = "";
    }
  }
  return RE_FONTE_CONFIAVEL.test(rotulo);
}

/** Chave canonica do produto da oferta (busca o link pelo hash quando o chamador nao mandou). */
export function chaveDaOferta(o: OfertaComContexto): string {
  let fonte: { url_original?: string | null; url_afiliado?: string | null; titulo?: string | null } = o;
  if (!o.url_original && !o.url_afiliado && o.hash_dedup) {
    try {
      const r = getDb()
        .prepare("SELECT titulo, url_original, url_afiliado FROM ofertas WHERE hash_dedup = ? ORDER BY criado_em DESC LIMIT 1")
        .get(o.hash_dedup) as { titulo: string; url_original: string; url_afiliado: string } | undefined;
      if (r) fonte = r;
    } catch {
      /* sem banco (teste) */
    }
  }
  return chaveCanonica(chaveDoProduto(fonte));
}

export function avaliacaoDaOferta(o: OfertaComContexto): AvaliacaoPreco {
  let chave = "";
  try {
    chave = chaveDaOferta(o);
  } catch {
    chave = "";
  }
  let obs: ReturnType<typeof lerObs> = [];
  let mercado: ReturnType<typeof lerMercado> = null;
  try {
    obs = lerObs(chave);
    mercado = lerMercado(chave);
  } catch {
    /* tabelas ainda nao migradas */
  }
  return avaliarPreco({ preco: o.preco, de: o.preco_antigo, desconto_pct: o.desconto_pct, obs, mercado });
}

/** A avaliacao nova no formato antigo (AnalisePreco). */
export function historicoDaAvaliacao(a: AvaliacaoPreco): AnalisePreco {
  const suficiente = a.confianca === "alta" || a.confianca === "media";
  return {
    suficiente,
    amostras: a.leituras,
    mediana: a.referencia,
    menor: null,
    desconto_real: suficiente ? a.desconto_verificado : null,
    menor_preco: a.menor_preco_30d,
    acima_do_normal: a.acima_do_normal,
    antigo_inflado: a.de_inflado,
    maquiado: a.maquiado,
  };
}

/**
 * Teto de desconto "normal" por nicho, para a regra de transicao (lib/nota-oferta). Acima disso o
 * "de" costuma ser inflado (auditoria de 13/12/2026: desconto informado mediano de 43% em perfumes,
 * 38% em beleza, 41% em moda, 35% em tech, 26% em casa).
 */
export const TETO_TRANSICAO: Record<string, number> = {
  perfumes: 35,
  beleza: 35,
  moda: 40,
  tech: 35,
  casa: 30,
  mercado: 30,
  games: 35,
  acessorios: 40,
};
export const TETO_TRANSICAO_PADRAO = 35;

export function tetoDoNicho(nichos: string | null | undefined): number {
  const lista = (nichos || "").split(",").map((n) => n.trim()).filter(Boolean);
  const tetos = lista.map((n) => TETO_TRANSICAO[n]).filter((n): n is number => typeof n === "number");
  return tetos.length ? Math.min(...tetos) : TETO_TRANSICAO_PADRAO;
}

let cacheCatalogo: { em: number; ok: boolean } | null = null;
/**
 * O catalogo do Mercado Livre esta respondendo: houve leitura de mercado pela API do app (nao pela
 * busca do Google) nas ultimas 6 h. Pelo banco, para valer em qualquer processo do bot.
 */
export function catalogoMLRespondendo(): boolean {
  if (cacheCatalogo && Date.now() - cacheCatalogo.em < 60_000) return cacheCatalogo.ok;
  let ok = false;
  try {
    const desde = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const r = getDb()
      .prepare("SELECT 1 FROM mercado_snap WHERE status = 'ok' AND checado_em >= ? AND COALESCE(detalhe, '') NOT LIKE 'google:%' LIMIT 1")
      .get(desde);
    ok = Boolean(r);
  } catch {
    ok = false;
  }
  cacheCatalogo = { em: Date.now(), ok };
  return ok;
}

/**
 * A transicao (decisao do dono em 13/12/2026) valia ate a API do ML funcionar. Agora desliga quando
 * o catalogo do ML responde de verdade (a leitura do Google nao conta) e volta sozinha se a API
 * ficar 6 h sem responder.
 */
export function transicaoAtiva(): boolean {
  return !catalogoMLRespondendo();
}

/** Minutos que uma oferta do ML espera a conferencia no catalogo antes da triagem das redes. */
export const ESPERA_CATALOGO_ML_MIN = 10;

/**
 * Minutos que uma oferta da Amazon, KaBuM!, AliExpress ou Acer espera a conferencia antes da
 * triagem das redes (decisao do dono em 18/12/2026). Mais que o ML porque sao dois passos: o
 * cruzamento com o catalogo do ML (1 a 3 min) e, sem par, a busca do Google, que roda uma por
 * minuto e so com cota liberada (ate 60 por dia, das 7h a meia-noite).
 */
export const ESPERA_CONFERENCIA_OUTRAS_MIN = 20;

/** Lojas cujas ofertas esperam a conferencia de preco antes de serem julgadas para as redes. */
export const LOJAS_QUE_ESPERAM_CONFERENCIA = ["mercadolivre", "amazon", "kabum", "aliexpress", "acer"];

export function esperaDaLojaMin(loja: string): number {
  return loja === "mercadolivre" ? ESPERA_CATALOGO_ML_MIN : ESPERA_CONFERENCIA_OUTRAS_MIN;
}

/**
 * Oferta ainda sem preco de mercado conferido que vale esperar antes da triagem das redes.
 * - ML: espera ate ESPERA_CATALOGO_ML_MIN pela conferencia direta no catalogo (1 a 2 min).
 * - Amazon, KaBuM!, AliExpress, Acer: espera ate ESPERA_CONFERENCIA_OUTRAS_MIN pelo cruzamento
 *   com o catalogo do ML e, se nao achar par, pela busca do Google. So espera o Google quando ele
 *   pode rodar agora (ligado e com cota liberada); sem isso, julga na hora, como antes.
 * Fonte confiavel (La Promotion / EconoMister) nao espera.
 */
export function aguardandoConferencia(o: OfertaComContexto & { criado_em?: string | null }): boolean {
  if (!o.criado_em || !LOJAS_QUE_ESPERAM_CONFERENCIA.includes(o.loja)) return false;
  if (!(Date.now() - Date.parse(o.criado_em) <= esperaDaLojaMin(o.loja) * 60_000)) return false;
  if (o.loja === "mercadolivre" && !catalogoMLRespondendo()) return false;
  if (fonteConfiavel(o)) return false;
  let chave = "";
  try {
    chave = chaveDaOferta(o);
  } catch {
    return false;
  }
  if (!chave) return false;
  const status = statusMercado(chave);
  if (o.loja === "mercadolivre") return status === null;
  if (status === "ok" || status === "sem_google") return false;
  if (status === null) {
    // o monitor ainda vai cruzar com o catalogo do ML; sem o ML, o Google confere direto
    if (catalogoMLRespondendo()) return true;
    return !mlFuncionando() && googleConfereAgora();
  }
  // cruzou e o ML nao achou par: espera o Google, se ele puder rodar agora
  return (STATUS_SEM_ML.includes(status) || !mlFuncionando()) && googleConfereAgora();
}

export function contextoDaNota(o: OfertaComContexto): ContextoNota {
  const avaliacao = avaliacaoDaOferta(o);
  return {
    avaliacao,
    historico: historicoDaAvaliacao(avaliacao),
    comissao: comissaoEstimada(o),
    transicao: { ativa: transicaoAtiva(), teto: tetoDoNicho(o.nichos) },
    fonteConfiavel: fonteConfiavel(o),
  };
}
