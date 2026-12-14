import { NextResponse } from "next/server";
import { ehRobo } from "@/lib/rastreio-link";
import { destinoDe, gravarResumoLanding, origemDe, registrarEvento } from "@/lib/landing-eventos";

export const dynamic = "force-dynamic";

const ORIGENS_PERMITIDAS = ["https://doispila.me", "https://www.doispila.me", "https://arthurbepop.github.io"];

/**
 * Contador da landing (sendBeacon, corpo text/plain para nao ter preflight):
 * {"t":"visita"|"clique","o":"?o= da url","r":"document.referrer","d":"href clicado"}
 */
export async function POST(req: Request) {
  const origemHttp = req.headers.get("origin") || "";
  const cors: Record<string, string> = ORIGENS_PERMITIDAS.includes(origemHttp) ? { "Access-Control-Allow-Origin": origemHttp } : {};
  if (!ORIGENS_PERMITIDAS.includes(origemHttp) || ehRobo(req.headers.get("user-agent") || "")) {
    return new NextResponse(null, { status: 204, headers: cors });
  }
  try {
    const corpo = (await req.text()).slice(0, 2000);
    const e = JSON.parse(corpo) as { t?: string; o?: string; r?: string; d?: string };
    const tipo = e.t === "clique" ? "clique" : e.t === "visita" ? "visita" : null;
    if (tipo) {
      registrarEvento(tipo, origemDe(String(e.o || ""), String(e.r || "")), tipo === "clique" ? destinoDe(String(e.d || "")) : "");
      gravarResumoLanding();
    }
  } catch {
    /* evento malformado: ignora */
  }
  return new NextResponse(null, { status: 204, headers: { ...cors, "Cache-Control": "no-store" } });
}
