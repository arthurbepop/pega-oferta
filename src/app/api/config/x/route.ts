import { NextResponse } from "next/server";
import { definirXLinkNaResposta, xLinkNaResposta } from "@/lib/buffer";

export const dynamic = "force-dynamic";

/** Fork: liga/desliga o link na resposta dos posts do X. */
export async function GET() {
  return NextResponse.json({ link_na_resposta: xLinkNaResposta() });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { link_na_resposta?: boolean };
  if (typeof b.link_na_resposta === "boolean") definirXLinkNaResposta(b.link_na_resposta);
  return NextResponse.json({ link_na_resposta: xLinkNaResposta() });
}
