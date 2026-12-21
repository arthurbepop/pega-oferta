// Fachada da loja. Cada célula do terminal guarda dois pixels, um por meio-bloco.
const fonte = {
  d: ["....##","....##",".#####","##..##","##..##","##..##",".#####"],
  o: ["......","......",".####.","##..##","##..##","##..##",".####."],
  i: ["##","..","##","##","##","##","##"],
  s: [".....",".....",".####","##...","####.","...##","####."],
  p: ["......","......","#####.","##..##","##..##","##..##","#####.","##....","##...."],
  l: ["##","##","##","##","##","##","##"],
  a: ["......","......",".####.","....##",".#####","##..##",".#####"],
  " ": ["..."]
};
const tons = {
  a:"101523", b:"181e36", c:"212949", d:"303b68", e:"4c5795", f:"737bc2",
  g:"a28dca", h:"eb9e92", j:"ffbc80", k:"ffe4ad", w:"fff8e6", l:"a4e5fc",
  m:"528fee", n:"2857c5", o:"173885", p:"152555", r:"ae513e", s:"e98052",
  u:"693f4b", v:"392b43", t:"347078", x:"75b8a5", y:"111626", z:"0c111d"
};
const rgb = Object.fromEntries(Object.entries(tons).map(([k,v]) =>
  [k,v.match(/../g).map(c=>parseInt(c,16)).join(";")]));
function linhaDePixels(a,b) {
  let cor="", s="";
  for(let x=0;x<a.length;x++){
    const par=a[x]+b[x];
    if(par!==cor) {
      s+="\x1b[22;38;2;"+rgb[a[x]]+";48;2;"+rgb[b[x]]+"m";
      cor=par;
    }
    s+=a[x]===b[x]?" ":"▀";
  }
  return s+"\x1b[0m";
}

