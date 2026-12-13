// Regressao AUD-20 (comissao):
// 1) Remover parametros de afiliado de terceiros na Shopee (mmp_pid, uls_trackid, af_sub_siteid, gads_t_sig) em afiliado.ts e shopee-api.ts
// 2) Limpeza de parametros case-insensitive em afiliado.ts
// 3) Amazon /gp/aw/d/<ASIN> e dominio preservado (amazon.com continua amazon.com)
// 4) Link de cupom nunca sai sem afiliado (!conv.convertido -> "")
// 5) awin_id incluido na chave de religar-links.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-aud20-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const { converterLinkAfiliado, extrairHashDedup } = await import("../src/lib/afiliado.ts");
const shopeeApi = await import("../src/lib/shopee-api.ts");
const cupomPadrao = await import("../src/lib/cupom-padrao-server.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const marcaExemplo = {
  amazon_tag: "meutag-20",
  shopee_id: "18312345678",
  mercadolivre_tag: "meuuser:99887766",
  aliexpress_id: "ali_key_123",
  awin_id: "555666",
};

test("AUD-20: afiliado.ts limpa parametros case-insensitive (Tag, UTM_SOURCE, MMP_PID, Uls_TrackId, Af_Sub_SiteId, Gads_T_Sig)", () => {
  const shp = converterLinkAfiliado(
    "https://shopee.com.br/Fone-i.12345.67890?MMP_PID=concorrente&Uls_TrackId=xyz&Af_Sub_SiteId=999&Gads_T_Sig=abc&UTM_SOURCE=outro",
    marcaExemplo
  );
  assert.equal(shp.convertido, true);
  assert.doesNotMatch(shp.urlAfiliado, /mmp_pid|uls_trackid|af_sub_siteid|gads_t_sig/i);
  assert.match(shp.urlAfiliado, /utm_source=an_18312345678/);

  // Amazon com Tag maiusculo de concorrente (sem /dp/ para forcar limpeza in-place de query params)
  const amz = converterLinkAfiliado(
    "https://www.amazon.com.br/gp/goldbox?Tag=concorrente-20&UTM_CAMPAIGN=rival&LinkCode=ll1",
    marcaExemplo
  );
  assert.equal(amz.convertido, true);
  assert.doesNotMatch(amz.urlAfiliado, /concorrente|UTM_CAMPAIGN|LinkCode/i);
  assert.match(amz.urlAfiliado, /tag=meutag-20/);
});

test("AUD-20: Amazon /gp/aw/d/<ASIN> e convertido, gera hash ASIN e preserva dominio original (amazon.com vs amazon.com.br)", () => {
  const urlBrMobile = "https://www.amazon.com.br/gp/aw/d/B0MOBIL123?Tag=rival-20&psc=1";
  assert.equal(extrairHashDedup(urlBrMobile), "amazon:B0MOBIL123");
  const convBr = converterLinkAfiliado(urlBrMobile, marcaExemplo);
  assert.equal(convBr.convertido, true);
  assert.equal(convBr.urlAfiliado, "https://www.amazon.com.br/dp/B0MOBIL123?tag=meutag-20");

  const urlUs = "https://www.amazon.com/dp/B0USPROD99?tag=rival-20";
  const convUs = converterLinkAfiliado(urlUs, marcaExemplo);
  assert.equal(convUs.convertido, true);
  assert.equal(convUs.urlAfiliado, "https://www.amazon.com/dp/B0USPROD99?tag=meutag-20");

  const urlUsMobile = "https://amazon.com/gp/aw/d/B0USMOB999?psc=1";
  const convUsMobile = converterLinkAfiliado(urlUsMobile, marcaExemplo);
  assert.equal(convUsMobile.convertido, true);
  assert.equal(convUsMobile.urlAfiliado, "https://www.amazon.com/dp/B0USMOB999?tag=meutag-20");
});

