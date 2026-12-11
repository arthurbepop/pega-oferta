import { NextResponse } from "next/server";
import { definirThreadsSoTexto, threadsSoTexto } from "@/lib/buffer";

export const dynamic = "force-dynamic";

/** Fork: liga/desliga o Threads so em texto (sem a foto da oferta). */
export async function GET() {
  return NextResponse.json({ so_texto: threadsSoTexto() });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { so_texto?: boolean };
  if (typeof b.so_texto === "boolean") definirThreadsSoTexto(b.so_texto);
  return NextResponse.json({ so_texto: threadsSoTexto() });
}