export function fachada(w,altura,t,aberta) {
  const compacta=w<94||altura<9;
  const h=altura*2, piso=h-2, loja=w-(compacta?23:37);
  const tela=Array.from({length:h},()=>Array(w).fill("a"));
  function pintar(x,y,cor) {
    if (y>=0&&y<h&&x>=0&&x<w) tela[y][x]=cor;
  }
  function faixa(x,y,n,cor) {
    for(let i=0;i<n;i++) pintar(x+i,y,cor);
  }
  function sprite(x,y,arte) {
    arte.forEach((row,j)=>[...row].forEach((c,i)=>{if(c!==".") pintar(x+i,y+j,c);}));
  }
  const ceu="bbccdeefghhjjhhh";
  for(let y=0;y<piso;y++){
    for(let x=0;x<w;x++){
      const brilho=Math.min(1,Math.max(0,(x-23)/(loja-18)));
      const cor=Math.floor(brilho*(y/piso)*ceu.length);
      pintar(x,y,ceu[cor]);
    }
  }
  for(let x=1;x<w;x+=3){
    const y=(x*17+x*x*3)%Math.max(2,piso-7);
    if(x>46||y<3) pintar(x,y,(x+Math.floor(t/2000))%13===0?"k":"e");
  }
  // Duas fileiras de prédios e janelas com luzes acesas.
  for(let x=0;x<w;){
    const n=3+(x*7+13)%5;
    const topo=piso-1- Math.floor((2+(x*x+31*x)%9)*Math.min(1,Math.max(0,(x-30)/24)));
    for(let y=topo;y<piso;y++){
      faixa(x,y,n,x>42?"d":"c");
      if(y>topo&&y%2===0) for(let i=1;i<n-1;i+=2)
        pintar(x+i,y,(x+i*y)%5===0&&x>42?"j":"e");
    }
    x+=n;
  }
  for(let x=0;x<w;x++){
    const alto=x>44?1+Math.floor(2+1.6*Math.cos(x*0.47)):1;
    for(let i=1;i<=alto;i++) pintar(x,piso-i,"a");
  }
  if(loja>=64) sprite(loja-13,1,[".kkk.","kkwww","kwwww","kwwww",".kkk."]);
  function fachadaGrande(){
    // Fio em catenária, poste, transformador e lâmpada da calçada.
    for(const x of [loja-4,w-4]){
      for(let y=piso-16;y<piso;y++) pintar(x,y,"a");
      faixa(x-2,piso-15,5,"a");
      faixa(x-1,piso-13,2,"c");
    }
    for(let i=0;i<34;i++){
      pintar(loja-4+i,piso-15+Math.round(3*Math.sin(i*Math.PI/33)),"a");
      if (i<4) pintar(loja-4-i,piso-15-Math.round(i*i/5),"a");
    }
    // Loja: toldo bicolor, duas vitrines, porta de vidro e luminária.
    const y=piso-13;
    for(let r=0;r<13;r++) faixa(loja,y+r,29,"p");
    faixa(loja-1,y,31,"a");
    faixa(loja,y+1,29,"m");
    for(let i=0;i<30;i++){
      const azul=Math.floor(i/3)%2===0;
      for(let j=0;j<3;j++) pintar(loja+i-(j===2?1:0),y+2+j,azul?["n","m","n"][j]:["l","w","l"][j]);
      if(i%3!==2) pintar(loja+i-1,y+5,azul?"o":"g");
    }
    const luz=aberta?"k":"e";
    for(let j=6;j<13;j++) {
      faixa(loja+1,y+j,10,luz);
      faixa(loja+12,y+j,5,aberta?"j":"d");
      faixa(loja+18,y+j,9,luz);
    }
    for(const [x,larg] of [[loja+1,10],[loja+18,9]]) {
      for(let j=0;j<larg;j++){
        const cores=aberta?"sruhjsvtx":"cdcdedcdc";
        pintar(x+j,y+8,cores[(j+3)%9]);
        pintar(x+j,y+10,cores[(j+6)%9]);
        pintar(x+j,y+11,cores[(j+6)%9]);
      }
      faixa(x,y+9,larg,"v");
      faixa(x,y+12,larg,"o");
      for(let j=6;j<12;j++) pintar(x+4,y+j,"u");
    }
    sprite(loja+12,y+6,[aberta?"wkkkw":"efffe","nmmmn","nllmn","nmmmk","nmmmn","nomon","nnnnn"]);
    sprite(loja+27,y+1,["aaaaaa","..a..a",".ammmma",".amwwma",".ammwma",".amwmma",".amwwma","..aaaa"]);
    sprite(loja-3,piso-5,[".x..","txt.",".tt.","rss.","ur.."]);
    faixa(0,piso,w,"c");
    faixa(0,piso+1,w,"z");
    faixa(loja,piso,29,aberta?"h":"e");
    faixa(loja+11,piso,7,"m");
    // Gato do balcão, no telhado.
    if(y>=4) sprite(loja+19,y-4,["s..s...","jjjj..s",Math.floor(t/1000)%9?"ajajj.s":"jjjjj.s","jkkjjjs"]);
  }
  if(compacta) {
    const mini=[
      ".aaaaaaaaaaaaaaaaaa.",
      ".mmmmmmmmmmmmmmmmmm.",
      ".nnnlllnnnlllnnnlll.",
      "nmmwwwmmmwwwmmmwww..",
      "oo.gg.oo.gg.oo.gg...",
      ".pkkkkkpjjjpkkkkkp..",
      ".pjhrjspnlnpsrjhjp..",
      ".puuuuupmnkpuuuuup..",
      ".pssjhspnomprjjuhp..",
      ".pooooopnmmpooooop.."
    ];
    sprite(loja,piso-10,aberta?mini:mini.map(s=>s.replace(/[jkh]/g,"e")));
    faixa(0,piso,w,"c");
    faixa(loja+1,piso,17,aberta?"h":"e");
    faixa(0,piso+1,w,"z");
  } else fachadaGrande();
  // Letreiro desenhado à mão, alinhado pela linha de base.
  const topo=Math.floor((piso-9)/2);
  let pos=4;
  for(const letra of "dois pila"){
    const letraPx=fonte[letra];
    for(const [dx,dy,cor] of [[0,1,"o"],[0,0,"w"]]){
      letraPx.forEach((row,j)=>[...row].forEach((c,i)=>{if(c==="#") pintar(pos+i+dx,topo+j+dy,cor);}));
    }
    pos+=letraPx[0].length+1;
  }
  return Array.from({length:altura},(_,i)=>linhaDePixels(tela[i*2],tela[i*2+1]));
}
