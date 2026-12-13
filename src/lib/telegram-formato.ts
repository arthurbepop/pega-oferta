/**
 * Fork: a mensagem usa a marcacao do WhatsApp (*negrito*, ~riscado~). O Markdown antigo do
 * Telegram nao conhece o riscado e mostrava "~R$ 2.799,00~". Converte para HTML do Telegram,
 * sem mexer nos links (que podem ter "_" e "*").
 */
export function whatsParaHtmlTelegram(msg: string): string {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return msg
    .split(/(https?:\/\/\S+)/g)
    .map((parte, i) => {
      if (i % 2 === 1) return esc(parte);
      return esc(parte)
        .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
        .replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "<i>$1</i>")
        .replace(/~([^~\n]+)~/g, "<s>$1</s>")
        .replace(/`([^`\n]+)`/g, "<code>$1</code>");
    })
    .join("");
}

/** Fork: mesma mensagem sem marcacao nenhuma (plano B se o Telegram recusar o HTML). */
export function whatsSemMarcacao(msg: string): string {
  return msg
    .split(/(https?:\/\/\S+)/g)
    .map((parte, i) =>
      i % 2 === 1
        ? parte
        : parte
            .replace(/\*([^*\n]+)\*/g, "$1")
            .replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "$1")
            .replace(/~([^~\n]+)~/g, "$1")
            .replace(/`([^`\n]+)`/g, "$1")
    )
    .join("");
}

export interface TelegramPronto {
  html: string;
  reply_markup?: { inline_keyboard: Array<Array<{ text: string; url: string }>> };
}

const LINHA_CTA = /^(?:👉|🛒|🔗)\s*(?:([^:\n]{1,50}?)\s*:\s*)?(https?:\/\/\S+)\s*$/u;

/**
 * Fork: prepara a mensagem para o Telegram sem URL gigante poluindo a legenda.
 * - Com 1 link numa linha de chamada ("👉 montar o setup: https://..."), tira a URL do texto
 *   e transforma em botao inline clicavel logo abaixo da foto/mensagem.
 * - Com varios links (ex.: lista do dia), converte linhas "👉 texto: url" em link HTML limpo.
 */
export function prepararTelegramHtml(msg: string): TelegramPronto {
  const urls = msg.match(/https?:\/\/\S+/g) || [];
  if (urls.length === 1) {
    const linhas = msg.split(/\r?\n/);
    const idx = linhas.findIndex((l) => LINHA_CTA.test(l.trim()));
    if (idx >= 0) {
      const m = linhas[idx].trim().match(LINHA_CTA)!;
      const rotulo = (m[1] || "pegar oferta").trim();
      const url = m[2];
      const resto = linhas
        .filter((_, i) => i !== idx)
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return {
        html: whatsParaHtmlTelegram(resto),
        reply_markup: { inline_keyboard: [[{ text: `👉 ${rotulo}`, url }]] },
      };
    }
  }
  const escAttr = (u: string) => u.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const escTxt = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linhas = msg.split(/\r?\n/).map((l) => {
    const m = l.trim().match(LINHA_CTA);
    if (m && m[1]) return `👉 <a href="${escAttr(m[2])}">${escTxt(m[1].trim())}</a>`;
    return whatsParaHtmlTelegram(l);
  });
  return { html: linhas.join("\n") };
}
