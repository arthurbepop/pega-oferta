/**
 * Formato "noticia" dos Reels do dois pila (puro, sem banco nem navegador).
 * Uma noticia de consumo conferida vira ~21s de motion graphics, sempre com a mesma batida (120 BPM),
 * para a trilha (assets/reel/trilha-noticia.aac) e a narracao caberem sem esticar nada:
 *   0s     abertura: manchete + foto ja no quadro 0 (nada de logo antes da informacao)
 *   ~3,5s  o numero: o dado central da noticia batendo na tela, com a fonte
 *   ~8s    o ranking: quem ficou para tras (riscado um a um) e quem subiu
 *   ~13s   a curiosidade: o "por que" em uma frase
 *   ~17s   a chamada: pergunta para os comentarios + grupo
 *   fim    volta para a abertura (loop)
 * Quem escreve a noticia (o time no OpenBot ou o arthur) manda os textos ja conferidos; aqui so
 * validamos o tamanho de cada texto para caber na tela e na fala, e montamos o roteiro.
 */
import { segundosAte } from "./reel-roteiro";

/** [batida, segundos parados]: iguais a assets/reel/motor.js (PAUSAS_NOTICIA). */
export const PAUSAS_NOTICIA: Array<[number, number]> = [[6, 1], [14, 1], [21.5, 1], [27.5, 1], [33.5, 0.5]];
export const BATIDAS_NOTICIA = 36;
export const SEGUNDOS_NOTICIA = Number(segundosAte(BATIDAS_NOTICIA, PAUSAS_NOTICIA).toFixed(3));
/** Batidas em que cada cena comeca (as marcas da narracao). */
export const CENAS_NOTICIA = { gancho: 0, numero: 7, ranking: 15, curiosidade: 22.5, chamada: 28.5 } as const;

export interface NoticiaEntrada {
  /** Manchete em duas linhas; a segunda ganha o marca-texto amarelo. Minusculas, curtas. */
  manchete: [string, string];
  /** Fonte conferida ("bloomberg · euromonitor") e a data da publicacao ("17/12/2026"). */
  fonte: string;
  data: string;
  /** Link da fonte (vai na legenda, nunca no video). */
  fonte_url?: string;
  /** O dado central: valor curto ("1º", "R$ 38 bi", "3x") e o que ele significa. */
  numero: { valor: string; rotulo: string };
  /** Quem venceu (aparece no topo do ranking) e quem ficou para tras (2 a 3 nomes curtos). */
  vencedor: string;
  rivais: string[];
  /** O porque em poucas palavras. */
  curiosidade: { titulo: string; texto: string };
  /** Pergunta para os comentarios e o grupo de destino ("grupo de perfumes"). */
  pergunta: string;
  grupo: string;
  /** Foto do produto (url publica ou da oferta); sem foto o video nao sai. */
  foto_url: string;
  /** Narracao por cena, da opcao mais completa para a mais curta. Tags de emocao da ElevenLabs valem. */
  falas: { gancho: string[]; numero: string[]; ranking: string[]; curiosidade: string[]; chamada: string[] };
  /** Legenda do post (sem link de afiliado no video). */
  legenda: string;
}

export interface RoteiroNoticia {
  modelo: "noticia";
  segundos: number;
  bpm: number;
  manchete: [string, string];
  fonte: string;
  data: string;
  numero: { valor: string; rotulo: string };
  vencedor: string;
  rivais: string[];
  curiosidade: { titulo: string; texto: string };
  pergunta: string;
  grupo: string;
  falas: NoticiaEntrada["falas"];
  capaMs: number;
}

const LIMITES = { manchete: 26, numero: 8, rotulo: 60, nome: 22, titulo: 40, texto: 140, pergunta: 40, grupo: 26 };

const limpa = (s: unknown) => String(s ?? "").replace(/[\u2014\u2013]/g, ",").replace(/\s+/g, " ").trim();

