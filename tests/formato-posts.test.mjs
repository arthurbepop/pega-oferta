import { test } from "node:test";
import assert from "node:assert/strict";
import { prepararTelegramHtml } from "../src/lib/telegram-formato.ts";

const URL_LONGA =
  "https://www.mercadolivre.com.br/monitor-acer-nitro-kg241y-p3bip-238-full-hd-led-va-180-hz-05ms-hdmi-amd-freesync-premium-preto/p/MLB43583645?matt_word=doispilatg&matt_tool=51458592";

test("Telegram: tira URL gigante da legenda e coloca botao inline clicavel", () => {
  const msg = [
    "60hz? a gente precisa conversar 🫠",
    "",
    "*Monitor Gamer Acer Nitro 23.8 200Hz Full HD*",
    "",
    "💸 *R$ 549* · mercado livre",
    "🎟️ cupom: `7KMELIMAIS`",
    "",
    `👉 montar o setup: ${URL_LONGA}`,
  ].join("\n");

  const r = prepararTelegramHtml(msg);
  assert.ok(!r.html.includes("https://"), "URL nao aparece no texto da legenda");
  assert.ok(r.html.includes("<b>Monitor Gamer Acer Nitro 23.8 200Hz Full HD</b>"));
  assert.ok(r.html.includes("<code>7KMELIMAIS</code>"));
  assert.deepEqual(r.reply_markup, {
    inline_keyboard: [[{ text: "👉 montar o setup", url: URL_LONGA }]],
  });
});

test("Telegram: mantem linha de achado absurdo quando extrai botao inline", () => {
  const msg = [
    "o terror da galera 😈",
    "",
    "*Mouse Gamer Logitech G703*",
    "",
    "💸 de ~R$ 382~ por *R$ 225* (-41%) · shopee 🔥",
    "",
    `👉 mirar: ${URL_LONGA}`,
    "",
    "🚨 *achado absurdo*: encaminha pra quem ia gostar 📲",
  ].join("\n");

  const r = prepararTelegramHtml(msg);
  assert.ok(!r.html.includes("https://"));
  assert.ok(r.html.includes("🚨 <b>achado absurdo</b>: encaminha pra quem ia gostar 📲"));
  assert.equal(r.reply_markup?.inline_keyboard[0][0].text, "👉 mirar");
  assert.equal(r.reply_markup?.inline_keyboard[0][0].url, URL_LONGA);
});

test("Telegram: com varios links (lista), converte linhas de chamada em link HTML limpo", () => {
  const msg = [
    "1️⃣ *Mouse G203*",
    "👉 pegar mouse: https://amzn.to/abc",
    "",
    "2️⃣ *Teclado Kumara*",
    "👉 pegar teclado: https://meli.la/xyz",
  ].join("\n");

  const r = prepararTelegramHtml(msg);
  assert.equal(r.reply_markup, undefined);
  assert.ok(r.html.includes('👉 <a href="https://amzn.to/abc">pegar mouse</a>'));
  assert.ok(r.html.includes('👉 <a href="https://meli.la/xyz">pegar teclado</a>'));
});
