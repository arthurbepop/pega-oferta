import fs from "node:fs";
import { NextResponse } from "next/server";
import { arquivoDeAmostra, estadoAmostras, iniciarAmostrasReels } from "@/lib/reel-amostras";

export const dynamic = "force-dynamic";

/** Estado da ultima rodada de amostras, ou o video de uma amostra (?pasta=...&arquivo=adivinha.mp4). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pasta = u.searchParams.get("pasta");
  const arquivo = u.searchParams.get("arquivo");
  if (pasta && arquivo) {
    const p = arquivoDeAmostra(pasta, arquivo);
    if (!p) return NextResponse.json({ erro: "amostra não encontrada" }, { status: 404 });
    return new Response(new Uint8Array(fs.readFileSync(p)), { headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store" } });
  }
  return NextResponse.json(estadoAmostras());
}

/** Gera as 6 amostras narradas (nao publica nada). */
export async function POST() {
  if (!iniciarAmostrasReels()) return NextResponse.json({ erro: "Já tem uma rodada de amostras gerando." }, { status: 409 });
  return NextResponse.json(estadoAmostras());
}
