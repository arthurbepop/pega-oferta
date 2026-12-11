import { gerarArteApresentacao } from "@/lib/buffer";

export const dynamic = "force-dynamic";

/** Previa da arte do post de apresentacao (?rede=threads muda o rodape para "link na resposta"). */
export async function GET(req: Request) {
  try {
    const rede = new URL(req.url).searchParams.get("rede") === "threads" ? "threads" : "instagram";
    const jpeg = await gerarArteApresentacao(rede);
    return new Response(new Uint8Array(jpeg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ erro: e instanceof Error ? e.message : "Falha ao gerar a arte." }, { status: 500 });
  }
}
