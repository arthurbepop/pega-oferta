/**
 * Fork: ajustes de configuracao que o dono decidiu e que rodam UMA vez ao subir o bot
 * (o painel pede login e as mudancas foram combinadas no chat). Cada ajuste tem uma chave;
 * depois de aplicado, nao roda de novo, e o que a pessoa mudar no painel depois vale.
 */
import { getDb, getConfigOperacao, salvarConfigOperacao } from "./db";
import { lerRegrasRedes, salvarRegrasRedes } from "./regras-redes";
import { enviarPreviaCorre } from "./posts-especiais";
import { mandarRelatorio } from "./relatorio-diario";

const AJUSTES: Array<{ chave: string; aplicar: () => void }> = [
  {
    // 08/12/2026: janela 07h a meia-noite (combinado em 07/12) e X com 30 posts por dia
    chave: "ajuste_volume_2026_12_08",
    aplicar: () => {
      const cfg = getConfigOperacao();
      salvarConfigOperacao({ ...cfg, horario_inicio: "07:00", horario_fim: "00:00" });
      const regras = lerRegrasRedes();
      salvarRegrasRedes({ ...regras, limite_dia: 30, horario_inicio: "07:00", horario_fim: "00:00" });
    },
  },
  {
    // 08/12/2026: ofertas das ultimas 6h descartadas por "Desconto 0%" quando o desconto era so
    // desconhecido voltam para a esteira (a triagem nova nao descarta mais por isso)
    chave: "retriar_desconto_desconhecido_2026_12_08",
    aplicar: () => {
      const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
      getDb()
        .prepare(
          `DELETE FROM grupo_esteira WHERE status = 'descartada' AND motivo LIKE 'Desconto 0%%' AND criado_em >= ?
             AND oferta_id IN (SELECT id FROM ofertas WHERE (preco_antigo IS NULL OR preco_antigo <= preco) AND COALESCE(desconto_pct, 0) = 0)`
        )
        .run(desde);
    },
  },
  {
    // 08/12/2026: o detector de captcha marcou paginas normais da Amazon como bloqueadas; reconfere
    chave: "preco_loja_reconferir_2026_12_08",
    aplicar: () => {
      getDb().exec("CREATE TABLE IF NOT EXISTS preco_loja (oferta_id TEXT PRIMARY KEY, status TEXT NOT NULL, anterior REAL, detalhe TEXT NOT NULL DEFAULT '', checado_em TEXT NOT NULL)");
      getDb().prepare("DELETE FROM preco_loja WHERE status = 'bloqueado'").run();
    },
  },
  {
    // 08/12/2026: desconto desconhecido passou a contar como neutro na nota; as ofertas das ultimas
    // 6h que cairam no X so pela nota voltam para a esteira
    chave: "retriar_nota_desconto_desconhecido_2026_12_08",
    aplicar: () => {
      const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
      getDb()
        .prepare(
          `DELETE FROM grupo_esteira WHERE status = 'descartada' AND motivo LIKE 'Nota%' AND criado_em >= ?
             AND oferta_id IN (SELECT id FROM ofertas WHERE (preco_antigo IS NULL OR preco_antigo <= preco) AND COALESCE(desconto_pct, 0) = 0)`
        )
        .run(desde);
    },
  },
];

export function aplicarAjustesUnicos(): string[] {
  const db = getDb();
  const feitos: string[] = [];
  for (const a of AJUSTES) {
    const ja = db.prepare("SELECT 1 FROM configuracoes WHERE chave = ?").get(a.chave);
    if (ja) continue;
    try {
      a.aplicar();
      db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?)").run(a.chave, new Date().toISOString());
      feitos.push(a.chave);
    } catch (e) {
      console.error(`[ajustes] ${a.chave} falhou:`, e);
    }
  }
  return feitos;
}

/**
 * Ajustes que precisam de rede (ex.: mandar uma previa no Telegram). Rodam 1 vez, um pouco
 * depois de o bot subir; so ficam marcados como feitos se deram certo.
 */
const AJUSTES_ASSINCRONOS: Array<{ chave: string; aplicar: () => Promise<{ ok: boolean; detalhe: string }> }> = [
  // 08/12/2026: primeira previa da arte do corre do dia, pelo fluxo real
  { chave: "previa_corre_2026_12_08", aplicar: enviarPreviaCorre },
  // 08/12/2026: primeira amostra do resumo do dia (o de verdade sai as 23h50)
  { chave: "previa_relatorio_2026_12_08", aplicar: mandarRelatorio },
];

export async function aplicarAjustesAssincronos(): Promise<string[]> {
  const db = getDb();
  const notas: string[] = [];
  for (const a of AJUSTES_ASSINCRONOS) {
    if (db.prepare("SELECT 1 FROM configuracoes WHERE chave = ?").get(a.chave)) continue;
    const r = await a.aplicar().catch((e) => ({ ok: false, detalhe: e instanceof Error ? e.message : String(e) }));
    notas.push(`${a.chave}: ${r.detalhe}`);
    if (r.ok) db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?)").run(a.chave, new Date().toISOString());
  }
  return notas;
}
