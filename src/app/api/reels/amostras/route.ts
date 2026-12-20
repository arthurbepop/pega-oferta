import fs from "node:fs";
import { NextResponse } from "next/server";
import { arquivoDeAmostra, estadoAmostras, iniciarAmostrasReels } from "@/lib/reel-amostras";
import { chaveQueFalta } from "@/lib/clipes-antecipacao";

/** Chaves dos bancos de clipes que faltam no .env, so quando nao tem nenhuma (basta uma). Nunca o valor. */
function chavesQueFaltam(): string[] {
  const faltam = [chaveQueFalta("pixabay"), chaveQueFalta("pexels")].filter(Boolean);
  return faltam.length === 2 ? faltam : [];
}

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
  return NextResponse.json({ ...estadoAmostras(), chavesQueFaltam: chavesQueFaltam() });
}

/** Gera as 6 amostras narradas (nao publica nada). Corpo {antecipacao: true} abre cada uma com o clipe real. */
export async function POST(req: Request) {
  const corpo = (await req.json().catch(() => ({}))) as { antecipacao?: unknown };
  if (!iniciarAmostrasReels({ antecipacao: corpo.antecipacao === true })) return NextResponse.json({ erro: "Já tem uma rodada de amostras gerando." }, { status: 409 });
  return NextResponse.json({ ...estadoAmostras(), chavesQueFaltam: chavesQueFaltam() });
}
