import { ofertaNatal, travaNatal } from "./natal";
import { avaliacaoDaOferta } from "./contexto-nota";
import { prepararTelegramHtml, whatsSemMarcacao } from "./telegram-formato";
import { fotoComMarca } from "./marca-dagua";
import {
  getConfigOperacao,
  getDb,
  gerarId,
  withTransaction,
  type ConfigOperacao,
  type Conexao,
  type Marca,
  type Oferta,
} from "./db";
import { formatarMensagemOferta, prepararGanchoDaOferta, registrarGanchoDaOferta } from "./parser";
import { foraDoRitmo } from "./ritmo";
import { ehPrioritario } from "./prioridade-nicho";
import { linkDoDestino } from "./rastreio";
import { EnderecoBloqueado, fetchConexao } from "./rede-segura";
import { linkComTagDoUsuario, linkDeLojaOficial } from "./afiliado";
import { encurtarLinkShopee } from "./link-shopee";
import { fotoComTemplate, idDaFotoML, mesmoProduto } from "./foto-confiavel";
import { credenciaisShopee } from "./shopee-api";
import { cabecalhosWhatsapp, ehEndpointWhatsappLocal, urlWhatsappLocal } from "./segredo-interno";
import { PREFIXO_BUFFER, publicarOfertaNoBuffer } from "./buffer";

/**
 * Status do envio pelo Buffer. 'incerto' = timeout/5xx no createPost: o post pode ter saido.
 * Nao conta como entregue nas metricas, mas trava repetir a mesma oferta no mesmo destino.
 */
export function statusDoBuffer(r: { ok: boolean; incerto?: boolean }): "enviado" | "incerto" | "erro" {
  return r.ok ? "enviado" : r.incerto ? "incerto" : "erro";
}
import { achadoParaDestino } from "./achado";
import { inicioDoDiaNoFusoISO, relogioNoFuso } from "./fuso";

export interface ResultadoDisparo {
  ok: boolean;
  status: "enviado" | "simulado" | "erro" | "bloqueado";
  detalhe: string;
  mensagem: string;
  enviosCriados: number;
}

/** So link oficial de loja vai pro grupo (nunca pagina de agregador ou site qualquer). */
export function linkDeAgregador(url: string | null | undefined): boolean {
  return !linkDeLojaOficial(url);
}

const MSG_SEM_SUA_TAG =
  "O link dessa oferta nao tem a SUA tag de afiliado (ou e um link curto gerado por outra pessoa). Ela foi bloqueada para nao postar sem a sua comissao. Confira suas tags em Afiliados.";

/** Motivo para bloquear o envio, ou null se o link e de loja oficial e tem a sua tag. */
export function motivoBloqueioLink(oferta: Oferta, marca: Marca | undefined): string | null {
  if (linkDeAgregador(oferta.url_afiliado)) return MSG_LINK_AGREGADOR;
  const comTag = linkComTagDoUsuario(oferta.url_afiliado, marca, {
    shopeeApiAtiva: Boolean(credenciaisShopee()),
    urlOriginal: oferta.url_original,
  });
  return comTag ? null : MSG_SEM_SUA_TAG;
}

const MSG_LINK_AGREGADOR =
  "Essa oferta nao tem link oficial de loja (Amazon, Mercado Livre, Shopee ou AliExpress). Ela foi bloqueada para nao postar link sem a sua comissao.";

/** Texto padrao de quando o modo teste segura um envio. */
export const MSG_MODO_TESTE = "Modo teste ativo: nada foi enviado de verdade (registrado como simulado).";

/** Modo teste ligado? Todo envio pro WhatsApp tem que perguntar isso antes de sair. */
export function emModoTeste(): boolean {
  return getConfigOperacao().modo_teste;
}

/** Meia-noite de hoje (no fuso das travas), em ISO, para contar os envios do dia. */
export function inicioDoDiaISO(): string {
  return inicioDoDiaNoFusoISO();
}

function minutosDe(hhmm: string, padrao: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return padrao;
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
}

/** Dentro da janela de envio? Aceita janela que vira a meia-noite (ex.: 18:00–02:00). */
export function dentroDaJanela(inicio: string, fim: string): boolean {
  const { h, m } = relogioNoFuso();
  const atual = h * 60 + m;
  const ini = minutosDe(inicio, 0);
  const fi = minutosDe(fim, 23 * 60 + 59);
  if (ini === fi) return true;
  return ini < fi ? atual >= ini && atual < fi : atual >= ini || atual < fi;
}

/**
 * Fork: cada canal tem o seu limite e o seu intervalo. Antes era um teto so para tudo
 * (80 por dia): o X e o Telegram tiravam vaga dos grupos de WhatsApp e vice-versa.
 * - WhatsApp: limite_diario + intervalo_segundos (anti-ban)
 * - Telegram: limite_telegram + intervalo_segundos
 * - X e outras redes (Buffer): sem trava aqui; seguem as regras das redes (posts por dia, horario)
 */
export type CanalDoLimite = "whatsapp_baileys" | "telegram" | "buffer";

export function canalDoDestino(destino: string): CanalDoLimite {
  if (destino.startsWith("buffer:")) return "buffer";
  if (destino.startsWith("telegram:")) return "telegram";
  return "whatsapp_baileys";
}

