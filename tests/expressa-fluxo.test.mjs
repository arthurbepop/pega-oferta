import test, { after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-expressa-"));
process.env.PEGA_DADOS_DIR = tmp;
let previaExtra;
const requisicoes = [];
globalThis.fetch = async () => { throw new Error("rede proibida"); };
globalThis.previaLocal = async (url) => {
  if (previaExtra) return new Response(previaExtra);
  requisicoes.push(url);
  const canal = String(url).split("/").pop();
  const tv = canal.toLowerCase() === "lapromotion";
  const texto = tv ? "🔥 🔥 Smart TV Philco Roku 4K UHD Dolby Audio 50” PTV50VA4REGB<br>✅ R$ 69 em 3x sem juros"
    : "🔥 BUG - Kit 04 Pneus Aro 14<br>Preço: R$ 240";
  return new Response('<div class="tgme_widget_message_wrap" data-post="'+canal+'/100"><div class="tgme_widget_message_text js-message_text">'+texto+
    '<br>https://www.amazon.com.br/dp/'+(tv?"B0F2J8YOCC":"B0JDOBAGNN")+'?tag=outro-20</div><time datetime="'+new Date().toISOString()+'"></time></div>');
};
// Só a rede é simulada. A coleta, conversão, gravação, triagem e disparo são os do projeto.
const hooks = registerHooks({
  load(url,ctx,next) {
    const m = next(url,ctx);
    if (!url.endsWith("/rede-segura.ts")) return m;
    const source = String(m.source).replace("export async function fetchSeguro(", "export const fetchSeguro = globalThis.previaLocal;\nasync function fetchOriginal(");
    assert.ok(source.includes("globalThis.previaLocal"));
    return {...m,source};
  }
});
const {getDb,salvarConfigOperacao}=await import("../src/lib/db.ts");
const {tickCanaisBugTelegram}=await import("../src/lib/coletor.ts");
const {dispararOfertaEmGrupos}=await import("../src/lib/disparador.ts");
const {motivoDescarte,dispararBug}=await import("../src/lib/grupos.ts");
const db=getDb();
after(()=>{hooks.deregister();db.close();fs.rmSync(tmp,{recursive:true,force:true})});
const marca=db.prepare("select id from marcas limit 1").get().id;
const agora=new Date().toISOString();
salvarConfigOperacao({modo_teste:true});
db.prepare("update marcas set amazon_tag='minhatag-20' where id=?").run(marca);
db.exec("delete from fontes");
for(const canal of ["LaPromotion","EconoMister"]) {
  db.prepare("insert into fontes(id,marca_id,nome,tipo,url,ativa,total_coletadas,criado_em) values (?,?,?,'rss',?,1,0,?)").run(canal,marca,canal,"https://t.me/"+canal,agora);
}
db.prepare("insert into grupos_auto(jid,nome,instancia,nichos,modo,desconto_min,ativo,criado_em) values ('12345@g.us','Teste','principal','','auto',15,1,?)").run(agora);

test("duas fontes simultâneas, TV sem BUG e pneus explícitos, sem espera ou duplicação",async()=>{
  const inicio=performance.now();
  const [r]=await Promise.all([tickCanaisBugTelegram(),tickCanaisBugTelegram()]);
  assert.equal(r.reduce((n,x)=>n+x.novas,0),2,JSON.stringify(r));
  for(let i=0;i<100&&db.prepare("select count(*) n from envios").get().n<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
  const envios=db.prepare("select oferta_id,status,mensagem from envios").all();
  console.log("Tempo local até os dois envios simulados (ms)",Math.round(performance.now()-inicio));
  assert.equal(requisicoes.length,2);
  assert.equal(envios.length,2);
  for(const e of envios){
    assert.equal(e.status,"simulado");
    assert.match(e.mensagem,/possível bug de preço/i);
    assert.doesNotMatch(e.mensagem,/outro-20/);
    assert.match(e.mensagem,/minhatag-20/);
    assert.equal((await dispararBug(e.oferta_id)).enviadas,0);
  }
  assert.equal(db.prepare("select count(*) n from envios").get().n,2);
});

test("PS5 da Shopee barrado na triagem e no envio conjunto, mesmo se já estiver na fila",async()=>{
  const titulo="Console PlayStation 5 Slim Edição Digital 825GB - PS5";
  const chaves=["console playstation 5 slim edicao digital 825gb","console playstation 5 slim digital 825gb"];
  for(const [i,preco] of [3998,4139,4139].entries()){
    db.prepare("insert into precos_obs(chave,preco,tipo,criado_em) values (?,?,'oferta',?)")
      .run("tit:"+chaves[+!!i],preco,new Date(Date.now()-[10,6,5][i]*86400000).toISOString());
  }
  const url="https://s.shopee.com.br/60U7Hjljt2";
  db.prepare("insert into ofertas(id,marca_id,titulo,loja,preco,preco_antigo,desconto_pct,url_original,url_afiliado,imagem_url,hash_dedup,status,criado_em) values ('ps5',?,?,'shopee',4231,9997.83,58,?,?,'https://example.org/tv.jpg','ps5','nova',?)").run(marca,titulo,url,url,agora);
  const o=db.prepare("select * from ofertas where id='ps5'").get();
  assert.match(motivoDescarte({jid:"12345@g.us",nichos:[],lojas:[],desconto_min:15},o),/dois dias/);
  db.exec("update ofertas set preco_antigo=null,desconto_pct=null where id='ps5'");
  const r=await dispararOfertaEmGrupos("ps5",["telegram:exemplo","12345@g.us"],{juntos:true});
  assert.match(r.detalhe,/dois dias/);
  assert.equal(db.prepare("select count(*) n from envios where oferta_id='ps5'").get().n,0);
});

test("BUG posterior prioriza o post certo mesmo com colisão de horário",async()=>{
  db.exec("update fontes set ativa=0");
  db.prepare("insert into fontes(id,marca_id,nome,tipo,url,ativa,total_coletadas,criado_em) values ('tardia',?,'tardia','rss','https://t.me/LaPromotion',1,0,?)").run(marca,agora);
  db.exec("insert into telegram_publico(fonte_id,ultimo_post) values ('tardia',100)");
  const data=new Date(Date.now()-30000).toISOString();
  const url="https://www.amazon.com.br/dp/B0F2J8YOCX";
  const texto="Notebook R$ 1200 "+url;
  for(const id of ["errada","certa"]){
    db.prepare("insert into ofertas(id,marca_id,fonte_id,titulo,loja,preco,url_original,url_afiliado,hash_dedup,status,criado_em,texto_original) values (?,?,'tardia','Notebook','amazon',1200,?,?,?,'nova',?,?)")
      .run(id,marca,url,url+"?tag=minhatag-20",id,data,id==="certa"?texto:"Outra oferta");
  }
  previaExtra=[[100,texto,data],[101,"BUG",agora]].map(([id,t,d])=>
    '<div class="tgme_widget_message_wrap" data-post="LaPromotion/'+id+'"><div class="tgme_widget_message_text js-message_text">'+t+'</div><time datetime="'+d+'"></time></div>').join("");
  await tickCanaisBugTelegram();
  for(let i=0;i<100&&db.prepare("select count(*) n from envios").get().n<3;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(db.prepare("select oferta_id from envios where oferta_id in ('errada','certa')").all().map(e=>e.oferta_id),["certa"]);
});
