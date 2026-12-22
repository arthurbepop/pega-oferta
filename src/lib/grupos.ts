import { sqlAguardandoPrecoDaLoja } from "./enriquecer-preco";
import { gerarId, getConfigOperacao, expirarOfertasAntigas, withTransaction } from "./db";
import { getDbV4, salvarConfigAutomacao } from "./db-v4";
import { motivoNatal, ofertaNatal, travaNatal } from "./natal";
import { FONTES_GERAIS, NICHOS, NICHOS_POR_ID, classificarNichos, lerListaNichos } from "./nichos";
import { PREFIXO_TELEGRAM, dentroDaJanela, dispararOfertaEmGrupos, inicioDoDiaISO } from "./disparador";
import { getDb } from "./db";
import { notaOferta, type DadosNota } from "./nota-oferta";
import { ESPERA_CONFERENCIA_OUTRAS_MIN, aguardandoConferencia, chaveDaOferta, contextoDaNota, fonteConfiavel } from "./contexto-nota";
import { marcarAguardandoRedes } from "./monitor-precos";
import { motivoDesconfianca } from "./confianca";
import { comentarioDaOferta } from "./comentario";
import { conferenciaLigada, conferirPrecoNaLoja } from "./conferir-preco";
import { lerRegrasRedes, type RegrasRedes } from "./regras-redes";
import { lerRegrasInstagram } from "./regras-instagram";
import { limiteDoDiaDaRede, motivoForaDoInstagram } from "./instagram-criterio";
import { PREFIXO_BUFFER, cotaLiberaCanal, esperaApresentacao } from "./buffer";
import { ConjuntoLimitado } from "./cache-limitado";
import { motivoAcessorio, pesoNaFila } from "./prioridade-nicho";
import { MOTIVO_VENCIDA, limiteValidadeISO, ofertaVencida } from "./validade-fila";
import { PREFIXO_BUG } from "./bug-alerta";

/** Canais das outras redes entram na esteira como "buffer:<id do canal>" (ver lib/buffer). */
const PREFIXO_REDE = "buffer:";
import { detectarLoja, ehLojaOficial, linkDeLojaOficial, type LojaOficial } from "./afiliado";
import { formatarMensagemOferta } from "./parser";

/** manual: a fila do grupo enche sozinha e voce manda. auto: manda sozinho no ritmo do grupo. */
export type ModoGrupo = "manual" | "auto";

export interface GrupoAuto {
  jid: string;
  nome: string;
  instancia: string;
  nichos: string[];
  modo: ModoGrupo;
  desconto_min: number;
  /** Quantas ofertas manda por vez. */
  por_ciclo: number;
  /** De quantos em quantos minutos manda. */
  intervalo_envio_min: number;
  /** Lojas aceitas (vazio = todas as oficiais). */
  lojas: LojaOficial[];
  preco_min: number;
  /** 0 = sem teto. */
  preco_max: number;
  ativo: boolean;
  ultimo_envio: string;
  criado_em: string;
  /**
   * Fork (postar junto): destinos que postam a MESMA oferta, na mesma hora, sempre que este enviar.
   * Cada espelho ainda passa pelas proprias regras (nichos, lojas, nota, limite do dia das redes).
   */
  espelhos: string[];
}

interface LinhaGrupo {
  jid: string;
  nome: string;
  instancia: string;
  nichos: string;
  modo: string;
  desconto_min: number;
  por_ciclo: number;
  intervalo_envio_min: number;
  lojas: string;
  preco_min: number;
  preco_max: number;
  ativo: number;
  ultimo_envio: string;
  criado_em: string;
  espelhos?: string;
}

/** Status de uma oferta na esteira de UM grupo. */
export type StatusNaEsteira = "fila" | "enviada" | "descartada";

let pronto = false;

export function getDbGrupos() {
  const db = getDbV4();
  if (pronto) return db;
  // Schema das tabelas grupos_auto / grupo_esteira e colunas historicas ja e garantido por src/lib/migrations.ts
  // Regra de link oficial ficou mais rigorosa: revisa uma vez o que estava na fila (o que voce mexeu na mao fica)
  if (!db.prepare("SELECT 1 FROM configuracoes WHERE chave = 'esteira_regra_link_v2'").get()) {
    db.exec("DELETE FROM grupo_esteira WHERE status = 'fila' AND manual = 0");
    db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('esteira_regra_link_v2', 'true')").run();
  }
  // Modos antigos ("com seguranca" / "total") viram automatico, com os mesmos ajustes
  db.exec("UPDATE grupos_auto SET modo = 'auto' WHERE modo IN ('seguro', 'total')");
  migrarDestinosAntigos(db);
  pronto = true;
  ligarFontesDeNichoUmaVez(db);
  reclassificarNichosNovosUmaVez(db);
  return db;
}

/**
 * Nicho novo no catalogo (ex.: Brinquedos): as ofertas ja classificadas ganham o nicho novo
 * se o titulo casar, uma vez so. Nao tira nicho de ninguem.
 */
function reclassificarNichosNovosUmaVez(db: ReturnType<typeof getDbV4>) {
  const chave = "nichos_reclassificados_v2_brinquedos";
  if (db.prepare("SELECT 1 FROM configuracoes WHERE chave = ?").get(chave)) return;
  const ofertas = db.prepare("SELECT id, titulo, nichos FROM ofertas WHERE nichos IS NOT NULL").all() as Array<{
    id: string;
    titulo: string;
    nichos: string;
  }>;
  const upd = db.prepare("UPDATE ofertas SET nichos = ? WHERE id = ?");
  for (const o of ofertas) {
    const atuais = new Set(o.nichos.split(",").filter(Boolean));
    const antes = atuais.size;
    for (const n of classificarNichos(o.titulo)) atuais.add(n);
    if (atuais.size !== antes) upd.run(Array.from(atuais).join(","), o.id);
  }
  db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES (?, 'true')").run(chave);
}

/** Quem instala ou atualiza ja ganha as fontes de todos os nichos (so na primeira vez). */
function ligarFontesDeNichoUmaVez(db: ReturnType<typeof getDbV4>) {
  const marca = db.prepare("SELECT id FROM marcas ORDER BY criado_em ASC LIMIT 1").get() as { id: string } | undefined;
  if (!marca) return; // instalacao ainda sem marca: tenta de novo na proxima
  ligarFontesGeraisUmaVez(db, marca.id);
  desligarFontesDeNoticiaUmaVez(db);
  const feito = db.prepare("SELECT 1 FROM configuracoes WHERE chave = 'fontes_nichos_v1'").get();
  if (feito) return;
  ligarFontesDosNichos(NICHOS.map((n) => n.id));
  db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('fontes_nichos_v1', 'true')").run();
}

/** Sites de noticia (sem link de loja) nao entregam oferta com link oficial: desliga uma vez. */
const FEEDS_DE_NOTICIA = [
  "canaltech.com.br",
  "adrenaline.com.br",
  "tudocelular.com",
  "tecnoblog.net",
  "olhardigital.com.br",
  "meiobit.com",
];

function desligarFontesDeNoticiaUmaVez(db: ReturnType<typeof getDbV4>) {
  const feito = db.prepare("SELECT 1 FROM configuracoes WHERE chave = 'fontes_noticia_off_v1'").get();
  if (feito) return;
  const upd = db.prepare("UPDATE fontes SET ativa = 0 WHERE url LIKE ?");
  for (const dominio of FEEDS_DE_NOTICIA) upd.run(`%${dominio}%`);
  db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('fontes_noticia_off_v1', 'true')").run();
}