function contarEnviosHoje(canal?: CanalDoLimite): number {
  const filtro = canal ? " AND canal = ?" : "";
  const args: string[] = [inicioDoDiaISO()];
  if (canal) args.push(canal);
  const row = getDb()
    .prepare(`SELECT COUNT(*) as total FROM envios WHERE status IN ('enviado', 'simulado') AND criado_em >= ?${filtro}`)
    .get(...args) as { total: number };
  return row.total;
}

function limiteDoCanal(cfg: ConfigOperacao, canal: CanalDoLimite): number {
  if (canal === "buffer") return Number.POSITIVE_INFINITY;
  return canal === "telegram" ? cfg.limite_telegram : cfg.limite_diario;
}

export function foraDoRitmoWhatsapp(cfg: ConfigOperacao, enviadosHoje: number, minutoAgora: number): boolean {
  return foraDoRitmo(cfg.limite_diario, cfg.horario_inicio, cfg.horario_fim, enviadosHoje, minutoAgora);
}

function minutoNoFuso(): number {
  const { h, m } = relogioNoFuso();
  return h * 60 + m;
}

/** Vagas que ainda restam hoje no canal. */
function vagasDoCanal(cfg: ConfigOperacao, canal: CanalDoLimite): number {
  return Math.max(0, limiteDoCanal(cfg, canal) - contarEnviosHoje(canal));
}

/** Segundos que ainda faltam para respeitar o intervalo minimo entre envios do canal (0 = pode enviar). */
function segundosParaProximoEnvio(intervaloSeg: number, canal: CanalDoLimite = "whatsapp_baileys"): number {
  if (!(intervaloSeg > 0) || canal === "buffer") return 0;
  const row = getDb()
    .prepare("SELECT MAX(criado_em) as ultimo FROM envios WHERE status IN ('enviado', 'simulado') AND canal = ?")
    .get(canal) as { ultimo: string | null };
  const ultimo = row?.ultimo ? Date.parse(row.ultimo) : 0;
  if (!ultimo) return 0;
  const falta = intervaloSeg * 1000 - (Date.now() - ultimo);
  return falta > 0 ? Math.ceil(falta / 1000) : 0;
}

/** Fork: campo de foto para o servico do WhatsApp, com a marca d'agua quando der. */
async function fotoParaWhatsapp(imagemUrl: string): Promise<Record<string, string>> {
  if (!imagemUrl) return {};
  const marcada = await fotoComMarca(imagemUrl);
  return marcada ? { imagem_base64: marcada.toString("base64") } : { imagem_url: imagemUrl };
}

async function corpoComFoto(base: Record<string, unknown>, imagemUrl: string): Promise<Record<string, unknown>> {
  return { ...base, ...(await fotoParaWhatsapp(imagemUrl)) };
}

/**
 * Fork: tempo maximo de uma chamada ao Telegram. Sem isso, uma chamada que nunca responde
 * prendia a rodada de envios (rodadaEmAndamento ficava true) e nada mais saia ate reiniciar.
 */
const TEMPO_TELEGRAM_MS = 60_000;

