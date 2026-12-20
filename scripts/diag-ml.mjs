// Diagnostico da API do Mercado Livre (sem imprimir segredo): app configurado, token, catalogo e preco.
// Uso no PC: node --experimental-strip-types --import ./tests/_register.mjs scripts/diag-ml.mjs
import fs from "node:fs";
try {
  for (const l of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
} catch {}
const ML = await import("../src/lib/ml-api.ts");
const cfg = ML.appMLConfigurado();
const out = { app_configurado: Boolean(cfg.client_id), tem_secret: cfg.tem_secret };
const busca = await ML.getML("/sites/MLB/search?q=malbec%20boticario&limit=1");
out.token = ML.erroTokenML() || "ok";
out.busca_status = ML.ultimoStatusML();
out.busca_ok = Boolean(busca);
const prod = await ML.getML("/products/MLB19698359");
out.produto_status = ML.ultimoStatusML();
out.produto_ok = Boolean(prod);
const preco = await ML.getML("/products/MLB19698359/items?limit=1");
out.itens_catalogo_status = ML.ultimoStatusML();
out.app_respondendo = ML.appMLRespondendo();
console.log(JSON.stringify(out, null, 2));
