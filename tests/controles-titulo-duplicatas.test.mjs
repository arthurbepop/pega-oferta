// Titulo com ficha tecnica e duplicatas, na linha normal (canal comum) e na expressa (canal de BUG).
// So a rede e simulada: leitura, dedup, gravacao, triagem e disparo (modo teste) sao os do projeto.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pega-controles-"));
process.env.PEGA_DADOS_DIR = tmp;
globalThis.fetch = async () => { throw new Error("rede proibida"); };
let posts = {};
globalThis.previaLocal = async (url) => {
  const lista = posts[String(url).split("/").pop()] || [];
  return new Response(lista.map(([id, t]) => `<div class="tgme_widget_message_wrap" data-post="canal/${id}"><div class="tgme_widget_message_text js-message_text">${t.replace(/\n/g, "<br>")}</div><time datetime="${new Date().toISOString()}"></time></div>`).join(""));
};
const hooks = registerHooks({
  load(url, ctx, next) {
    const m = next(url, ctx);
    if (!url.endsWith("/rede-segura.ts")) return m;
    const source = String(m.source).replace("export async function fetchSeguro(", "export const fetchSeguro = globalThis.previaLocal;\nasync function fetchOriginal(");
    assert.ok(source.includes("globalThis.previaLocal"));
    return { ...m, source };
  },
});
const { getDb, salvarConfigOperacao } = await import("../src/lib/db.ts");
const { coletarFonteRss, tickCanaisBugTelegram } = await import("../src/lib/coletor.ts");
const { triarGrupo } = await import("../src/lib/grupos.ts");
const { dispararOfertaEmGrupos } = await import("../src/lib/disparador.ts");
const db = getDb();
after(() => { hooks.deregister(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
const marca = db.prepare("select id from marcas limit 1").get().id;
salvarConfigOperacao({ modo_teste: true, intervalo_segundos: 0, horario_inicio: "00:00", horario_fim: "23:59" }); // passa a qualquer hora
db.prepare("update marcas set amazon_tag='minhatag-20' where id=?").run(marca);
const JID = "12345@g.us";
db.prepare("insert into grupos_auto(jid,nome,instancia,nichos,modo,desconto_min,ativo,criado_em) values (?,'Teste','principal','','auto',15,1,?)").run(JID, new Date().toISOString());

const NOME = "Monitor 27 Aoc Gamer 27b30h3/57";
const FICHA = ["Full Hd", "Ips", "120hz", "1ms Cor Preto"];
const link = (asin) => `https://www.amazon.com.br/dp/${asin}?tag=outro-20`;
// Abaixo de R$ 249 os posts deste teste sao BUG explicito (linha expressa)
const texto = (nome, asin, preco, m = "- ") => `${preco < 249 ? "🔥 BUG - " : ""}${nome}\n${FICHA.map((x) => m + x).join("\n")}\nR$ ${preco} no PIX\n${link(asin)}`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

let n = 0;
async function rodar(linhas, porCanal) {
  n++;
  db.exec("delete from envios; delete from grupo_esteira; delete from ofertas; delete from precos_obs; update fontes set ativa=0");
  posts = porCanal;
  const fontes = Object.keys(porCanal).map((canal) => {
    const id = `${canal}-${n}`;
    db.prepare("insert into fontes(id,marca_id,nome,tipo,url,ativa,total_coletadas,criado_em) values (?,?,?,'rss',?,1,0,?)").run(id, marca, canal, "https://t.me/" + canal, new Date().toISOString());
    return db.prepare("select * from fontes where id=?").get(id);
  });
  if (linhas === "expressa") await tickCanaisBugTelegram();
  else if (linhas === "normal") for (const f of fontes) await coletarFonteRss(f);
  else await Promise.all([tickCanaisBugTelegram(), ...fontes.filter((f) => !/LaPromotion|EconoMister/.test(f.id)).map((f) => coletarFonteRss(f))]);
  await espera(150);
  db.exec("update ofertas set imagem_url='https://example.org/foto.jpg'");
  // Linha normal: triagem do grupo e disparo do que ficou na fila
  triarGrupo(JID);
  for (const x of db.prepare("select oferta_id from grupo_esteira where jid=? and status='fila'").all(JID)) await dispararOfertaEmGrupos(x.oferta_id, [JID]);
  const ofertas = db.prepare("select titulo from ofertas order by criado_em").all().map((o) => o.titulo);
  const envios = db.prepare("select mensagem from envios").all().map((e) => e.mensagem);
  return { ofertas, envios };
}
const mostrar = (caso, esperado, r) => console.log(`CASO | ${caso} | esperado: ${esperado} | obtido: ${r.ofertas.length} oferta(s), ${r.envios.length} envio(s), titulo "${r.ofertas[0]}"`);

for (const [linha, canal, outro, preco] of [["normal", "canalum", "canaldois", 513], ["expressa", "LaPromotion", "EconoMister", 113]]) {
  const casos = {
    "mesmo post repetido no canal": { [canal]: [[100, texto(NOME, "B0TESTE001", preco)], [101, texto(NOME, "B0TESTE001", preco)]] },
    "mesmo produto nos dois canais": { [canal]: [[100, texto(NOME, "B0TESTE001", preco)]], [outro]: [[100, texto(NOME, "B0TESTE001", preco)]] },
    "titulo equivalente, mesmo produto": { [canal]: [[100, texto(NOME, "B0TESTE001", preco)], [101, texto("AOC 27B30H3/57 Monitor Gamer 27 Polegadas", "B0TESTE001", preco)]] },
    ...(linha === "normal" && { "mesmo titulo, outro marcador e outro anuncio": { [canal]: [[100, texto(NOME, "B0TESTE001", preco)], [101, texto(NOME, "B0TESTE002", preco, "✅ ")]] } }),
  };
  for (const [caso, porCanal] of Object.entries(casos)) {
    test(`${linha}: ${caso} = 1 oferta e 1 envio`, async () => {
      const r = await rodar(linha, porCanal);
      mostrar(`${linha}: ${caso}`, "1 oferta, 1 envio, nome do monitor", r);
      assert.deepEqual([r.ofertas.length, r.envios.length], [1, 1]);
      assert.match(r.ofertas[0], /27b30h3\/57/i);
      assert.match(r.envios[0], /27b30h3\/57/i);
      assert.doesNotMatch(r.envios[0], /outro-20/);
      if (linha === "expressa") {
        assert.match(r.envios[0], /possível bug de preço/i);
        assert.doesNotMatch(r.envios[0], /% OFF|\bDe\b.*R\$/);
      }
    });
  }
  test(`${linha}: controle, dois modelos com a mesma ficha = 2 ofertas e 2 envios`, async () => {
    const r = await rodar(linha, { [canal]: [[100, texto(NOME, "B0TESTE001", preco)], [101, texto("Monitor 24 Aoc Gamer 24b30h3/57", "B0TESTE003", preco)]] });
    mostrar(`${linha}: dois modelos, mesma ficha`, "2 ofertas, 2 envios", r);
    assert.deepEqual([r.ofertas.length, r.envios.length], [2, 2]);
  });
}

test("as duas linhas ao mesmo tempo: mesmo produto = 1 oferta e 1 envio", async () => {
  const r = await rodar("juntas", { LaPromotion: [[100, texto(NOME, "B0TESTE001", 113)]], canalum: [[100, texto(NOME, "B0TESTE001", 113)]] });
  mostrar("expressa e normal ao mesmo tempo", "1 oferta, 1 envio", r);
  assert.deepEqual([r.ofertas.length, r.envios.length], [1, 1]);
});

// Limite que ja existia, sem relacao com a ficha: a expressa grava o titulo sem "BUG -", mas procura
// repetida com o prefixo. Mesmo titulo em outro anuncio sai duas vezes. Registrado, nao corrigido aqui.
for (const [caso, a, b] of [
  ["com ficha", texto(NOME, "B0TESTE001", 113), texto(NOME, "B0TESTE002", 113, "✅ ")],
  ["sem ficha", `🔥 BUG - ${NOME}\nR$ 113\n${link("B0TESTE001")}`, `🔥 BUG - ${NOME}\nR$ 113\n${link("B0TESTE002")}`],
]) test(`expressa, limite existente (${caso}): mesmo titulo em outro anuncio sai 2 vezes`, async () => {
  const r = await rodar("expressa", { LaPromotion: [[100, a], [101, b]] });
  mostrar(`expressa: mesmo titulo em outro anuncio, ${caso}`, "ideal 1 oferta, 1 envio", r);
  assert.deepEqual([r.ofertas.length, r.envios.length], [2, 2]);
});