/** Fork: WhatsApp usa 3 crases (```codigo```) para fonte monoespacada; 1 crase aparece literal. */
export function whatsComCodigo(msg: string): string {
  return msg
    .split(/(https?:\/\/\S+)/g)
    .map((parte, i) => (i % 2 === 1 ? parte : parte.replace(/(?<!`)`([^`\n]+)`(?!`)/g, "```$1```")))
    .join("");
}

export async function enviarParaConexao(
  conexao: Conexao,
  mensagem: string,
  imagemUrl: string,
  /** Fork: imagem ja pronta (ex.: arte do achado absurdo), no lugar da foto com marca d'agua. */
  fotoPronta?: Buffer
): Promise<{ ok: boolean; detalhe: string }> {
  try {
    if (conexao.tipo === "telegram") {
      if (!conexao.token || !conexao.destino) {
        return { ok: false, detalhe: "Token ou Chat ID do Telegram nao configurado." };
      }
      const pronto = prepararTelegramHtml(mensagem);
      // Legenda de foto no Telegram vai ate 1024 caracteres: passou disso, manda so o texto.
      const comFoto = (Boolean(imagemUrl) || Boolean(fotoPronta)) && pronto.html.length <= 1024;
      // Fork: foto com a marca d'agua do dois pila vai como arquivo; sem ela, pela URL
      const fotoMarcada = comFoto ? fotoPronta || (await fotoComMarca(imagemUrl)) : null;
      const enviarTelegram = async (html: boolean) => {
        const endpoint = `https://api.telegram.org/bot${conexao.token}/${comFoto ? "sendPhoto" : "sendMessage"}`;
        const texto = html ? pronto.html : whatsSemMarcacao(mensagem);
        let res: Response;
        if (fotoMarcada) {
          const form = new FormData();
          form.append("chat_id", String(conexao.destino));
          form.append("caption", texto);
          if (html) form.append("parse_mode", "HTML");
          if (html && pronto.reply_markup) form.append("reply_markup", JSON.stringify(pronto.reply_markup));
          form.append("photo", new Blob([new Uint8Array(fotoMarcada)], { type: "image/jpeg" }), "oferta.jpg");
          res = await fetch(endpoint, { method: "POST", body: form, signal: AbortSignal.timeout(TEMPO_TELEGRAM_MS) });
        } else {
          const body: Record<string, unknown> = comFoto
            ? { chat_id: conexao.destino, photo: imagemUrl, caption: texto }
            : { chat_id: conexao.destino, text: texto, disable_web_page_preview: false };
          if (html) body.parse_mode = "HTML";
          if (html && pronto.reply_markup) body.reply_markup = pronto.reply_markup;
          res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(TEMPO_TELEGRAM_MS),
          });
        }
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
        return { ok: Boolean(res.ok && data.ok), detalhe: data.description || `Telegram HTTP ${res.status}` };
      };
      let r = await enviarTelegram(true);
      // Se o Telegram recusar a formatacao, manda de novo sem marcacao
      if (!r.ok && /parse entities|can't parse/i.test(r.detalhe)) r = await enviarTelegram(false);
      return r.ok ? { ok: true, detalhe: "Enviado via Telegram Bot API." } : { ok: false, detalhe: r.detalhe };
    }

    if (conexao.tipo === "whatsapp_evolution") {
      if (!conexao.endpoint || !conexao.instancia || !conexao.token || !conexao.destino) {
        return { ok: false, detalhe: "Configure URL, instancia, apikey e grupo na Evolution API." };
      }
      const base = conexao.endpoint.replace(/\/+$/, "");
      const url = imagemUrl ? `${base}/message/sendMedia/${encodeURIComponent(conexao.instancia)}` : `${base}/message/sendText/${encodeURIComponent(conexao.instancia)}`;
      const res = await fetchConexao(url, {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          "Content-Type": "application/json",
          apikey: conexao.token,
        },
        body: JSON.stringify(
          imagemUrl
            ? { number: conexao.destino, mediatype: "image", media: imagemUrl, caption: whatsComCodigo(mensagem) }
            : { number: conexao.destino, text: whatsComCodigo(mensagem) }
        ),
      });
      if (!res.ok) {
        return { ok: false, detalhe: `Evolution API retornou HTTP ${res.status}.` };
      }
      return { ok: true, detalhe: "Enviado via Evolution API." };
    }

    if (conexao.tipo === "whatsapp_zapi") {
      if (!conexao.endpoint || !conexao.destino) {
        return { ok: false, detalhe: "Configure a URL da Z-API e o destino." };
      }
      const res = await fetchConexao(conexao.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          "Content-Type": "application/json",
          ...(conexao.token ? { "Client-Token": conexao.token } : {}),
        },
        body: JSON.stringify({
          phone: conexao.destino,
          message: mensagem,
        }),
      });
      if (!res.ok) {
        return { ok: false, detalhe: `Z-API retornou HTTP ${res.status}.` };
      }
      return { ok: true, detalhe: "Enviado via Z-API." };
    }

    if (conexao.tipo === "whatsapp_baileys") {
      const endpointInformado = (conexao.endpoint || "").trim();
      const localConfiavel = ehEndpointWhatsappLocal(endpointInformado);
      const base = (localConfiavel ? urlWhatsappLocal() : endpointInformado).replace(/\/+$/, "");
      if (!conexao.destino) {
        return { ok: false, detalhe: "Informe o JID do grupo ou numero destino." };
      }
      const enviar = localConfiavel ? fetch : fetchConexao;
      const res = await enviar(`${base}/enviar`, {
        method: "POST",
        signal: AbortSignal.timeout(100_000),
        headers: {
          "Content-Type": "application/json",
          ...cabecalhosWhatsapp(conexao.token, endpointInformado),
        },
        body: JSON.stringify(await corpoComFoto({ destino: conexao.destino, texto: whatsComCodigo(mensagem) }, imagemUrl)),
      });
      if (!res.ok) {
        return { ok: false, detalhe: `Servico Baileys retornou HTTP ${res.status}.` };
      }
      return { ok: true, detalhe: "Enviado via WhatsApp QR (Baileys)." };
    }

    if (conexao.tipo === "webhook") {
      if (!conexao.endpoint) {
        return { ok: false, detalhe: "URL do webhook nao configurada." };
      }
      const res = await fetchConexao(conexao.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          "Content-Type": "application/json",
          ...(conexao.token ? { Authorization: `Bearer ${conexao.token}` } : {}),
        },
        body: JSON.stringify({
          destino: conexao.destino,
          mensagem,
          imagem_url: imagemUrl,
        }),
      });
      if (!res.ok) {
        return { ok: false, detalhe: `Webhook retornou HTTP ${res.status}.` };
      }
      return { ok: true, detalhe: "Enviado via Webhook." };
    }

    return { ok: false, detalhe: "Tipo de conexao desconhecido." };
  } catch (err) {
    return {
      ok: false,
      detalhe: err instanceof EnderecoBloqueado ? "Endereço local ou da rede interna bloqueado. Se a sua API roda na sua rede, coloque PEGA_PERMITIR_ENDPOINT_LOCAL=1 no .env e reinicie." : err instanceof Error ? err.message : "Falha na comunicacao externa.",
    };
  }
}


function protegerPreco(oferta: Oferta, expresso = false): string | null {
  if (expresso) {
    oferta.preco_antigo = null;
    oferta.desconto_pct = null;
    oferta.imagem_url = "";
    return null;
  }
  const a = avaliacaoDaOferta(oferta);
  if (a.pior_recorrente) return "Preço em quarentena: mais caro que em dois dias recentes";
  if (a.de_inflado && a.confianca === "baixa") return "Preço em quarentena: desconto sem referência";
  if (a.de_inflado) {
    oferta.preco_antigo = a.de_exibir;
    oferta.desconto_pct = a.de_exibir ? Math.round(100 * (1 - oferta.preco / a.de_exibir)) : null;
  }
  // Sem referencia vigente (historico ou mercado de ate 48 h), o texto sai so com o preco. Vem depois
  // dos vetos e mexe so nesta copia: banco, nota e triagem continuam vendo o "de" da fonte.
  if (a.referencia === null) {
    oferta.preco_antigo = null;
    oferta.desconto_pct = null;
  }
  return null;
}

