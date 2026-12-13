// Teste de seguranca (Fase 1 — AUD-15): headers HTTP de seguranca em next.config.ts e /bio com CSP em Report-Only
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-aud15-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const { getDbGrupos } = await import("../src/lib/grupos.ts");
const nextConfig = (await import("../next.config.ts")).default;
const { GET: getBio } = await import("../src/app/bio/route.ts");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("AUD-15: next.config.ts desabilita X-Powered-By e configura headers de seguranca + CSP Report-Only", async () => {
  assert.equal(nextConfig.poweredByHeader, false, "poweredByHeader deve ser false");
  assert.equal(typeof nextConfig.headers, "function", "next.config.ts deve definir headers()");

  const regras = await nextConfig.headers();
  assert.ok(Array.isArray(regras) && regras.length > 0);
  const globalRule = regras.find((r) => r.source === "/(.*)" || r.source === "/:path*");
  assert.ok(globalRule, "deve existir regra global de headers");

  const mapa = new Map(globalRule.headers.map((h) => [h.key.toLowerCase(), h.value]));
  assert.equal(mapa.get("x-frame-options"), "DENY");
  assert.equal(mapa.get("x-content-type-options"), "nosniff");
  assert.equal(mapa.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok(mapa.get("permissions-policy")?.includes("camera=()"));

  // Regra 9: CSP comeca em Report-Only (nao bloqueante ainda)
  const cspRo = mapa.get("content-security-policy-report-only") || "";
  assert.ok(cspRo.includes("default-src 'self'"), "CSP Report-Only deve definir default-src 'self'");
  assert.ok(cspRo.includes("frame-ancestors 'none'"), "CSP Report-Only deve incluir frame-ancestors 'none'");
  assert.ok(cspRo.includes("object-src 'none'"), "CSP Report-Only deve incluir object-src 'none'");
  assert.equal(mapa.has("content-security-policy"), false, "CSP deve iniciar em Report-Only, nao em modo enforcing");
});

test("AUD-15: /bio retorna headers de seguranca e CSP Report-Only", async () => {
  getDbGrupos();
  const req = new Request("http://127.0.0.1:3000/bio");
  const res = await getBio(req);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok((res.headers.get("content-security-policy-report-only") || "").includes("frame-ancestors 'none'"));
  assert.equal(res.headers.get("content-security-policy"), null);
});
