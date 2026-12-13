import { NextResponse } from "next/server";
import { gerarId, type Marca } from "@/lib/db";
import { getDbV4 } from "@/lib/db-v4";
import { parsearTextoOferta } from "@/lib/parser";
import { jaExisteRecente } from "@/lib/coletor";
import { dispararOferta } from "@/lib/disparador";
import { registrarCupomAutomatico } from "@/lib/scraper-og";
import { registrarPrecoHistorico } from "@/lib/db-v3";
import { autenticarApiV1 } from "@/lib/api-tokens";
import { linkBateComTitulo } from "@/lib/titulo-oferta";
import { receberPostDeCupom } from "@/lib/cupons-auto";
import { getDbGrupos } from "@/lib/grupos";
import { inicioDoDiaISO } from "@/lib/disparador";
import { notaOferta, type DadosNota } from "@/lib/nota-oferta";
import { contextoDaNota } from "@/lib/contexto-nota";
import { lerJsonComLimite, PayloadMuitoGrande } from "@/lib/rede-segura";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!autenticarApiV1(req).ok) {
    return NextResponse.json({ erro: "Token de API invalido ou ausente. Envie Authorization: Bearer po_live_..." }, { status: 401 });
  }
  const db = getDbV4();
  // Fork: ?melhores=N -> as N melhores (pela nota) que foram postadas hoje em algum grupo/canal.
  // Feito para agentes (ex.: roteirista de video no OpenBot).
  const melhores = Number(new URL(req.url).searchParams.get("melhores")) || 0;
  if (melhores > 0) {
    // getDbGrupos garante a coluna ofertas.nichos (criada pelo modulo de grupos)
    const linhas = getDbGrupos()
      .prepare(
        `SELECT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.cupom, o.imagem_url, o.url_afiliado,
                o.nichos, o.hash_dedup, o.criado_em, COUNT(DISTINCT e.destino) AS destinos, MIN(e.criado_em) AS postada_em
         FROM envios e JOIN ofertas o ON o.id = e.oferta_id
         WHERE e.status = 'enviado' AND e.criado_em >= ? AND o.status != 'descartada'
         GROUP BY o.id`
      )
      .all(inicioDoDiaISO()) as unknown as Array<DadosNota & { id: string; nichos: string | null; hash_dedup: string; criado_em: string }>;
    const ofertas = linhas
      .map((o) => ({ ...o, nota: notaOferta(o, contextoDaNota(o)).nota }))
      .sort((a, b) => b.nota - a.nota)
      .slice(0, Math.min(20, melhores))
      .map(({ hash_dedup: _h, ...o }) => o);
    return NextResponse.json({ ofertas });
  }
  const ofertas = db.prepare("SELECT * FROM ofertas ORDER BY criado_em DESC LIMIT 50").all();
  return NextResponse.json({ ofertas });
}

export async function POST(req: Request) {
  if (!autenticarApiV1(req).ok) {
    return NextResponse.json({ erro: "Token de API invalido ou ausente. Envie Authorization: Bearer po_live_..." }, { status: 401 });
  }
  const db = getDbV4();
  let body: {
    texto?: string;
    marca_id?: string;
    disparar?: boolean;
    origem_label?: string;
    imagem_url?: string;
    criado_em?: string;
  };
  try {
    body = await lerJsonComLimite(req, 1024 * 1024);
  } catch (err) {
    if (err instanceof PayloadMuitoGrande) {
      return NextResponse.json({ erro: "Payload muito grande." }, { status: 413 });
    }
    return NextResponse.json({ erro: "JSON invalido." }, { status: 400 });
  }

  if (!body.texto?.trim()) {
    return NextResponse.json({ erro: "Campo texto obrigatorio." }, { status: 400 });
  }

  const marca = (
    body.marca_id
      ? db.prepare("SELECT * FROM marcas WHERE id = ?").get(body.marca_id)
      : db.prepare("SELECT * FROM marcas ORDER BY criado_em ASC LIMIT 1").get()
  ) as Marca | undefined;

  if (!marca) {
    return NextResponse.json({ erro: "Marca nao encontrada." }, { status: 404 });
  }

  const origemLabel = (body.origem_label || "").trim() || "API / Extensao";
  // Fork: cupom geral ou aviso de cupom vai para os cupons automaticos, nao vira oferta
  if (await receberPostDeCupom(body.texto, origemLabel)) {
    return NextResponse.json({ ok: true, cupom: true }, { status: 202 });
  }

  // Mensagem espelhada de grupo/canal: a foto que veio junto e a do grupo, nao a do produto
  const espelhada = /^(WhatsApp|Telegram) · /.test(origemLabel);
  const parseada = await parsearTextoOferta(body.texto, marca, espelhada);
  // Fork: link de vitrine que abriu outro produto (ex.: Coffee Man -> Coffee Woman) nao entra
  if (parseada.loja === "mercadolivre" && !linkBateComTitulo(parseada.titulo, parseada.url_afiliado)) {
    return NextResponse.json({ erro: "O produto do link nao bate com o titulo da oferta.", parseada }, { status: 422 });
  }
  if (jaExisteRecente(parseada.hash_dedup)) {
    return NextResponse.json({ duplicada: true, parseada }, { status: 409 });
  }

  const id = gerarId("ofr");
  const imagem = (espelhada ? "" : (body.imagem_url || "").trim()) || parseada.imagem_url;
  const statusInicial = body.disparar ? "aprovada" : "nova";

  const criadoEm =
    body.criado_em && !Number.isNaN(Date.parse(body.criado_em))
      ? new Date(body.criado_em).toISOString()
      : new Date().toISOString();

  db.prepare(`
    INSERT INTO ofertas (
      id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
      cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
      cliques, exemplo, texto_original, origem_label, criado_em, enviada_em
    ) VALUES (?, ?, 'api_v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, NULL)
  `).run(
    id,
    marca.id,
    parseada.titulo,
    parseada.loja,
    parseada.preco,
    parseada.preco_antigo,
    parseada.desconto_pct,
    parseada.cupom,
    parseada.url_original,
    parseada.url_afiliado,
    imagem,
    parseada.hash_dedup,
    statusInicial,
    body.texto.trim(),
    origemLabel,
    criadoEm
  );

  if (parseada.cupom) registrarCupomAutomatico(parseada.cupom, parseada.loja, parseada.titulo);
  registrarPrecoHistorico(parseada.hash_dedup, parseada.preco);
  const disparo = body.disparar ? await dispararOferta(id) : null;
  const oferta = db.prepare("SELECT * FROM ofertas WHERE id = ?").get(id);
  return NextResponse.json({ oferta, disparo }, { status: 201 });
}
