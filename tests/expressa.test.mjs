import test from "node:test";
import assert from "node:assert/strict";
import { bugImplicito, esperaLeitura, postsDeBug } from "../src/lib/bug-alerta.ts";
import { avaliarPreco } from "../src/lib/referencia-preco.ts";
import { chavesHistoricas } from "../src/lib/produto-chave.ts";

const tv = "🔥 🔥 Smart TV Philco Roku 4K UHD Dolby Audio 50” PTV50VA4REGB\n✅ R$ 69 em 3x sem juros\nhttps://link.amazon/B0f2j8yoC";
test("TV da La Promotion, TV de 68 e erro explícito sem exigir histórico", () => {
  for (const canal of ["LaPromotion", "EconoMister"]) {
    assert.ok(bugImplicito(canal,tv,69));
    assert.ok(bugImplicito(canal,tv.replace("69","68"),68));
    assert.ok(bugImplicito(canal,"Fone R$ 19 https://a.com",19,[99,100]));
  }
  assert.ok(!bugImplicito("outro",tv,69));
  for (const s of ["Controle para "+tv, tv.replace("R$ 69","12x de R$ 69"),tv.replace("R$ 69","entrada de R$ 69"),tv.replace("R$ 69","frete R$ 69"),tv.replace("R$ 69","R$ 69 de desconto"),tv.replace("R$ 69","R$ 69,90 ou R$ 999")])
    assert.ok(!bugImplicito("LaPromotion",s,69),s);
  assert.ok(postsDeBug([{id:1,texto:"BUG - R$ 19 https://loja.com"}],new Set([1])).bug.has(1));
});
test("limita releitura e recua em erro",()=>{
  assert.equal(esperaLeitura(0),3000);
  assert.ok(esperaLeitura(3)>esperaLeitura(1));
  assert.ok(esperaLeitura(1,"120")>=120000);
});
test("PS5 de 4231: três grafias, duas datas bastam para vetar, sem juntar variantes",()=>{
  const k="tit:console playstation 5 slim edicao digital 825gb ps5";
  const chaves=chavesHistoricas(k);
  assert.ok(chaves.includes(k.slice(0,-4)));
  assert.ok(chaves.includes("tit:console playstation 5 slim digital 825gb"));
  for(const variante of ["1tb","825gb com jogo","825gb pro"]) assert.ok(!chaves.includes(k.replace("825gb",variante)));
  const obs=[3998,4139,4139].map((preco,i)=>({tipo:"oferta",preco,criado_em:"2026-12-"+[11,15,16][i]+"T16:00:00Z"}));
  const entrada={preco:4231,de:9997.83,obs,mercado:null,agora:new Date("2026-12-21T16:04:38Z")};
  const a=avaliarPreco(entrada);
  assert.ok(a.pior_recorrente);
  assert.equal(a.de_exibir,null);
  assert.equal(a.desconto_informado,0);
  assert.ok(!avaliarPreco({...entrada,obs:[obs[0],obs[0]]}).pior_recorrente);
  assert.ok(!avaliarPreco({...entrada,preco:3890}).pior_recorrente);
  assert.equal(avaliarPreco({...entrada,de:8462,obs:[]}).de_exibir,8462);
});
