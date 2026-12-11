import { gerarArteApresentacao } from "@/lib/buffer";

export const dynamic = "force-dynamic";

/** Previa da arte do post de apresentacao do Instagram. */
export async function GET() {
  try {
    const jpeg = await gerarArteApresentacao();
    return new Response(new Uint8Array(jpeg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ erro: e instanceof Error ? e.message : "Falha ao gerar a arte." }, { status: 500 });
  }
}