/** Fontes gerais (ex.: Pechinchou) entram uma vez; se a pessoa desligar, continua desligada. */
function ligarFontesGeraisUmaVez(db: ReturnType<typeof getDbV4>, marcaId: string) {
  const feito = db.prepare("SELECT 1 FROM configuracoes WHERE chave = 'fontes_gerais_v1'").get();
  if (feito) return;
  for (const f of FONTES_GERAIS) {
    const existe = db.prepare("SELECT 1 FROM fontes WHERE url = ?").get(f.url);
    if (existe) continue;
    db.prepare(
      `INSERT INTO fontes (id, nome, tipo, url, loja_padrao, marca_id, ativa, intervalo_min, ultima_coleta, total_coletadas, criado_em, nicho)
       VALUES (?, ?, 'rss', ?, 'outra', ?, 1, 15, NULL, 0, ?, '')`
    ).run(gerarId("fnt"), f.nome, f.url, marcaId, new Date().toISOString());
  }
  db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('fontes_gerais_v1', 'true')").run();
}

/** Quem ja tinha grupos marcados na versao anterior nao perde nada. */
function migrarDestinosAntigos(db: ReturnType<typeof getDbV4>) {
  const feito = db.prepare("SELECT 1 FROM configuracoes WHERE chave = 'grupos_migrados'").get();
  if (feito) return;
  db.prepare("INSERT OR IGNORE INTO configuracoes (chave, valor) VALUES ('grupos_migrados', 'true')").run();
  const total = (db.prepare("SELECT COUNT(*) as n FROM grupos_auto").get() as { n: number }).n;
  if (total > 0) return;
  const ler = (chave: string) =>
    (db.prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(chave) as { valor: string } | undefined)
      ?.valor;
  let destinos: string[] = [];
  try {
    destinos = JSON.parse(ler("auto_destinos") || "[]");
  } catch {
    destinos = [];
  }
  if (!Array.isArray(destinos) || destinos.length === 0) return;
  const automatico = ler("auto_aprovar") === "true" && ler("auto_disparar_aprovadas") === "true";
  const desconto = Number(ler("auto_aprovar_desconto_min") || "0") || 0;
  const modo: ModoGrupo = automatico ? "auto" : "manual";
  const ins = db.prepare(
    "INSERT OR IGNORE INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em) VALUES (?, '', ?, '', ?, ?, 1, ?)"
  );
  for (const jid of destinos) {
    if (typeof jid === "string" && jid) ins.run(jid, ler("auto_instancia") || "", modo, desconto || 20, new Date().toISOString());
  }
}

function paraGrupo(l: LinhaGrupo): GrupoAuto {
  return {
    jid: l.jid,
    nome: l.nome,
    instancia: l.instancia,
    nichos: lerListaNichos(l.nichos),
    modo: l.modo === "auto" ? "auto" : "manual",
    desconto_min: Number(l.desconto_min) || 0,
    por_ciclo: Math.max(1, Number(l.por_ciclo) || 1),
    intervalo_envio_min: Math.max(1, Number(l.intervalo_envio_min) || 5),
    lojas: (l.lojas || "").split(",").filter((x): x is LojaOficial => ehLojaOficial(x)),
    preco_min: Number(l.preco_min) || 0,
    preco_max: Number(l.preco_max) || 0,
    ativo: Boolean(l.ativo),
    ultimo_envio: l.ultimo_envio || "",
    criado_em: l.criado_em,
    espelhos: (l.espelhos || "").split(",").map((s) => s.trim()).filter(Boolean),
  };
}

/**
 * Fork: cada conexao ativa do Telegram aparece como destino da esteira (telegram:<id>), para o
 * piloto automatico postar nela como posta nos grupos do WhatsApp. Destino removido pelo usuario
 * nao volta sozinho (INSERT OR IGNORE so cria o que ainda nao existe).
 */
function sincronizarDestinosTelegram() {
  try {
    const conexoes = getDb()
      .prepare("SELECT id, nome, destino FROM conexoes WHERE tipo = 'telegram' AND ativa = 1")
      .all() as unknown as Array<{ id: string; nome: string; destino: string }>;
    if (!conexoes.length) return;
    const ins = getDbGrupos().prepare(
      "INSERT OR IGNORE INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em) VALUES (?, ?, 'telegram', '', 'manual', 0, 1, ?)"
    );
    for (const c of conexoes) {
      ins.run(PREFIXO_TELEGRAM + c.id, `Telegram · ${c.destino || c.nome}`.slice(0, 120), new Date().toISOString());
    }
  } catch {
    /* sem tabela de conexoes ainda */
  }
}

export function listarGrupos(): GrupoAuto[] {
  const db = getDbGrupos();
  sincronizarDestinosTelegram();
  return (db.prepare("SELECT * FROM grupos_auto ORDER BY criado_em ASC").all() as unknown as LinhaGrupo[]).map(paraGrupo);
}

function grupoPorJid(jid: string): GrupoAuto | null {
  const l = getDbGrupos().prepare("SELECT * FROM grupos_auto WHERE jid = ?").get(jid) as unknown as LinhaGrupo | undefined;
  return l ? paraGrupo(l) : null;
}

export function adicionarGrupo(jid: string, nome: string, instancia: string): GrupoAuto {
  const db = getDbGrupos();
  db.prepare(
    `INSERT INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em)
     VALUES (?, ?, ?, '', 'manual', 0, 1, ?)
     ON CONFLICT(jid) DO UPDATE SET nome = excluded.nome, instancia = excluded.instancia, ativo = 1`
  ).run(jid, nome.slice(0, 120), instancia.slice(0, 80), new Date().toISOString());
  // Grupo conectado = a busca automatica precisa estar ligada para a esteira dele encher
  salvarConfigAutomacao({ ativo: true, coletar_rss: true });
  triarGrupo(jid);
  return grupoPorJid(jid)!;
}

export function atualizarGrupo(
  jid: string,
  parcial: Partial<
    Pick<
      GrupoAuto,
      | "nome"
      | "instancia"
      | "nichos"
      | "modo"
      | "desconto_min"
      | "por_ciclo"
      | "intervalo_envio_min"
      | "lojas"
      | "preco_min"
      | "preco_max"
      | "ativo"
      | "espelhos"
    >
  >
): GrupoAuto | null {
  const db = getDbGrupos();
  const atual = grupoPorJid(jid);
  if (!atual) return null;
  const num = (v: unknown, padrao: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : padrao;
  };
  const novo: GrupoAuto = {
    ...atual,
    nome: (parcial.nome ?? atual.nome).slice(0, 120),
    instancia: (parcial.instancia ?? atual.instancia).slice(0, 80),
    nichos: parcial.nichos !== undefined ? parcial.nichos.filter((n) => NICHOS_POR_ID.has(n)) : atual.nichos,
    modo: parcial.modo === "auto" || parcial.modo === "manual" ? parcial.modo : atual.modo,
    desconto_min: Math.round(num(parcial.desconto_min ?? atual.desconto_min, atual.desconto_min)),
    por_ciclo: Math.max(1, Math.round(num(parcial.por_ciclo ?? atual.por_ciclo, atual.por_ciclo))),
    intervalo_envio_min: Math.max(
      1,
      Math.round(num(parcial.intervalo_envio_min ?? atual.intervalo_envio_min, atual.intervalo_envio_min))
    ),
    lojas: parcial.lojas !== undefined ? parcial.lojas.filter((x) => ehLojaOficial(x)) : atual.lojas,
    preco_min: num(parcial.preco_min ?? atual.preco_min, atual.preco_min),
    preco_max: num(parcial.preco_max ?? atual.preco_max, atual.preco_max),
    ativo: parcial.ativo !== undefined ? parcial.ativo : atual.ativo,
    espelhos:
      parcial.espelhos !== undefined
        ? Array.from(new Set(parcial.espelhos.map(String))).filter((j) => j && j !== jid && grupoPorJid(j))
        : atual.espelhos,
  };
  withTransaction(db, () => {
    db.prepare(
      `UPDATE grupos_auto SET nome = ?, instancia = ?, nichos = ?, modo = ?, desconto_min = ?, por_ciclo = ?,
         intervalo_envio_min = ?, lojas = ?, preco_min = ?, preco_max = ?, ativo = ?, espelhos = ? WHERE jid = ?`
    ).run(
      novo.nome,
      novo.instancia,
      novo.nichos.join(","),
      novo.modo,
      novo.desconto_min,
      novo.por_ciclo,
      novo.intervalo_envio_min,
      novo.lojas.join(","),
      novo.preco_min,
      novo.preco_max,
      Number(novo.ativo),
      novo.espelhos.join(","),
      jid
    );
    if (parcial.nichos !== undefined) ligarFontesDosNichos(novo.nichos);
    // Mudou o filtro: a esteira do grupo e refeita na hora (o que voce mexeu na mao fica)
    const mudouFiltro = ["nichos", "desconto_min", "lojas", "preco_min", "preco_max"].some(
      (k) => (parcial as Record<string, unknown>)[k] !== undefined
    );
    if (mudouFiltro) {
      db.prepare("DELETE FROM grupo_esteira WHERE jid = ? AND status IN ('fila', 'descartada') AND manual = 0").run(jid);
    }
    if (novo.modo === "auto") salvarConfigAutomacao({ ativo: true, coletar_rss: true });
    triarGrupo(jid);
  });
  return grupoPorJid(jid);
}

