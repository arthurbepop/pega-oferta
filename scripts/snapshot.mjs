/**
 * Retrato de referencia (somente leitura, sem valores de segredos) do banco SQLite.
 * Comprova antes e depois de cada fase que nenhuma tabela, configuracao, grupo, conexao ou fonte sumiu.
 * Uso:
 *   node scripts/snapshot.mjs                             # salva em dados/backups/snapshot-baseline.json
 *   node scripts/snapshot.mjs --salvar caminho.json       # salva em caminho customizado
 *   node scripts/snapshot.mjs --comparar baseline.json    # compara banco atual contra baseline
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const raiz = process.cwd();
const dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados");
const dbPath = path.join(dadosDir, "pega-oferta.db");

function argValor(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function querySegura(db, sql) {
  try {
    return db.prepare(sql).all();
  } catch {
    return [];
  }
}

export function gerarSnapshot(arquivoDb = dbPath) {
  const db = new DatabaseSync(arquivoDb, { readOnly: true });
  try {
    const tabelasNomes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    const tabelas = {};
    for (const t of tabelasNomes) {
      tabelas[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
    }
    const indices = db
      .prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY tbl_name, name")
      .all()
      .map((r) => `${r.tbl_name}.${r.name}`);

    // Apenas chaves/metadados — nunca valores de configuracoes ou tokens!
    const configuracoes_chaves = querySegura(db, "SELECT chave FROM configuracoes ORDER BY chave").map((r) => r.chave);
    const grupos = querySegura(db, "SELECT jid, nome, instancia, ativo, modo FROM grupos_auto ORDER BY jid");
    const conexoes = querySegura(db, "SELECT id, nome, tipo, ativa FROM conexoes ORDER BY id");
    const fontes = querySegura(db, "SELECT id, nome, tipo, ativa FROM fontes ORDER BY id");
    const marcas = querySegura(db, "SELECT id, nome, slug FROM marcas ORDER BY id");

    return {
      gerado_em: new Date().toISOString(),
      banco: arquivoDb,
      total_tabelas: tabelasNomes.length,
      total_indices: indices.length,
      tabelas,
      indices,
      configuracoes_chaves,
      grupos,
      conexoes,
      fontes,
      marcas,
    };
  } finally {
    db.close();
  }
}

/** Tabelas de passagem: as linhas somem sozinhas (ex.: trava de envio liberada), encolher e normal. */
const TABELAS_TRANSITORIAS = new Set(["envios_claim"]);

/**
 * Tabelas com limpeza normal do proprio bot (ofertas descartadas com mais de 7 dias em db.ts,
 * esteira descartada e precos bloqueados nos ajustes unicos). Encolher um pouco e rotina;
 * so e critico se perder mais que esta fracao de uma vez (sinal de banco apagado ou trocado).
 */
const TABELAS_COM_LIMPEZA = { ofertas: 0.05, grupo_esteira: 0.05, preco_loja: 0.05 };

function compararSnapshots(base, atual) {
  const problemas = [];
  const mudancas = [];

  for (const t of Object.keys(base.tabelas)) {
    if (!(t in atual.tabelas)) {
      problemas.push(`Tabela ausente: ${t}`);
    } else if (atual.tabelas[t] < base.tabelas[t] && TABELAS_TRANSITORIAS.has(t)) {
      mudancas.push(`Tabela ${t} (transitoria): ${base.tabelas[t]} -> ${atual.tabelas[t]}`);
    } else if (
      atual.tabelas[t] < base.tabelas[t] &&
      t in TABELAS_COM_LIMPEZA &&
      base.tabelas[t] - atual.tabelas[t] <= Math.max(1, Math.floor(base.tabelas[t] * TABELAS_COM_LIMPEZA[t]))
    ) {
      mudancas.push(`Tabela ${t} (limpeza de rotina): ${base.tabelas[t]} -> ${atual.tabelas[t]}`);
    } else if (atual.tabelas[t] < base.tabelas[t]) {
      problemas.push(`Tabela ${t} perdeu registros: ${base.tabelas[t]} -> ${atual.tabelas[t]}`);
    } else if (atual.tabelas[t] > base.tabelas[t]) {
      mudancas.push(`Tabela ${t}: +${atual.tabelas[t] - base.tabelas[t]} (${base.tabelas[t]} -> ${atual.tabelas[t]})`);
    }
  }
  for (const t of Object.keys(atual.tabelas)) {
    if (!(t in base.tabelas)) mudancas.push(`Nova tabela: ${t} (${atual.tabelas[t]} registros)`);
  }

  const checarConjunto = (rotulo, antes, depois, chaveFn) => {
    const mapaDepois = new Set(depois.map(chaveFn));
    for (const item of antes) {
      const k = chaveFn(item);
      if (!mapaDepois.has(k)) problemas.push(`${rotulo} removido(a): ${k}`);
    }
  };

  checarConjunto("Chave configuracoes", base.configuracoes_chaves, atual.configuracoes_chaves, (x) => x);
  checarConjunto("Grupo", base.grupos, atual.grupos, (g) => `${g.jid} (${g.nome})`);
  checarConjunto("Conexao", base.conexoes, atual.conexoes, (c) => `${c.id} (${c.nome}/${c.tipo})`);
  checarConjunto("Fonte", base.fontes, atual.fontes, (f) => `${f.id} (${f.nome})`);
  checarConjunto("Marca", base.marcas, atual.marcas, (m) => `${m.id} (${m.slug})`);

  return { ok: problemas.length === 0, problemas, mudancas };
}

if (!fs.existsSync(dbPath)) {
  console.error(`[snapshot] Banco nao encontrado em ${dbPath}`);
  process.exit(1);
}

const atual = gerarSnapshot(dbPath);
const arquivoComparar = argValor("--comparar");

if (arquivoComparar) {
  const caminhoBase = path.resolve(arquivoComparar);
  if (!fs.existsSync(caminhoBase)) {
    console.error(`[snapshot] Baseline nao encontrado: ${caminhoBase}`);
    process.exit(1);
  }
  const base = JSON.parse(fs.readFileSync(caminhoBase, "utf8"));
  const res = compararSnapshots(base, atual);
  console.log(`[snapshot] Comparando banco atual contra ${caminhoBase}`);
  if (res.mudancas.length) {
    console.log("[snapshot] Crescimentos/novidades:");
    for (const m of res.mudancas) console.log(`  - ${m}`);
  }
  if (!res.ok) {
    console.error("[snapshot] DIVERGENCIAS CRITICAS ENCONTRADAS:");
    for (const p of res.problemas) console.error(`  ! ${p}`);
    process.exit(1);
  }
  console.log(`[snapshot] OK: nenhuma tabela, configuracao, grupo, conexao, fonte ou marca foi perdida.`);
} else {
  const destino = path.resolve(argValor("--salvar") || path.join(dadosDir, "backups", "snapshot-baseline.json"));
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, JSON.stringify(atual, null, 2), "utf8");
  const totalLinhas = Object.values(atual.tabelas).reduce((a, b) => a + b, 0);
  console.log(`[snapshot] Salvo em: ${destino}`);
  console.log(
    `[snapshot] ${atual.total_tabelas} tabelas (${totalLinhas} linhas), ${atual.total_indices} indices, ` +
      `${atual.configuracoes_chaves.length} chaves de config, ${atual.grupos.length} grupos, ` +
      `${atual.conexoes.length} conexoes, ${atual.fontes.length} fontes, ${atual.marcas.length} marcas.`
  );
}
