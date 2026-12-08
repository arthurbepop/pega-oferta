/**
 * Fork: texto do resumo do dia que vai no Telegram privado do dono (23h50). Puro e testado
 * (tests/relatorio-diario.test.mjs). HTML do Telegram: so <b> e escape de & < >.
 */
export interface DadosRelatorio {
  dia: string; // "08/12"
  canais: Array<{ nome: string; enviados: number; limite: number | null }>;
  coletadas: number;
  postadas: number;
  cupons: number;
  cuponsTexto: string[];
  erros: Array<{ canal: string; total: number; exemplo: string }>;
  corre: Array<{ quando: string; ok: boolean | null }>;
  top: Array<{ titulo: string; preco: number; desconto_pct: number | null }>;
  filas: Array<{ nome: string; total: number }>;
  /** Canais sem tag da Amazon/etiqueta do ML (cliques e vendas nao separam por canal). */
  semRastreio?: string[];
  /** Vendas que voltaram das lojas hoje, por canal (sub-ID). */
  vendas?: Array<{ canal: string; total: number; comissao: number }>;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function reais(v: number): string {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: semCentavos ? 0 : 2, maximumFractionDigits: semCentavos ? 0 : 2 })
    .format(v)
    .replace(/ /g, " ");
}

/** Alertas do dia: canal sem post, limite batido cedo, muitos erros, corre que nao saiu. */
export function alertasDoDia(d: DadosRelatorio): string[] {
  const a: string[] = [];
  for (const c of d.canais) {
    if (c.enviados === 0) a.push(`${c.nome} não postou nada hoje`);
    else if (c.limite && c.enviados >= c.limite) a.push(`${c.nome} bateu o limite do dia (${c.limite})`);
  }
  for (const e of d.erros) if (e.total >= 3) a.push(`${e.canal}: ${e.total} erros (${e.exemplo})`);
  for (const c of d.corre) if (c.ok === false) a.push(`corre do dia ${c.quando} não saiu`);
  if (d.coletadas > 0 && d.postadas === 0) a.push("nenhuma oferta postada, confere o bot");
  return a;
}

export function textoRelatorio(d: DadosRelatorio): string {
  const linhas: string[] = [`📊 <b>dois pila · resumo de ${esc(d.dia)}</b>`, ""];
  linhas.push(
    `<b>posts</b>: ${d.canais.map((c) => `${esc(c.nome)} ${c.enviados}${c.limite ? `/${c.limite}` : ""}`).join(" · ")}`
  );
  linhas.push(`<b>ofertas</b>: ${d.coletadas} coletadas · ${d.postadas} postadas`);
  linhas.push(`<b>cupons</b>: ${d.cupons}${d.cuponsTexto.length ? ` (${d.cuponsTexto.slice(0, 4).map(esc).join(", ")})` : ""}`);
  if (d.corre.length) linhas.push(`<b>corre do dia</b>: ${d.corre.map((c) => `${esc(c.quando)} ${c.ok === null ? "⏳" : c.ok ? "✅" : "❌"}`).join(" · ")}`);
  if (d.erros.length) linhas.push(`<b>erros</b>: ${d.erros.map((e) => `${esc(e.canal)} ${e.total}`).join(" · ")}`);
  if (d.filas.length) linhas.push(`<b>na fila agora</b>: ${d.filas.map((f) => `${esc(f.nome)} ${f.total}`).join(" · ")}`);
  if (d.top.length) {
    linhas.push("", "<b>melhores do dia</b>");
    d.top.slice(0, 5).forEach((o, i) => {
      const desconto = o.desconto_pct ? ` (-${o.desconto_pct}%)` : "";
      const t = o.titulo.length > 60 ? `${o.titulo.slice(0, 58).trim()}…` : o.titulo;
      linhas.push(`${i + 1}. ${esc(t)} · ${reais(o.preco)}${desconto}`);
    });
  }
  if (d.vendas?.length) {
    linhas.push("", "<b>vendas que voltaram hoje</b>");
    for (const v of d.vendas) linhas.push(`• ${esc(v.canal)}: ${v.total} · comissão ${reais(v.comissao)}`);
  }
  if (d.semRastreio?.length) {
    linhas.push("", `🔎 cliques por canal: falta a tag em ${d.semRastreio.map(esc).join(", ")} (painel › Rastreamento)`);
  }
  const alertas = alertasDoDia(d);
  linhas.push("", alertas.length ? `⚠️ <b>atenção</b>\n${alertas.map((x) => `• ${esc(x)}`).join("\n")}` : "✅ nenhum alerta hoje");
  return linhas.join("\n");
}