export function removerGrupo(jid: string) {
  const db = getDbGrupos();
  withTransaction(db, () => {
    db.prepare("DELETE FROM grupos_auto WHERE jid = ?").run(jid);
    db.prepare("DELETE FROM grupo_esteira WHERE jid = ?").run(jid);
  });
}

/** Escolheu o nicho, as fontes dele ja passam a garimpar. */
export function ligarFontesDosNichos(nichos: string[]): number {
  const db = getDbGrupos();
  const marca = db.prepare("SELECT id FROM marcas ORDER BY criado_em ASC LIMIT 1").get() as { id: string } | undefined;
  if (!marca) return 0;
  let ligadas = 0;
  for (const escolhido of nichos) {
    // Subnicho (ex.: Placas de vídeo) liga as fontes do nicho pai sem trocar o nicho da fonte
    const original = NICHOS_POR_ID.get(escolhido);
    const nicho = original?.pai ? NICHOS_POR_ID.get(original.pai) : original;
    if (!nicho) continue;
    const id = nicho.id;
    for (const f of nicho.fontes) {
      const existe = db.prepare("SELECT id, ativa FROM fontes WHERE url = ?").get(f.url) as
        | { id: string; ativa: number }
        | undefined;
      if (existe) {
        db.prepare("UPDATE fontes SET ativa = 1, nicho = ? WHERE id = ?").run(id, existe.id);
        if (!existe.ativa) ligadas++;
      } else {
        db.prepare(
          `INSERT INTO fontes (id, nome, tipo, url, loja_padrao, marca_id, ativa, intervalo_min, ultima_coleta, total_coletadas, criado_em, nicho)
           VALUES (?, ?, 'rss', ?, 'outra', ?, 1, 15, NULL, 0, ?, ?)`
        ).run(gerarId("fnt"), f.nome, f.url, marca.id, new Date().toISOString(), id);
        ligadas++;
      }
    }
  }
  return ligadas;
}

/** Da nicho para as ofertas que ainda nao tem (titulo + nicho da fonte de onde vieram). */
export function classificarOfertasPendentes(): number {
  const db = getDbGrupos();
  const pendentes = db
    .prepare(
      `SELECT o.id, o.titulo, COALESCE(f.nicho, '') AS nicho_fonte
       FROM ofertas o LEFT JOIN fontes f ON f.id = o.fonte_id
       WHERE o.nichos IS NULL LIMIT 2000`
    )
    .all() as Array<{ id: string; titulo: string; nicho_fonte: string }>;
  if (!pendentes.length) return 0;
  const upd = db.prepare("UPDATE ofertas SET nichos = ? WHERE id = ?");
  withTransaction(db, () => {
    for (const p of pendentes) {
      const nichos = new Set(classificarNichos(p.titulo));
      if (p.nicho_fonte) nichos.add(p.nicho_fonte);
      upd.run(Array.from(nichos).join(","), p.id);
    }
  });
  return pendentes.length;
}

// ---------- Esteira de cada grupo ----------

interface OfertaTriagem {
  id: string;
  titulo: string;
  loja: string;
  preco_antigo: number | null;
  imagem_url: string;
  preco: number;
  desconto_pct: number | null;
  cupom: string;
  url_afiliado: string;
  url_original?: string | null;
  nichos: string | null;
  hash_dedup?: string | null;
  /** Hora do post na fonte. */
  criado_em?: string;
  /** Repost de queda de preco: o preco que o canal postou antes. */
  repost_preco_anterior?: number | null;
}

/**
 * Fork (13/12/2026): oferta velha perde prioridade na fila (5 pontos por hora desde o post na
 * fonte). Na auditoria, metade das ofertas levava mais de 28 min para sair e 10% mais de 2h50.
 */
export const PENALIDADE_POR_HORA = 5;
export function penalidadeDeIdade(criadoEm: string | undefined, agora = Date.now()): number {
  const t = Date.parse(criadoEm || "");
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.round(((agora - t) / 3_600_000) * PENALIDADE_POR_HORA));
}

/** Grupos de WhatsApp/Telegram: o mesmo produto nao repete no mesmo destino por 2 dias. */
export const DIAS_SEM_REPETIR_GRUPO = 2;
/** ...a nao ser que o preco tenha caido pelo menos 5% desde a ultima vez. */
export const QUEDA_PARA_REPETIR = 0.95;

/**
 * Ultimo preco postado de cada produto (chave estavel, lib/produto-chave) neste destino.
 * Pega o mesmo produto vindo de outra fonte, de outro vendedor ou com outro titulo.
 */
const cachePostados = new Map<string, { em: number; mapa: Map<string, { preco: number; em: string }> }>();
function postadosPorProduto(jid: string, desde: string): Map<string, { preco: number; em: string }> {
  const guardado = cachePostados.get(jid);
  if (guardado && Date.now() - guardado.em < 60_000) return guardado.mapa;
  const rows = getDbGrupos()
    .prepare(
      `SELECT o.titulo, o.url_original, o.url_afiliado, o.preco, e.criado_em FROM envios e JOIN ofertas o ON o.id = e.oferta_id
       WHERE e.destino = ? AND e.status IN ('enviado', 'simulado') AND e.criado_em >= ? ORDER BY e.criado_em DESC LIMIT 1500`
    )
    .all(jid, desde) as Array<{ titulo: string; url_original: string; url_afiliado: string; preco: number; criado_em: string }>;
  const mapa = new Map<string, { preco: number; em: string }>();
  for (const r of rows) {
    const chave = chaveDaOferta({ ...r, loja: "", preco_antigo: null });
    if (chave && !mapa.has(chave)) mapa.set(chave, { preco: r.preco, em: r.criado_em });
  }
  cachePostados.set(jid, { em: Date.now(), mapa });
  return mapa;
}

/** Depois de um envio, o cache do destino precisa ver o produto que acabou de sair. */
export function esquecerPostados(jid: string) {
  cachePostados.delete(jid);
}

/** Motivo de repeticao do mesmo produto, ou null (puro, testado em tests/auditoria2.test.mjs). */
export function motivoRepetido(ultimo: { preco: number } | undefined, preco: number, dias: number): string | null {
  if (!ultimo) return null;
  if (preco > 0 && preco <= ultimo.preco * QUEDA_PARA_REPETIR) return null;
  return `Mesmo produto já saiu neste canal nos últimos ${dias} dias (sem queda de preço)`;
}

/** Motivo de quando o link nao leva a tag do usuario (ver religar-links). */
export const TETO_DESCONTO_SEM_CONFERENCIA = 60;
export const MOTIVO_SEM_TAG = "Link sem a sua tag de afiliado";

const NOME_LOJA: Record<string, string> = {
  amazon: "Amazon",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  aliexpress: "AliExpress",
  kabum: "KaBuM!",
  acer: "Acer Store",
};

/** Destino das outras redes (canal do Buffer). */
export function ehDestinoRede(jid: string) {
  return jid.startsWith(PREFIXO_REDE);
}

