import { fachada } from "./fachada-terminal.mjs";

const paleta = {
  fundo:"12;17;29", fita:"24;30;54", linha:"50;63;87", tinta:"223;230;243",
  papel:"255;248;230", sombra:"149;166;193", azul:"135;180;255", aceso:"123;216;182",
  mel:"255;198;128", perigo:"255;151;135", aviso:"66;32;45"
};
const preco = new Intl.NumberFormat("pt-BR",{ style:"currency", currency:"BRL" });
const num = n => n == null ? "—" : n.toLocaleString("pt-BR");
const sp = t => new Date(t-10800000).toISOString();
const canais = [["whatsapp","wa ofertas"],["perfumes","wa perfumes"],["telegram","telegram"],["x","buffer"]];
const servicos = [["painel","painel"],["whatsapp","whatsapp"],["telegram","telegram"],["tunel","túnel"]];

export function modoDigitado(valor, atual) {
  const tecla=String(valor).trim();
  return /^[123]$/.test(tecla) ? Number(tecla) : atual;
}

// O texto de ofertas nunca injeta comandos ANSI ou caracteres de largura dupla.
function limpar(texto) {
  return String(texto??"").normalize("NFC").replace(/\x1b\[[0-9;]*m/g,"")
    .replace(/[^\x20-\x7eÀ-ÿ—·…−─│●○◆▁-█▏▲▼]/gu," ").replace(/\s+/g," ").trim();
}

function campo(texto,n,cor="tinta",direita=false,forte=false,bg="fundo") {
  if(n<=0) return "";
  let s=limpar(texto);
  if(s.length>n) s=s.slice(0,n-1)+"…";
  return "\x1b["+(forte?"1":"22")+";38;2;"+paleta[cor]+";48;2;"+paleta[bg]+"m"+
    (direita?s.padStart(n):s.padEnd(n));
}
const vazio = n => campo("",n);
const linha = n => campo("─".repeat(n),n,"linha");
const direita = (s,n,cor) => campo(s,n,cor,true);
const titulo = (s,n) => campo(s,n,"papel",false,true);

function grafico(h,n,t) {
  const atual=Number(sp(t).slice(11,13));
  const serie=Array.from({length:24},(_,i)=>h.cliquesHora?.[i]??0);
  const pico=Math.max(...serie);
  const inicio=n-24;
  const saida=[titulo("cliques / hora",n-10)+direita(num(h.cliques),10,"mel")];
  for(let y=2;y>=0;y--){
    const eixo=y===2&&pico?String(pico):"";
    let bloco=campo(eixo,inicio,"sombra");
    for(const [i,v] of serie.entries()) {
      const a=Math.max(0, Math.min(8,Math.ceil(v*24/(pico||1))-y*8));
      const cor=i===atual?"mel":a?"azul":"sombra";
      bloco+=campo(a?" ▁▂▃▄▅▆▇█"[a]:y===0&&i<=atual?"·":" ",1,cor);
    }
    saida.push(bloco);
  }
  saida.push(vazio(inicio)+campo("00",6,"sombra")+campo("06",6,"sombra")+
    campo("12",6,"sombra")+campo("18",4,"sombra")+campo("23",2,"sombra"));
  return saida;
}

function redes(est,n) {
  const out=[titulo("canais",n-17)+direita("envios",8,"sombra")+direita("membros",9,"sombra"),linha(n)];
  for(const [k,nome] of canais) {
    out.push(campo(nome,n-17)+direita(num(est.hoje.porCanal[k]??0),8,"azul")+
      direita(num(est.seguidores[k]),9,"tinta"));
  }
  return out;
}

function lista(envios,n,t,quantidade,detalhe=false) {
  const colLoja=detalhe&&n>=80?17:0;
  const linhas=[titulo("últimos envios",n-16-colLoja)+direita("loja",colLoja,"sombra")+direita("preço",16,"sombra"),linha(n)];
  const dia=sp(t).slice(0,10);
  if(!envios.length) linhas.push(campo("nenhum envio registrado",n,"sombra"));
  for(const [i,o] of envios.slice(0,quantidade).entries()){
    const data=Date.parse(o.quando);
    const local=Number.isFinite(data)?sp(data):"";
    const hora=local.slice(0,10)===dia?local.slice(11,16):local.slice(8,10)+"/"+local.slice(5,7);
    const valor=o.preco==null?"—":preco.format(o.preco);
    const produto=limpar(o.titulo)||"oferta sem título";

    const larg=n-8-colLoja-16;
    const extra=detalhe&&produto.length>larg&&linhas.length+1<quantidade;
    let corte=larg;
    if(extra&&produto.lastIndexOf(" ",larg)>larg/2) corte=produto.lastIndexOf(" ",larg);
    linhas.push(campo(hora||"—",8,i?"sombra":"mel")+
      campo(extra?produto.slice(0,corte):produto,larg,i?"tinta":"papel",false,i===0)+
      campo(o.loja,colLoja,"sombra",true)+direita(valor,16,i?"tinta":"mel"));
    if(extra) linhas.push(vazio(8)+campo(produto.slice(corte),n-8,"sombra"));
  }
  return linhas;
}

function sinais(est,n,t) {
  const l=servicos.map(([k,nome])=>{
    const ok=est.vitais[k]?.ok;
    return campo(ok==null?"○":ok?"●":"!",2,ok==null?"sombra":ok?"aceso":"perigo")+
      campo(nome,nome.length+2,ok===false?"perigo":"tinta");
  }).join("");
  const seg=Math.ceil((est.proximaColeta-t)/1000);
  const prox=est.coletando?"coletando":seg>0?"coleta em "+seg+"s":"aguardando";
  const tam=servicos.reduce((acc,[,nome])=>acc+nome.length+4,0);
  return l+direita(n-tam<14?(seg>0&&!est.coletando?seg+"s":"…"):prox,n-tam,"azul");
}

function resumo(h,n) {
  const itens=[[h.garimpadas,"coletadas"],[h.fila,"novas"],[h.enviadas,"enviadas"],[h.cliques,"cliques"]];
  if(n<61) return campo(itens.map(([v,k])=>num(v)+" "+k).join(" · "),n);
  const col=Math.floor(n/4);
  return itens.map(([v,k],i)=>{
    const texto=num(v);
    return campo(texto,texto.length,"papel",false,true)+vazio(1)+
      campo(k,(i===3?n-3*col:col)-texto.length-1,"sombra");
  }).join("");
}

function menu(w,modo,teclas,horario) {
  const atalho=(i,nome)=>campo(i+" "+nome,nome.length+2,i===modo?"papel":"sombra",false,i===modo,"fita");
  const esp=n=>campo("",n,"tinta",false,false,"fita");
  if(!teclas) return campo("dois pila",w-20,"papel")+direita(horario,20,"sombra");
  const opcoes=esp(2)+atalho(1,"resumo")+esp(3)+atalho(2,"envios")+esp(3)+atalho(3,"paisagem")+esp(3);
  return opcoes+campo("+ enter",8,"sombra",false,false,"fita")+
    campo(w>=69?horario:"",w-47,"sombra",true,false,"fita")+esp(2);
}

export function central(est,t,colunas,linhas,{modo=1,aberta=true,teclas=false}={}) {
  const w=Math.max(0,colunas-1), h=Math.max(0,linhas-1);
  const falhas=servicos.filter(([k])=>est.vitais[k]?.ok===false).map(([,n])=>n);
  const antigo=!est.bancoEm||t-est.bancoEm>30000;
  const alerta=est.alerta?.ate>t?est.alerta.texto:"";
  const problemas=[];
  if(falhas.length) problemas.push("fora do ar · "+falhas.join(", "));
  if(antigo) problemas.push("dados desatualizados · aguardando o banco");
  if(alerta) problemas.push(alerta);
  if(w<48||h<8) return [...problemas,"dois pila · amplie a janela"].slice(0,h).map(s=>campo(s,w,"mel")+"\x1b[0m");
  const margem=w>=88?3:1, n=w-margem*2;
  const out=[];
  const incluir=l=>out.push(vazio(margem)+l+vazio(margem));
  const folga=()=>out.push(vazio(w));
  const hora=sp(t).slice(11,19);
  const janela=aberta?"envios até "+(est.janela?.fim??"00:00"):"abre às "+(est.janela?.inicio??"07:00");
  const arte=modo===1&&w>=78&&h>=23&&!problemas.length;
  if(arte) out.push(...fachada(w,Math.min(w>=94?13:8,Math.max(6,h-20)),t,aberta));
  else incluir(titulo("dois pila",n-9)+direita(hora,9,"sombra"));
  for(const aviso of problemas) out.push(campo("!  "+aviso,w,"perigo",false,true,"aviso"));
  incluir(sinais(est,n,t));
  const livre=()=>h-1-out.length;
  if(!antigo) {
    if(livre()>=8) folga();
    const duas=modo===1&&n>=76&&livre()>=14;
    const lateral=Math.min(38,Math.max(29,Math.floor(n*0.31)));
    const esq=duas?n-lateral-5:n;
    if(modo===1){
      if(duas) {
        const a=est.hoje;
        const itens=[[a.garimpadas,"coletadas"],[a.fila,"novas"],[a.enviadas,"enviadas"],[a.descartadas,"descartadas"]];
        const dados=itens.map(([valor,nome])=>num(valor)+" "+nome).join(n>90?"   ·   ":" · ");
        const final=arte?hora:"";
        incluir(titulo("hoje",7)+campo(dados,n-7-final.length,"tinta")+direita(final,final.length,"sombra"));
      } else incluir(resumo(est.hoje,n));
    }
    if(livre()>=9) folga();
    const ultima=est.ultimaColeta;
    const mostrarColeta=duas && livre()>=15 && ultima;
    const vagas=livre()-(mostrarColeta?2:0);
    const listaEnvios=lista(est.letreiro,esq,t,vagas-2,modo===2);
    if(duas) {
      const lado=[...grafico(est.hoje,lateral,t),vazio(lateral),...redes(est,lateral)];
      for(let i=0;i<vagas;i++){
        incluir((listaEnvios[i]??vazio(esq))+vazio(5)+(lado[i]??vazio(lateral)));
      }
      if (mostrarColeta) {
        folga();
        incluir(campo("última coleta",17,"sombra")+campo(num(ultima.novas)+" novas · "+num(ultima.repetidas)+" repetidas",n-17,"sombra"));
      }
    } else {
      const baixo=modo===1&&vagas>=13;
      for(const l of listaEnvios.slice(0,Math.max(0,vagas-(baixo?7:0)))) incluir(l);
      if(baixo) { folga(); for(const l of redes(est,n)) incluir(l); }
    }
  }
  while(livre()>0) folga();
  return [...out.slice(0,h-1),menu(w,modo,teclas,janela)].map(l=>l+"\x1b[0m");
}
