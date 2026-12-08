/**
 * Fork: diagnostico da foto de um link de loja. Abra no navegador:
 * http://localhost:3000/api/diagnostico/foto?url=<link do produto>
 * Mostra o que a pagina devolveu (status, endereco final, titulo) e se achou a foto.
 */
import { NextResponse } from "next/server";
import { fetchSeguro } from "@/lib/rede-segura";
import { extrairMetadadosUrl } from "@/lib/scraper-og";
import { cartaoDaVitrineML, desencurtarUrl, fotoDaVitrineML } from "@/lib/afiliado";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url") || "";
  if (!/^https?:\/\//i.test(url)) return NextResponse.json({ erro: "Passe ?url=https://..." }, { status: 400 });
  const inicio = Date.now();
  let pagina: Record<string, unknown> = {};
  try {
    const res = await fetchSeguro(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    const html = await res.text();
    pagina = {
      status: res.status,
      url_final: res.url,
      tamanho: html.length,
      titulo: (html.match(/<title[^>]*>([^<]*)/i) || [])[1] || "",
      tem_og_image: /og:image/i.test(html),
      fotos_mlstatic: Array.from(new Set(html.match(/https?:\/\/http2\.mlstatic\.com\/D_[^"'\s\\]+/gi) || [])).slice(0, 3),
      inicio_html: html.slice(0, 300),
      cartao_destaque: cartaoDaVitrineML(html).slice(0, 2500),
    };
  } catch (e) {
    pagina = { erro: e instanceof Error ? e.message : String(e) };
  }
  // Link curto/vitrine (meli.la): segue ate o produto, como o espelho faz
  const produto = /meli\.la|\/social\//i.test(url) ? await desencurtarUrl(url).catch(() => url) : url;
  const meta = await extrairMetadadosUrl(produto);
  return NextResponse.json({
    ms: Date.now() - inicio,
    produto,
    foto_da_vitrine: fotoDaVitrineML(produto) || null,
    foto_encontrada: meta.imagemUrl || null,
    pagina,
  });
}
