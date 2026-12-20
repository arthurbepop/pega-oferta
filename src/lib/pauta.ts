/**
 * Pauta do dia: a ponte entre o time de agentes (OpenBot) e o agendador dos Reels.
 *
 * O diretor registra, por horario e rede, a oferta, o modelo de video e o gancho que quer no ar
 * (via /api/v1/pauta). Na hora do video, o agendador consulta a pauta:
 *  - modo "desligado": ignora a pauta (comportamento antigo).
 *  - modo "simulacao": avalia a pauta, registra o que faria e NAO muda nada no video.
 *  - modo "ativo": usa a oferta e o modelo da pauta quando ela passa na revalidacao.
 * Pauta vencida, usada, de outro dia ou com oferta que nao passa mais nos filtros do bot (preco
 * maquiado, acima do mercado, BUG, sem foto, ja virou Reels) e descartada e o bot segue o fluxo atual.
 * Se o OpenBot cair, nada muda: sem pauta, o agendador faz o que sempre fez.
 */
import { getDb } from "./db";

export type ModoPauta = "desligado" | "simulacao" | "ativo";
export type RedePauta = "tiktok" | "instagram";
export type EstadoPauta = "aprovada" | "usada" | "simulada" | "invalida" | "falhou";

/** Modelos que ja existem no motor. Formato novo nao entra pela pauta: estreia exige o Arthur. */
export const MODELOS_PAUTA = ["adivinha", "raiox", "caroubarato", "top3", "shownota", "setup"] as const;
export type ModeloPauta = (typeof MODELOS_PAUTA)[number];

export interface Pauta {
  id: string;
  dia: string; // AAAA-MM-DD no fuso do bot
  horario: string; // HH:MM
  rede: RedePauta;
  oferta_id: string;
  modelo: ModeloPauta;
  gancho: string;
  agente: string;
  experimento: string;
  origem: string;
  referencia: string;
  valida_ate: string; // ISO
  estado: EstadoPauta;
  motivo: string;
  resultado: string; // JSON com o que foi publicado
  autor: string;
  criado_em: string;
  atualizado_em: string;
}

const CHAVE_MODO = "pauta_modo";

function db() {
  const d = getDb();
  d.exec(`
    CREATE TABLE IF NOT EXISTS pautas (
      id TEXT PRIMARY KEY,
      dia TEXT NOT NULL,
      horario TEXT NOT NULL,
      rede TEXT NOT NULL,
      oferta_id TEXT NOT NULL,
      modelo TEXT NOT NULL,
      gancho TEXT NOT NULL DEFAULT '',
      agente TEXT NOT NULL DEFAULT '',
      experimento TEXT NOT NULL DEFAULT '',
      origem TEXT NOT NULL DEFAULT '',
      referencia TEXT NOT NULL DEFAULT '',
      valida_ate TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'aprovada',
      motivo TEXT NOT NULL DEFAULT '',
      resultado TEXT NOT NULL DEFAULT '',
      autor TEXT NOT NULL DEFAULT '',
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pautas_slot ON pautas(dia, horario, rede, estado);
  `);
  return d;
}

export function lerModoPauta(): ModoPauta {
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE_MODO) as { valor: string } | undefined;
    const v = (r?.valor || "").trim();
    return v === "ativo" || v === "desligado" ? v : "simulacao";
  } catch {
    return "simulacao";
  }
}

export function definirModoPauta(modo: ModoPauta): ModoPauta {
  if (!["desligado", "simulacao", "ativo"].includes(modo)) throw new Error("modo invalido");
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE_MODO, modo);
  return modo;
}

const limpar = (s: unknown, max: number) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export interface NovaPauta {
  dia?: string;
  horario: string;
  rede?: string;
  oferta_id: string;
  modelo: string;
  gancho?: string;
  agente?: string;
  experimento?: string;
  origem?: string;
  referencia?: string;
  valida_ate?: string;
}

