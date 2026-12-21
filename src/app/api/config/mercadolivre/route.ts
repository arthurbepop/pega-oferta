import { NextResponse } from "next/server";
import { appMLConfigurado, fotoDoML, linkAutorizacaoML, RETORNO_ML, salvarAppML, usuarioMLAutorizado } from "@/lib/ml-api";

export const dynamic = "force-dynamic";

/** Fork: app do Mercado Livre para a foto oficial dos produtos. O secret nunca volta. */
export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get("autorizar")) return NextResponse.json({ link: linkAutorizacaoML(), retorno: RETORNO_ML });
  return NextResponse.json({ ...appMLConfigurado(), usuario_autorizado: usuarioMLAutorizado(), retorno: RETORNO_ML });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { client_id?: string; client_secret?: string; testar?: string };
  if (b.client_id) salvarAppML(String(b.client_id), String(b.client_secret || ""));
  const teste = b.testar ? await fotoDoML(String(b.testar)) : "";
  return NextResponse.json({ ...appMLConfigurado(), foto_teste: teste || null });
}
