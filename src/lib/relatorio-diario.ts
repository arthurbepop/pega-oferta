/**
 * Fork: resumo do dia no Telegram privado do dono, todo dia as 23h50 (config "relatorio_diario").
 * Junta posts por canal (com limites), ofertas coletadas e postadas, cupons, erros, corre do dia,
 * as melhores do dia e as filas, com alertas quando algo saiu do normal.
 */
import { getDb, getConfigOperacao } from "./db";
import { getDbGrupos } from "./grupos";
import { inicioDoDiaISO } from "./disparador";
import { lerRegrasRedes } from "./regras-redes";
import { lerConfigPostsEspeciais } from "./posts-especiais";
import { enviarTextoHtmlPrivado } from "./operacao-respostas";
import { notaOferta, type DadosNota } from "./nota-oferta";
import { contextoDaNota } from "./contexto-nota";
import { textoRelatorio, type DadosRelatorio } from "./relatorio-diario-texto";
import { rastreioDoDestino } from "./rastreio";

const CHAVE = "relatorio_diario";
const FUSO = "America/Sao_Paulo";

interface ConfigRelatorio {
  ligado: boolean;
  hora: string;
  feito: string;
}

function lerConfig(): ConfigRelatorio {
  const padrao: ConfigRelatorio = { ligado: true, hora: "23:50", feito: "" };
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
    return r ? { ...padrao, ...(JSON.parse(r.valor) as Partial<ConfigRelatorio>) } : padrao;
  } catch {
    return padrao;
  }
}

function gravar(cfg: ConfigRelatorio) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(cfg));
}

function relogio(): { dia: string; diaCurto: string; minuto: number } {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const v = (t: string) => p.find((x) => x.type === t)?.value || "";
  return { dia: `${v("year")}-${v("month")}-${v("day")}`, diaCurto: `${v("day")}/${v("month")}`, minuto: Number(v("hour")) * 60 + Number(v("minute")) };
}

const NOME_CANAL: Record<string, string> = { whatsapp_baileys: "whatsapp", telegram: "telegram", buffer: "x/threads" };

