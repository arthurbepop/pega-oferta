/**
 * Migracoes versionadas e aditivas do banco SQLite (controladas por PRAGMA user_version).
 * - Cada migracao roda dentro de uma transacao BEGIN IMMEDIATE ... COMMIT (rollback completo se falhar).
 * - Nunca apaga tabelas, colunas ou registros existentes.
 * - Colunas historicas adicionadas por ALTER TABLE sao verificadas via PRAGMA table_info (sem try/catch cego).
 */
import type { DatabaseSync } from "node:sqlite";

export interface Migracao {
  versao: number;
  nome: string;
  aplicar: (db: DatabaseSync) => void;
}

function tabelaTemColuna(db: DatabaseSync, tabela: string, coluna: string): boolean {
  const cols = db.prepare(`PRAGMA table_info("${tabela}")`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === coluna);
}

/** Adiciona uma coluna somente se ainda nao existir na tabela (sem try/catch cego). */
export function garantirColuna(db: DatabaseSync, tabela: string, coluna: string, definicao: string) {
  if (!tabelaTemColuna(db, tabela, coluna)) {
    db.exec(`ALTER TABLE "${tabela}" ADD COLUMN ${coluna} ${definicao};`);
  }
}

export const MIGRACOES: readonly Migracao[] = [
  {
    versao: 1,
    nome: "schema_base_25_tabelas",
    aplicar: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS marcas (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          nichos TEXT NOT NULL DEFAULT '',
          palavras_bloqueadas TEXT NOT NULL DEFAULT '',
          preco_min REAL NOT NULL DEFAULT 0,
          preco_max REAL NOT NULL DEFAULT 0,
          amazon_tag TEXT NOT NULL DEFAULT '',
          shopee_id TEXT NOT NULL DEFAULT '',
          mercadolivre_tag TEXT NOT NULL DEFAULT '',
          aliexpress_id TEXT NOT NULL DEFAULT '',
          awin_id TEXT NOT NULL DEFAULT '',
          template_mensagem TEXT NOT NULL,
          ativa INTEGER NOT NULL DEFAULT 1,
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS fontes (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          tipo TEXT NOT NULL,
          url TEXT NOT NULL DEFAULT '',
          loja_padrao TEXT NOT NULL DEFAULT 'outra',
          marca_id TEXT NOT NULL,
          ativa INTEGER NOT NULL DEFAULT 1,
          intervalo_min INTEGER NOT NULL DEFAULT 15,
          ultima_coleta TEXT,
          total_coletadas INTEGER NOT NULL DEFAULT 0,
          criado_em TEXT NOT NULL,
          nicho TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS ofertas (
          id TEXT PRIMARY KEY,
          marca_id TEXT NOT NULL,
          fonte_id TEXT,
          titulo TEXT NOT NULL,
          loja TEXT NOT NULL,
          preco REAL NOT NULL DEFAULT 0,
          preco_antigo REAL,
          desconto_pct INTEGER,
          cupom TEXT NOT NULL DEFAULT '',
          url_original TEXT NOT NULL,
          url_afiliado TEXT NOT NULL,
          imagem_url TEXT NOT NULL DEFAULT '',
          hash_dedup TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'nova',
          cliques INTEGER NOT NULL DEFAULT 0,
          exemplo INTEGER NOT NULL DEFAULT 0,
          texto_original TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL,
          enviada_em TEXT,
          origem_label TEXT NOT NULL DEFAULT '',
          nichos TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_ofertas_hash ON ofertas(hash_dedup);
        CREATE INDEX IF NOT EXISTS idx_ofertas_status ON ofertas(status);

        CREATE TABLE IF NOT EXISTS conexoes (
          id TEXT PRIMARY KEY,
          tipo TEXT NOT NULL,
          nome TEXT NOT NULL,
          marca_id TEXT NOT NULL,
          destino TEXT NOT NULL DEFAULT '',
          endpoint TEXT NOT NULL DEFAULT '',
          token TEXT NOT NULL DEFAULT '',
          instancia TEXT NOT NULL DEFAULT '',
          ativa INTEGER NOT NULL DEFAULT 1,
          ultimo_status TEXT NOT NULL DEFAULT 'nao_testada',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS envios (
          id TEXT PRIMARY KEY,
          oferta_id TEXT NOT NULL,
          conexao_id TEXT,
          canal TEXT NOT NULL,
          destino TEXT NOT NULL,
          status TEXT NOT NULL,
          detalhe TEXT NOT NULL DEFAULT '',
          mensagem TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS configuracoes (
          chave TEXT PRIMARY KEY,
          valor TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS grupos_cascata (
          id TEXT PRIMARY KEY,
          campanha_slug TEXT NOT NULL,
          campanha_nome TEXT NOT NULL,
          ordem INTEGER NOT NULL DEFAULT 1,
          nome_grupo TEXT NOT NULL,
          link_convite TEXT NOT NULL,
          membros_atuais INTEGER NOT NULL DEFAULT 0,
          limite_membros INTEGER NOT NULL DEFAULT 1000,
          cliques INTEGER NOT NULL DEFAULT 0,
          ativo INTEGER NOT NULL DEFAULT 1,
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cliques_cascata (
          id TEXT PRIMARY KEY,
          campanha_slug TEXT NOT NULL,
          grupo_id TEXT NOT NULL,
          utm_source TEXT NOT NULL DEFAULT 'direto',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS crm_contatos (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          telefone TEXT NOT NULL DEFAULT '',
          tags TEXT NOT NULL DEFAULT '',
          desejo_produto TEXT NOT NULL DEFAULT '',
          desejo_preco_max REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'ativo',
          notas TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cupons (
          id TEXT PRIMARY KEY,
          codigo TEXT NOT NULL,
          loja TEXT NOT NULL,
          descricao TEXT NOT NULL DEFAULT '',
          valor_minimo REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'ativo',
          reportes_expirado INTEGER NOT NULL DEFAULT 0,
          validade TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS historico_precos (
          id TEXT PRIMARY KEY,
          hash_dedup TEXT NOT NULL,
          preco REAL NOT NULL,
          criado_em TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_hist_hash ON historico_precos(hash_dedup);

        CREATE TABLE IF NOT EXISTS monitores_preco (
          id TEXT PRIMARY KEY,
          titulo TEXT NOT NULL,
          url TEXT NOT NULL,
          loja TEXT NOT NULL DEFAULT 'outra',
          imagem_url TEXT NOT NULL DEFAULT '',
          preco_atual REAL NOT NULL DEFAULT 0,
          preco_alvo REAL NOT NULL DEFAULT 0,
          menor_preco REAL NOT NULL DEFAULT 0,
          ativo INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'monitorando',
          ultimo_check TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS automacao_log (
          id TEXT PRIMARY KEY,
          ofertas_coletadas INTEGER NOT NULL DEFAULT 0,
          monitores_checados INTEGER NOT NULL DEFAULT 0,
          alertas_disparados INTEGER NOT NULL DEFAULT 0,
          envios_feitos INTEGER NOT NULL DEFAULT 0,
          detalhe TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS grupos_auto (
          jid TEXT PRIMARY KEY,
          nome TEXT NOT NULL DEFAULT '',
          instancia TEXT NOT NULL DEFAULT '',
          nichos TEXT NOT NULL DEFAULT '',
          modo TEXT NOT NULL DEFAULT 'manual',
          desconto_min INTEGER NOT NULL DEFAULT 20,
          ativo INTEGER NOT NULL DEFAULT 1,
          criado_em TEXT NOT NULL,
          lojas TEXT NOT NULL DEFAULT '',
          preco_min REAL NOT NULL DEFAULT 0,
          preco_max REAL NOT NULL DEFAULT 0,
          intervalo_envio_min INTEGER NOT NULL DEFAULT 5,
          ultimo_envio TEXT NOT NULL DEFAULT '',
          espelhos TEXT NOT NULL DEFAULT '',
          por_ciclo INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS grupo_esteira (
          jid TEXT NOT NULL,
          oferta_id TEXT NOT NULL,
          status TEXT NOT NULL,
          motivo TEXT NOT NULL DEFAULT '',
          manual INTEGER NOT NULL DEFAULT 0,
          criado_em TEXT NOT NULL,
          atualizado_em TEXT NOT NULL,
          PRIMARY KEY (jid, oferta_id)
        );
        CREATE INDEX IF NOT EXISTS idx_grupo_esteira_status ON grupo_esteira(jid, status);

        CREATE TABLE IF NOT EXISTS rastreio_destinos (
          jid TEXT PRIMARY KEY,
          amazon_tag TEXT NOT NULL DEFAULT '',
          ml_word TEXT NOT NULL DEFAULT '',
          ml_tool TEXT NOT NULL DEFAULT '',
          subid TEXT NOT NULL DEFAULT '',
          atualizado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS vendas (
          id TEXT PRIMARY KEY,
          loja TEXT NOT NULL,
          subid TEXT NOT NULL DEFAULT '',
          produto TEXT NOT NULL DEFAULT '',
          valor REAL NOT NULL DEFAULT 0,
          comissao REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT '',
          comprado_em TEXT NOT NULL,
          sincronizado_em TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_vendas_data ON vendas(comprado_em);

        CREATE TABLE IF NOT EXISTS links_curtos (
          codigo TEXT PRIMARY KEY,
          oferta_id TEXT NOT NULL,
          jid TEXT NOT NULL,
          url TEXT NOT NULL,
          criado_em TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_links_oferta_jid ON links_curtos(oferta_id, jid);

        CREATE TABLE IF NOT EXISTS cliques (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          codigo TEXT NOT NULL,
          criado_em TEXT NOT NULL,
          aparelho TEXT NOT NULL DEFAULT '',
          visitante TEXT NOT NULL DEFAULT '',
          unico INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_cliques_data ON cliques(criado_em);
        CREATE INDEX IF NOT EXISTS idx_cliques_codigo ON cliques(codigo, visitante);

        CREATE TABLE IF NOT EXISTS cupons_auto (
          id TEXT PRIMARY KEY,
          chave TEXT NOT NULL,
          loja TEXT NOT NULL,
          codigo TEXT NOT NULL DEFAULT '',
          dados TEXT NOT NULL,
          fonte TEXT NOT NULL DEFAULT '',
          libera_em TEXT,
          status TEXT NOT NULL,
          detalhe TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL,
          postado_em TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_cupons_auto_chave ON cupons_auto(chave, criado_em);

        CREATE TABLE IF NOT EXISTS telegram_publico (
          fonte_id TEXT PRIMARY KEY,
          ultimo_post INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS preco_loja (
          oferta_id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          anterior REAL,
          detalhe TEXT NOT NULL DEFAULT '',
          checado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS comentarios_ia (
          oferta_id TEXT PRIMARY KEY,
          texto TEXT NOT NULL,
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS usuarios (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          operacao TEXT NOT NULL DEFAULT 'Pega Oferta',
          email TEXT NOT NULL UNIQUE,
          senha_hash TEXT NOT NULL,
          criado_em TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS api_tokens (
          id TEXT PRIMARY KEY,
          nome TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          prefixo TEXT NOT NULL,
          escopos TEXT NOT NULL DEFAULT 'ofertas,cupons,disparar,grupos',
          ultimo_uso TEXT,
          criado_em TEXT NOT NULL,
          ativo INTEGER NOT NULL DEFAULT 1
        );
      `);

      // Garante colunas adicionadas historicamente em bancos ja existentes (user_version 0)
      garantirColuna(db, "ofertas", "origem_label", "TEXT NOT NULL DEFAULT ''");
      garantirColuna(db, "ofertas", "nichos", "TEXT");
      garantirColuna(db, "fontes", "nicho", "TEXT NOT NULL DEFAULT ''");
      garantirColuna(db, "grupos_auto", "lojas", "TEXT NOT NULL DEFAULT ''");
      garantirColuna(db, "grupos_auto", "preco_min", "REAL NOT NULL DEFAULT 0");
      garantirColuna(db, "grupos_auto", "preco_max", "REAL NOT NULL DEFAULT 0");
      garantirColuna(db, "grupos_auto", "intervalo_envio_min", "INTEGER NOT NULL DEFAULT 5");
      garantirColuna(db, "grupos_auto", "ultimo_envio", "TEXT NOT NULL DEFAULT ''");
      garantirColuna(db, "grupos_auto", "espelhos", "TEXT NOT NULL DEFAULT ''");
      garantirColuna(db, "grupos_auto", "por_ciclo", "INTEGER NOT NULL DEFAULT 1");
    },
  },
  {
    versao: 2,
    nome: "indices_secundarios_justificados",
    aplicar: (db) => {
      db.exec(`
        -- envios (antes: 0 indices secundarios; consultada em todo tick, envio, poll de 8s e /bio)
        CREATE INDEX IF NOT EXISTS idx_envios_oferta_destino_status ON envios(oferta_id, destino, criado_em DESC, status);
        CREATE INDEX IF NOT EXISTS idx_envios_destino_status_criado ON envios(destino, status, criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_envios_canal_status_criado ON envios(canal, status, criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_envios_status_criado ON envios(status, criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_envios_criado ON envios(criado_em DESC);

        -- ofertas (dedup por URL/titulo, expiracao, classificacao pendente e lookup de BUG)
        CREATE INDEX IF NOT EXISTS idx_ofertas_url_original ON ofertas(url_original);
        CREATE INDEX IF NOT EXISTS idx_ofertas_status_criado ON ofertas(status, criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_ofertas_criado ON ofertas(criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_ofertas_nichos_null ON ofertas(id) WHERE nichos IS NULL;
        CREATE INDEX IF NOT EXISTS idx_ofertas_titulo_lower ON ofertas(LOWER(TRIM(titulo)), criado_em);
        CREATE INDEX IF NOT EXISTS idx_ofertas_fonte_criado ON ofertas(fonte_id, criado_em);

        -- historico_precos (indice de cobertura evita table lookup e temp sort em contexto-nota.ts)
        CREATE INDEX IF NOT EXISTS idx_hist_hash_criado_preco ON historico_precos(hash_dedup, criado_em DESC, preco);

        -- grupo_esteira (maior tabela do banco: 10k+ linhas; elimina temp sort no poll de 8s e scans por oferta)
        CREATE INDEX IF NOT EXISTS idx_esteira_jid_status_att ON grupo_esteira(jid, status, atualizado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_esteira_oferta ON grupo_esteira(oferta_id, status);
        CREATE INDEX IF NOT EXISTS idx_esteira_fila_auto ON grupo_esteira(oferta_id) WHERE status = 'fila' AND manual = 0;

        -- cupons_auto (tick de agendados a cada 60s, recentes no painel e checagem de postados)
        CREATE INDEX IF NOT EXISTS idx_cupons_auto_agendado ON cupons_auto(libera_em) WHERE status = 'agendado';
        CREATE INDEX IF NOT EXISTS idx_cupons_auto_criado ON cupons_auto(criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_cupons_auto_postado ON cupons_auto(postado_em DESC) WHERE postado_em IS NOT NULL;

        -- tabelas secundarias com hot-paths reais (cliques publicos, cupons, logs, cascata)
        CREATE INDEX IF NOT EXISTS idx_cliques_codigo_vis_data ON cliques(codigo, visitante, criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_cupons_codigo_loja ON cupons(codigo, loja);
        CREATE INDEX IF NOT EXISTS idx_automacao_log_criado ON automacao_log(criado_em DESC);
        CREATE INDEX IF NOT EXISTS idx_cascata_slug_ativo ON grupos_cascata(campanha_slug, ativo, ordem);
      `);
    },
  },
  {
    versao: 3,
    nome: "envios_claim_lease_atomico_aud06",
    aplicar(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS envios_claim (
          oferta_id TEXT NOT NULL,
          destino TEXT NOT NULL,
          dono TEXT NOT NULL,
          expira_em INTEGER NOT NULL,
          criado_em TEXT NOT NULL,
          PRIMARY KEY (oferta_id, destino)
        );
        CREATE INDEX IF NOT EXISTS idx_envios_claim_expira ON envios_claim(expira_em);
      `);
    },
  },
  {
    versao: 4,
    nome: "fonte_itens_vistos_dedup_post",
    aplicar(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS fonte_itens_vistos (
          fonte_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          visto_em TEXT NOT NULL,
          PRIMARY KEY (fonte_id, item_id)
        );
        CREATE INDEX IF NOT EXISTS idx_fonte_itens_vistos_em ON fonte_itens_vistos(visto_em);
      `);
    },
  },
  {
    versao: 5,
    nome: "historico_robusto_precos_obs_mercado",
    aplicar(db) {
      // Historico de precos por produto (chave estavel, ver lib/produto-chave), separando o tipo de
      // leitura: preco da oferta (pode ter cupom) x preco da pagina/anuncio x mediana do mercado
      db.exec(`
        CREATE TABLE IF NOT EXISTS precos_obs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          chave TEXT NOT NULL,
          preco REAL NOT NULL,
          tipo TEXT NOT NULL,
          fonte TEXT NOT NULL DEFAULT '',
          criado_em TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_precos_obs_chave ON precos_obs(chave, criado_em);
        CREATE TABLE IF NOT EXISTS produto_alias (
          origem TEXT PRIMARY KEY,
          canonica TEXT NOT NULL,
          atualizado_em TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS mercado_snap (
          chave TEXT PRIMARY KEY,
          vendedores INTEGER NOT NULL DEFAULT 0,
          menor REAL,
          mediana REAL,
          maior REAL,
          status TEXT NOT NULL DEFAULT '',
          detalhe TEXT NOT NULL DEFAULT '',
          checado_em TEXT NOT NULL
        );
      `);
      const cols = db.prepare("PRAGMA table_info(ofertas)").all() as Array<{ name: string }>;
      if (cols.length && !cols.some((c) => c.name === "preco_antigo_loja")) {
        // O "de" que a loja informou, guardado quando o historico mostra que ele era inflado
        db.exec("ALTER TABLE ofertas ADD COLUMN preco_antigo_loja REAL");
      }
    },
  },
  {
    versao: 6,
    nome: "repost_queda_de_preco",
    aplicar(db) {
      // Repost quando o preco cai (lib/repost-queda): preco que o canal postou antes e quando
      const cols = db.prepare("PRAGMA table_info(ofertas)").all() as Array<{ name: string }>;
      if (!cols.length) return;
      if (!cols.some((c) => c.name === "repost_preco_anterior")) db.exec("ALTER TABLE ofertas ADD COLUMN repost_preco_anterior REAL");
      if (!cols.some((c) => c.name === "repost_postado_em")) db.exec("ALTER TABLE ofertas ADD COLUMN repost_postado_em TEXT");
    },
  },
  {
    versao: 7,
    nome: "pauta_do_dia_agentes",
    aplicar(db) {
      // Pauta do dia (lib/pauta): ponte entre o time de agentes do OpenBot e o agendador dos Reels
      db.exec(`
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
    },
  },
];

export const VERSAO_SCHEMA = MIGRACOES[MIGRACOES.length - 1].versao;

export function lerVersaoSchema(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  return Number(row?.user_version || 0);
}

/**
 * Executa uma lista ordenada de migracoes com versao > PRAGMA user_version atual.
 * Cada migracao roda isoladamente em BEGIN IMMEDIATE ... COMMIT.
 */
export function executarMigracoes(db: DatabaseSync, lista: readonly Migracao[]): number[] {
  const atual = lerVersaoSchema(db);
  const pendentes = [...lista].filter((m) => m.versao > atual).sort((a, b) => a.versao - b.versao);
  const aplicadas: number[] = [];

  for (const m of pendentes) {
    db.exec("BEGIN IMMEDIATE;");
    try {
      // Re-checa dentro do lock exclusivo caso outro processo tenha acabado de aplicar
      if (lerVersaoSchema(db) >= m.versao) {
        db.exec("COMMIT;");
        continue;
      }
      m.aplicar(db);
      db.exec(`PRAGMA user_version = ${Math.trunc(m.versao)};`);
      db.exec("COMMIT;");
      aplicadas.push(m.versao);
    } catch (err) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        /* rollback ja feito */
      }
      throw err;
    }
  }

  return aplicadas;
}

/** Aplica todas as migracoes pendentes do Pega-Ofertas. */
export function aplicarMigracoes(db: DatabaseSync): number[] {
  return executarMigracoes(db, MIGRACOES);
}
