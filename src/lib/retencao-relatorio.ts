/**
 * AUD-17: Rotina de retencao em MODO RELATORIO (somente leitura — nunca apaga nenhum dado).
 * Envia um resumo semanal no Telegram operacional mostrando o tamanho do banco e quantos
 * registros antigos seriam podados caso a limpeza seja autorizada no futuro.
 */
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { relogioNoFuso } from "./fuso";
import { enviarTextoHtmlPrivado } from "./operacao-respostas";

const CHAVE_CFG = "retencao_relatorio";

export interface ItemRetencao {
  tabela: string;
  criterio: string;
  total: number;
  elegiveis: number;
}

export interface DadosRelatorioRetencao {
  gerado_em: string;
  tamanho_db_bytes: number;
  tamanho_wal_bytes: number;
  total_elegiveis: number;
  itens: ItemRetencao[];
}

interface ConfigRetencaoRelatorio {
  ligado: boolean;
  /** 0 = domingo ... 6 = sabado */
  dia_semana: number;
  hora: string;
  /** Dia (YYYY-MM-DD) do ultimo envio para nao repetir na mesma semana. */
  ultimo_dia: string;
}

const PADRAO: ConfigRetencaoRelatorio = {
  ligado: true,
  dia_semana: 0,
  hora: "20:00",
  ultimo_dia: "",
};

function lerConfig(): ConfigRetencaoRelatorio {
  try {
    const r = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE_CFG) as
      | { valor: string }
      | undefined;
    return r ? { ...PADRAO, ...(JSON.parse(r.valor) as Partial<ConfigRetencaoRelatorio>) } : PADRAO;
  } catch {
    return PADRAO;
  }
}

function gravarConfig(cfg: ConfigRetencaoRelatorio) {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE_CFG, JSON.stringify(cfg));
}

function tamanhoSeExiste(arquivo: string): number {
  try {
    return fs.existsSync(arquivo) ? fs.statSync(arquivo).size : 0;
  } catch {
    return 0;
  }
}

function corteIso(agora: Date, dias: number): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

function contarSeguro(sql: string, ...args: string[]): number {
  try {
    const row = getDb().prepare(sql).get(...args) as { n: number } | undefined;
    return Number(row?.n || 0);
  } catch {
    return 0;
  }
}

/**
 * Calcula quantos registros seriam elegiveis a retencao em cada tabela (somente leitura).
 * Nenhum registro e alterado ou removido.
 */
export function gerarRelatorioRetencao(agora = new Date()): DadosRelatorioRetencao {
  const dadosDir = (process.env.PEGA_DADOS_DIR || "").trim() || path.join(process.cwd(), "dados");
  const dbPath = path.join(dadosDir, "pega-oferta.db");

  const d30 = corteIso(agora, 30);
  const d60 = corteIso(agora, 60);
  const d90 = corteIso(agora, 90);

  const itens: ItemRetencao[] = [
    {
      tabela: "envios",
      criterio: "bloqueado/erro > 30d ou todos > 90d",
      total: contarSeguro("SELECT COUNT(*) AS n FROM envios"),
      elegiveis: contarSeguro(
        "SELECT COUNT(*) AS n FROM envios WHERE (status IN ('bloqueado', 'erro') AND criado_em < ?) OR criado_em < ?",
        d30,
        d90
      ),
    },
    {
      tabela: "automacao_log",
      criterio: "> 30 dias",
      total: contarSeguro("SELECT COUNT(*) AS n FROM automacao_log"),
      elegiveis: contarSeguro("SELECT COUNT(*) AS n FROM automacao_log WHERE criado_em < ?", d30),
    },
    {
      tabela: "grupo_esteira",
      criterio: "descartada > 30 dias",
      total: contarSeguro("SELECT COUNT(*) AS n FROM grupo_esteira"),
      elegiveis: contarSeguro(
        "SELECT COUNT(*) AS n FROM grupo_esteira WHERE status = 'descartada' AND atualizado_em < ?",
        d30
      ),
    },
    {
      tabela: "ofertas",
      criterio: "descartada/expirada > 60 dias",
      total: contarSeguro("SELECT COUNT(*) AS n FROM ofertas"),
      elegiveis: contarSeguro(
        "SELECT COUNT(*) AS n FROM ofertas WHERE status IN ('descartada', 'expirada') AND criado_em < ?",
        d60
      ),
    },
    {
      tabela: "cliques",
      criterio: "> 90 dias",
      total: contarSeguro("SELECT COUNT(*) AS n FROM cliques"),
      elegiveis: contarSeguro("SELECT COUNT(*) AS n FROM cliques WHERE criado_em < ?", d90),
    },
    {
      tabela: "fonte_itens_vistos",
      criterio: "> 90 dias",
      total: contarSeguro("SELECT COUNT(*) AS n FROM fonte_itens_vistos"),
      elegiveis: contarSeguro("SELECT COUNT(*) AS n FROM fonte_itens_vistos WHERE visto_em < ?", d90),
    },
  ];

  const total_elegiveis = itens.reduce((acc, i) => acc + i.elegiveis, 0);

  return {
    gerado_em: agora.toISOString(),
    tamanho_db_bytes: tamanhoSeExiste(dbPath),
    tamanho_wal_bytes: tamanhoSeExiste(`${dbPath}-wal`),
    total_elegiveis,
    itens,
  };
}

function formatarMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatarRelatorioRetencaoHtml(dados: DadosRelatorioRetencao): string {
  const linhas = [
    "📊 <b>Relatório semanal de retenção (SQLite)</b>",
    `• Tamanho atual: <b>${formatarMb(dados.tamanho_db_bytes)}</b> (WAL: ${formatarMb(dados.tamanho_wal_bytes)})`,
    `• Total elegível para poda futura: <b>${dados.total_elegiveis}</b> registros`,
    "",
  ];
  for (const it of dados.itens) {
    linhas.push(`• <code>${it.tabela}</code>: ${it.elegiveis} de ${it.total} (${it.criterio})`);
  }
  linhas.push("", "<i>Modo relatório — nenhum dado foi apagado.</i>");
  return linhas.join("\n");
}

let rodando = false;

/** Chamado a cada minuto pelo agendador do servidor: envia 1 vez por semana (domingo 20h). */
export async function tickRelatorioRetencaoSemanal(agora = new Date()): Promise<string[]> {
  if (rodando) return [];
  rodando = true;
  try {
    const cfg = lerConfig();
    if (!cfg.ligado) return [];
    const r = relogioNoFuso(agora);
    if (r.semana !== cfg.dia_semana) return [];
    if (cfg.ultimo_dia === r.dia) return [];

    const [hh, mm] = (cfg.hora || "20:00").split(":").map(Number);
    const alvoMin = (Number.isFinite(hh) ? hh : 20) * 60 + (Number.isFinite(mm) ? mm : 0);
    if (r.minuto < alvoMin || r.minuto > alvoMin + 60) return [];

    const dados = gerarRelatorioRetencao(agora);
    const html = formatarRelatorioRetencaoHtml(dados);
    const envio = await enviarTextoHtmlPrivado(html);
    if (!envio.ok) return [];

    gravarConfig({ ...cfg, ultimo_dia: r.dia });
    return [`relatorio semanal de retencao enviado (${dados.total_elegiveis} elegiveis)`];
  } finally {
    rodando = false;
  }
}
