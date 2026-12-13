// Teste de seguranca (Fase 1 — AUD-11): bloqueio SSRF IPv6/transicao e pinning DNS no socket (anti-rebinding)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import * as redeSegura from "../src/lib/rede-segura.ts";

const { EnderecoBloqueado, ipPrivado, urlPublica } = redeSegura;

test("AUD-11: bloqueia enderecos IPv6 embutidos e ranges de transicao (::127.0.0.1, 6to4, Teredo, NAT64 local, discard)", async () => {
  const perigosos = [
    "http://[::127.0.0.1]/",
    "http://[::10.0.0.1]/",
    "http://[::7f00:1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[::ffff:0:127.0.0.1]/",
    "http://[64:ff9b::127.0.0.1]/",
    "http://[64:ff9b::7f00:1]/",
    "http://[64:ff9b:1::1]/",
    "http://[2002:7f00:0001::1]/",
    "http://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/",
    "http://[100::1]/",
    "http://[fec0::1]/",
  ];
  for (const u of perigosos) {
    assert.equal(await urlPublica(u), false, `Deveria bloquear ${u}`);
  }

  // Enderecos publicos legitimos continuam liberados
  assert.equal(ipPrivado("93.184.216.34"), false);
  assert.equal(ipPrivado("2606:2800:220:1:248:1893:25c8:1946"), false);
  assert.equal(await urlPublica("https://93.184.216.34/produto"), true);
  assert.equal(await urlPublica("https://[2606:2800:220:1:248:1893:25c8:1946]/produto"), true);
});

test("AUD-11: fetchSeguro resolve DNS no socket (uma unica vez por salto) e bloqueia DNS rebinding", async () => {
  assert.equal(
    typeof redeSegura.fetchSeguroComLookup,
    "function",
    "rede-segura.ts deve expor fetchSeguroComLookup com resolucao pinada diretamente no socket"
  );

  // Servidor interno que nunca pode ser atingido
  let hitsInternos = 0;
  const srv = http.createServer((_, res) => {
    hitsInternos++;
    res.writeHead(200);
    res.end("segredo");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();

  try {
    // Cenario 1: DNS retorna 127.0.0.1 misturado com IP publico -> bloqueado no socket antes de conectar
    let chamadasMisto = 0;
    await assert.rejects(
      () =>
        redeSegura.fetchSeguroComLookup(
          `http://rebind.exemplo:${port}/teste`,
          {},
          async () => {
            chamadasMisto++;
            return [
              { address: "93.184.216.34", family: 4 },
              { address: "127.0.0.1", family: 4 },
            ];
          }
        ),
      EnderecoBloqueado
    );
    assert.equal(chamadasMisto, 1, "DNS deve ser consultado apenas 1 vez por salto (sem TOCTOU)");
    assert.equal(hitsInternos, 0, "servidor interno nao pode receber nenhuma conexao");

    // Cenario 2: DNS retorna IPv6 ::7f00:1 -> bloqueado no socket
    let chamadasV6 = 0;
    await assert.rejects(
      () =>
        redeSegura.fetchSeguroComLookup(
          `http://rebind-v6.exemplo:${port}/teste`,
          {},
          async () => {
            chamadasV6++;
            return [{ address: "::7f00:1", family: 6 }];
          }
        ),
      EnderecoBloqueado
    );
    assert.equal(chamadasV6, 1, "DNS deve ser consultado apenas 1 vez no socket");
    assert.equal(hitsInternos, 0);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("AUD-11: servico WhatsApp tambem bloqueia ranges IPv6 de transicao e usa lookup pinado no socket", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "servicos", "whatsapp", "src", "index.ts"), "utf8");
  assert.match(src, /"::\/96"|"::",\s*96/, "WhatsApp precisa bloquear ::/96");
  assert.match(src, /"2002::",\s*16/, "WhatsApp precisa bloquear 2002::/16 (6to4)");
  assert.match(src, /"2001::",\s*32/, "WhatsApp precisa bloquear 2001::/32 (Teredo)");
  assert.match(src, /"64:ff9b:1::",\s*48/, "WhatsApp precisa bloquear 64:ff9b:1::/48");
  assert.match(src, /"100::",\s*64/, "WhatsApp precisa bloquear 100::/64");
  assert.match(src, /lookup\s*:/, "baixarImagemSegura no WhatsApp deve usar lookup pinado no socket http/https");
});