export async function dispararOferta(
  ofertaId: string,
  ignorarTravas = false
): Promise<ResultadoDisparo> {
  const db = getDb();
  const oferta = db
    .prepare("SELECT * FROM ofertas WHERE id = ?")
    .get(ofertaId) as Oferta | undefined;
  if (!oferta) {
    return {
      ok: false,
      status: "erro",
      detalhe: "Oferta nao encontrada.",
      mensagem: "",
      enviosCriados: 0,
    };
  }

  const marca = db
    .prepare("SELECT * FROM marcas WHERE id = ?")
    .get(oferta.marca_id) as Marca | undefined;
  if (!marca) {
    return {
      ok: false,
      status: "erro",
      detalhe: "Marca nao encontrada.",
      mensagem: "",
      enviosCriados: 0,
    };
  }

  const veto = protegerPreco(oferta);
  if (veto) return { ok: false, status: "bloqueado", detalhe: veto, mensagem: "", enviosCriados: 0 };
  const cfg = getConfigOperacao();
  // Gancho do Gemini; o comentario de baixo saiu (o usuario preferiu so o gancho)
  await prepararGanchoDaOferta(oferta);
  const mensagem = formatarMensagemOferta(oferta, marca.template_mensagem, { comentario: "" });
  const bloqueioLink = motivoBloqueioLink(oferta, marca);
  if (bloqueioLink) {
    return { ok: false, status: "erro", detalhe: bloqueioLink, mensagem, enviosCriados: 0 };
  }

  // Travas de seguranca (anti-ban). Valem no modo teste tambem, senao a simulacao nao mostra o ritmo real.
  if (!ignorarTravas) {
    const bloqueio = checarTravas(oferta.id, mensagem);
    if (bloqueio) return bloqueio;
  }
  registrarGanchoDaOferta(oferta);
  // Fork: Telegram que virou destino da esteira (telegram:<id>) sai pelo piloto, nao por aqui
  const conexoes = (
    db.prepare("SELECT * FROM conexoes WHERE marca_id = ? AND ativa = 1").all(marca.id) as unknown as Conexao[]
  ).filter((c) => !(c.tipo === "telegram" && telegramNaEsteira(c.id)));

  if (!cfg.modo_teste && conexoes.length === 0) {
    return {
      ok: false,
      status: "erro",
      detalhe: "Nenhum destino: escolha os grupos do WhatsApp na Esteira ou cadastre uma conexao.",
      mensagem,
      enviosCriados: 0,
    };
  }

  if (cfg.modo_teste) {
    const destino = conexoes[0]?.destino || "simulacao-local";
    const canal = conexoes[0]?.tipo || "simulacao";
    const detalhe = cfg.modo_teste
      ? "Modo teste ativo — mensagem gerada e registrada sem disparar para grupos."
      : "Nenhuma conexao ativa vinculada a esta marca.";

    db.prepare(
      "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, ?, ?, ?, 'simulado', ?, ?, ?)"
    ).run(
      gerarId("env"),
      oferta.id,
      conexoes[0]?.id || null,
      canal,
      destino,
      detalhe,
      mensagem,
      new Date().toISOString()
    );

    db.prepare("UPDATE ofertas SET status = 'enviada', enviada_em = ? WHERE id = ?").run(
      new Date().toISOString(),
      oferta.id
    );

    return {
      ok: true,
      status: "simulado",
      detalhe,
      mensagem,
      enviosCriados: 1,
    };
  }

  let sucessos = 0;
  let ultimoDetalhe = "";

  for (const cnx of conexoes) {
    const r = await enviarParaConexao(cnx, mensagem, fotoConfiavel(oferta));
    db.prepare(
      "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      gerarId("env"),
      oferta.id,
      cnx.id,
      cnx.tipo,
      cnx.destino || cnx.nome,
      r.ok ? "enviado" : "erro",
      r.detalhe,
      mensagem,
      new Date().toISOString()
    );
    if (r.ok) sucessos++;
    ultimoDetalhe = r.detalhe;
  }

  if (sucessos > 0) {
    db.prepare("UPDATE ofertas SET status = 'enviada', enviada_em = ? WHERE id = ?").run(
      new Date().toISOString(),
      oferta.id
    );
  }

  return {
    ok: sucessos > 0,
    status: sucessos > 0 ? "enviado" : "erro",
    detalhe:
      sucessos > 0
        ? `Enviada para ${sucessos} de ${conexoes.length} conexao(oes).`
        : ultimoDetalhe || "Falha ao enviar para as conexoes.",
    mensagem,
    enviosCriados: conexoes.length,
  };
}

