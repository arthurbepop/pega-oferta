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

const link=" https://www.amazon.com.br/dp/B0F2J8YOCC";
test("Positivo Vision P15M da La Promotion em 14/12 reconhecido pelo preço total",()=>{
  const post = '🔥 Notebook Positivo Vision P15M AMD Ryzen 3 3200U 8GB RAM 128GB SSD Wi-Fi 6 Windows Tela 15,6" Full HD IPS Antirreflexo Minitela Permite upgrade de memória RAM e SSD Preto\n\nPreço: R$ 28\n'+link;
  assert.ok(bugImplicito("LaPromotion",post,28));
  for(const p of ["12 vezes de R$ 28","R$ 28/mês","R$ 28 mil","R$ 28 x 10","R$ 28 com fidelidade"])
    assert.ok(!bugImplicito("LaPromotion",post.replace("R$ 28",p),28),p);
});

const produtos = [
  ["Notebook Positivo Vision P15M AMD Ryzen 3 3200U 8GB RAM 128GB SSD",249],
  ["Notebook Vaio FE16 AMD Ryzen 3-7330U permite expansão de RAM",249],
  ["Notebook Samsung Galaxy Book4 I5 1335U 512GB SSD",249],
  ["Console Nintendo Switch 2 Modelo Internacional",149],
  ["Monitor Gamer Philips Evnia 27 IPS 144Hz",79],
  ["Apple iPhone 16e 128GB", 199], ["Smartphone Samsung Galaxy A27 5G 128GB", 99],
  ["Motorola Moto G85 256GB",99], ["Xiaomi Redmi Note 13 Pro",99], ["Celular Realme C75 128GB",99],
  ["Notebook Asus TUF Gaming F16 Core 5 512GB",249], ["Notebook Dell Inspiron Ryzen 5",249],
  ["Apple MacBook Air M2",249], ["Console PlayStation 5 Slim Edição Digital 825GB - PS5",249],
  ["PS5 Slim Digital",249], ["Xbox Series S 512GB",249], ["Nintendo Switch OLED",149],
  ["Console Nintendo Switch 2",149], ["Tablet Samsung Galaxy Tab A9 64GB",89],
  ["Apple iPad Air M2",149], ["Monitor Gamer LG 23.8 Pol Full HD IPS",79],
  ["Monitor Philips Evnia 27'' 144Hz",79], ["Smart TV Philco 50”",150]
];
test("tetos sem histórico exigem produto identificável e fonte autorizada",()=>{
  for (const [titulo, teto] of produtos) {
    for(const canal of ["LaPromotion","EconoMister"]){
      const post = (p)=>"🔥 "+titulo+"\nPreço: R$ "+p+link;
      assert.ok(bugImplicito(canal,post(teto),teto),titulo);
      assert.ok(!bugImplicito(canal,post(teto+1),teto+1),titulo);
      assert.ok(!bugImplicito("externo",post(teto),teto));
    }
  }
});
test("preço baixo em acessório, jogo, anúncio ambíguo ou parcela não fura fila",()=>{
  for(const titulo of [
    "iPhone 16 Pro Max capa","iPhone 16 tela de reposição","iPhone 16 128GB usado",
    "iPhone 15 128GB vitrine","iPhone 16 128GB recondicionado","iPhone 16 bateria original",
    "Smartphone infantil 128GB","Samsung Galaxy Buds Core","Samsung Galaxy Watch 6",
    "Notebook Dell Inspiron Ryzen 5 carregador","Notebook Acer Aspire 5 teclado","Notebook 512GB SSD",
    "Jogo FIFA PS5","PS5 Slim mídia física FIFA","PS5 Slim DualSense","PS5 Slim base vertical",
    "Nintendo Switch OLED estojo","Nintendo Switch 2 Mario Kart","Nintendo Switch 2 Joy-Con",
    "Xbox Series S Game Pass","Xbox Series X jogo digital","Console retrô 1000 jogos",
    "Monitor LG 24 polegadas suporte","Monitor de pressão 24 horas","Tablet infantil 64GB",
    "iPhone 16 128GB réplica","iPhone 16 128GB com plano","iPhone 16 128GB por mês",
    "iPhone 16 128GB 12x de","iPhone 16 128GB em 10x:","iPhone 16 128GB cupom de",
    "iPhone 16 128GB esgotado","iPhone 16 128GB "+link
  ]) assert.ok(!bugImplicito("LaPromotion",titulo+" R$ 49"+link,49),titulo);
});
