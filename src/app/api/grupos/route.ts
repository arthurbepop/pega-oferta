import { NextResponse } from "next/server";
import { NICHOS } from "@/lib/nichos";
import {
  adicionarGrupo,
  atualizarGrupo,
  enviarDoGrupo,
  esteiraDoGrupo,
  esteiraUnica,
  listarGrupos,
  moverNaEsteira,
  removerGrupo,
  resumoDosGrupos,
  type ModoGrupo,
} from "@/lib/grupos";

import { cabecalhosWhatsapp } from "@/lib/segredo-interno";

export const dynamic = "force-dynamic";

const WA_URL = (process.env.WHATSAPP_URL || "http://127.0.0.1:4320").replace(/\/+$/, "");

/** Fork: cadastra um canal do WhatsApp (link whatsapp.com/channel/...) como destino da esteira. */
async function adicionarCanalWhatsapp(link: string, instancia: string) {
  const qs = new URLSearchParams({ link, ...(instancia ? { instancia } : {}) });
  const res = await fetch(`${WA_URL}/canal?${qs}`, { headers: cabecalhosWhatsapp(), signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!res) return NextResponse.json({ ok: false, erro: "WhatsApp nao respondeu. Ele esta conectado?" }, { status: 503 });
  const d = (await res.json().catch(() => ({}))) as { ok?: boolean; jid?: string; nome?: string; instancia?: string; erro?: string };
  if (!res.ok || !d.jid) return NextResponse.json({ ok: false, erro: d.erro || "Nao consegui ler o canal." }, { status: 400 });
  const grupo = adicionarGrupo(d.jid, `Canal WhatsApp · ${d.nome || "canal"}`, d.instancia || instancia);
  return NextResponse.json({ ok: true, grupo });
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const jid = params.get("esteira");
  if (jid) {
    const resumirDescartadas = params.get("resumirDescartadas") === "1";
    return NextResponse.json(esteiraDoGrupo(jid, undefined, { resumirDescartadas }));
  }
  if (params.get("painel")) return NextResponse.json(esteiraUnica(params.get("grupo") || null));
  const resumo = new Map(resumoDosGrupos().map((r) => [r.jid, r]));
  return NextResponse.json({
    grupos: listarGrupos().map((g) => ({
      ...g,
      postadas_hoje: resumo.get(g.jid)?.postadas_hoje ?? 0,
      na_fila: resumo.get(g.jid)?.na_fila ?? 0,
      descartadas: resumo.get(g.jid)?.descartadas ?? 0,
    })),
    nichos: NICHOS.map((n) => ({ id: n.id, nome: n.nome })),
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    acao?: string;
    jid?: string;
    nome?: string;
    instancia?: string;
    oferta_id?: string;
    quantidade?: number;
    link?: string;
  };
  if (body.acao === "canal_whatsapp") return adicionarCanalWhatsapp(String(body.link || "").trim(), String(body.instancia || ""));
  const jid = String(body.jid || "").trim();
  if (!jid) return NextResponse.json({ ok: false, erro: "Grupo sem identificador." }, { status: 400 });

  if (body.acao === "enviar") {
    const r = await enviarDoGrupo(jid, {
      ofertaId: body.oferta_id || undefined,
      quantidade: body.quantidade !== undefined ? Number(body.quantidade) : undefined,
    });
    return NextResponse.json({ ok: r.enviadas > 0, ...r });
  }
  if ((body.acao === "descartar" || body.acao === "voltar") && body.oferta_id) {
    moverNaEsteira(jid, body.oferta_id, body.acao === "descartar" ? "descartada" : "fila");
    return NextResponse.json({ ok: true });
  }

  const grupo = adicionarGrupo(jid, String(body.nome || ""), String(body.instancia || ""));
  return NextResponse.json({ ok: true, grupo });
}

export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const jid = String(body.jid || "").trim();
  const n = (k: string) => (body[k] !== undefined && body[k] !== "" ? Number(body[k]) : undefined);
  const grupo = atualizarGrupo(jid, {
    nome: typeof body.nome === "string" ? body.nome : undefined,
    instancia: typeof body.instancia === "string" ? body.instancia : undefined,
    nichos: Array.isArray(body.nichos) ? body.nichos.map(String) : undefined,
    modo: body.modo === "auto" || body.modo === "manual" ? (body.modo as ModoGrupo) : undefined,
    desconto_min: n("desconto_min"),
    por_ciclo: n("por_ciclo"),
    intervalo_envio_min: n("intervalo_envio_min"),
    lojas: Array.isArray(body.lojas) ? (body.lojas.map(String) as never) : undefined,
    preco_min: n("preco_min"),
    preco_max: n("preco_max"),
    ativo: typeof body.ativo === "boolean" ? body.ativo : undefined,
    espelhos: Array.isArray(body.espelhos) ? body.espelhos.map(String) : undefined,
  });
  if (!grupo) return NextResponse.json({ ok: false, erro: "Grupo nao encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true, grupo });
}

export async function DELETE(req: Request) {
  const jid = new URL(req.url).searchParams.get("jid");
  if (jid) removerGrupo(jid);
  return NextResponse.json({ ok: true });
}
