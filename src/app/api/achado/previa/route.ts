import { getDb, type Oferta } from "@/lib/db";
import { gerarArteAchado } from "@/lib/arte-achado";
import { conviteDaArte } from "@/lib/achado";
import { descontoDoAchado } from "@/lib/achado-criterio";
import { contextoDaNota } from "@/lib/contexto-nota";

export const dynamic = "force-dynamic";

/** Fork: previa da arte do achado com a oferta de maior desconto dos ultimos 2 dias (so para ver o visual). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const jid = u.searchParams.get("jid") || "";
  const nome = u.searchParams.get("nome") || "";
  const desde = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const candidatas = getDb()
    .prepare(
      `SELECT * FROM ofertas WHERE criado_em >= ? AND status != 'descartada' AND imagem_url LIKE 'https://%'
       ORDER BY COALESCE(desconto_pct, 0) DESC, criado_em DESC LIMIT 8`
    )
    .all(desde) as unknown as Oferta[];
  for (const o of candidatas) {
    try {
      let h = null;
      try {
        h = contextoDaNota(o as Parameters<typeof contextoDaNota>[0]).historico;
      } catch {
        h = null;
      }
      const desconto = descontoDoAchado(o, h) || Number(o.desconto_pct) || 0;
      const jpg = await gerarArteAchado(o, conviteDaArte(jid, nome), desconto);
      return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
    } catch {
      /* sem foto: tenta a proxima */
    }
  }
  return new Response("Nenhuma oferta recente com foto para a prévia.", { status: 404 });
}