/** Confere e normaliza a entrada. Devolve a lista de problemas (vazia = pode gerar). */
export function validarNoticia(e: Partial<NoticiaEntrada>): { ok: true; noticia: NoticiaEntrada } | { ok: false; problemas: string[] } {
  const p: string[] = [];
  const m = Array.isArray(e.manchete) ? e.manchete.map((x) => limpa(x).toLowerCase()) : [];
  if (m.length !== 2 || !m[0] || !m[1]) p.push("manchete precisa de 2 linhas");
  m.forEach((l, i) => l.length > LIMITES.manchete && p.push(`manchete linha ${i + 1} passa de ${LIMITES.manchete} caracteres`));
  const fonte = limpa(e.fonte).toLowerCase();
  if (!fonte) p.push("fonte obrigatória (notícia sem fonte conferida não sai)");
  const data = limpa(e.data);
  if (!/^\d{2}\/\d{2}(\/\d{4})?$/.test(data)) p.push("data no formato dd/mm/aaaa");
  const valor = limpa(e.numero?.valor);
  const rotulo = limpa(e.numero?.rotulo).toLowerCase();
  if (!valor || valor.length > LIMITES.numero) p.push(`numero.valor obrigatório, até ${LIMITES.numero} caracteres`);
  if (!rotulo || rotulo.length > LIMITES.rotulo) p.push(`numero.rotulo obrigatório, até ${LIMITES.rotulo} caracteres`);
  const vencedor = limpa(e.vencedor).toLowerCase();
  if (!vencedor || vencedor.length > LIMITES.nome) p.push(`vencedor obrigatório, até ${LIMITES.nome} caracteres`);
  const rivais = (Array.isArray(e.rivais) ? e.rivais : []).map((r) => limpa(r).toLowerCase()).filter(Boolean);
  if (rivais.length < 2 || rivais.length > 3) p.push("rivais: de 2 a 3 nomes");
  rivais.forEach((r) => r.length > LIMITES.nome && p.push(`rival "${r}" passa de ${LIMITES.nome} caracteres`));
  const ct = limpa(e.curiosidade?.titulo).toLowerCase();
  const cx = limpa(e.curiosidade?.texto).toLowerCase();
  if (!ct || ct.length > LIMITES.titulo) p.push(`curiosidade.titulo até ${LIMITES.titulo} caracteres`);
  if (!cx || cx.length > LIMITES.texto) p.push(`curiosidade.texto até ${LIMITES.texto} caracteres`);
  const pergunta = limpa(e.pergunta).toLowerCase();
  if (!pergunta || pergunta.length > LIMITES.pergunta) p.push(`pergunta até ${LIMITES.pergunta} caracteres`);
  const grupo = limpa(e.grupo).toLowerCase();
  if (!grupo || grupo.length > LIMITES.grupo) p.push(`grupo até ${LIMITES.grupo} caracteres`);
  const foto = limpa(e.foto_url);
  if (!/^https?:\/\//.test(foto)) p.push("foto_url precisa ser um link http(s)");
  const falas = {} as NoticiaEntrada["falas"];
  for (const k of ["gancho", "numero", "ranking", "curiosidade", "chamada"] as const) {
    const ops = (Array.isArray(e.falas?.[k]) ? e.falas![k] : []).map(limpa).filter(Boolean);
    if (!ops.length) p.push(`falas.${k}: pelo menos uma opção`);
    falas[k] = ops;
  }
  const legenda = String(e.legenda ?? "").replace(/[\u2014\u2013]/g, ",").trim();
  if (!legenda) p.push("legenda obrigatória");
  if (p.length) return { ok: false, problemas: p };
  return {
    ok: true,
    noticia: { manchete: [m[0], m[1]], fonte, data, fonte_url: limpa(e.fonte_url) || undefined, numero: { valor, rotulo }, vencedor, rivais, curiosidade: { titulo: ct, texto: cx }, pergunta, grupo, foto_url: foto, falas, legenda },
  };
}

export function montarRoteiroNoticia(n: NoticiaEntrada): RoteiroNoticia {
  return {
    modelo: "noticia",
    segundos: SEGUNDOS_NOTICIA,
    bpm: 120,
    manchete: n.manchete,
    fonte: n.fonte,
    data: n.data,
    numero: n.numero,
    vencedor: n.vencedor,
    rivais: n.rivais,
    curiosidade: n.curiosidade,
    pergunta: n.pergunta,
    grupo: n.grupo,
    falas: n.falas,
    // capa: o numero ja assentado, com a manchete do lado
    capaMs: Math.round(segundosAte(10, PAUSAS_NOTICIA) * 1000),
  };
}

/** Marcas da narracao (inicio de cada cena, em segundos). Iguais as que o motor devolve. */
export function marcasNoticia(): Record<string, number> {
  const t = (u: number) => Number(segundosAte(u, PAUSAS_NOTICIA).toFixed(3));
  return { gancho: 0, numero: t(CENAS_NOTICIA.numero), ranking: t(CENAS_NOTICIA.ranking), curiosidade: t(CENAS_NOTICIA.curiosidade), chamada: t(CENAS_NOTICIA.chamada) };
}
