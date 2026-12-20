/**
 * Fork: ajustes de configuracao que o dono decidiu e que rodam UMA vez ao subir o bot
 * (o painel pede login e as mudancas foram combinadas no chat). Cada ajuste tem uma chave;
 * depois de aplicado, nao roda de novo, e o que a pessoa mudar no painel depois vale.
 */
import { getDb, getConfigOperacao, salvarConfigOperacao } from "./db";
import { chaveDoProduto } from "./produto-chave";
import { lerRegrasRedes, salvarRegrasRedes } from "./regras-redes";
import { enviarPreviaCorre } from "./posts-especiais";
import { mandarRelatorio } from "./relatorio-diario";

const AJUSTES: Array<{ chave: string; aplicar: () => void }> = [
  {
    // 20/12/2026: o teste da landing gravava no banco real quando rodava na pasta de producao.
    // Remove as visitas/cliques "tiktok" de 14/12 que vieram do teste (nao havia nenhuma real em 16/12).
    chave: "limpar_landing_teste_2026_12_20",
    aplicar: () => {
      getDb().prepare("DELETE FROM landing_eventos WHERE dia = '2026-12-14' AND origem = 'tiktok'").run();
    },
  },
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
  {
    // 09/12/2026: o grupo de perfumes gastava a maior parte do limite do WhatsApp (52 de 80 em 08/12)
    // e o espelho do Telegram no grupo de ofertas era pulado. Perfumes passa a postar a cada 30 min.
    chave: "whatsapp_perfumes_30min_2026_12_09",
    aplicar: () => {
      getDb()
        .prepare(
          `UPDATE grupos_auto SET intervalo_envio_min = 30
           WHERE jid LIKE '%@g.us' AND nichos = 'perfumes' AND intervalo_envio_min < 30`
        )
        .run();
    },
  },
  {
    // 09/12/2026: o grupo de ofertas do WhatsApp passa a receber Acessorios, como o Telegram
    // (so os de marca conhecida ou erro de preco, ver lib/prioridade-nicho)
    chave: "whatsapp_ofertas_acessorios_2026_12_09",
    aplicar: () => {
      const db = getDb();
      const grupos = db
        .prepare(
          `SELECT jid, nichos FROM grupos_auto
           WHERE jid LIKE '%@g.us' AND (',' || nichos || ',') LIKE '%,monitores,%' AND (',' || nichos || ',') NOT LIKE '%,acessorios,%'`
        )
        .all() as Array<{ jid: string; nichos: string }>;
      for (const g of grupos) {
        db.prepare("UPDATE grupos_auto SET nichos = ? WHERE jid = ?").run(`${g.nichos},acessorios`, g.jid);
        // Volta a triar o que caiu por "Fora do nicho" nesse grupo
        db.prepare("DELETE FROM grupo_esteira WHERE jid = ? AND status = 'descartada' AND motivo = 'Fora do nicho do grupo' AND manual = 0").run(g.jid);
      }
    },
  },
  {
    // 09/12/2026: acessorio sem marca conhecida que ja estava na fila passa pela regra nova
    chave: "retriar_acessorios_2026_12_09",
    aplicar: () => {
      getDb()
        .prepare(
          `DELETE FROM grupo_esteira WHERE status = 'fila' AND manual = 0
             AND oferta_id IN (SELECT id FROM ofertas WHERE (',' || COALESCE(nichos, '') || ',') LIKE '%,acessorios,%')`
        )
        .run();
    },
  },
  {
    // 09/12/2026: Publisher ID da Awin (aprovado na Acer Store) e Acer ligada em todos os destinos
    chave: "awin_acer_2026_12_09",
    aplicar: () => {
      const db = getDb();
      db.prepare("UPDATE marcas SET awin_id = '3181559' WHERE COALESCE(awin_id, '') = ''").run();
      const grupos = db.prepare("SELECT jid, lojas FROM grupos_auto WHERE lojas != ''").all() as Array<{ jid: string; lojas: string }>;
      for (const g of grupos) {
        const lojas = g.lojas.split(",").map((s) => s.trim()).filter(Boolean);
        if (lojas.includes("acer")) continue;
        db.prepare("UPDATE grupos_auto SET lojas = ? WHERE jid = ?").run([...lojas, "acer"].join(","), g.jid);
        // Volta a triar o que caiu so por a loja estar desmarcada
        db.prepare("DELETE FROM grupo_esteira WHERE jid = ? AND status = 'descartada' AND motivo LIKE 'Acer%desmarcada%' AND manual = 0").run(g.jid);
      }
      const regras = lerRegrasRedes();
      if (regras.lojas.length && !(regras.lojas as string[]).includes("acer")) {
        salvarRegrasRedes({ ...regras, lojas: [...regras.lojas, "acer"] as typeof regras.lojas });
      }
    },
  },
  {
    // 18/12/2026: KaBuM! e AliExpress aprovaram a inscricao na Awin. As duas saem com o deep link
    // da Awin (lib/afiliado) e ficam ligadas em todos os destinos que escolhem lojas.
    chave: "awin_kabum_aliexpress_2026_12_18",
    aplicar: () => {
      const db = getDb();
      const novas = ["kabum", "aliexpress"];
      const desde = new Date(Date.now() - 6 * 3600_000).toISOString();
      const grupos = db.prepare("SELECT jid, lojas FROM grupos_auto WHERE lojas != ''").all() as Array<{ jid: string; lojas: string }>;
      for (const g of grupos) {
        const lojas = g.lojas.split(",").map((s) => s.trim()).filter(Boolean);
        const faltam = novas.filter((l) => !lojas.includes(l));
        if (!faltam.length) continue;
        db.prepare("UPDATE grupos_auto SET lojas = ? WHERE jid = ?").run([...lojas, ...faltam].join(","), g.jid);
        // Volta a triar o que caiu nas ultimas 6h so por a loja estar desmarcada
        db.prepare(
          `DELETE FROM grupo_esteira WHERE jid = ? AND status = 'descartada' AND manual = 0 AND criado_em >= ?
             AND (motivo LIKE 'KaBuM%desmarcada%' OR motivo LIKE 'AliExpress%desmarcada%')`
        ).run(g.jid, desde);
      }
      const regras = lerRegrasRedes();
      const faltamRedes = novas.filter((l) => !(regras.lojas as string[]).includes(l));
      if (regras.lojas.length && faltamRedes.length) {
        salvarRegrasRedes({ ...regras, lojas: [...regras.lojas, ...faltamRedes] as typeof regras.lojas });
      }
    },
  },
  {
    // 10/12/2026: o grupo de ofertas do WhatsApp ficou em modo manual e parou de postar as 20:39;
    // volta para automatico. O Telegram acumulava fila a noite: intervalo cai de 10 para 5 min.
    chave: "whatsapp_auto_telegram_5min_2026_12_10",
    aplicar: () => {
      const db = getDb();
      db.prepare(
        `UPDATE grupos_auto SET modo = 'auto'
         WHERE jid LIKE '%@g.us' AND (',' || nichos || ',') LIKE '%,monitores,%' AND modo = 'manual'`
      ).run();
      db.prepare("UPDATE grupos_auto SET intervalo_envio_min = 5 WHERE jid LIKE 'telegram:%' AND intervalo_envio_min > 5").run();
    },
  },
  {
    // 12/12/2026: padrao ouro de formatacao (tira o fogo fixo de 100% dos posts; o bloco_preco
    // agora traz 💸, nome da loja, sem "por" orfao e 🔥 so quando ha desconto forte)
    chave: "formato_padrao_ouro_2026_12_12",
    aplicar: () => {
      const db = getDb();
      const marcas = db.prepare("SELECT id, template_mensagem FROM marcas").all() as Array<{ id: string; template_mensagem: string }>;
      for (const m of marcas) {
        const atualizado = m.template_mensagem.replace(/\{\{bloco_preco\}\}\s*🔥/g, "{{bloco_preco}}");
        if (atualizado !== m.template_mensagem) {
          db.prepare("UPDATE marcas SET template_mensagem = ? WHERE id = ?").run(atualizado, m.id);
        }
      }
    },
  },
  {
    // 14/12/2026: o Threads saiu (posts apagados, zero engajamento) e o TikTok entrou no Buffer.
    // Desliga os destinos do Threads; o TikTok recebe so os Reels (posts-especiais, tiktok_canal)
    chave: "threads_desligado_2026_12_14",
    aplicar: () => {
      getDb().prepare("UPDATE grupos_auto SET ativo = 0 WHERE instancia = 'threads'").run();
    },
  },
  {
    // 13/12/2026: o Threads removeu posts por spam (volume alto). Ofertas no Threads com
    // espaco de 2h30 entre elas (o teto de 6 por dia fica em lib/instagram-criterio)
    chave: "threads_150min_2026_12_13",
    aplicar: () => {
      getDb().prepare("UPDATE grupos_auto SET intervalo_envio_min = 150 WHERE instancia = 'threads' AND intervalo_envio_min < 150").run();
    },
  },
  {
    // 13/12/2026: historico robusto. Semeia as leituras "oferta" com as ofertas dos ultimos 30
    // dias, na chave estavel do produto (o monitor de precos segue daqui)
    chave: "precos_obs_semente_2026_12_13",
    aplicar: () => {
      const db = getDb();
      const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const ofertas = db
        .prepare("SELECT titulo, preco, url_original, url_afiliado, criado_em FROM ofertas WHERE criado_em >= ? AND exemplo = 0 AND preco > 0")
        .all(desde) as Array<{ titulo: string; preco: number; url_original: string; url_afiliado: string; criado_em: string }>;
      const ins = db.prepare("INSERT INTO precos_obs (chave, preco, tipo, fonte, criado_em) VALUES (?, ?, 'oferta', 'semente', ?)");
      for (const o of ofertas) {
        const chave = chaveDoProduto(o);
        if (chave) ins.run(chave, o.preco, o.criado_em);
      }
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
