import test from "node:test";
import assert from "node:assert/strict";
import { central, modoDigitado } from "../scripts/central-terminal.mjs";

const t = Date.parse("2026-12-19T22:15:00Z");
const estado = {
  hoje: { garimpadas: 40, fila: 15, enviadas: 9, cliques: 13, cliquesHora: [0, 13], porCanal: { whatsapp: 8 } },
  vitais: { painel: {ok:true}, whatsapp: {ok:true}, telegram: {ok:null}, tunel: {ok:false} },
  seguidores: { whatsapp: 0, perfumes: null, telegram: 98 },
  bancoEm: t, proximaColeta: t + 3000, eventos: [],
  letreiro: [{ titulo:"Fone\n\x1b[2J諸🎧 sem fio", preco:19.9, quando:new Date(t).toISOString() }],
};
function tela(w,h,est=estado,modo=1) {
  return central(est,t,w,h,{modo,aberta:true,teclas:true}).map(s=>s.replace(/\x1b\[[0-9;]*m/g,""));
}
test("cabe sem rolar e neutraliza controles de títulos",()=>{
  for (const w of [1,19,39,54,64,79,80,95,105,120,160]) for (const h of [2,9,16,20,25,30,44]) {
    for (const modo of [1,2]) {
      const linhas=tela(w,h,estado,modo);
      assert.ok(linhas.length<=h-1);
      for (const l of linhas) {
        assert.ok(l.length<w);
        assert.doesNotMatch(l,/[\x00-\x1f諸🎧]/);
      }
    }
  }
});
test("mostra queda, valor exato e hora de Brasília",()=>{
  const texto=tela(115,30).join("\n");
  assert.match(texto,/túnel/i);
  assert.match(texto,/fora/i);
  assert.match(texto,/19:15/);
  assert.match(texto,/19,90/);
  assert.match(texto,/Fone/);
});
test("dados antigos e falhas não viram estado normal",()=>{
  const texto=tela(86,24,{...estado,bancoEm:t-45000,alerta:{texto:"aviso ativo",ate:t+50}}).join("\n");
  assert.match(texto,/desatualizad/i);
  assert.match(texto,/aviso ativo/);
  assert.doesNotMatch(texto,/19,90/);
});
test("atalhos só mudam de tela",()=>{
  assert.equal(modoDigitado("3\r\n",1),3);
  assert.equal(modoDigitado("1\n",2),1);
  assert.equal(modoDigitado("123\n",2),2);
});
test("a loja cabe no terminal compacto e no amplo, sem ocultar dados",()=>{
  const conectado={...estado,vitais:{...estado.vitais,tunel:{ok:true}}};
  for(const [w,h] of [[80,24],[95,30],[105,32],[120,40],[160,55]]){
    const quadro=tela(w,h,conectado);
    assert.equal(quadro.length,h-1);
    assert.ok(quadro.every(l=>l.length===w-1));
    assert.match(quadro[0]+quadro[1],/▀/);
    for(const item of ["cliques / hora","últimos envios","wa ofertas","19:15:00","19,90","1 resumo"]){
      assert.ok(quadro.join("\n").includes(item),item);
    }
    assert.ok(!tela(w,h).join("").includes("▀"));
  }
});
test("o detalhamento indica loja e não confunde membros ausentes com zero",()=>{
  const amostra={...estado,letreiro:[{...estado.letreiro[0],loja:"kabum"}]};
  assert.match(tela(112,30,amostra,2).join("\n"),/kabum/);
  const quadro=tela(112,30,amostra);
  assert.match(quadro.find(l=>l.includes("wa ofertas")),/0\s*$/);
  assert.match(quadro.find(l=>l.includes("wa perfumes")),/—\s*$/);
});
