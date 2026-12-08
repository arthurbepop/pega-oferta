import { NextResponse } from "next/server";
import {
  destinosDosPosts,
  enviarTexto,
  lerConfigPostsEspeciais,
  linkDeConvite,
  salvarConfigPostsEspeciais,
  textoDoPost,
  type TipoPost,
} from "@/lib/posts-especiais";
import { conviteDaArte, lerConfigAchado, salvarConfigAchado, type ConfigAchado } from "@/lib/achado";

export const dynamic = "force-dynamic";

/** Fork: config dos posts especiais + previa do que sairia agora em cada destino. */
async function estado() {
  const cfg = lerConfigPostsEspeciais();
  const destinos = await Promise.all(
    destinosDosPosts().map(async (d) => {
      const [corre, convite, link] = await Promise.all([textoDoPost("corre", d), textoDoPost("convite", d), linkDeConvite(d)]);
      return { jid: d.jid, nome: d.nome, link_convite: link, manual: cfg.convites_manuais[d.jid] || "", corre, convite, convite_arte: conviteDaArte(d.jid, d.nome) };
    })
  );
  const { feitos: _feitos, ...config } = cfg;
  return { config, destinos, achado: lerConfigAchado() };
}

export async function GET() {
  return NextResponse.json(await estado());
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as {
    config?: Parameters<typeof salvarConfigPostsEspeciais>[0];
    achado?: Partial<ConfigAchado>;
    enviar?: { tipo: TipoPost; jid: string };
  };
  if (b.config) salvarConfigPostsEspeciais(b.config);
  if (b.achado) salvarConfigAchado(b.achado);
  if (b.enviar) {
    const d = destinosDosPosts().find((x) => x.jid === b.enviar!.jid);
    if (!d) return NextResponse.json({ erro: "Destino não encontrado." }, { status: 404 });
    const { texto, motivo } = await textoDoPost(b.enviar.tipo, d);
    if (!texto) return NextResponse.json({ erro: `Nada para postar: ${motivo}.` }, { status: 422 });
    const r = await enviarTexto(d, texto);
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 502 });
  }
  return NextResponse.json(await estado());
}
