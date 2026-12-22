/**
 * Fork: cota de pedidos da API do Buffer (puro, sem banco).
 *
 * O plano gratis tem 150 pedidos a cada 15 min, 600 por dia e 1.000 por canal a cada 30 dias
 * (no maximo 3.000 na conta), e o conector do Claude e as chaves gastam da mesma cota
 * (https://developers.buffer.com/guides/api-limits). Toda resposta traz o cabecalho
 * RateLimit com o que sobra em cada janela. Aqui o pega le esse cabecalho, guarda e
 * divide o que sobra do mes pelos dias que faltam, para nao gastar tudo nos primeiros dias
 * e ficar sem postar no fim do mes.
 */

export interface JanelaCota {
  /** "15m", "24h" ou "30d" (nome que o Buffer da a janela). */
  nome: string;
  /** Pedidos que sobram. */
  r: number;
  /** Segundos ate a janela zerar, contados a partir de "em". */
  t: number;
  /** Tamanho da janela em segundos, do cabecalho RateLimit-Policy (quando vem). */
  w?: number;
}

export interface CotaConta {
  /** Quando o cabecalho foi lido (ISO). */
  em: string;
  janelas: JanelaCota[];
  /** Dia local (AAAA-MM-DD) em que "r30_inicio_dia" foi anotado. */
  dia: string;
  /** Quanto sobrava no mes no primeiro pedido do dia: base do orcamento de hoje. */
  r30_inicio_dia: number;
}

/** Pedidos do mes guardados para uso a mao (o conector do Claude, testes na tela). */
export const RESERVA_MES = 100;