/** Trava anti-ban (limite diario + janela de horario + intervalo entre envios). Devolve o bloqueio ou null. */
export function checarTravas(
  ofertaId: string,
  mensagem: string,
  destinos?: string[],
  opcoes: { prioritaria?: boolean } = {}
): ResultadoDisparo | null {
  const db = getDb();
  const cfg = getConfigOperacao();
  const bloquear = (destino: string, detalhe: string): ResultadoDisparo => {
    // AUD-17: grava no maximo 1 linha 'bloqueado' por (destino, detalhe) no dia para nao inflar `envios`
    const jaRegistradoHoje = db
      .prepare(
        "SELECT 1 FROM envios WHERE status = 'bloqueado' AND destino = ? AND detalhe = ? AND criado_em >= ? LIMIT 1"
      )
      .get(destino, detalhe, inicioDoDiaISO());
    if (jaRegistradoHoje) {
      return { ok: false, status: "bloqueado", detalhe, mensagem, enviosCriados: 0 };
    }
    db.prepare(
      "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, NULL, 'sistema', ?, 'bloqueado', ?, ?, ?)"
    ).run(gerarId("env"), ofertaId, destino, detalhe, mensagem, new Date().toISOString());
    return { ok: false, status: "bloqueado", detalhe, mensagem, enviosCriados: 1 };
  };
  // Sem destinos (disparo pelas conexoes) vale o limite do WhatsApp
  const canais = Array.from(new Set((destinos?.length ? destinos : [""]).map(canalDoDestino)));
  if (canais.every((c) => vagasDoCanal(cfg, c) <= 0)) {
    const limite = canais.includes("telegram") && !canais.includes("whatsapp_baileys") ? cfg.limite_telegram : cfg.limite_diario;
    return bloquear("limite", `Limite diario de ${limite} envios atingido.`);
  }
  const soBuffer = canais.length === 1 && canais[0] === "buffer";
  if (!soBuffer && !dentroDaJanela(cfg.horario_inicio, cfg.horario_fim)) {
    // Fork: nao grava no historico (o relogio tenta a cada 20s e enchia o log: 47 linhas por noite)
    return { ok: false, status: "bloqueado", detalhe: `Fora da janela de envio (${cfg.horario_inicio}–${cfg.horario_fim}).`, mensagem, enviosCriados: 0 };
  }
  // O canal mais restrito manda: ofertas prioritarias (hardware/iPhone/consoles) furam o ritmo do dia
  if (
    !opcoes.prioritaria &&
    canais.length === 1 &&
    canais[0] === "whatsapp_baileys" &&
    foraDoRitmoWhatsapp(cfg, contarEnviosHoje("whatsapp_baileys"), minutoNoFuso())
  ) {
    return { ok: false, status: "bloqueado", detalhe: "Ritmo do dia: guardando vaga do WhatsApp para a noite.", mensagem, enviosCriados: 0 };
  }
  const falta = Math.max(...canais.map((c) => segundosParaProximoEnvio(cfg.intervalo_segundos, c)));
  if (falta > 0) {
    // Nao grava no historico: o relogio tenta de novo sozinho e isso encheria o log.
    return {
      ok: false,
      status: "bloqueado",
      detalhe: `Intervalo de ${cfg.intervalo_segundos}s entre envios: faltam ${falta}s.`,
      mensagem,
      enviosCriados: 0,
    };
  }
  return null;
}

const WA_URL = (process.env.WHATSAPP_URL || "http://127.0.0.1:4320").replace(/\/+$/, "");

/** Fork: destino da esteira que e um canal/grupo do Telegram (conexao do tipo telegram). */
export const PREFIXO_TELEGRAM = "telegram:";

function telegramNaEsteira(conexaoId: string): boolean {
  try {
    return Boolean(getDb().prepare("SELECT 1 FROM grupos_auto WHERE jid = ? AND ativo = 1").get(PREFIXO_TELEGRAM + conexaoId));
  } catch {
    return false;
  }
}
const enviosGrupoRecentes = new Map<string, number>();

/** Fork: a trava anti-duplicado so precisa dos ultimos segundos; sem limpar, o mapa crescia para sempre. */
function limparEnviosRecentes(agora: number) {
  if (enviosGrupoRecentes.size < 300) return;
  for (const [k, em] of enviosGrupoRecentes) if (agora - em > 60_000) enviosGrupoRecentes.delete(k);
}

export interface ResultadoDisparoGrupos {
  ok: boolean;
  status: "enviado" | "simulado" | "erro" | "bloqueado";
  detalhe: string;
  enviados: number;
  total: number;
  mensagem: string;
  imagem_url: string;
  resultados: { destino: string; ok: boolean; erro?: string; ignorado_duplicado?: boolean; incerto?: boolean }[];
}

/** Posta a oferta direto nos grupos do WhatsApp (QR/Baileys). Usado pelo botao da Esteira e pelo Piloto. */
/**
 * Fork: a foto da oferta, ou "" quando nao da pra confiar nela: endereco com template nao preenchido,
 * ou a mesma foto do ML que outra oferta de produto diferente ja usou antes (nos 3 dias anteriores).
 * So a oferta que chegou depois perde a foto: a primeira (a dona da foto) continua com ela.
 * Melhor sair sem foto do que com a foto de outro produto.
 */
export function fotoConfiavel(o: Pick<Oferta, "id" | "titulo" | "imagem_url"> & { criado_em?: string }): string {
  const url = o.imagem_url || "";
  if (!url) return "";
  if (fotoComTemplate(url)) return "";
  const id = idDaFotoML(url);
  if (!id) return url;
  try {
    const ate = o.criado_em || new Date().toISOString();
    const desde = new Date(new Date(ate).getTime() - 3 * 86400_000).toISOString();
    const outras = getDb()
      .prepare("SELECT titulo FROM ofertas WHERE id != ? AND criado_em >= ? AND criado_em < ? AND imagem_url LIKE ? LIMIT 20")
      .all(o.id, desde, ate, `%${id}%`) as { titulo: string }[];
    if (outras.some((x) => !mesmoProduto(x.titulo, o.titulo))) return "";
  } catch {
    /* sem banco: usa a foto */
  }
  return url;
}

