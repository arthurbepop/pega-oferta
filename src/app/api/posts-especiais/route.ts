import { NextResponse } from "next/server";
import {
  destinosDosPosts,
  enviarTexto,
  imagemDoConvite,
  lerConfigPostsEspeciais,
  linkDeConvite,
  enviarPreviaCorre,
  previaCorreX,
  publicarCorreX,
  salvarConfigPostsEspeciais,
  textoDoPost,
  type TipoPost,
} from "@/lib/posts-especiais";
import { conviteDaArte, lerConfigAchado, salvarConfigAchado, type ConfigAchado } from "@/lib/achado";
import { lerConfigOperacao, lerVinculoPendente, mandarKit, salvarConfigOperacao, vincularTelegram, type ConfigOperacao } from "@/lib/operacao-respostas";
import { mandarRelatorio } from "@/lib/relatorio-diario";
import { cuponsRecentes, destinosDeCupom, lerConfigCuponsAuto, salvarConfigCuponsAuto, type ConfigCuponsAuto } from "@/lib/cupons-auto";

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
  const cupons = {
    config: lerConfigCuponsAuto(),
    destinos_auto: destinosDeCupom("mercadolivre").map((d) => d.jid),
    recentes: cuponsRecentes(12).map((c) => ({
      loja: c.loja,
      resumo: c.resumo,
      codigo: c.codigo,
      status: c.status,
      fonte: c.fonte,
      libera_em: c.libera_em,
      criado_em: c.criado_em,
      detalhe: c.detalhe,
    })),
  };
  const { feitos: _f, chat_id, ...op } = lerConfigOperacao();
  const pendente = lerVinculoPendente();
  const operacao = { ...op, vinculado: Boolean(chat_id), codigo_vinculo: pendente?.codigo || "" };
  const corre_x = previaCorreX();
  return { config, destinos, achado: lerConfigAchado(), cupons, operacao, corre_x };
}

export async function GET() {
  return NextResponse.json(await estado());
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as {
    config?: Parameters<typeof salvarConfigPostsEspeciais>[0];
    achado?: Partial<ConfigAchado>;
    cupons?: Partial<ConfigCuponsAuto>;
    operacao?: Partial<ConfigOperacao>;
    vincular?: boolean;
    mandar_kit?: boolean;
    enviar_corre_x?: boolean;
    previa_corre?: boolean;
    relatorio?: boolean;
    enviar?: { tipo: TipoPost; jid: string };
  };
  if (b.config) salvarConfigPostsEspeciais(b.config);
  if (b.achado) salvarConfigAchado(b.achado);
  if (b.cupons) salvarConfigCuponsAuto(b.cupons);
  if (b.operacao) salvarConfigOperacao(b.operacao);
  if (b.vincular) {
    const r = await vincularTelegram();
    if (!r.ok) return NextResponse.json({ erro: r.detalhe, codigo_vinculo: r.codigo || "" }, { status: 422 });
  }
  if (b.relatorio) {
    const r = await mandarRelatorio();
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 422 });
  }
  if (b.previa_corre) {
    const r = await enviarPreviaCorre();
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 422 });
  }
  if (b.enviar_corre_x) {
    const r = await publicarCorreX();
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 422 });
  }
  if (b.mandar_kit) {
    const r = await mandarKit();
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 422 });
  }
  if (b.enviar) {
    const d = destinosDosPosts().find((x) => x.jid === b.enviar!.jid);
    if (!d) return NextResponse.json({ erro: "Destino não encontrado." }, { status: 404 });
    const { texto, motivo } = await textoDoPost(b.enviar.tipo, d);
    if (!texto) return NextResponse.json({ erro: `Nada para postar: ${motivo}.` }, { status: 422 });
    const imagem = b.enviar.tipo === "convite" ? (await imagemDoConvite()) || undefined : undefined;
    const r = await enviarTexto(d, texto, imagem);
    if (!r.ok) return NextResponse.json({ erro: r.detalhe }, { status: 502 });
  }
  return NextResponse.json(await estado());
}
