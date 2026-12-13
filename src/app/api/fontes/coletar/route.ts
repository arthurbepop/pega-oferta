import { NextResponse } from "next/server";
import { getDb, type Fonte } from "@/lib/db";
import { coletaEmAndamento, coletarFontesSingleFlight } from "@/lib/coletor";

export const dynamic = "force-dynamic";

let ultimaExecucao: string | null = null;
let novasUltima = 0;
let duplicadasUltima = 0;

export async function GET() {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as total FROM fontes WHERE tipo = 'rss' AND ativa = 1")
    .get() as { total: number };
  return NextResponse.json({
    rodando: coletaEmAndamento(),
    ultima_execucao: ultimaExecucao,
    novas_ultima: novasUltima,
    duplicadas_ultima: duplicadasUltima,
    fontes_ativas: row.total,
    intervalo_segundos: 20,
  });
}

export async function POST(req: Request) {
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as {
    fonte_id?: string;
    automatico?: boolean;
  };

  if (coletaEmAndamento() && body.automatico) {
    return NextResponse.json({ pulado: true, motivo: "Coleta anterior ainda em andamento.", resultados: [] });
  }

  const fontes = (
    body.fonte_id
      ? db.prepare("SELECT * FROM fontes WHERE id = ?").all(body.fonte_id)
      : db.prepare("SELECT * FROM fontes WHERE tipo = 'rss' AND ativa = 1").all()
  ) as unknown as Fonte[];

  if (fontes.length === 0) {
    return NextResponse.json({ resultados: [], novas: 0, duplicadas: 0 });
  }

  const out = await coletarFontesSingleFlight(fontes, { automatico: Boolean(body.automatico) });
  if (out.pulado) {
    return NextResponse.json(out);
  }

  ultimaExecucao = new Date().toISOString();
  novasUltima = out.novas;
  duplicadasUltima = out.duplicadas;

  return NextResponse.json({
    resultados: out.resultados,
    novas: out.novas,
    duplicadas: out.duplicadas,
  });
}