const TEMPO_CLAIM_ENVIO_MS = 180_000;
const TEMPO_DEDUP_POS_ENVIO_MS = 8_000;

/**
 * Adquire lease atomico no SQLite para impedir que dois disparos concorrentes (piloto, BUG,
 * manual, /api/v1/disparar) publiquem a mesma oferta no mesmo destino simultaneamente.
 */
export function adquirirClaimEnvio(
  ofertaId: string,
  destino: string,
  ttlMs = TEMPO_CLAIM_ENVIO_MS
): string | null {
  const db = getDb();
  const agoraMs = Date.now();
  const dono = gerarId("clm");
  return withTransaction(db, () => {
    db.prepare("DELETE FROM envios_claim WHERE expira_em <= ?").run(agoraMs);
    const r = db
      .prepare(
        "INSERT OR IGNORE INTO envios_claim (oferta_id, destino, dono, expira_em, criado_em) VALUES (?, ?, ?, ?, ?)"
      )
      .run(ofertaId, destino, dono, agoraMs + ttlMs, new Date(agoraMs).toISOString());
    return Number(r.changes) === 1 ? dono : null;
  });
}

/** Ajusta a janela de expiracao de um claim ja adquirido (ex.: 8s apos envio bem-sucedido). */
export function renovarClaimEnvio(ofertaId: string, destino: string, dono: string, ttlMs: number): void {
  const db = getDb();
  db.prepare("UPDATE envios_claim SET expira_em = ? WHERE oferta_id = ? AND destino = ? AND dono = ?").run(
    Date.now() + ttlMs,
    ofertaId,
    destino,
    dono
  );
}

/** Libera o lease imediatamente quando o envio falha ou ocorre excecao. */
export function liberarClaimEnvio(ofertaId: string, destino: string, dono: string): void {
  const db = getDb();
  db.prepare("DELETE FROM envios_claim WHERE oferta_id = ? AND destino = ? AND dono = ?").run(
    ofertaId,
    destino,
    dono
  );
}

