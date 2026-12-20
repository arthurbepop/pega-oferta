// Gera (e, com --publicar, publica) um Reels "noticia" a partir de um JSON (ver docs/noticias/).
// Uso no PC:  node --experimental-strip-types --import ./tests/_register.mjs scripts/noticia.mjs docs/noticias/arquivo.json [--publicar]
// Mesmas regras da API /api/v1/noticia: fonte obrigatoria, critica automatica, max 2/dia, sem duplicar, noticia_modo.
import fs from "node:fs";
import { setTimeout as esperar } from "node:timers/promises";

const arq = process.argv[2];
if (!arq) {
  console.error("uso: scripts/noticia.mjs <arquivo.json> [--publicar]");
  process.exit(2);
}
for (const arqEnv of [".env.local", ".env"]) {
  try {
    for (const l of fs.readFileSync(arqEnv, "utf8").split(/\r?\n/)) {
      const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
    }
  } catch {}
}
const corpo = JSON.parse(fs.readFileSync(arq, "utf8"));
corpo.acao = process.argv.includes("--publicar") ? "publicar" : "previa";
const F = await import("../src/lib/noticia-fila.ts");
const r = F.receberNoticia(corpo, "script");
if (!r.ok) {
  console.error(JSON.stringify(r, null, 2));
  process.exit(1);
}
console.log(`noticia ${r.registro.id} (${r.registro.acao})`);
for (let i = 0; i < 120; i++) {
  await esperar(5000);
  const x = F.lerNoticia(r.registro.id);
  if (x && !["recebida", "gerando", "publicando"].includes(x.estado)) {
    console.log(JSON.stringify({ id: x.id, estado: x.estado, critica: x.critica, narracao: x.narracao, voz: x.voz, detalhe: x.detalhe, video: x.video ? `dados/noticias/${x.video}` : null, resultados: x.resultados }, null, 2));
    process.exit(x.estado === "falhou" || x.estado === "recusada" ? 1 : 0);
  }
}
console.error("demorou demais");
process.exit(1);