/** null = serve para o grupo. Texto = motivo do descarte. Nas outras redes vale tambem a nota minima. */
/**
 * Regras que nao dependem da conferencia de preco (link, loja, nicho, preco, foto, faixa de preco).
 * A oferta que ja cai aqui nao espera a conferencia nas redes nem gasta busca do Google.
 */
export function motivoAntesDaConferencia(g: GrupoAuto, o: OfertaTriagem): string | null {
  const loja = detectarLoja(o.url_afiliado || "");
  if (!linkDeLojaOficial(o.url_afiliado)) return "Sem link oficial de loja";
  if (g.lojas.length && !(g.lojas as string[]).includes(loja)) return `${NOME_LOJA[loja] || loja} desmarcada no grupo`;
  if (ofertaNatal(o)) {
    const veto = motivoNatal(g.nome, 0);
    if (veto) return veto;
    if (!(o.preco > 0)) return "Sem preço";
  } else if (g.nichos.length) {
    const daOferta = (o.nichos || "").split(",").filter(Boolean);
    if (!daOferta.some((n) => g.nichos.includes(n))) return "Fora do nicho do grupo";
  }
  if (!(o.preco > 0) && !o.cupom) return "Sem preço";
  if (!/^https?:\/\//i.test(o.imagem_url || "")) return "Sem foto do produto";
  if (g.preco_min > 0 && o.preco < g.preco_min) return `Abaixo de R$ ${g.preco_min}`;
  if (g.preco_max > 0 && o.preco > g.preco_max) return `Acima de R$ ${g.preco_max}`;
  return null;
}

export function motivoDescarte(g: GrupoAuto, o: OfertaTriagem, regras?: RegrasRedes): string | null {
  const loja = detectarLoja(o.url_afiliado || "");
  const basico = motivoAntesDaConferencia(g, o);
  if (basico) return basico;
  // Historico de precos + comissao (lib/contexto-nota): com historico, o desconto que vale e o real
  const contexto = contextoDaNota({ ...o, loja });
  if (contexto.avaliacao?.pior_recorrente) return "Preço mais de 2% acima de ofertas em dois dias recentes";
  if (contexto.avaliacao?.de_inflado && contexto.avaliacao.confianca === "baixa")
    return "Desconto sem referência: preço anterior superior ao dobro";
  // La Promotion / EconoMister (fonte confiavel): a verificacao de preco nao descarta
  const confiavel = contexto.fonteConfiavel === true;
  const desconfianca = motivoDesconfianca({ loja, nichos: o.nichos }, confiavel ? undefined : contexto.historico);
  if (desconfianca) return desconfianca;
  const comHistorico = !confiavel && contexto.historico.suficiente && contexto.historico.desconto_real !== null;
  const desconto = comHistorico ? contexto.historico.desconto_real! : Number(o.desconto_pct) || 0;
  // Fork: desconto DESCONHECIDO nao e desconto 0%. A fonte nao deu o preco "de" e nao ha historico
  // (ex.: DualSense a R$ 287 da La Promotion, iPhone 16e): as fontes sao canais de promocao, entao
  // nao descarta por isso. Nas redes a nota minima continua valendo.
  const descontoConhecido = comHistorico || Number(o.desconto_pct) > 0 || Boolean(o.preco_antigo && o.preco_antigo > o.preco);
  // Fork (09/12/2026): acessorio so entra se for de marca conhecida ou erro de preco
  // Fork (15/12/2026): desconto acima de 60% sem nenhuma conferencia (historico ou mercado) e quase
  // sempre "de" inflado (Azzaro Wanted "de R$ 1.299", relogio OPK "de R$ 240"). Fonte confiavel passa.
  const conferido = comHistorico || contexto.avaliacao?.confianca === "alta" || contexto.avaliacao?.confianca === "media";
  if (!confiavel && !conferido && descontoConhecido && desconto > TETO_DESCONTO_SEM_CONFERENCIA)
    return `Desconto de ${desconto}% fora do normal`;
  const acessorio = motivoAcessorio({ titulo: o.titulo, nichos: o.nichos, desconto: descontoConhecido ? desconto : 0 });
  if (acessorio) return acessorio;
  if (g.desconto_min > 0 && descontoConhecido && desconto < g.desconto_min) return `Desconto ${desconto}% (mínimo ${g.desconto_min}%)`;
  if (regras && regras.nota_min > 0) {
    const { nota } = notaOferta({ ...o, loja }, contexto);
    if (nota < regras.nota_min) return `Nota ${nota} (mínimo ${regras.nota_min})`;
  }
  // Fork: Instagram sem story leva so bombas (com story, toda oferta serve; o feed decide na hora)
  if (ehDestinoRede(g.jid) && g.instancia === "instagram") {
    const fora = motivoForaDoInstagram(notaOferta({ ...o, loja }, contexto).nota, lerRegrasInstagram());
    if (fora) return fora;
  }
  return null;
}

/** Toda oferta nova passa pela esteira do grupo: vai pra fila ou e descartada com o motivo. Rapido (so banco). */
export function triarGrupo(jid: string): { fila: number; descartadas: number } {
  const db = getDbGrupos();
  const g = grupoPorJid(jid);
  if (!g) return { fila: 0, descartadas: 0 };
  classificarOfertasPendentes();
  // Fork: oferta nova sem preco "de" de loja que o bot confere (Amazon; ML com o app) espera a
  // conferencia na loja (lib/enriquecer-preco) por ate 30 min, em vez de cair por "desconto 0%"
  const espera = sqlAguardandoPrecoDaLoja();
  const novas = db
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.imagem_url, o.desconto_pct, o.cupom, o.url_afiliado, o.url_original, o.nichos, o.hash_dedup, o.criado_em, o.repost_preco_anterior
       FROM ofertas o
       WHERE o.exemplo = 0 AND o.status != 'descartada'
         AND NOT EXISTS (SELECT 1 FROM grupo_esteira x WHERE x.jid = ? AND x.oferta_id = o.id)
         ${espera.sql}`
    )
    .all(jid, ...espera.args) as unknown as OfertaTriagem[];
  const jaEnviada = db.prepare(
    // 'incerto' (timeout no Buffer) tambem trava: o post pode ter saido, repetir duplicaria
    "SELECT 1 FROM envios WHERE oferta_id = ? AND destino = ? AND status IN ('enviado', 'simulado', 'incerto') LIMIT 1"
  );
  const ins = db.prepare(
    "INSERT OR IGNORE INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em) VALUES (?, ?, ?, ?, 0, ?, ?)"
  );
  const agora = new Date().toISOString();
  const regras = ehDestinoRede(jid) ? lerRegrasRedes() : undefined;
  // Mesmo produto (mesmo titulo, outra oferta) ja saiu neste canal nos ultimos dias?
  const repetido = db.prepare(
    `SELECT 1 FROM envios e JOIN ofertas o2 ON o2.id = e.oferta_id
     WHERE e.destino = ? AND e.status IN ('enviado', 'simulado') AND e.criado_em >= ? AND o2.titulo = ? AND e.oferta_id != ? LIMIT 1`
  );
  const desdeRepetir = regras?.nao_repetir_dias ? new Date(Date.now() - regras.nao_repetir_dias * 86_400_000).toISOString() : "";
  let fila = 0;
  let descartadas = 0;
  if (!novas.length) return { fila, descartadas };
  // Fork (13/12/2026): repeticao pelo PRODUTO (chave estavel), em todos os destinos
  const diasRepetir = regras?.nao_repetir_dias || DIAS_SEM_REPETIR_GRUPO;
  const postados = postadosPorProduto(jid, new Date(Date.now() - diasRepetir * 86_400_000).toISOString());
  // Redes: oferta do ML, Amazon, KaBuM!, AliExpress ou Acer sem preco conferido fica de fora desta
  // triagem e volta na proxima (lib/contexto-nota). Grupos nao esperam.
  const esperando: Array<{ id: string; criado_em: string }> = [];
  withTransaction(db, () => {
    for (const o of novas) {
      if (regras && !motivoAntesDaConferencia(g, o) && aguardandoConferencia({ ...o, loja: detectarLoja(o.url_afiliado || "") || o.loja })) {
        esperando.push({ id: o.id, criado_em: o.criado_em || "" });
        continue;
      }
      if (jaEnviada.get(o.id, jid)) {
        ins.run(jid, o.id, "enviada", "", agora, agora);
        continue;
      }
      // Fork (09/12/2026): oferta que chegou ha mais de 3h nem entra (ex.: o que a fonte postou
      // enquanto o bot estava desligado); o preco provavelmente ja mudou
      let motivo = ofertaVencida(o.criado_em) ? MOTIVO_VENCIDA : motivoDescarte(g, o, regras);
      // Repost de queda de preco (lib/repost-queda) passa pela regra de titulo; a de produto abaixo ja libera queda de 5%
      if (!motivo && desdeRepetir && !o.repost_preco_anterior && repetido.get(jid, desdeRepetir, o.titulo, o.id)) {
        motivo = `Já saiu neste canal nos últimos ${regras!.nao_repetir_dias} dias`;
      }
      if (!motivo) motivo = motivoRepetido(postados.get(chaveDaOferta(o)), o.preco, diasRepetir) || "";
      ins.run(jid, o.id, motivo ? "descartada" : "fila", motivo || "", agora, agora);
      if (motivo) descartadas++;
      else fila++;
    }
  });
  // O monitor de precos confere essas primeiro (catalogo do ML e Google)
  if (regras) marcarAguardandoRedes(esperando, ESPERA_CONFERENCIA_OUTRAS_MIN + 5);
  return { fila, descartadas };
}

export function triarTodos() {
  for (const g of listarGrupos()) triarGrupo(g.jid);
  limparFilas();
}

/**
 * Fork (09/12/2026): a fila so guarda o que ainda pode sair com o preco certo.
 * - Oferta que chegou ha mais de 3h sai da fila (lib/validade-fila). "Mandar pra fila" na mao fica.
 * - Espelho (ex.: grupo do WhatsApp que posta junto com o Telegram) nao escolhe oferta sozinho:
 *   o que o destino principal ja postou sem ele sai da fila dele, em vez de acumular.
 */
export function limparFilas(): { vencidas: number; espelho: number } {
  const db = getDbGrupos();
  const agora = new Date().toISOString();
  const vencidas = db
    .prepare(
      `UPDATE grupo_esteira SET status = 'descartada', motivo = ?, atualizado_em = ?
       WHERE status = 'fila' AND manual = 0
         AND oferta_id IN (SELECT id FROM ofertas WHERE criado_em < ?)`
    )
    .run(MOTIVO_VENCIDA, agora, limiteValidadeISO()).changes;
  let espelho = 0;
  for (const g of listarGrupos()) {
    if (!g.ativo || g.modo !== "auto" || !g.espelhos.length) continue;
    for (const jid of g.espelhos) {
      espelho += Number(
        db
          .prepare(
            `UPDATE grupo_esteira SET status = 'descartada', motivo = ?, atualizado_em = ?
             WHERE jid = ? AND status = 'fila' AND manual = 0
               AND oferta_id IN (SELECT oferta_id FROM grupo_esteira WHERE jid = ? AND status = 'enviada')`
          )
          .run(`Saiu em ${g.nome || "outro destino"} sem este grupo`, agora, jid, g.jid).changes
      );
    }
  }
  return { vencidas: Number(vencidas), espelho };
}

export interface ItemEsteira {
  oferta_id: string;
  status: StatusNaEsteira;
  motivo: string;
  manual: boolean;
  atualizado_em: string;
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  cupom: string;
  imagem_url: string;
  url_afiliado: string;
  nichos: string | null;
  criado_em: string;
  /** Texto exatamente como vai (ou foi) para o grupo. */
  mensagem: string;
}

/** A esteira de um grupo, pronta pra tela. */
export function esteiraDoGrupo(jid: string, limite = 200, opcoes: { resumirDescartadas?: boolean } = {}) {
  const db = getDbGrupos();
  triarGrupo(jid);
  const marca = db.prepare("SELECT template_mensagem FROM marcas ORDER BY criado_em ASC LIMIT 1").get() as
    | { template_mensagem: string }
    | undefined;
  const ultimaMensagem = db.prepare(
    "SELECT mensagem FROM envios WHERE oferta_id = ? AND destino = ? AND status IN ('enviado', 'simulado') ORDER BY criado_em DESC LIMIT 1"
  );
  const listar = (status: StatusNaEsteira, ordem: string) =>
    (
      db
        .prepare(
          `SELECT x.oferta_id, x.status, x.motivo, x.manual, x.atualizado_em, o.*
           FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id
           WHERE x.jid = ? AND x.status = ? ${status === "fila" ? "AND o.status != 'descartada'" : ""}
           ORDER BY ${ordem} LIMIT ?`
        )
        .all(jid, status, limite) as unknown as Array<Record<string, unknown>>
    ).map((r) => {
      let mensagem = "";
      if (status === "enviada") {
        mensagem = (ultimaMensagem.get(r.oferta_id as string, jid) as { mensagem: string } | undefined)?.mensagem || "";
      }
      // A central só mostra o motivo e os dados do cartão nas descartadas.
      if (!mensagem && !(status === "descartada" && opcoes.resumirDescartadas)) {
        try {
          mensagem = formatarMensagemOferta(r as never, marca?.template_mensagem || "", {
            comentario: comentarioDaOferta(r as never),
          });
        } catch {
          mensagem = String(r.titulo || "");
        }
      }
      return {
        oferta_id: r.oferta_id as string,
        // o.* tambem tem "status" (o da oferta): aqui vale o status na esteira deste grupo
        status,
        motivo: String(r.motivo || ""),
        manual: Boolean(r.manual),
        atualizado_em: String(r.atualizado_em || ""),
        titulo: String(r.titulo || ""),
        loja: String(r.loja || ""),
        preco: Number(r.preco) || 0,
        preco_antigo: r.preco_antigo == null ? null : Number(r.preco_antigo),
        desconto_pct: r.desconto_pct == null ? null : Number(r.desconto_pct),
        cupom: String(r.cupom || ""),
        imagem_url: String(r.imagem_url || ""),
        url_afiliado: String(r.url_afiliado || ""),
        nichos: (r.nichos as string | null) ?? null,
        criado_em: String(r.criado_em || ""),
        mensagem,
      } satisfies ItemEsteira;
    });
  const contar = (status: StatusNaEsteira) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) as n FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id
           WHERE x.jid = ? AND x.status = ? ${status === "fila" ? "AND o.status != 'descartada'" : ""}`
        )
        .get(jid, status) as { n: number }
    ).n;
  return {
    fila: listar("fila", "o.criado_em DESC"),
    enviadas: listar("enviada", "x.atualizado_em DESC"),
    descartadas: listar("descartada", "x.atualizado_em DESC"),
    total: { fila: contar("fila"), enviadas: contar("enviada"), descartadas: contar("descartada") },
  };
}

