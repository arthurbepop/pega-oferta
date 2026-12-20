import { NextResponse } from "next/server";
import { definirModoPauta, lerModoPauta, type ModoPauta } from "@/lib/pauta";

export const dynamic = "force-dynamic";

/** Interruptor da pauta do dia. Fora de /api/v1: so o painel logado (middleware) muda o modo, token de agente nao. */
export async function GET() {
  return NextResponse.json({ modo: lerModoPauta() });
}

export async function PUT(req: Request) {
  const corpo = (await req.json().catch(() => ({}))) as { modo?: string };
  const modo = String(corpo.modo || "") as ModoPauta;
  if (!["desligado", "simulacao", "ativo"].includes(modo)) return NextResponse.json({ erro: "modo deve ser desligado, simulacao ou ativo" }, { status: 400 });
  return NextResponse.json({ modo: definirModoPauta(modo) });
}
