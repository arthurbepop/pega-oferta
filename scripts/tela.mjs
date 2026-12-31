/**
 * So a tela do bot, sem subir nada. A atualizacao automatica troca o bot da janela por um em segundo
 * plano; o reiniciar-bot.cmd abre esta tela no lugar para a janela continuar mostrando o painel.
 * Fechar a janela nao para o bot.
 */
import fs from "node:fs";
import path from "node:path";
import { criarPainel } from "./painel-terminal.mjs";

const raiz = process.cwd();
const dados = process.env.PEGA_DADOS_DIR || path.join(raiz, "dados");
const segredo =
  (process.env.PEGA_SEGREDO_INTERNO || "").trim() || fs.readFileSync(path.join(dados, "segredo-interno"), "utf8").trim();
const appUrl = (process.env.APP_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

const painel = criarPainel({ raiz, appUrl, segredo, soTela: true });
if (!painel.ativo) {
  console.error("a tela precisa de uma janela de terminal");
  process.exit(1);
}
painel.ligar();
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, () => {
    painel.desligar();
    process.exit(0);
  });
}