/** Voce mexeu na mao: descartar ou devolver pra fila. Isso fica, mesmo se mudar o filtro. */
export function moverNaEsteira(jid: string, ofertaId: string, para: "fila" | "descartada") {
  getDbGrupos()
    .prepare(
      `INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(jid, oferta_id) DO UPDATE SET status = excluded.status, motivo = excluded.motivo,
         manual = 1, atualizado_em = excluded.atualizado_em`
    )
    .run(jid, ofertaId, para, para === "descartada" ? "Descartada por você" : "", new Date().toISOString(), new Date().toISOString());
}

/** A trava so pediu pra esperar o intervalo entre envios: tenta de novo na proxima volta do relogio. */
const RE_ESPERA_INTERVALO = /^(Intervalo de \d+s entre envios|Ritmo do dia)/;

async function enviarUma(
  g: GrupoAuto,
  ofertaId: string,
  opcoes: { conferirPreco?: boolean } = {}
): Promise<{ ok: boolean; parar: boolean; detalhe: string; esperando?: boolean }> {
  const db = getDbGrupos();
  const agora = new Date().toISOString();
  const marcar = (status: StatusNaEsteira, motivo = "") =>
    db
      .prepare(
        `INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(jid, oferta_id) DO UPDATE SET status = excluded.status, motivo = excluded.motivo,
           atualizado_em = excluded.atualizado_em`
      )
      .run(g.jid, ofertaId, status, motivo, agora, agora);

  // Fork (13/12/2026): o mesmo produto pode ter entrado na fila duas vezes (duas fontes ao mesmo
  // tempo); na hora de sair, confere de novo se ele ja foi para este destino
  if (opcoes.conferirPreco) {
    const o = db.prepare("SELECT titulo, preco, url_original, url_afiliado, nichos FROM ofertas WHERE id = ?").get(ofertaId) as
      | { titulo: string; preco: number; url_original: string; url_afiliado: string; nichos: string | null }
      | undefined;
    if (o) {
      if (ofertaNatal(o)) {
        const veto = travaNatal(db, g.jid, g.nome);
        if (veto) {
          marcar("descartada", veto);
          return { ok: false, parar: false, detalhe: veto };
        }
      }
      const regras = ehDestinoRede(g.jid) ? lerRegrasRedes() : undefined;
      const dias = regras?.nao_repetir_dias || DIAS_SEM_REPETIR_GRUPO;
      const ultimo = postadosPorProduto(g.jid, new Date(Date.now() - dias * 86_400_000).toISOString()).get(
        chaveDaOferta({ ...o, loja: "", preco_antigo: null })
      );
      const repetido = motivoRepetido(ultimo, o.preco, dias);
      if (repetido) {
        marcar("descartada", repetido);
        return { ok: false, parar: false, detalhe: repetido };
      }
    }
  }

  // Fork: antes do envio automatico, rele o preco na loja (subiu ou esgotou = nao posta)
  if (opcoes.conferirPreco && conferenciaLigada()) {
    const oferta = db
      .prepare("SELECT id, preco, url_original, url_afiliado, hash_dedup, cupom, texto_original FROM ofertas WHERE id = ?")
      .get(ofertaId) as Parameters<typeof conferirPrecoNaLoja>[0] | undefined;
    if (oferta) {
      const c = await conferirPrecoNaLoja(oferta);
      if (c.acao === "barra") {
        marcar("descartada", c.motivo);
        return { ok: false, parar: false, detalhe: c.motivo };
      }
    }
  }

  // Fork (postar junto): os espelhos que aceitam esta oferta recebem no mesmo disparo
  const espelhos = espelhosQueAceitam(g, ofertaId);

  // Mesmo caminho no modo teste e no de verdade: confere link e tag, aplica as travas e,
  // no modo teste, so registra como simulado.
  const r = await dispararOfertaEmGrupos(ofertaId, [g.jid, ...espelhos], {
    instancia: g.instancia || undefined,
    juntos: espelhos.length > 0,
  });
  if (!r) {
    marcar("descartada", "Oferta apagada");
    return { ok: false, parar: false, detalhe: "Oferta nao encontrada." };
  }
  // Espelho que recebeu sai da fila dele como enviada (nao repete depois)
  for (const res of r.resultados) {
    if (res.destino !== g.jid && res.ok) {
      db.prepare(
        `INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em)
         VALUES (?, ?, 'enviada', 'Postado junto', 0, ?, ?)
         ON CONFLICT(jid, oferta_id) DO UPDATE SET status = 'enviada', motivo = 'Postado junto', atualizado_em = excluded.atualizado_em`
      ).run(res.destino, ofertaId, agora, agora);
      db.prepare("UPDATE grupos_auto SET ultimo_envio = ? WHERE jid = ?").run(agora, res.destino);
    }
  }
  for (const res of r.resultados) if (res.ok) esquecerPostados(res.destino);
  const principalOk = r.resultados.find((x) => x.destino === g.jid)?.ok ?? r.enviados > 0;
  if (principalOk) {
    marcar("enviada");
    return { ok: true, parar: false, detalhe: r.detalhe };
  }
  // Buffer sem confirmacao (timeout/5xx): o post pode ter saido. Sai da fila para nao duplicar;
  // o envio fica 'incerto' (fora das metricas) e a triagem nao devolve a oferta a este destino.
  if (ficouIncerto(r.resultados, g.jid)) {
    marcar("descartada", MOTIVO_INCERTO);
    return { ok: false, parar: true, detalhe: r.detalhe };
  }
  if (r.status === "bloqueado" && r.detalhe.startsWith("Preço em quarentena")) {
    marcar("descartada", r.detalhe);
    return { ok: false, parar: false, detalhe: r.detalhe };
  }
  if (r?.status === "erro" && /link oficial/i.test(r.detalhe)) {
    marcar("descartada", "Sem link oficial de loja");
    return { ok: false, parar: false, detalhe: r.detalhe };
  }
  // Link sem a tag do usuario: tira da fila e segue com as proximas (antes travava o grupo inteiro).
  // Quando ele salvar/corrigir a tag, o religar-links devolve a oferta pra fila.
  if (r?.status === "erro" && /SUA tag/i.test(r.detalhe)) {
    marcar("descartada", MOTIVO_SEM_TAG);
    return { ok: false, parar: false, detalhe: r.detalhe };
  }
  // Horario, limite do dia, intervalo ou WhatsApp fora: a oferta fica na fila e tenta depois
  const detalhe = r?.detalhe || "Falha no envio";
  return { ok: false, parar: true, detalhe, esperando: RE_ESPERA_INTERVALO.test(detalhe) };
}

