// Teste de regressao (Fase 4 — AUD-19):
// 1) Aviso antecipado de cupom NAO pode bloquear a liberacao do proprio cupom <30 min depois
// 2) Bypass !prioritaria no WhatsApp funciona para ofertas prioritarias (RTX/iPhone/PlayStation)
// 3) whatsComCodigo aplicado no pipeline principal do WhatsApp e em posts-especiais
// 4) _italico_ convertido em <i>...</i> no Telegram sem corromper URLs ou snake_case
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud19-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { whatsParaHtmlTelegram, whatsSemMarcacao } = await import("../src/lib/telegram-formato.ts");
const disparador = await import("../src/lib/disparador.ts");
const { tickCuponsAuto } = await import("../src/lib/cupons-auto.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-19: aviso antecipado de cupom ha 10 min NAO bloqueia a postagem do proprio cupom agendado", async () => {
  const db = getDb();
  const agora = Date.now();
  const dezMinAtras = new Date(agora - 10 * 60_000).toISOString();
  const umMinAtras = new Date(agora - 60_000).toISOString();

  // Configura modo_teste=true (sem disparo real na rede), janela 00:00-23:59, grupo ativo e link afiliado de cupom
  salvarConfigOperacao({ modo_teste: true, horario_inicio: "00:00", horario_fim: "23:59", limite_diario: 200, intervalo_segundos: 0 });
  const marca = db.prepare("SELECT id FROM marcas LIMIT 1").get();
  if (marca) {
    db.prepare("UPDATE marcas SET mercadolivre_tag = 'minhatag:12345678' WHERE id = ?").run(marca.id);
  } else {
    db.prepare(
      `INSERT INTO marcas (id, nome, slug, descricao, cor_primaria, cor_fundo, logo_url, template_mensagem, amazon_tag, shopee_id, mercadolivre_tag, aliexpress_id, awin_id, criado_em)
       VALUES ('mrc_19', 'Teste', 'teste', '', '#000', '#fff', '', '', '', '', 'minhatag:12345678', '', '', ?)`
    ).run(dezMinAtras);
  }
  db.prepare(
    `INSERT OR REPLACE INTO configuracoes (chave, valor) VALUES ('cupom_padrao', ?)`
  ).run(JSON.stringify({ linksLojas: { mercadolivre: "https://www.mercadolivre.com.br/cupons" } }));

  const jid = "120363191919@g.us";
  db.prepare(
    `INSERT OR REPLACE INTO grupos_auto (jid, nome, instancia, nichos, modo, desconto_min, ativo, criado_em, lojas, preco_min, preco_max, intervalo_envio_min, ultimo_envio, espelhos, por_ciclo)
     VALUES (?, 'Grupo Teste', 'principal', '', 'auto', 10, 1, ?, '', 0, 0, 5, NULL, '', 1)`
  ).run(jid, dezMinAtras);

  // Insere o cupom agendado cujo AVISO foi postado 10 minutos atras (caso real do bug!)
  const dadosCupom = {
    loja: "mercadolivre",
    codigo: "MELI20",
    desconto: "20% OFF",
    tipo: "pct",
    valor: 20,
    minimo: 100,
    teto: 50,
    categoria: "",
    hora: "",
    em_minutos: 0,
  };
  db.prepare(
    `INSERT OR REPLACE INTO cupons_auto (id, chave, loja, codigo, dados, fonte, libera_em, status, detalhe, criado_em, postado_em)
     VALUES ('cpa_aviso_bug', 'ml:20:meli20', 'mercadolivre', 'MELI20', ?, 'Telegram', ?, 'agendado', ?, ?, ?)`
  ).run(JSON.stringify(dadosCupom), umMinAtras, `aviso: ${jid}`, dezMinAtras, dezMinAtras);

  const notas = await tickCuponsAuto();
  const linha = db.prepare("SELECT status, detalhe FROM cupons_auto WHERE id = 'cpa_aviso_bug'").get();
  assert.equal(linha.status, "postado", `cupom agendado nao deveria ser bloqueado pelo proprio aviso (notas=${JSON.stringify(notas)}, detalhe=${linha.detalhe})`);
  assert.match(linha.detalhe, /enviado:/);
});

test("AUD-19: oferta prioritaria (RTX/iPhone) consegue furar o ritmo do WhatsApp em checarTravas", () => {
  const db = getDb();
  // Simula muitos envios hoje para acionar foraDoRitmoWhatsapp (mas abaixo do limite diario)
  salvarConfigOperacao({ modo_teste: true, horario_inicio: "00:00", horario_fim: "23:59", limite_diario: 80, intervalo_segundos: 0 });
  const agoraIso = new Date().toISOString();
  const stmt = db.prepare(
    "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, 'ofr_x', NULL, 'whatsapp_baileys', '120363@g.us', 'enviado', 'ok', 'msg', ?)"
  );
  for (let i = 0; i < 75; i++) stmt.run(`env_ritmo_${i}`, agoraIso);

  // Oferta comum deve ser segurada pelo ritmo do dia (quando nao e fim do dia)
  // Oferta prioritaria (com { prioritaria: true }) NUNCA deve ser bloqueada por "Ritmo do dia"
  const bloqPrio = disparador.checarTravas("ofr_rtx", "RTX 4070", ["120363@g.us"], { prioritaria: true });
  assert.equal(bloqPrio, null, `oferta prioritaria nao deve ser bloqueada pelo ritmo do WhatsApp (recebido: ${JSON.stringify(bloqPrio)})`);

  // Destino exclusivo Buffer nao deve ser bloqueado pela janela de horario do WhatsApp
  salvarConfigOperacao({ modo_teste: true, horario_inicio: "03:00", horario_fim: "03:01", limite_diario: 80, intervalo_segundos: 0 });
  const bloqBuffer = disparador.checarTravas("ofr_buf", "Oferta X", ["buffer:ch_123"]);
  assert.equal(bloqBuffer, null, `destino exclusivo Buffer nao deve sofrer janela do WhatsApp (recebido: ${JSON.stringify(bloqBuffer)})`);
});

test("AUD-19: whatsComCodigo e usado no pipeline principal do WhatsApp e em posts-especiais", () => {
  assert.equal(typeof disparador.whatsComCodigo, "function", "disparador.ts deve exportar whatsComCodigo");
  assert.equal(disparador.whatsComCodigo("Use `CUPOM10` em https://a.com/x_y"), "Use ```CUPOM10``` em https://a.com/x_y");

  const dispSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/disparador.ts"), "utf8");
  assert.match(dispSrc, /texto:\s*whatsComCodigo\(mensagemWa\)/, "dispararOfertaEmGrupos deve aplicar whatsComCodigo(mensagemWa)");

  const postsSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/posts-especiais.ts"), "utf8");
  assert.match(postsSrc, /whatsComCodigo\(texto\)/, "posts-especiais.ts deve aplicar whatsComCodigo(texto) no envio WhatsApp");
});

test("AUD-19: telegram-formato converte _italico_ em <i>...</i> preservando URLs e snake_case", () => {
  const msg = "*Cupom* _ativa na página_ `MELI10` com snake_case_ok e https://ex.com/a_b_c";
  const html = whatsParaHtmlTelegram(msg);
  assert.equal(
    html,
    "<b>Cupom</b> <i>ativa na página</i> <code>MELI10</code> com snake_case_ok e https://ex.com/a_b_c"
  );
  const plano = whatsSemMarcacao(msg);
  assert.equal(
    plano,
    "Cupom ativa na página MELI10 com snake_case_ok e https://ex.com/a_b_c"
  );
});
