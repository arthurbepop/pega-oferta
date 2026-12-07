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
        .replace(/~([^~\n]+)~/g, "<s>$1</s>")
        .replace(/`([^`\n]+)`/g, "<code>$1</code>");
    })
    .join("");
}

/** Fork: mesma mensagem sem marcacao nenhuma (plano B se o Telegram recusar o HTML). */
export function whatsSemMarcacao(msg: string): string {
  return msg
    .split(/(https?:\/\/\S+)/g)
    .map((parte, i) => (i % 2 === 1 ? parte : parte.replace(/\*([^*\n]+)\*/g, "$1").replace(/~([^~\n]+)~/g, "$1").replace(/`([^`\n]+)`/g, "$1")))
    .join("");
}
