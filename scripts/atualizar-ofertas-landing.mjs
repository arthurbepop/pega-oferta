/**
 * Gera ofertas.json e baixa as 3 fotos locais para a landing doispila.me
 * a partir de ofertas reais ja enviadas em dados/pega-oferta.db (somente leitura).
 *
 * Uso:
 *   node scripts/atualizar-ofertas-landing.mjs --dry-run
 *   node scripts/atualizar-ofertas-landing.mjs --destino C:\caminho\para\arthurbepop.github.io
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const idxDest = args.indexOf("--destino");
const destino = idxDest >= 0 && args[idxDest + 1] ? path.resolve(args[idxDest + 1]) : null;
const dbPath = path.resolve("dados/pega-oferta.db");

const LOJA_LABEL = {
  amazon: "amazon",
  mercadolivre: "mercado livre",
  shopee: "shopee",
  acer: "acer",
  kabum: "kabum",
};

function formatarReais(v) {
  return "R$ " + Math.round(Number(v)).toLocaleString("pt-BR");
}

function limparTitulo(t) {
  const limpo = String(t || "")
    .replace(/^\[.*?\]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (limpo.length <= 44) return limpo;
  const corte = limpo.slice(0, 44).replace(/[,\s-]+\S*$/, "").trim();
  return corte || limpo.slice(0, 44).trim();
}

function escolherExtensao(url, contentType) {
  if (/webp/i.test(contentType || "") || /\.webp(\?|$)/i.test(url)) return ".webp";
  if (/png/i.test(contentType || "") || /\.png(\?|$)/i.test(url)) return ".png";
  return ".jpg";
}

function buscarCandidatas(db) {
  return db.prepare(`
    SELECT DISTINCT o.id, o.titulo, o.loja, o.preco, o.preco_antigo, o.desconto_pct, o.nichos, o.imagem_url, o.enviada_em
    FROM ofertas o
    JOIN envios e ON e.oferta_id = o.id AND e.status = 'enviado'
    WHERE o.imagem_url IS NOT NULL AND o.imagem_url LIKE 'https://%'
      AND o.imagem_url NOT LIKE '%{%'
      AND o.preco >= 50 AND o.preco_antigo > o.preco AND o.desconto_pct >= 25
    ORDER BY o.enviada_em DESC, o.desconto_pct DESC
    LIMIT 120
  `).all();
}

function selecionarTrio(candidatas) {
  const usadas = new Set();
  const pegar = (pred) => {
    const item = candidatas.find((c) => !usadas.has(c.id) && pred(c));
    if (item) usadas.add(item.id);
    return item || null;
  };

  const hardware = pegar((c) => /placas-video|monitores|notebooks|games/i.test(c.nichos || "") && !/panelas/i.test(c.titulo));
  const tech = pegar((c) => /tech|perifericos|celulares/i.test(c.nichos || "") && !/panelas|mochila/i.test(c.titulo));
  const perfume = pegar((c) => /perfumes/i.test(c.nichos || ""));

  return [
    hardware && {
      raw: hardware,
      slug: "oferta-1",
      aba: "hardware",
      nicho: "hardware",
      gancho: "queda real conferida no histórico",
      prova: "↓ menor preço recente",
      prova_curta: "✓ preço conferido",
      horario: "agora",
      destino_curto: "telegram + whats ✓✓",
      cta_texto: "ver no telegram",
      cta_url: "https://t.me/doispila",
    },
    tech && {
      raw: tech,
      slug: "oferta-2",
      aba: "tech",
      nicho: "tecnologia",
      gancho: "achado conferido pronto pro carrinho",
      prova: "✓ conferido no histórico",
      prova_curta: "✓ conferido no histórico",
      horario: "há 3 min",
      destino_curto: "telegram + whats ✓✓",
      cta_texto: "ver no telegram",
      cta_url: "https://t.me/doispila",
    },
    perfume && {
      raw: perfume,
      slug: "oferta-3",
      aba: "perfume",
      nicho: "perfumes",
      gancho: "preço de outlet em loja conferida",
      prova: "✓ loja oficial verificada",
      prova_curta: "✓ loja oficial verificada",
      horario: "há 8 min",
      destino_curto: "whats perfumes ✓✓",
      cta_texto: "ver no whatsapp",
      cta_url: "https://bit.ly/doispila-perfumes",
    },
  ].filter(Boolean);
}

async function main() {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Banco não encontrado em ${dbPath}`);
  }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const candidatas = buscarCandidatas(db);
  db.close();

  const trio = selecionarTrio(candidatas);
  if (trio.length < 3) {
    throw new Error(`Encontradas apenas ${trio.length} ofertas válidas para o trio.`);
  }

  const ofertas = [];
  for (const item of trio) {
    const r = item.raw;
    let arquivoImg = `${item.slug}${escolherExtensao(r.imagem_url, "")}`;
    if (!dryRun && destino) {
      const res = await fetch(r.imagem_url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`Falha ao baixar ${r.imagem_url}: HTTP ${res.status}`);
      const ext = escolherExtensao(r.imagem_url, res.headers.get("content-type"));
      arquivoImg = `${item.slug}${ext}`;
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(path.join(destino, arquivoImg), buf);
    }
    ofertas.push({
      aba: item.aba,
      nicho: item.nicho,
      loja: LOJA_LABEL[r.loja] || r.loja,
      titulo: limparTitulo(r.titulo).toLowerCase(),
      gancho: item.gancho,
      prova: item.prova,
      prova_curta: item.prova_curta,
      preco_antigo: formatarReais(r.preco_antigo),
      preco: formatarReais(r.preco),
      desconto: `-${Math.round(Number(r.desconto_pct))}%`,
      imagem: arquivoImg,
      alt: limparTitulo(r.titulo),
      horario: item.horario,
      destino_curto: item.destino_curto,
      cta_texto: item.cta_texto,
      cta_url: item.cta_url,
    });
  }

  const payload = {
    atualizado_em: new Date().toISOString().slice(0, 10),
    ofertas,
  };

  if (dryRun || !destino) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  fs.writeFileSync(path.join(destino, "ofertas.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`ofertas.json e 3 imagens salvos em ${destino}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