/** Motivo na esteira quando o Buffer nao confirmou o post (timeout/5xx). */
export const MOTIVO_INCERTO = "Buffer não confirmou; não repito para não duplicar";

/** O envio a ESTE destino ficou sem confirmacao do Buffer? (outro destino incerto nao conta) */
export function ficouIncerto(resultados: { destino: string; incerto?: boolean }[], jid: string): boolean {
  return Boolean(resultados.find((x) => x.destino === jid)?.incerto);
}

/**
 * Sai a melhor nota da fila, nao a mais nova (empate: a mais nova). Vale para todos os destinos:
 * a nota considera desconto real (historico de precos) e comissao estimada (lib/contexto-nota).
 * Fork (09/12/2026): na escolha, hardware de peso ganha pontos e acessorio perde (lib/prioridade-nicho).
 * Fork (10/12/2026): oferta vinda do La Promotion fura a fila e sai antes das outras.
 */
function melhoresDaFila(jid: string, desde: string, quantidade: number): string[] {
  const fila = getDbGrupos()
    .prepare(
      `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.criado_em, o.hash_dedup, o.nichos, o.origem_label
       FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id
       WHERE x.jid = ? AND x.status = 'fila' AND o.status != 'descartada' AND o.criado_em >= ?
       ORDER BY o.criado_em DESC LIMIT 300`
    )
    .all(jid, desde) as unknown as Array<
    DadosNota & { id: string; criado_em: string; hash_dedup: string; nichos: string | null; origem_label: string | null }
  >;
  return fila
    .map((o) => ({
      id: o.id,
      nota:
        notaOferta(o, contextoDaNota(o)).nota +
        pesoNaFila({ titulo: o.titulo, nichos: o.nichos }) -
        penalidadeDeIdade(o.criado_em),
      criado_em: o.criado_em,
      prioridade: /la promotion/i.test(o.origem_label || "") ? 1 : 0,
    }))
    .sort((a, b) => b.prioridade - a.prioridade || b.nota - a.nota || b.criado_em.localeCompare(a.criado_em))
    .slice(0, quantidade)
    .map((o) => o.id);
}

