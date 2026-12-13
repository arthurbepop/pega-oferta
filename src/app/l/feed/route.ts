import { NextResponse } from "next/server";
import { canalDoFeed, ofertasDoFeed } from "@/lib/feed-publico";

/** A landing doispila.me le o feed direto do navegador. */
const ORIGENS_PERMITIDAS = ["https://doispila.me", "https://www.doispila.me", "https://arthurbepop.github.io"];

export const dynamic = "force-dynamic";

/**
 * Feed publico (pelo tunel, como os links curtos): ofertas que o dois pila postou nas ultimas horas,
 * com link rastreado do canal "x-respostas". Usado pelo Duet na operacao de respostas do X.
 * So le o banco; nao expoe nada que ja nao foi publicado nos grupos.
 */
export async function GET(req: Request) {
  const canal = canalDoFeed(new URL(req.url).searchParams.get("canal"));
  const corpo = ofertasDoFeed(Date.now(), canal);
  const origem = req.headers.get("origin") || "";
  return NextResponse.json(corpo, {
    headers: {
      "Cache-Control": "public, max-age=60",
      "X-Robots-Tag": "noindex",
      Vary: "Origin",
      ...(ORIGENS_PERMITIDAS.includes(origem) ? { "Access-Control-Allow-Origin": origem } : {}),
    },
  });
}