test("AUD-20: shopee-api.ts:finalizarLinkAfiliado remove mmp_pid, uls_trackid, af_sub_siteid e gads_t_sig antes de gerar shortLink", async () => {
  shopeeApi.salvarCredenciaisShopee("app-aud20", "secret-aud20");

  let originEnviada = "";
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      const m = String(body.query || "").match(/originUrl:"([^"]+)"/);
      originEnviada = m ? m[1] : "";
      return new Response(
        JSON.stringify({ data: { generateShortLink: { shortLink: "https://s.shopee.com.br/AUD20OK" } } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const urlSuja =
      "https://shopee.com.br/Produto-i.111.222?mmp_pid=rival&uls_trackid=track123&af_sub_siteid=sub99&gads_t_sig=sig99&af_click_lookback=7d&MMP_PID=rival2";
    const conv = converterLinkAfiliado(urlSuja, marcaExemplo);
    const fin = await shopeeApi.finalizarLinkAfiliado(conv, urlSuja);
    assert.equal(fin.convertido, true);
    assert.equal(fin.urlAfiliado, "https://s.shopee.com.br/AUD20OK");
    assert.ok(originEnviada.startsWith("https://shopee.com.br/Produto-i.111.222"), "originUrl deve ser a URL do produto");
    assert.doesNotMatch(
      originEnviada,
      /mmp_pid|uls_trackid|af_sub_siteid|gads_t_sig|af_click_lookback/i,
      "originUrl enviado a Shopee Open API nao pode conter parametros de afiliado de terceiros"
    );
  } finally {
    globalThis.fetch = oldFetch;
    shopeeApi.salvarCredenciaisShopee("", "");
  }
});

test("AUD-20: link de cupom nunca sai sem afiliado (!conv.convertido -> '')", async () => {
  const db = getDb();
  // Zera todas as tags da marca ativa (simula loja sem tag configurada)
  db.prepare(
    "UPDATE marcas SET amazon_tag = '', mercadolivre_tag = '', shopee_id = '', aliexpress_id = '', awin_id = ''"
  ).run();

  const semTags = cupomPadrao.resolverLinksLojasComAfiliado(cupomPadrao.PADRAO_CUPOM_DEFAULT);
  for (const [loja, link] of Object.entries(semTags)) {
    assert.equal(link, "", `Loja ${loja} sem tag configurada nao pode vazar link sem afiliado (recebeu ${link})`);
  }

  // Configura apenas amazon_tag: Amazon sai com tag; demais continuam ""
  db.prepare("UPDATE marcas SET amazon_tag = 'minhatag-20'").run();
  const soAmazon = cupomPadrao.resolverLinksLojasComAfiliado(cupomPadrao.PADRAO_CUPOM_DEFAULT);
  assert.match(soAmazon.amazon, /tag=minhatag-20/);
  assert.equal(soAmazon.mercadolivre, "", "ML sem tag nao pode vazar link cru");
  assert.equal(soAmazon.shopee, "", "Shopee sem tag nao pode vazar link cru");
  assert.equal(soAmazon.awin, "", "Awin sem tag nao pode vazar link cru");

  // Helper assincrono tambem garante afiliado e suporta Shopee via Open API
  assert.equal(typeof cupomPadrao.resolverLinkCupomLojaAsync, "function", "resolverLinkCupomLojaAsync deve existir");
  const mlSemTag = await cupomPadrao.resolverLinkCupomLojaAsync("mercadolivre", cupomPadrao.PADRAO_CUPOM_DEFAULT);
  assert.equal(mlSemTag, "");
});

test("AUD-20: religar-links.ts inclui awin_id na chave de re-tentativa", () => {
  const srcReligar = fs.readFileSync(path.resolve("src/lib/religar-links.ts"), "utf8");
  const blocoChave = srcReligar.slice(
    srcReligar.indexOf("function chave("),
    srcReligar.indexOf("const AGREGADOR")
  );
  assert.match(blocoChave, /\bawin_id\b/, "chave() em religar-links.ts deve selecionar awin_id");
});
