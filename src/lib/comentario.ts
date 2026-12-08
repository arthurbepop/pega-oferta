/**
 * Comentario pessoal de uma oferta ja salva no banco: junta historico de precos e nichos
 * e passa para o gerador de frases (lib/frases, puro) ou para a IA (lib/comentario-ia).
 *
 * O texto da IA fica guardado por oferta (tabela comentarios_ia): a previa da esteira e a
 * mensagem enviada mostram a mesma linha, e a IA e chamada uma vez so por oferta.
 */
import { getDbV3 } from "./db-v3";
import { contextoDaNota } from "./contexto-nota";
import { classificarNichos } from "./nichos";
import { gerarComentario, situacaoDaOferta, tomDaOferta, type DadosComentario } from "./frases";
import { gerarComentarioIA, iaConfigurada, type ContextoIA } from "./comentario-ia";
import { referenciaDoPerfume } from "./ganchos";
import { escolhaDaOferta } from "./parser";

interface OfertaComentario {
  id?: string;
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  desconto_pct: number | null;
  hash_dedup?: string | null;
  nichos?: string | null;
}

let tabelaPronta = false;
function db() {
  const d = getDbV3();
  if (!tabelaPronta) {
    d.exec("CREATE TABLE IF NOT EXISTS comentarios_ia (oferta_id TEXT PRIMARY KEY, texto TEXT NOT NULL, criado_em TEXT NOT NULL)");
    tabelaPronta = true;
  }
  return d;
}

function dadosDa(o: OfertaComentario): DadosComentario {
  const nichos = o.nichos ?? classificarNichos(o.titulo || "").join(",");
  const { historico } = contextoDaNota({ ...o, nichos });
  return { ...o, nichos, historico };
}

function comentarioGuardado(ofertaId?: string): string | null {
  if (!ofertaId) return null;
  const linha = db().prepare("SELECT texto FROM comentarios_ia WHERE oferta_id = ?").get(ofertaId) as { texto: string } | undefined;
  return linha?.texto ?? null;
}

/** Versao rapida (sem rede): usa o texto da IA ja guardado ou a frase pronta. */
export function comentarioDaOferta(o: OfertaComentario): string {
  try {
    const dados = dadosDa(o);
    if (!situacaoDaOferta(dados)) return "";
    return comentarioGuardado(o.id) ?? gerarComentario(dados);
  } catch {
    // Comentario e enfeite: se algo falhar, a oferta sai sem ele
    return "";
  }
}

/** Fork: o que a nossa base sabe da oferta, para a IA escrever no contexto (nicho, perfume, gancho). */
function contextoParaIA(o: OfertaComentario, nichos: string): ContextoIA {
  try {
    const ref = referenciaDoPerfume(o.titulo);
    const { gancho } = escolhaDaOferta({ titulo: o.titulo, preco: o.preco });
    return {
      nichos: nichos ? nichos.split(",").map((n) => n.trim()).filter(Boolean) : [],
      vibe: ref.vibe,
      perfil: ref.perfil,
      gancho,
    };
  } catch {
    return {};
  }
}

/**
 * Fork: a IA falhou para esta oferta? Espera 15 min antes de pedir de novo. O envio tenta a mesma
 * oferta a cada 20s enquanto a trava de intervalo segura; sem isso, cada tentativa chamava o Gemini.
 */
const falhasIA = new Map<string, number>();
function iaFalhouHaPouco(id: string): boolean {
  const em = falhasIA.get(id);
  return Boolean(em && Date.now() - em < 15 * 60_000);
}
function marcarFalhaIA(id: string) {
  const agora = Date.now();
  falhasIA.set(id, agora);
  if (falhasIA.size > 500) for (const [k, em] of falhasIA) if (agora - em > 15 * 60_000) falhasIA.delete(k);
}

/** Versao do envio: com GEMINI_API_KEY, pede a linha para a IA (uma vez por oferta). */
export async function comentarioDaOfertaAsync(o: OfertaComentario): Promise<string> {
  try {
    const dados = dadosDa(o);
    const situacao = situacaoDaOferta(dados);
    if (!situacao) return "";
    const guardado = comentarioGuardado(o.id);
    if (guardado) return guardado;
    if (iaConfigurada() && o.id && !iaFalhouHaPouco(o.id)) {
      const texto = await gerarComentarioIA(o.titulo, situacao, tomDaOferta(dados, situacao), contextoParaIA(o, dados.nichos || ""));
      if (texto) {
        db()
          .prepare("INSERT OR REPLACE INTO comentarios_ia (oferta_id, texto, criado_em) VALUES (?, ?, ?)")
          .run(o.id, texto, new Date().toISOString());
        return texto;
      }
      marcarFalhaIA(o.id);
    }
    return gerarComentario(dados);
  } catch {
    return "";
  }
}
