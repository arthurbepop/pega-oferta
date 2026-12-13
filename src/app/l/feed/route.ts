import { NextResponse } from "next/server";
import { ofertasDoFeed } from "@/lib/feed-publico";

export const dynamic = "force-dynamic";

/**
 * Feed publico (pelo tunel, como os links curtos): ofertas que o dois pila postou nas ultimas horas,
 * com link rastreado do canal "x-respostas". Usado pelo Duet na operacao de respostas do X.
 * So le o banco; nao expoe nada que ja nao foi publicado nos grupos.
 */
export async function GET() {
  const corpo = ofertasDoFeed();
  return NextResponse.json(corpo, {
    headers: { "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex" },
  });
}