/** Os numeros do dia, prontos para o texto. */
export function dadosDoDia(): DadosRelatorio {
  const db = getDbGrupos();
  const desde = inicioDoDiaISO();
  const cfg = getConfigOperacao();
  const contar = (canal: string) =>
    (db.prepare("SELECT COUNT(*) AS n FROM envios WHERE canal = ? AND status = 'enviado' AND criado_em >= ?").get(canal, desde) as { n: number }).n;
  // Fork: as redes do Buffer contam por rede (a rede fica no campo instancia do destino)
  const contarRede = (rede: string) =>
    (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM envios e JOIN grupos_auto g ON g.jid = e.destino WHERE e.canal = 'buffer' AND e.status = 'enviado' AND e.criado_em >= ? AND g.instancia = ?"
        )
        .get(desde, rede) as { n: number }
    ).n;
  const temThreads = Boolean(
    db.prepare("SELECT 1 FROM grupos_auto WHERE jid LIKE 'buffer:%' AND instancia = 'threads' AND ativo = 1").get()
  );
  const limiteRedes = lerRegrasRedes().limite_dia || null;
  const canais = [
    { nome: "whatsapp", enviados: contar("whatsapp_baileys"), limite: cfg.limite_diario || null },
    { nome: "telegram", enviados: contar("telegram"), limite: cfg.limite_telegram || null },
    { nome: "x", enviados: temThreads ? contarRede("twitter") : contar("buffer"), limite: limiteRedes },
    ...(temThreads ? [{ nome: "threads", enviados: contarRede("threads"), limite: limiteRedes }] : []),
  ];
  const coletadas = (db.prepare("SELECT COUNT(*) AS n FROM ofertas WHERE criado_em >= ?").get(desde) as { n: number }).n;
  const postadas = (db.prepare("SELECT COUNT(DISTINCT oferta_id) AS n FROM envios WHERE status = 'enviado' AND criado_em >= ? AND oferta_id IS NOT NULL").get(desde) as { n: number }).n;

  let cupons = 0;
  let cuponsTexto: string[] = [];
  try {
    const linhas = db.prepare("SELECT dados FROM cupons_auto WHERE status = 'postado' AND criado_em >= ?").all(desde) as Array<{ dados: string }>;
    cupons = linhas.length;
    cuponsTexto = linhas.map((l) => {
      const c = JSON.parse(l.dados) as { loja: string; percentual: number | null; valor_off: number | null; codigo: string };
      const v = c.percentual ? `${c.percentual}%` : `R$ ${c.valor_off}`;
      return `${v} ${c.loja === "mercadolivre" ? "ML" : c.loja}${c.codigo ? ` ${c.codigo}` : ""}`;
    });
  } catch {
    /* tabela ainda nao existe */
  }

  const erros = (
    db
      .prepare("SELECT canal, COUNT(*) AS total, MAX(detalhe) AS exemplo FROM envios WHERE status = 'erro' AND criado_em >= ? GROUP BY canal")
      .all(desde) as Array<{ canal: string; total: number; exemplo: string }>
  ).map((e) => ({ canal: NOME_CANAL[e.canal] || e.canal, total: e.total, exemplo: (e.exemplo || "").slice(0, 60) }));

  const pe = lerConfigPostsEspeciais();
  const { dia, minuto } = relogio();
  const feito = (prefixo: string) => Object.entries(pe.feitos).some(([k, v]) => k.startsWith(prefixo) && v === dia);
  const passou = (h: string) => {
    const [hh, mm] = h.split(":").map(Number);
    return minuto >= hh * 60 + mm;
  };
  const corre = [
    ...(pe.corre_ligado ? pe.corre_horarios.map((h) => ({ quando: h, ok: passou(h) ? feito(`corre:${h}:`) : null })) : []),
    ...(pe.corre_x_ligado ? [{ quando: `X ${pe.corre_x_horario}`, ok: passou(pe.corre_x_horario) ? feito(`corre_x:${pe.corre_x_horario}`) : null }] : []),
  ];

  const enviadasHoje = db
    .prepare(
      `SELECT DISTINCT o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.hash_dedup, o.nichos
       FROM envios e JOIN ofertas o ON o.id = e.oferta_id WHERE e.status = 'enviado' AND e.criado_em >= ?`
    )
    .all(desde) as unknown as Array<DadosNota & { hash_dedup: string; nichos: string | null }>;
  const top = enviadasHoje
    .map((o) => ({ o, nota: notaOferta(o, contextoDaNota(o)).nota }))
    .sort((a, b) => b.nota - a.nota)
    .slice(0, 5)
    .map(({ o }) => ({ titulo: o.titulo, preco: o.preco, desconto_pct: o.desconto_pct }));

  // Fila "viva": so o que ainda pode sair (antes contava oferta velha e descartada, numero inflado)
  const horasFila = Number(cfg.expirar_ofertas_horas) || 24;
  const filaDesde = new Date(Date.now() - horasFila * 3600_000).toISOString();
  const filas = (
    db
      .prepare(
        `SELECT g.nome, COUNT(*) AS total FROM grupo_esteira x JOIN grupos_auto g ON g.jid = x.jid
         JOIN ofertas o ON o.id = x.oferta_id
         WHERE x.status = 'fila' AND g.ativo = 1 AND o.status != 'descartada' AND o.criado_em >= ?
         GROUP BY g.jid ORDER BY g.nome`
      )
      .all(filaDesde) as Array<{ nome: string; total: number }>
  ).map((f) => ({ nome: f.nome.replace(/^dois pila · /, "").replace(/^Telegram · /, "").replace(/^X · .*/, "x"), total: f.total }));

  // Rastreio por canal: quais destinos ativos ainda nao tem tag da Amazon nem etiqueta do ML
  const ativos = db.prepare("SELECT jid, nome FROM grupos_auto WHERE ativo = 1 ORDER BY nome").all() as Array<{ jid: string; nome: string }>;
  const nomeCurto = (n: string) => n.replace(/^dois pila · /, "").replace(/^Telegram · .*/, "telegram").replace(/^X · .*/, "x");
  const semRastreio = ativos
    .filter((g) => {
      const r = rastreioDoDestino(g.jid, g.nome);
      return !r.amazon_tag && !r.ml_word;
    })
    .map((g) => nomeCurto(g.nome));

  // Vendas que voltaram hoje pelas APIs (Shopee/Awin), ligadas ao canal pelo sub-ID
  let vendas: Array<{ canal: string; total: number; comissao: number }> = [];
  try {
    const porSubid = new Map(ativos.map((g) => [rastreioDoDestino(g.jid, g.nome).subid, nomeCurto(g.nome)]));
    vendas = (
      db.prepare("SELECT subid, COUNT(*) AS total, SUM(comissao) AS comissao FROM vendas WHERE comprado_em >= ? GROUP BY subid").all(desde) as Array<{
        subid: string;
        total: number;
        comissao: number;
      }>
    ).map((v) => ({ canal: porSubid.get(v.subid) || v.subid || "sem canal", total: v.total, comissao: v.comissao || 0 }));
  } catch {
    /* tabela de vendas ainda nao existe */
  }

  return { dia: relogio().diaCurto, canais, coletadas, postadas, cupons, cuponsTexto, erros, corre, top, filas, semRastreio, vendas };
}

/** Manda o resumo agora (botao do painel e o relogio). */
export async function mandarRelatorio(): Promise<{ ok: boolean; detalhe: string }> {
  return enviarTextoHtmlPrivado(textoRelatorio(dadosDoDia()));
}

let rodando = false;

/** Chamado a cada minuto: manda o resumo no horario (ate 9 min depois, se o PC estava ocupado). */
export async function tickRelatorioDiario(): Promise<string[]> {
  if (rodando) return [];
  rodando = true;
  try {
    const cfg = lerConfig();
    if (!cfg.ligado) return [];
    const { dia, minuto } = relogio();
    const [hh, mm] = cfg.hora.split(":").map(Number);
    const desde = minuto - (hh * 60 + mm);
    if (desde < 0 || desde > 9 || cfg.feito === dia) return [];
    const r = await mandarRelatorio();
    // Fork: so marca como feito se chegou (antes marcava antes: Telegram fora = resumo perdido).
    // Erro tenta de novo no minuto seguinte, dentro da tolerancia de 9 min.
    if (r.ok || desde >= 9) gravar({ ...cfg, feito: dia });
    return [`relatório ${dia}: ${r.detalhe}`];
  } finally {
    rodando = false;
  }
}