/** Valida o pedido do agente. Pura (sem banco). Retorna o erro em portugues ou os campos limpos. */
export function validarNovaPauta(
  p: NovaPauta,
  horariosPermitidos: string[],
  hoje: string,
  agora: Date
): { ok: true; campos: Omit<Pauta, "id" | "estado" | "motivo" | "resultado" | "autor" | "criado_em" | "atualizado_em"> } | { ok: false; erro: string } {
  const horario = limpar(p.horario, 5);
  if (!/^\d{2}:\d{2}$/.test(horario) || !horariosPermitidos.includes(horario))
    return { ok: false, erro: `horario fora da grade (${horariosPermitidos.join(", ")})` };
  const rede = (limpar(p.rede, 12) || "tiktok") as RedePauta;
  if (rede !== "tiktok" && rede !== "instagram") return { ok: false, erro: "rede deve ser tiktok ou instagram" };
  const modelo = limpar(p.modelo, 20) as ModeloPauta;
  if (!MODELOS_PAUTA.includes(modelo)) return { ok: false, erro: `modelo desconhecido; formato novo precisa da aprovacao do arthur (${MODELOS_PAUTA.join(", ")})` };
  const oferta_id = limpar(p.oferta_id, 80);
  if (!oferta_id) return { ok: false, erro: "oferta_id obrigatorio" };
  const dia = limpar(p.dia, 10) || hoje;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia < hoje) return { ok: false, erro: "dia invalido ou no passado" };
  let valida_ate = limpar(p.valida_ate, 30);
  if (valida_ate) {
    const t = Date.parse(valida_ate);
    if (!Number.isFinite(t) || t <= agora.getTime()) return { ok: false, erro: "valida_ate invalida ou ja vencida" };
    valida_ate = new Date(t).toISOString();
  } else {
    // padrao: vale ate 1 hora depois do horario (a janela em que o agendador tenta o video)
    const [h, m] = horario.split(":").map(Number);
    valida_ate = new Date(Date.parse(`${dia}T00:00:00-03:00`) + ((h * 60 + m + 60) * 60_000)).toISOString();
  }
  return {
    ok: true,
    campos: {
      dia,
      horario,
      rede,
      oferta_id,
      modelo,
      gancho: limpar(p.gancho, 200),
      agente: limpar(p.agente, 40),
      experimento: limpar(p.experimento, 60),
      origem: limpar(p.origem, 120),
      referencia: limpar(p.referencia, 300),
      valida_ate,
    },
  };
}

export function criarPauta(campos: ReturnType<typeof validarNovaPauta> extends infer R ? (R extends { ok: true; campos: infer C } ? C : never) : never, autor: string): Pauta {
  const d = db();
  const agoraIso = new Date().toISOString();
  // uma pauta aprovada por horario/rede/dia: a nova substitui a anterior (que fica registrada como invalida)
  d.prepare(
    "UPDATE pautas SET estado = 'invalida', motivo = 'substituida por outra pauta', atualizado_em = ? WHERE dia = ? AND horario = ? AND rede = ? AND estado = 'aprovada'"
  ).run(agoraIso, campos.dia, campos.horario, campos.rede);
  const id = `pta_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  d.prepare(
    `INSERT INTO pautas (id, dia, horario, rede, oferta_id, modelo, gancho, agente, experimento, origem, referencia, valida_ate, estado, motivo, resultado, autor, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aprovada', '', '', ?, ?, ?)`
  ).run(id, campos.dia, campos.horario, campos.rede, campos.oferta_id, campos.modelo, campos.gancho, campos.agente, campos.experimento, campos.origem, campos.referencia, campos.valida_ate, limpar(autor, 60), agoraIso, agoraIso);
  return d.prepare("SELECT * FROM pautas WHERE id = ?").get(id) as unknown as Pauta;
}

export function listarPautas(dia: string): Pauta[] {
  return db().prepare("SELECT * FROM pautas WHERE dia = ? ORDER BY horario, rede, criado_em").all(dia) as unknown as Pauta[];
}

