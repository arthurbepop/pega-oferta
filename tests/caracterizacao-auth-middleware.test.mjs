// Teste de caracterizacao (Fase 0): registra o comportamento atual de auth, api-tokens, segredo-interno e middleware.ts
// Usa PEGA_DADOS_DIR temporario — nunca toca o banco real em dados/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-auth-"));
process.env.PEGA_DADOS_DIR = tmpDir;

const { getDb } = await import("../src/lib/db.ts");
const {
  COOKIE_NOME,
  atualizarSenhaUsuario,
  autenticarUsuario,
  criarContaInicial,
  estaInstalado,
  loginTravado,
  usuarioPorCookie,
} = await import("../src/lib/auth.ts");
const { criarTokenApi, listarTokensApi, revogarTokenApi, validarTokenApi } = await import("../src/lib/api-tokens.ts");
const { CABECALHO_INTERNO, ehChamadaInterna, segredoInterno } = await import("../src/lib/segredo-interno.ts");
const { middleware } = await import("../src/middleware.ts");
const { NextRequest } = await import("next/server");

after(() => {
  try {
    getDb().close();
  } catch {
    /* ok */
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function assinarCookieParaTeste(userId) {
  // Garante inicializacao preguicosa de auth_secret antes de ler
  usuarioPorCookie("init.sig");
  const db = getDb();
  const secret = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'auth_secret'").get().valor;
  const row = db.prepare("SELECT senha_hash FROM usuarios WHERE id = ?").get(userId);
  const sv = crypto.createHmac("sha256", secret).update(row.senha_hash).digest("base64url").slice(0, 16);
  const payload = Buffer.from(JSON.stringify({ uid: userId, iat: Date.now(), sv })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

test("auth: instalacao, login, trava por tentativas e invalidacao de cookie ao trocar senha", () => {
  assert.equal(estaInstalado(), false);
  const user = criarContaInicial({ nome: "Admin", operacao: "Loja Teste", email: "admin@teste.local", senha: "senha-forte-123" });
  assert.equal(estaInstalado(), true);

  assert.equal(autenticarUsuario("admin@teste.local", "senha-errada"), null);
  const ok = autenticarUsuario("admin@teste.local", "senha-forte-123");
  assert.equal(ok?.id, user.id);

  // Sessao valida antes da troca de senha e invalida depois
  const cookieAntigo = assinarCookieParaTeste(user.id);
  assert.equal(usuarioPorCookie(cookieAntigo)?.id, user.id);

  assert.equal(atualizarSenhaUsuario(user.id, "errada", "nova-senha-456"), false);
  assert.equal(atualizarSenhaUsuario(user.id, "senha-forte-123", "nova-senha-456"), true);
  assert.equal(usuarioPorCookie(cookieAntigo), null);

  const cookieNovo = assinarCookieParaTeste(user.id);
  assert.equal(usuarioPorCookie(cookieNovo)?.id, user.id);

  // Lockout apos 8 falhas
  for (let i = 0; i < 8; i++) autenticarUsuario("trava@teste.local", "x");
  assert.ok(loginTravado("trava@teste.local") > 0);
});

test("api-tokens e segredo-interno: geracao, validacao, mascaramento e revogacao", () => {
  const tok = criarTokenApi("Extensao Teste", "ofertas,cupons");
  assert.match(tok.token, /^po_live_/);
  assert.equal(validarTokenApi(tok.token), "Extensao Teste");
  assert.equal(validarTokenApi("po_live_invalido"), null);

  const lista = listarTokensApi();
  assert.equal(lista.length, 1);
  assert.equal("token" in lista[0], false);
  assert.ok(lista[0].token_preview.startsWith("po_live_"));
  assert.ok(lista[0].token_preview.length < tok.token.length);

  assert.equal(revogarTokenApi(tok.id), true);
  assert.equal(validarTokenApi(tok.token), null);

  const seg = segredoInterno();
  assert.ok(seg.length >= 32);
  const h = new Headers({ [CABECALHO_INTERNO]: seg });
  assert.equal(ehChamadaInterna(h), true);
  assert.equal(ehChamadaInterna(new Headers({ [CABECALHO_INTERNO]: "errado" })), false);
});

test("middleware: host check, default-deny, cookie, token v1, segredo interno e CSRF", () => {
  // 1. Host nao permitido -> 403
  const reqHostRuim = new NextRequest("http://evil.example/api/ofertas", { headers: { host: "evil.example" } });
  assert.equal(middleware(reqHostRuim).status, 403);

  // 2. Rota privada sem login -> 401
  const reqSemLogin = new NextRequest("http://127.0.0.1:3000/api/ofertas", { headers: { host: "127.0.0.1:3000" } });
  assert.equal(middleware(reqSemLogin).status, 401);

  // 3. Rota publica /api/auth -> 200 (next)
  const reqAuth = new NextRequest("http://127.0.0.1:3000/api/auth", { headers: { host: "127.0.0.1:3000" } });
  assert.equal(middleware(reqAuth).status, 200);

  // 4. Chamada interna com x-pega-segredo -> 200
  const reqInterna = new NextRequest("http://127.0.0.1:3000/api/ofertas", {
    headers: { host: "127.0.0.1:3000", [CABECALHO_INTERNO]: segredoInterno() },
  });
  assert.equal(middleware(reqInterna).status, 200);

  // 5. /api/v1/* com token valido -> 200; sem token -> 401
  const tok = criarTokenApi("API Test");
  const reqV1Sem = new NextRequest("http://127.0.0.1:3000/api/v1/status", { headers: { host: "127.0.0.1:3000" } });
  assert.equal(middleware(reqV1Sem).status, 401);
  const reqV1Com = new NextRequest("http://127.0.0.1:3000/api/v1/status", {
    headers: { host: "127.0.0.1:3000", authorization: `Bearer ${tok.token}` },
  });
  assert.equal(middleware(reqV1Com).status, 200);

  // 6. Cookie valido em rota privada -> 200
  const u = getDb().prepare("SELECT id FROM usuarios LIMIT 1").get();
  const cookie = assinarCookieParaTeste(u.id);
  const reqLogado = new NextRequest("http://127.0.0.1:3000/api/ofertas", {
    headers: { host: "127.0.0.1:3000", cookie: `${COOKIE_NOME}=${cookie}` },
  });
  assert.equal(middleware(reqLogado).status, 200);

  // 7. CSRF cross-site bloqueado (403) e Content-Type nao-JSON bloqueado (415)
  const reqCsrf = new NextRequest("http://127.0.0.1:3000/api/ofertas", {
    method: "POST",
    headers: { host: "127.0.0.1:3000", origin: "https://atacante.example", "content-type": "application/json", cookie: `${COOKIE_NOME}=${cookie}` },
  });
  assert.equal(middleware(reqCsrf).status, 403);

  const reqTipo = new NextRequest("http://127.0.0.1:3000/api/ofertas", {
    method: "POST",
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "text/plain", cookie: `${COOKIE_NOME}=${cookie}` },
  });
  assert.equal(middleware(reqTipo).status, 415);
});