/** Canal das redes pode postar agora? Respeita o horario e o limite por dia das regras. */
function redeLiberada(jid: string): boolean {
  const regras = lerRegrasRedes();
  if (!dentroDaJanela(regras.horario_inicio, regras.horario_fim)) return false;
  // Fork: o Instagram tem limite proprio (menor)
  const instancia = (getDbGrupos().prepare("SELECT instancia FROM grupos_auto WHERE jid = ?").get(jid) as { instancia: string } | undefined)?.instancia || "";
  // Fork: nao estoura a cota mensal da API do Buffer (o que sobra e dividido pelos dias do mes)
  if (jid.startsWith(PREFIXO_BUFFER) && !cotaLiberaCanal(jid.slice(PREFIXO_BUFFER.length), instancia).ok) return false;
  // Fork: Threads e Instagram so recebem oferta depois do post de apresentacao (botao na tela Redes)
  if (jid.startsWith(PREFIXO_BUFFER) && esperaApresentacao(jid.slice(PREFIXO_BUFFER.length), instancia)) return false;
  const limite = limiteDoDiaDaRede(instancia, regras.limite_dia, lerRegrasInstagram());
  if (limite <= 0) return true;
  const hoje = (
    getDbGrupos()
      .prepare("SELECT COUNT(*) AS n FROM envios WHERE destino = ? AND status IN ('enviado', 'simulado') AND criado_em >= ?")
      .get(jid, inicioDoDiaISO()) as { n: number }
  ).n;
  return hoje < limite;
}

/**
 * Fork: espelhos de um destino que aceitam esta oferta agora: a oferta esta na fila deles
 * (passou nichos, lojas, nota e repeticao) e, nas redes, ainda ha vaga no dia e esta no horario.
 */
function espelhosQueAceitam(g: GrupoAuto, ofertaId: string): string[] {
  if (!g.espelhos.length) return [];
  const db = getDbGrupos();
  const naFila = db.prepare("SELECT 1 FROM grupo_esteira WHERE jid = ? AND oferta_id = ? AND status = 'fila'");
  const aceitos: string[] = [];
  for (const jid of g.espelhos) {
    const e = grupoPorJid(jid);
    if (!e?.ativo) continue;
    triarGrupo(jid);
    if (!naFila.get(jid, ofertaId)) continue;
    if (ehDestinoRede(jid) && !redeLiberada(jid)) continue;
    aceitos.push(jid);
  }
  return aceitos;
}

/** Destinos que sao espelho de algum destino ativo no automatico: postam so junto com ele. */
function destinosEspelhados(grupos: GrupoAuto[]): Set<string> {
  const s = new Set<string>();
  for (const g of grupos) if (g.ativo && g.modo === "auto") for (const j of g.espelhos) s.add(j);
  return s;
}

/** Manda agora: uma oferta especifica ou as proximas N da fila do grupo. */
export async function enviarDoGrupo(
  jid: string,
  opcoes: { ofertaId?: string; quantidade?: number } = {}
): Promise<{ enviadas: number; detalhe: string }> {
  const db = getDbGrupos();
  const g = grupoPorJid(jid);
  if (!g) return { enviadas: 0, detalhe: "Grupo nao encontrado." };
  triarGrupo(jid);
  // Oferta mais velha que o "expirar ofertas" nao sai da fila sozinha (o preco provavelmente ja mudou).
  // Vale tambem pra oferta que ja foi pra outro grupo (status "enviada"), que a expiracao geral nao pega.
  const horas = Number(getConfigOperacao().expirar_ofertas_horas) || 0;
  const desdeConfig = horas > 0 ? new Date(Date.now() - horas * 3600_000).toISOString() : "";
  // Fork (09/12/2026): nunca pega da fila oferta com mais de 3h (lib/validade-fila)
  const validade = limiteValidadeISO();
  const desde = desdeConfig > validade ? desdeConfig : validade;
  const quantidade = Math.max(1, opcoes.quantidade ?? g.por_ciclo);
  // Fork: grupos de WhatsApp/Telegram tambem mandam a melhor nota primeiro (antes: a mais nova)
  const ids = opcoes.ofertaId ? [opcoes.ofertaId] : melhoresDaFila(jid, desde, quantidade);
  let enviadas = 0;
  let esperando = false;
  let detalhe = ids.length ? "" : "A fila desse grupo está vazia.";
  for (const id of ids) {
    // Oferta escolhida na mao sai direto; as da fila passam pela conferencia de preco
    const r = await enviarUma(g, id, { conferirPreco: !opcoes.ofertaId });
    if (r.ok) enviadas++;
    detalhe = r.detalhe;
    if (r.parar) {
      esperando = Boolean(r.esperando);
      break;
    }
  }
  // Barrado so pelo intervalo e nada saiu: nao conta como rodada, tenta de novo assim que liberar.
  if (enviadas > 0 || !esperando) {
    db.prepare("UPDATE grupos_auto SET ultimo_envio = ? WHERE jid = ?").run(new Date().toISOString(), jid);
  }
  return { enviadas, detalhe };
}

/** Fork (BUG): ofertas que ja sairam como BUG nesta execucao (o coletor pode ver a mesma duas vezes). */
const bugsDisparados = new ConjuntoLimitado<string>(1_000, 24 * 3600_000);

/**
 * Fork (09/12/2026): BUG do La Promotion e do EconoMister sai na hora em todos os destinos ativos
 * (Telegram, grupos do WhatsApp, X), sem fila, intervalo, ritmo, limite do dia, nota ou nicho.
 * O grupo so de perfumes recebe so BUG de perfume. `mensagemCustom` e para BUG de loja inteira
 * (sem produto e sem preco): esse nao vai para o X, que monta o proprio texto com o preco.
 */
export async function dispararBug(
  ofertaId: string,
  opcoes: { mensagemCustom?: string } = {}
): Promise<{ enviadas: number; detalhe: string }> {
  if (bugsDisparados.has(ofertaId)) return { enviadas: 0, detalhe: "BUG já disparado." };
  bugsDisparados.add(ofertaId);
  const db = getDbGrupos();
  const ja = db.prepare("SELECT 1 FROM envios WHERE oferta_id = ? AND status IN ('enviado', 'simulado') LIMIT 1").get(ofertaId);
  if (ja) return { enviadas: 0, detalhe: "BUG já tinha saído." };
  const oferta = db.prepare("SELECT titulo, nichos FROM ofertas WHERE id = ?").get(ofertaId) as
    | { titulo: string; nichos: string | null }
    | undefined;
  if (!oferta) return { enviadas: 0, detalhe: "Oferta não encontrada." };
  if (ofertaNatal(oferta)) return { enviadas: 0, detalhe: "Natal segue a triagem normal." };
  // Oferta recem-chegada ainda nao tem nicho gravado: classifica pelo titulo aqui
  const daOferta = new Set([...classificarNichos(oferta.titulo), ...(oferta.nichos || "").split(",").filter(Boolean)]);
  const ehPerfume = daOferta.has("perfumes") || daOferta.has("beleza");
  const ordem = (jid: string) => (jid.startsWith(PREFIXO_TELEGRAM) ? 0 : ehDestinoRede(jid) ? 2 : 1);
  const destinos = listarGrupos()
    .filter((g) => g.ativo)
    .filter((g) => {
      const soPerfume = g.nichos.length > 0 && g.nichos.every((n) => n === "perfumes" || n === "beleza");
      return !soPerfume || ehPerfume;
    })
    .filter((g) => !(opcoes.mensagemCustom && ehDestinoRede(g.jid)))
    .map((g) => g.jid)
    .sort((a, b) => ordem(a) - ordem(b));
  if (!destinos.length) return { enviadas: 0, detalhe: "Nenhum destino ativo." };
  const r = await dispararOfertaEmGrupos(ofertaId, destinos, {
    ignorarTravas: true,
    juntos: true,
    semComentario: true,
    bugExpresso: true,
    prefixo: PREFIXO_BUG,
    ganchoRedes: "🚨 possível bug de preço! corre antes que arrumem",
    mensagemCustom: opcoes.mensagemCustom,
  });
  if (!r) return { enviadas: 0, detalhe: "Oferta não encontrada." };
  const agora = new Date().toISOString();
  for (const res of r.resultados) {
    if (!res.ok) continue;
    db.prepare(
      `INSERT INTO grupo_esteira (jid, oferta_id, status, motivo, manual, criado_em, atualizado_em)
       VALUES (?, ?, 'enviada', 'BUG: saiu na hora', 0, ?, ?)
       ON CONFLICT(jid, oferta_id) DO UPDATE SET status = 'enviada', motivo = 'BUG: saiu na hora', atualizado_em = excluded.atualizado_em`
    ).run(res.destino, ofertaId, agora, agora);
  }
  return { enviadas: r.enviados, detalhe: r.detalhe };
}