/**
 * Escolha pura: dada a pauta aprovada do horario e as ofertas que o bot considera elegiveis agora
 * (mesmos filtros de preco, foto e repeticao dos Reels), diz se ela pode ser usada.
 */
export function avaliarPauta<T extends { id: string }>(
  pauta: Pick<Pauta, "estado" | "valida_ate" | "oferta_id" | "dia"> | null,
  elegiveis: T[],
  hoje: string,
  agora: Date
): { usar: true; oferta: T } | { usar: false; motivo: string } {
  if (!pauta) return { usar: false, motivo: "sem pauta para o horario" };
  if (pauta.estado !== "aprovada") return { usar: false, motivo: `pauta ${pauta.estado}` };
  if (pauta.dia !== hoje) return { usar: false, motivo: "pauta de outro dia" };
  if (Date.parse(pauta.valida_ate) <= agora.getTime()) return { usar: false, motivo: "pauta vencida" };
  const oferta = elegiveis.find((o) => o.id === pauta.oferta_id);
  if (!oferta) return { usar: false, motivo: "oferta nao passa mais nos filtros do bot (preco, foto, repeticao ou nao saiu hoje)" };
  return { usar: true, oferta };
}

function pautaDoSlot(dia: string, horario: string, rede: RedePauta): Pauta | null {
  return (db()
    .prepare("SELECT * FROM pautas WHERE dia = ? AND horario = ? AND rede = ? AND estado = 'aprovada' ORDER BY criado_em DESC LIMIT 1")
    .get(dia, horario, rede) as unknown as Pauta | undefined) || null;
}

function marcar(id: string, estado: EstadoPauta, motivo: string, resultado?: object, deEstado: EstadoPauta = "aprovada"): boolean {
  const r = db()
    .prepare(`UPDATE pautas SET estado = ?, motivo = ?, resultado = COALESCE(?, resultado), atualizado_em = ? WHERE id = ? AND estado = ?`)
    .run(estado, motivo.slice(0, 300), resultado ? JSON.stringify(resultado) : null, new Date().toISOString(), id, deEstado);
  return Number(r.changes) > 0;
}

/**
 * Chamada pelo agendador na hora do video. Em "ativo", reserva a pauta (aprovada -> usada,
 * atomico: a mesma pauta nunca gera dois videos) e devolve a oferta e o modelo. Em "simulacao",
 * so registra o que faria. Qualquer erro aqui cai no fluxo atual.
 */
export function pautaParaVideo<T extends { id: string }>(
  rede: RedePauta,
  horario: string,
  hoje: string,
  elegiveis: T[],
  agora = new Date()
): { pauta: Pauta; oferta: T; modelo: ModeloPauta; gancho: string } | null {
  try {
    const modo = lerModoPauta();
    if (modo === "desligado") return null;
    const pauta = pautaDoSlot(hoje, horario, rede);
    if (!pauta) return null;
    const av = avaliarPauta(pauta, elegiveis, hoje, agora);
    if (!av.usar) {
      marcar(pauta.id, "invalida", `${av.motivo}; seguiu o fluxo atual`);
      return null;
    }
    if (modo === "simulacao") {
      marcar(pauta.id, "simulada", "simulacao: usaria esta pauta; o video seguiu o fluxo atual", { modo, oferta_id: av.oferta.id, modelo: pauta.modelo, em: agora.toISOString() });
      return null;
    }
    if (!marcar(pauta.id, "usada", "em producao")) return null;
    return { pauta, oferta: av.oferta, modelo: pauta.modelo, gancho: pauta.gancho };
  } catch {
    return null;
  }
}

/** Registra o resultado do video que saiu da pauta (ou a falha). */
export function registrarResultadoPauta(id: string, ok: boolean, info: object) {
  try {
    if (ok) marcar(id, "usada", "publicado", { ...info, publicado_em: new Date().toISOString() }, "usada");
    else marcar(id, "falhou", "o video da pauta falhou; ver resultado", info, "usada");
  } catch {
    /* registro nao pode derrubar o agendador */
  }
}