/** Le uma lista de campo estruturado: `"nome";k=v;k=v, "outro";k=v`. */
function lerItens(valor: string): Array<{ nome: string; params: Record<string, number> }> {
  const itens: Array<{ nome: string; params: Record<string, number> }> = [];
  for (const item of valor.split(",")) {
    const partes = item.split(";").map((p) => p.trim());
    const nomeBruto = partes.shift() ?? "";
    if (!/^(?:"[^"]+"|[^"]+)$/.test(nomeBruto)) continue;
    const nome = nomeBruto.replace(/"/g, "");
    if (!nome.trim()) continue;

    const params: Record<string, number> = {};
    const vistos = new Set<string>();
    let descartar = false;
    for (const p of partes) {
      const igual = p.indexOf("=");
      const chave = (igual < 0 ? p : p.slice(0, igual)).trim();
      if (chave !== "r" && chave !== "t" && chave !== "w") continue;

      const texto = igual < 0 ? "" : p.slice(igual + 1).trim();
      const n = /^(?:"[0-9]+"|[0-9]+)$/.test(texto) ? Number(texto.replace(/"/g, "")) : NaN;
      const valido = Number.isSafeInteger(n) && (chave !== "w" || n > 0) && !vistos.has(chave);
      vistos.add(chave);

      if (valido) {
        params[chave] = n;
      } else if (chave === "w") {
        delete params[chave];
      } else {
        descartar = true;
        break;
      }
    }
    if (!descartar) itens.push({ nome, params });
  }
  return itens;
}

/**
 * Le o cabecalho RateLimit (uma entrada por janela, r = pedidos que sobram, t = segundos ate zerar),
 * por exemplo `"15m";r=149;t=900, "24h";r=571;t=67061, "30d";r=2825;t=2312637`. O RateLimit-Policy,
 * quando vem, da o tamanho de cada janela (w, em segundos). Entradas sem r ou t sao ignoradas.
 */
export function lerCabecalhoRateLimit(valor: string | null | undefined, politica?: string | null): JanelaCota[] {
  if (!valor) return [];
  const tamanhos = new Map(lerItens(politica || "").map((i) => [i.nome, i.params.w]));
  const janelas: JanelaCota[] = [];
  for (const { nome, params } of lerItens(valor)) {
    if (!Number.isFinite(params.r) || !Number.isFinite(params.t)) continue;
    const w = tamanhos.get(nome);
    janelas.push(Number.isFinite(w) ? { nome, r: params.r, t: params.t, w } : { nome, r: params.r, t: params.t });
  }
  return janelas;
}

/** Janela do mes: a de 20 dias ou mais (pelo RateLimit-Policy), ou a que se chama 30d. */
function janelaMes(janelas: JanelaCota[]): JanelaCota | undefined {
  return janelas.find((j) => (j.w ? j.w >= 20 * 86400 : /30d|month|mes/i.test(j.nome)));
}

/** Guarda a leitura nova. Na virada do dia, anota quanto sobrava do mes para o orcamento de hoje. */
export function registrarLeitura(anterior: CotaConta | null, janelas: JanelaCota[], agora: Date, dia: string): CotaConta | null {
  if (!janelas.length) return anterior;
  const mes = janelaMes(janelas);
  const novoDia = !anterior || anterior.dia !== dia;
  // Se o mes zerou desde a ultima leitura (sobra subiu), o orcamento recomeca dele
  const mesZerou = !!(anterior && mes && mes.r > anterior.r30_inicio_dia);
  return {
    em: agora.toISOString(),
    janelas,
    dia,
    r30_inicio_dia: novoDia || mesZerou ? (mes ? mes.r : anterior?.r30_inicio_dia ?? 0) : anterior!.r30_inicio_dia,
  };
}

/** Segundos que faltam para a janela zerar, agora. Negativo = ja zerou. */
function faltam(cota: CotaConta, j: JanelaCota, agora: Date): number {
  return j.t - (agora.getTime() - new Date(cota.em).getTime()) / 1000;
}

export interface SituacaoCota {
  ok: boolean;
  motivo: string;
  /** Orcamento de pedidos para hoje e quanto ja saiu (do mes). null quando o Buffer ainda nao mandou a janela do mes. */
  hoje?: { usado: number; orcamento: number };
  mes?: { sobra: number; dias_para_zerar: number };
}

/**
 * Da para gastar "custo" pedidos agora? Bloqueia quando a janela de 15 min ou a do dia nao tem
 * mais pedidos, ou quando hoje ja passou da parte do dia (sobra do mes, menos a reserva, dividida
 * pelos dias que faltam para o mes zerar).
 */
export function situacaoCota(cota: CotaConta | null, custo: number, agora: Date, dia: string, reserva = RESERVA_MES): SituacaoCota {
  if (!cota) return { ok: true, motivo: "" };
  for (const j of cota.janelas) {
    if (janelaMes([j])) continue;
    if (faltam(cota, j, agora) <= 0) continue; // a janela ja zerou
    if (j.r < custo) {
      const min = Math.ceil(faltam(cota, j, agora) / 60);
      return { ok: false, motivo: `Buffer sem pedidos na janela de ${j.nome}: volta em ${min} min.` };
    }
  }
  const mes = janelaMes(cota.janelas);
  if (!mes) return { ok: true, motivo: "" };
  const restante = faltam(cota, mes, agora);
  if (restante <= 0) return { ok: true, motivo: "" }; // o mes zerou, a proxima resposta traz o novo
  const dias = Math.max(1, Math.ceil(restante / 86400));
  // Num dia novo sem leitura ainda, a base de hoje e a sobra atual
  const base = cota.dia === dia ? cota.r30_inicio_dia : mes.r;
  const usado = Math.max(0, base - mes.r);
  const orcamento = Math.max(0, Math.floor((base - reserva) / dias));
  const info = { hoje: { usado, orcamento }, mes: { sobra: mes.r, dias_para_zerar: dias } };
  if (mes.r - custo < reserva) {
    return { ok: false, motivo: `Cota do mês do Buffer no fim (sobram ${mes.r}, reserva de ${reserva}): volta em ${dias} dia(s).`, ...info };
  }
  if (usado + custo > orcamento) {
    return { ok: false, motivo: `Parte de hoje da cota do Buffer usada (${usado} de ${orcamento}): o resto fica para os outros dias do mês.`, ...info };
  }
  return { ok: true, motivo: "", ...info };
}

/** Pedidos que um post gasta na rede: no Instagram, conta dois (story e, nas bombas, o feed). */
export function custoDoPost(rede: string, comStory: boolean): number {
  return rede === "instagram" && comStory ? 2 : 1;
}
