/**
 * Fork: "achado absurdo". Oferta com desconto real muito alto sai nos grupos do WhatsApp e no Telegram
 * com a arte para compartilhar (lib/arte-achado) no lugar da foto, e uma linha pedindo para encaminhar.
 * Quem encaminha leva a oferta (com o link de afiliado) e o convite do grupo (na arte).
 * Config em `configuracoes` (chave achado_absurdo).
 */
import { getDb, type Oferta } from "./db";
import { contextoDaNota } from "./contexto-nota";
import { gerarArteAchado } from "./arte-achado";
import { descontoDoAchado, ehAchadoAbsurdo, linhaDoAchado, MARCA_ACHADO } from "./achado-criterio";

const CHAVE = "achado_absurdo";
const PREFIXO_TELEGRAM = "telegram:";

export interface ConfigAchado {
  ligado: boolean;
  desconto_min: number;
  preco_min: number;
  /** No maximo quantos achados por grupo por dia (para continuar especial). */
  max_dia: number;
  /** Texto do convite na arte, por destino (ex.: "bit.ly/doispila-whats"). Vazio = automatico. */
  links: Record<string, string>;
}

const PADRAO: ConfigAchado = { ligado: true, desconto_min: 60, preco_min: 30, max_dia: 3, links: {} };

export function lerConfigAchado(): ConfigAchado {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
  try {
    return { ...PADRAO, ...(row ? (JSON.parse(row.valor) as Partial<ConfigAchado>) : {}) };
  } catch {
    return { ...PADRAO };
  }
}

export function salvarConfigAchado(novo: Partial<ConfigAchado>): ConfigAchado {
  const cfg = lerConfigAchado();
  if (typeof novo.ligado === "boolean") cfg.ligado = novo.ligado;
  if (Number.isFinite(novo.desconto_min)) cfg.desconto_min = Math.min(90, Math.max(40, Math.round(Number(novo.desconto_min))));
  if (Number.isFinite(novo.preco_min)) cfg.preco_min = Math.min(1000, Math.max(0, Number(novo.preco_min)));
  if (Number.isFinite(novo.max_dia)) cfg.max_dia = Math.min(10, Math.max(1, Math.round(Number(novo.max_dia))));
  if (novo.links && typeof novo.links === "object") {
    cfg.links = Object.fromEntries(
      Object.entries(novo.links)
        .map(([k, v]) => [k, String(v || "").trim().slice(0, 60)] as const)
        .filter(([, v]) => v.length > 0)
    );
  }
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(cfg));
  return cfg;
}

/** Convite que aparece na arte: o salvo para o destino, o @ publico do Telegram ou os bit.ly do dois pila. */
export function conviteDaArte(jid: string, nome: string): string {
  const salvo = lerConfigAchado().links[jid];
  if (salvo) return salvo;
  if (jid.startsWith(PREFIXO_TELEGRAM)) {
    const c = getDb().prepare("SELECT destino FROM conexoes WHERE id = ?").get(jid.slice(PREFIXO_TELEGRAM.length)) as { destino: string } | undefined;
    const usuario = (c?.destino || "").trim();
    return /^@\w{4,}$/.test(usuario) ? `t.me/${usuario.slice(1)}` : "t.me/doispila";
  }
  return /perfume/i.test(nome) ? "bit.ly/doispila-perfumes" : "bit.ly/doispila-whats";
}

/** Desconto que vale para o achado nesta oferta (0 = nao e achado). */
export function descontoAchado(oferta: Oferta): number {
  const cfg = lerConfigAchado();
  if (!cfg.ligado) return 0;
  let historico = null;
  try {
    historico = contextoDaNota(oferta as Parameters<typeof contextoDaNota>[0]).historico;
  } catch {
    historico = null;
  }
  if (!ehAchadoAbsurdo(oferta, historico, { desconto_min: cfg.desconto_min, preco_min: cfg.preco_min })) return 0;
  return descontoDoAchado(oferta, historico);
}

function achadosHoje(jid: string, desde: string): number {
  return (
    getDb()
      .prepare("SELECT COUNT(*) AS n FROM envios WHERE destino = ? AND status = 'enviado' AND criado_em >= ? AND mensagem LIKE ?")
      .get(jid, desde, `%${MARCA_ACHADO}%`) as { n: number }
  ).n;
}

const cacheArte = new Map<string, Buffer>();

/**
 * Para este destino, a oferta sai como achado? Devolve a arte e a linha da legenda, ou null.
 * Nunca derruba o envio: qualquer falha vira null e a oferta sai normal.
 */
export async function achadoParaDestino(
  oferta: Oferta,
  jid: string,
  nome: string,
  desde: string
): Promise<{ arte: Buffer; linha: string } | null> {
  try {
    const desconto = descontoAchado(oferta);
    if (!desconto) return null;
    if (achadosHoje(jid, desde) >= lerConfigAchado().max_dia) return null;
    const convite = conviteDaArte(jid, nome);
    const chave = `${oferta.id}|${convite}`;
    let arte = cacheArte.get(chave);
    if (!arte) {
      arte = await gerarArteAchado(oferta, convite, desconto);
      if (cacheArte.size > 30) cacheArte.delete(cacheArte.keys().next().value as string);
      cacheArte.set(chave, arte);
    }
    return { arte, linha: linhaDoAchado() };
  } catch {
    return null;
  }
}
