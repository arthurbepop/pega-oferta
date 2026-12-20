import { NextResponse } from "next/server";
import { autenticarApiV1 } from "@/lib/api-tokens";
import { criarPauta, listarPautas, lerModoPauta, validarNovaPauta, MODELOS_PAUTA, type NovaPauta } from "@/lib/pauta";
import { lerConfigPostsEspeciais } from "@/lib/posts-especiais";
import { relogioNoFuso } from "@/lib/fuso";
import { lerJsonComLimite, PayloadMuitoGrande } from "@/lib/rede-segura";

export const dynamic = "force-dynamic";

/**
 * Pauta do dia para os agentes do OpenBot (Authorization: Bearer po_live_...).
 * GET  -> pautas do dia (?dia=AAAA-MM-DD), modo atual, horarios e modelos aceitos.
 * POST -> registra a pauta de um horario: { horario, rede, oferta_id, modelo, gancho, agente, experimento, origem, referencia, valida_ate }.
 * O bot revalida tudo na hora do video; o que chega aqui nunca publica nada sozinho.
 */
function horariosDaPauta(): string[] {
  // por enquanto so os videos extras do TikTok (12h e 18h); o das 20h entra depois
  return lerConfigPostsEspeciais().tiktok_extras || [];
}

export async function GET(req: Request) {
  if (!autenticarApiV1(req).ok) return NextResponse.json({ erro: "token invalido" }, { status: 401 });
  const hoje = relogioNoFuso().dia;
  const dia = new URL(req.url).searchParams.get("dia") || hoje;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return NextResponse.json({ erro: "dia invalido" }, { status: 400 });
  return NextResponse.json({ modo: lerModoPauta(), horarios: horariosDaPauta(), modelos: MODELOS_PAUTA, dia, pautas: listarPautas(dia) });
}

export async function POST(req: Request) {
  const auth = autenticarApiV1(req);
  if (!auth.ok) return NextResponse.json({ erro: "token invalido" }, { status: 401 });
  let corpo: NovaPauta;
  try {
    corpo = (await lerJsonComLimite(req, 8_000)) as NovaPauta;
  } catch (e) {
    return NextResponse.json({ erro: e instanceof PayloadMuitoGrande ? "pedido grande demais" : "json invalido" }, { status: 400 });
  }
  const v = validarNovaPauta(corpo || ({} as NovaPauta), horariosDaPauta(), relogioNoFuso().dia, new Date());
  if (!v.ok) return NextResponse.json({ erro: v.erro }, { status: 400 });
  const pauta = criarPauta(v.campos, auth.origem || "api");
  return NextResponse.json({ ok: true, modo: lerModoPauta(), pauta });
}
