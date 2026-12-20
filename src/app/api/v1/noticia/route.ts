import { NextResponse } from "next/server";
import { autenticarApiV1 } from "@/lib/api-tokens";
import { lerJsonComLimite, PayloadMuitoGrande } from "@/lib/rede-segura";
import { lerModoNoticia, lerNoticia, listarNoticias, MAX_NOTICIAS_DIA, receberNoticia } from "@/lib/noticia-fila";
import { SEGUNDOS_NOTICIA } from "@/lib/reel-noticia";

export const dynamic = "force-dynamic";

/**
 * Reels "notícia" (plantão do dois pila) para o time no OpenBot (Authorization: Bearer po_live_...).
 * GET  ?id=...  -> estado de uma notícia; sem id -> modo, limites e as últimas notícias.
 * POST { acao: "previa" | "publicar", noticia: {...} } -> valida, gera o vídeo em segundo plano e,
 *      se acao = publicar e o modo for "ativo", publica no Instagram e no TikTok pelo Buffer.
 * Campos da notícia: ver src/lib/reel-noticia.ts (NoticiaEntrada).
 */
export async function GET(req: Request) {
  if (!autenticarApiV1(req).ok) return NextResponse.json({ erro: "token invalido" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    const r = lerNoticia(id);
    return r ? NextResponse.json(r) : NextResponse.json({ erro: "não encontrada" }, { status: 404 });
  }
  return NextResponse.json({
    modo: lerModoNoticia(),
    max_por_dia: MAX_NOTICIAS_DIA,
    segundos: SEGUNDOS_NOTICIA,
    ultimas: listarNoticias(10).map(({ id, estado, criada, publicada_em, critica, detalhe, noticia, resultados }) => ({ id, estado, criada, publicada_em, critica, detalhe, manchete: noticia.manchete, resultados })),
  });
}

export async function POST(req: Request) {
  const auth = autenticarApiV1(req);
  if (!auth.ok) return NextResponse.json({ erro: "token invalido" }, { status: 401 });
  let corpo: { acao?: string; noticia?: Record<string, unknown> };
  try {
    corpo = (await lerJsonComLimite(req, 16_000)) as typeof corpo;
  } catch (e) {
    return NextResponse.json({ erro: e instanceof PayloadMuitoGrande ? "pedido grande demais" : "json invalido" }, { status: 400 });
  }
  const r = receberNoticia(corpo || {}, auth.origem || "api");
  if (!r.ok) return NextResponse.json({ erro: r.erro, problemas: r.problemas }, { status: 400 });
  return NextResponse.json({ ok: true, id: r.registro.id, acao: r.registro.acao, estado: r.registro.estado, acompanhar: `/api/v1/noticia?id=${r.registro.id}` }, { status: 202 });
}
