// Teste de confiabilidade (Fase 3 — AUD-18): caches limitados (LRU + TTL) e try/finally em reservarDedup
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const cachePath = path.join(process.cwd(), "src/lib/cache-limitado.ts");

test("AUD-18: CacheLimitado e ConjuntoLimitado respeitam teto LRU e expiracao por TTL", async () => {
  assert.equal(fs.existsSync(cachePath), true, "src/lib/cache-limitado.ts deve existir");
  const { CacheLimitado, ConjuntoLimitado } = await import("../src/lib/cache-limitado.ts");

  // 1. Eviction LRU
  const c = new CacheLimitado(3, 60_000);
  c.set("a", 1);
  c.set("b", 2);
  c.set("c", 3);
  assert.equal(c.get("a"), 1, "acesso a 'a' deve renovar sua recencia");
  c.set("d", 4); // deve remover 'b' (menos recente)
  assert.equal(c.size, 3);
  assert.equal(c.get("b"), undefined, "'b' deve ser evictado pelo LRU");
  assert.equal(c.get("a"), 1);
  assert.equal(c.get("c"), 3);
  assert.equal(c.get("d"), 4);

  // 2. Expiracao TTL
  const cTtl = new CacheLimitado(10, 20);
  cTtl.set("x", "vivo");
  assert.equal(cTtl.get("x"), "vivo");
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(cTtl.get("x"), undefined, "entrada vencida deve expirar");
  assert.equal(cTtl.size, 0);

  // 3. ConjuntoLimitado
  const s = new ConjuntoLimitado(2, 60_000);
  s.add("k1");
  s.add("k2");
  s.add("k3");
  assert.equal(s.size, 2);
  assert.equal(s.has("k1"), false);
  assert.equal(s.has("k2"), true);
  assert.equal(s.has("k3"), true);
});

test("AUD-18: modulos usam caches limitados e coletor.ts protege todas as chamadas de reservarDedup com try/finally", () => {
  const religarSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/religar-links.ts"), "utf8");
  assert.match(religarSrc, /ConjuntoLimitado/, "religar-links.ts deve usar ConjuntoLimitado para jaTentadas");

  const conferirSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/conferir-preco.ts"), "utf8");
  assert.match(conferirSrc, /CacheLimitado/, "conferir-preco.ts deve usar CacheLimitado para cache");

  const gruposSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/grupos.ts"), "utf8");
  assert.match(gruposSrc, /ConjuntoLimitado/, "grupos.ts deve usar ConjuntoLimitado para bugsDisparados");

  const cuponsDispSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/cupons/[id]/disparar/route.ts"), "utf8");
  assert.match(cuponsDispSrc, /CacheLimitado/, "cupons/[id]/disparar deve usar CacheLimitado para enviosRecentes");

  const coletorSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/coletor.ts"), "utf8");
  assert.match(coletorSrc, /ConjuntoLimitado/, "coletor.ts deve usar ConjuntoLimitado para promobitSemLinkDeLoja/hashesEmVoo");

  // Todas as chamadas de `const liberar... = reservarDedup(...)` devem ser seguidas imediatamente por `try {`
  const chamadas = [...coletorSrc.matchAll(/const (liberar\w*) = reservarDedup\([^\n]+\);\s*\r?\n\s*([^\r\n]+)/g)];
  assert.equal(chamadas.length, 4, `esperadas 4 chamadas de reservarDedup em coletor.ts (encontradas ${chamadas.length})`);
  for (const m of chamadas) {
    assert.match(m[2], /^try\s*\{/, `reservarDedup (${m[1]}) deve ser imediatamente protegido por try/finally (encontrado: ${m[2]})`);
  }
});