const gRodada = globalThis as typeof globalThis & { __pegaRodadaEnviosRodando?: boolean };

/** Roda sozinho no servidor: tria todos os grupos e manda nos automaticos quando der a hora de cada um. */
export async function rodadaDeEnvios(): Promise<{ postadas: number; notas: string[] }> {
  if (gRodada.__pegaRodadaEnviosRodando) return { postadas: 0, notas: [] };
  gRodada.__pegaRodadaEnviosRodando = true;
  let postadas = 0;
  const notas: string[] = [];
  try {
    // Expira as ofertas velhas aqui tambem (antes so acontecia ao abrir a tela Ofertas)
    try {
      expirarOfertasAntigas();
    } catch {
      /* segue a rodada */
    }
    triarTodos();
    const todos = listarGrupos();
    const espelhados = destinosEspelhados(todos);
    for (const g of todos) {
      if (!g.ativo || g.modo !== "auto") continue;
      // Espelho nao escolhe oferta sozinho: posta junto com o destino principal
      if (espelhados.has(g.jid)) continue;
      const ultimo = g.ultimo_envio ? Date.parse(g.ultimo_envio) : 0;
      if (Date.now() - ultimo < g.intervalo_envio_min * 60_000) continue;
      if (ehDestinoRede(g.jid) && !redeLiberada(g.jid)) continue;
      const r = await enviarDoGrupo(g.jid);
      postadas += r.enviadas;
      if (r.enviadas || r.detalhe) notas.push(`${g.nome || "grupo"}: ${r.enviadas}${r.enviadas ? "" : ` (${r.detalhe})`}`);
    }
  } finally {
    gRodada.__pegaRodadaEnviosRodando = false;
  }
  return { postadas, notas };
}

export interface ResumoGrupo {
  jid: string;
  postadas_hoje: number;
  na_fila: number;
  descartadas: number;
}

export function resumoDosGrupos(): ResumoGrupo[] {
  const db = getDbGrupos();
  triarTodos();
  const inicioHoje = inicioDoDiaISO();
  return listarGrupos().map((g) => ({
    jid: g.jid,
    postadas_hoje: (
      db
        .prepare("SELECT COUNT(*) as n FROM envios WHERE destino = ? AND status IN ('enviado', 'simulado') AND criado_em >= ?")
        .get(g.jid, inicioHoje) as { n: number }
    ).n,
    na_fila: (
      db
        .prepare(
          "SELECT COUNT(*) as n FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id WHERE x.jid = ? AND x.status = 'fila' AND o.status != 'descartada'"
        )
        .get(g.jid) as { n: number }
    ).n,
    descartadas: (
      db.prepare("SELECT COUNT(*) as n FROM grupo_esteira WHERE jid = ? AND status = 'descartada'").get(g.jid) as {
        n: number;
      }
    ).n,
  }));
}

// ---------- Esteira unica (todas as etapas, todos os grupos ou um so) ----------

export interface CartaoEsteira {
  oferta_id: string;
  titulo: string;
  loja: string;
  preco: number;
  desconto_pct: number | null;
  cupom: string;
  imagem_url: string;
  url_afiliado: string;
  criado_em: string;
  /** Grupo desta etapa (vazio em "Chegaram"). */
  jid: string;
  grupo: string;
  motivo: string;
  atualizado_em: string;
  /** Em "Chegaram": para onde a oferta foi em cada grupo. */
  destinos: Array<{ jid: string; grupo: string; status: StatusNaEsteira }>;
}

export function esteiraUnica(filtroJid?: string | null, limite = 150) {
  const db = getDbGrupos();
  triarTodos();
  const grupos = listarGrupos().filter((g) => !filtroJid || g.jid === filtroJid);
  const nomes = new Map(grupos.map((g) => [g.jid, g.nome || "Grupo"]));
  const jids = grupos.map((g) => g.jid);
  const marcadores = jids.map(() => "?").join(",") || "''";

  const base = (r: Record<string, unknown>): CartaoEsteira => ({
    oferta_id: String(r.oferta_id ?? r.id),
    titulo: String(r.titulo || ""),
    loja: String(r.loja || ""),
    preco: Number(r.preco) || 0,
    desconto_pct: r.desconto_pct == null ? null : Number(r.desconto_pct),
    cupom: String(r.cupom || ""),
    imagem_url: String(r.imagem_url || ""),
    url_afiliado: String(r.url_afiliado || ""),
    criado_em: String(r.criado_em || ""),
    jid: String(r.jid || ""),
    grupo: nomes.get(String(r.jid || "")) || "",
    motivo: String(r.motivo || ""),
    atualizado_em: String(r.atualizado_em || ""),
    destinos: [],
  });

  const etapa = (status: StatusNaEsteira, ordem: string) =>
    (
      db
        .prepare(
          `SELECT x.jid, x.oferta_id, x.motivo, x.atualizado_em, o.titulo, o.loja, o.preco, o.desconto_pct, o.cupom,
                  o.imagem_url, o.url_afiliado, o.criado_em
           FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id
           WHERE x.jid IN (${marcadores}) AND x.status = ? ${status === "fila" ? "AND o.status != 'descartada'" : ""}
           ORDER BY ${ordem} LIMIT ?`
        )
        .all(...jids, status, limite) as Array<Record<string, unknown>>
    ).map(base);

  const contar = (status: StatusNaEsteira) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) as n FROM grupo_esteira x JOIN ofertas o ON o.id = x.oferta_id
           WHERE x.jid IN (${marcadores}) AND x.status = ? ${status === "fila" ? "AND o.status != 'descartada'" : ""}`
        )
        .get(...jids, status) as { n: number }
    ).n;

  // Chegaram: as ofertas mais recentes, com o destino de cada uma em cada grupo
  const chegaram = (
    db
      .prepare(
        `SELECT o.id, o.titulo, o.loja, o.preco, o.desconto_pct, o.cupom, o.imagem_url, o.url_afiliado, o.criado_em
         FROM ofertas o WHERE o.exemplo = 0 AND o.status != 'descartada'
         ORDER BY o.criado_em DESC LIMIT ?`
      )
      .all(Math.min(limite, 80)) as Array<Record<string, unknown>>
  ).map(base);
  const destinosDe = db.prepare(
    `SELECT jid, status FROM grupo_esteira WHERE oferta_id = ? AND jid IN (${marcadores})`
  );
  for (const c of chegaram) {
    c.destinos = (destinosDe.all(c.oferta_id, ...jids) as Array<{ jid: string; status: StatusNaEsteira }>).map((d) => ({
      jid: d.jid,
      grupo: nomes.get(d.jid) || "Grupo",
      status: d.status,
    }));
  }
  const totalChegaram = (
    db.prepare("SELECT COUNT(*) as n FROM ofertas WHERE exemplo = 0 AND status != 'descartada'").get() as { n: number }
  ).n;

  return {
    chegaram,
    fila: etapa("fila", "o.criado_em DESC"),
    enviadas: etapa("enviada", "x.atualizado_em DESC"),
    descartadas: etapa("descartada", "x.atualizado_em DESC"),
    total: {
      chegaram: totalChegaram,
      fila: contar("fila"),
      enviadas: contar("enviada"),
      descartadas: contar("descartada"),
    },
  };
}