export async function dispararOfertaEmGrupos(
  ofertaId: string,
  destinosBrutos: string[],
  opcoes: {
    instancia?: string;
    mensagemCustom?: string;
    ignorarTravas?: boolean;
    /** Fork (postar junto): todos os destinos recebem na mesma hora, sem o intervalo entre um e outro. */
    juntos?: boolean;
    /** Fork (BUG): linha que abre a mensagem em todos os destinos. */
    prefixo?: string;
    /** Fork (BUG): sai sem esperar o comentario da IA. */
    semComentario?: boolean;
    bugExpresso?: boolean;
    /** Fork (BUG): gancho fixo nas outras redes (X), que montam o proprio texto. */
    ganchoRedes?: string;
  } = {}
): Promise<ResultadoDisparoGrupos | null> {
  const db = getDb();
  const ofertaDoBanco = db.prepare("SELECT * FROM ofertas WHERE id = ?").get(ofertaId) as Oferta | undefined;
  // Fork: foto que nao e do produto (template quebrado ou foto de outra oferta) sai sem foto
  const oferta = ofertaDoBanco ? { ...ofertaDoBanco, imagem_url: fotoConfiavel(ofertaDoBanco) } : undefined;
  if (!oferta) return null;
  const marca = db.prepare("SELECT * FROM marcas WHERE id = ?").get(oferta.marca_id) as Marca | undefined;
  const templatePadrao =
    marca?.template_mensagem || "🔥 *{{titulo}}*\n\n💰 {{bloco_preco}}\n{{bloco_cupom}}\n\n🛒 {{link}}";
  const veto = protegerPreco(oferta, opcoes.bugExpresso);
  if (veto) return { ok: false, status: "bloqueado", detalhe: veto, mensagem: "", imagem_url: "", total: 0, enviados: 0, resultados: [] };
  if (!opcoes.bugExpresso) await prepararGanchoDaOferta(oferta);
  const comentario = "";
  const prefixo = opcoes.prefixo || "";
  const mensagem = prefixo + (opcoes.mensagemCustom?.trim() || formatarMensagemOferta(oferta, templatePadrao, { comentario }));
  const destinos = Array.from(new Set(destinosBrutos.map((d) => d.trim()).filter(Boolean)));
  const base = {
    mensagem,
    imagem_url: oferta.imagem_url || "",
    total: destinos.length,
  };
  const bloqueioLink = motivoBloqueioLink(oferta, marca);
  if (bloqueioLink) {
    return { ...base, ok: false, status: "erro", detalhe: bloqueioLink, enviados: 0, resultados: [] };
  }

  const prioritaria = ehPrioritario({
    titulo: oferta.titulo,
    nichos: (oferta as Oferta & { nichos?: string | null }).nichos,
  });

  if (!opcoes.ignorarTravas) {
    const bloqueio = checarTravas(oferta.id, mensagem, destinos, { prioritaria });
    if (bloqueio) return { ...base, ok: false, status: "bloqueado", detalhe: bloqueio.detalhe, enviados: 0, resultados: [] };
  }
  registrarGanchoDaOferta(oferta);

  limparEnviosRecentes(Date.now());
  const resultados: ResultadoDisparoGrupos["resultados"] = [];
  // Com as travas ligadas, um disparo pra varios grupos nao passa do limite do dia (de cada canal).
  const cfgTravas = getConfigOperacao();
  const vagas = new Map<CanalDoLimite, number>();
  const usadosNoCanal = new Map<CanalDoLimite, number>();
  let usados = 0;
  const modoTeste = cfgTravas.modo_teste;
  for (const destino of destinos) {
    const canal = canalDoDestino(destino);
    const contar = () => {
      usados++;
      usadosNoCanal.set(canal, (usadosNoCanal.get(canal) ?? 0) + 1);
    };
    if (!vagas.has(canal)) vagas.set(canal, opcoes.ignorarTravas ? Number.POSITIVE_INFINITY : vagasDoCanal(cfgTravas, canal));
    if ((usadosNoCanal.get(canal) ?? 0) >= (vagas.get(canal) ?? 0)) {
      resultados.push({ destino, ok: false, erro: "Limite diario de envios atingido." });
      continue;
    }
    // Fork (09/12/2026): hardware de peso (monitor, iPhone, placa de video) nao espera o ritmo do
    // dia no WhatsApp; so o limite diario vale para ele
    if (
      !opcoes.ignorarTravas &&
      canal === "whatsapp_baileys" &&
      !prioritaria &&
      foraDoRitmoWhatsapp(cfgTravas, contarEnviosHoje(canal), minutoNoFuso())
    ) {
      resultados.push({ destino, ok: false, erro: "Ritmo do dia: guardando vaga do WhatsApp para a noite." });
      continue;
    }
    // Com as travas ligadas, o intervalo entre envios vale entre um grupo e outro do mesmo canal
    if (!opcoes.ignorarTravas && !opcoes.juntos && (usadosNoCanal.get(canal) ?? 0) > 0) {
      const falta = segundosParaProximoEnvio(cfgTravas.intervalo_segundos, canal);
      if (falta > 0) {
        resultados.push({ destino, ok: false, erro: `Intervalo entre envios: tente esse grupo daqui a ${falta}s.` });
        continue;
      }
    }
    const viaBuffer = destino.startsWith(PREFIXO_BUFFER);
    const viaTelegram = destino.startsWith(PREFIXO_TELEGRAM);
    // Rastreamento: o link sai com a identificacao deste destino (tag, etiqueta, sub-ID)
    const infoDestino = db.prepare("SELECT nome, instancia FROM grupos_auto WHERE jid = ?").get(destino) as { nome: string; instancia: string } | undefined;
    if (ofertaNatal(oferta)) {
      const motivo = travaNatal(db, destino, infoDestino?.nome || "");
      if (motivo) {
        resultados.push({ destino, ok: false, erro: motivo });
        continue;
      }
    }
    // Fork: Shopee sai sempre no link curto (inclusive as ofertas que ja estavam na fila com o longo)
    const urlCanal = encurtarLinkShopee(await linkDoDestino(
      oferta,
      destino,
      infoDestino?.nome || "",
      viaBuffer ? infoDestino?.instancia || "" : viaTelegram ? "telegram" : "whatsapp"
    ));
    const ofertaCanal = urlCanal === oferta.url_afiliado ? oferta : { ...oferta, url_afiliado: urlCanal };
    const mensagemCanal =
      urlCanal === oferta.url_afiliado
        ? mensagem
        : opcoes.mensagemCustom?.trim()
          ? mensagem.split(oferta.url_afiliado).join(urlCanal)
          : prefixo + formatarMensagemOferta(ofertaCanal, templatePadrao, { comentario });
    // Modo teste: simula inclusive no clique manual.
    if (modoTeste) {
      db.prepare(
        "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, NULL, ?, ?, 'simulado', ?, ?, ?)"
      ).run(
        gerarId("env"),
        oferta.id,
        viaBuffer ? "buffer" : viaTelegram ? "telegram" : "whatsapp_baileys",
        destino,
        MSG_MODO_TESTE,
        mensagemCanal,
        new Date().toISOString()
      );
      contar();
      resultados.push({ destino, ok: true });
      continue;
    }
    const chave = `${oferta.id}::${destino}`;
    const agoraDestino = Date.now();
    limparEnviosRecentes(agoraDestino);
    if (agoraDestino - (enviosGrupoRecentes.get(chave) || 0) < TEMPO_DEDUP_POS_ENVIO_MS) {
      resultados.push({ destino, ok: true, ignorado_duplicado: true });
      continue;
    }
    const claimDono = adquirirClaimEnvio(oferta.id, destino, TEMPO_CLAIM_ENVIO_MS);
    if (!claimDono) {
      resultados.push({ destino, ok: true, ignorado_duplicado: true });
      continue;
    }
    enviosGrupoRecentes.set(chave, agoraDestino);
    let envioConfirmado = false;
    try {
      // Fork: canal/grupo do Telegram pela Bot API da conexao
      if (viaTelegram) {
        const conexao = db
          .prepare("SELECT * FROM conexoes WHERE id = ? AND tipo = 'telegram'")
          .get(destino.slice(PREFIXO_TELEGRAM.length)) as Conexao | undefined;
        // Fork: achado absurdo sai com a arte para compartilhar e a linha "encaminha"
        const achadoTg = conexao && !opcoes.bugExpresso ? await achadoParaDestino(oferta, destino, infoDestino?.nome || "", inicioDoDiaISO()) : null;
        const mensagemTg = achadoTg ? mensagemCanal + achadoTg.linha : mensagemCanal;
        const r = conexao
          ? await enviarParaConexao(conexao, mensagemTg, oferta.imagem_url || "", achadoTg?.arte)
          : { ok: false, detalhe: "Conexão do Telegram não encontrada. Confira em Conexões." };
        if (r.ok) {
          envioConfirmado = true;
          contar();
        } else {
          enviosGrupoRecentes.delete(chave);
        }
        resultados.push({ destino, ok: r.ok, erro: r.ok ? undefined : r.detalhe });
        db.prepare(
          "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, ?, 'telegram', ?, ?, ?, ?, ?)"
        ).run(gerarId("env"), oferta.id, conexao?.id || null, destino, r.ok ? "enviado" : "erro", r.detalhe, mensagemTg, new Date().toISOString());
        continue;
      }
      // Outras redes (Buffer): a rede do canal fica salva no destino da esteira (campo instancia)
      if (viaBuffer) {
        const rede = (db.prepare("SELECT instancia FROM grupos_auto WHERE jid = ?").get(destino) as { instancia: string } | undefined)?.instancia || "";
        const r = await publicarOfertaNoBuffer(destino.slice(PREFIXO_BUFFER.length), rede, ofertaCanal, mensagemCanal, opcoes.ganchoRedes);
        if (r.ok) {
          envioConfirmado = true;
          contar();
        } else {
          enviosGrupoRecentes.delete(chave);
        }
        resultados.push({ destino, ok: r.ok, erro: r.ok ? undefined : r.detalhe, incerto: r.incerto || undefined });
        db.prepare(
          "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, NULL, 'buffer', ?, ?, ?, ?, ?)"
        ).run(gerarId("env"), oferta.id, destino, statusDoBuffer(r), r.detalhe, mensagemCanal, new Date().toISOString());
        continue;
      }
      // Fork: achado absurdo (grupos do WhatsApp; canal do WhatsApp nao, la nao da pra encaminhar igual)
      const achadoWa = !opcoes.bugExpresso && destino.endsWith("@g.us") ? await achadoParaDestino(oferta, destino, infoDestino?.nome || "", inicioDoDiaISO()) : null;
      const mensagemWa = achadoWa ? mensagemCanal + achadoWa.linha : mensagemCanal;
      try {
        const res = await fetch(`${WA_URL}/enviar`, {
          method: "POST",
          // O servico espera ate 25s uma reconexao e 60s o envio: passou disso, algo travou
          signal: AbortSignal.timeout(100_000),
          headers: { "Content-Type": "application/json", ...cabecalhosWhatsapp() },
          body: JSON.stringify({
            destino,
            texto: whatsComCodigo(mensagemWa),
            // Cada grupo/canal do WhatsApp sai pelo numero dele (ou o informado em opcoes.instancia)
            ...(opcoes.juntos
              ? infoDestino?.instancia
                ? { instancia: infoDestino.instancia }
                : opcoes.instancia
                  ? { instancia: opcoes.instancia }
                  : {}
              : opcoes.instancia || infoDestino?.instancia
                ? { instancia: opcoes.instancia || infoDestino?.instancia }
                : {}),
            ...(achadoWa ? { imagem_base64: achadoWa.arte.toString("base64") } : await fotoParaWhatsapp(oferta.imagem_url || "")),
          }),
        });
        const d = (await res.json().catch(() => ({}))) as { ok?: boolean; erro?: string };
        const ok = Boolean(res.ok && d.ok);
        if (ok) {
          envioConfirmado = true;
          contar();
        } else {
          // Falhou: libera a trava anti-duplicado para a proxima tentativa nao ser ignorada
          enviosGrupoRecentes.delete(chave);
        }
        resultados.push({ destino, ok, erro: d.erro });
        db.prepare(
          "INSERT INTO envios (id, oferta_id, conexao_id, canal, destino, status, detalhe, mensagem, criado_em) VALUES (?, ?, NULL, 'whatsapp_baileys', ?, ?, ?, ?, ?)"
        ).run(
          gerarId("env"),
          oferta.id,
          destino,
          ok ? "enviado" : "erro",
          ok ? "Enviado direto para grupo via WhatsApp QR." : d.erro || "Falha no envio.",
          mensagemWa,
          new Date().toISOString()
        );
      } catch {
        enviosGrupoRecentes.delete(chave);
        resultados.push({
          destino,
          ok: false,
          erro: "WhatsApp nao respondeu. Ele esta conectado? (rode npm run tudo)",
        });
      }
    } finally {
      if (envioConfirmado) {
        enviosGrupoRecentes.set(chave, Date.now());
        renovarClaimEnvio(oferta.id, destino, claimDono, TEMPO_DEDUP_POS_ENVIO_MS);
      } else {
        enviosGrupoRecentes.delete(chave);
        liberarClaimEnvio(oferta.id, destino, claimDono);
      }
    }
  }

  const enviados = resultados.filter((r) => r.ok && !r.ignorado_duplicado).length;
  if (enviados > 0) {
    db.prepare("UPDATE ofertas SET status = 'enviada', enviada_em = ? WHERE id = ?").run(
      new Date().toISOString(),
      oferta.id
    );
  }
  const primeiroErro = resultados.find((r) => !r.ok)?.erro;
  return {
    ...base,
    ok: resultados.some((r) => r.ok),
    status: enviados > 0 ? (modoTeste ? "simulado" : "enviado") : "erro",
    detalhe:
      enviados > 0
        ? modoTeste
          ? `${MSG_MODO_TESTE} ${enviados} de ${destinos.length} grupo(s).`
          : `Enviada em ${enviados} de ${destinos.length} grupo(s).`
        : primeiroErro || "WhatsApp nao respondeu. Ele esta conectado?",
    enviados,
    resultados,
  };
}
