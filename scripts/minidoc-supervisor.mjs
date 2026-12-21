/**
 * Supervisor da linha de producao do minidoc (servicos/minidoc). Chamado pelo vigia a cada 5 min e no boot.
 * - Se ha trabalho na fila (dados/minidoc/fila) e nenhum executor vivo (pulso < 3 min), inicia o worker.py
 *   destacado e sem janela. Queda, travamento ou reinicio do PC: o proximo ciclo retoma de onde parou.
 * - Manda no Telegram operacional os alertas que o executor deixou (so quando a recuperacao automatica falhou).
 * Isolado: qualquer erro aqui so vira log; o bot de ofertas e o vigia seguem normais.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PULSO_MAX_MS = 3 * 60_000;

function lerJson(arq) {
  try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch { return null; }
}

export function precisaExecutor(fila, executor, agora = Date.now()) {
  const temTrabalho = fila.some((j) => j?.estado === "rodando" || (j?.estado === "pendente" && (!j.proxima_tentativa || new Date(j.proxima_tentativa).getTime() <= agora)));
  if (!temTrabalho) return false;
  if (!executor || executor.fim) return true;
  return agora - new Date(executor.pulso).getTime() > PULSO_MAX_MS;
}

function python() {
  const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Programs", "Python", "Python312", "python.exe") : "";
  if (local && fs.existsSync(local)) return [local, []];
  return process.platform === "win32" ? ["py", ["-3.12"]] : ["python3", []];
}

function telegramDoBanco(dadosDir) {
  const db = new DatabaseSync(path.join(dadosDir, "pega-oferta.db"), { readOnly: true });
  try {
    const bot = db.prepare("SELECT token FROM conexoes WHERE tipo = 'telegram' AND ativa = 1 ORDER BY criado_em LIMIT 1").get();
    const cfg = db.prepare("SELECT valor FROM configuracoes WHERE chave = 'operacao_respostas'").get();
    return { token: String(bot?.token || "").trim(), chatId: String(JSON.parse(cfg?.valor || "{}")?.chat_id || "").trim() };
  } finally { db.close(); }
}

async function enviarAlertas(base, dadosDir) {
  const arq = path.join(base, "alertas.jsonl");
  if (!fs.existsSync(arq)) return;
  const linhas = fs.readFileSync(arq, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const pend = linhas.filter((a) => !a.enviado);
  if (!pend.length) return;
  const tg = telegramDoBanco(dadosDir);
  if (!tg.token || !tg.chatId) return;
  for (const a of pend) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: tg.chatId, text: a.resumo ? a.texto : `🎬 minidoc · ${a.texto}` }), signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) a.enviado = true;
    } catch { /* tenta no proximo ciclo */ }
  }
  fs.writeFileSync(arq + ".tmp", linhas.map((l) => JSON.stringify(l)).join("\n") + "\n");
  fs.renameSync(arq + ".tmp", arq);
}

/** Resumo diario (uma vez por dia, depois das 21h): fila, previas prontas, gasto e falhas. Sem novidade, nao manda. */
export function montarResumo(fila, orcamento, aprendizado, hoje) {
  const contar = (e) => fila.filter((j) => j?.estado === e).length;
  const deHoje = (aprendizado || []).filter((a) => String(a.id || "").startsWith(hoje));
  if (!deHoje.length && !contar("falhou") && !contar("parado_orcamento")) return null;
  const linhas = [`📋 minidoc · resumo de ${hoje}`];
  for (const a of deHoje) linhas.push(`• ${a.titulo}: ${a.estado}${a.nota_revisor != null ? `, nota ${a.nota_revisor}` : ""}, ${a.custo_creditos ?? "?"} créditos`);
  linhas.push(`fila: ${contar("pendente")} pendente(s), ${contar("rodando")} rodando, ${contar("falhou")} falha(s), ${contar("parado_orcamento")} parada(s) por orçamento`);
  if (orcamento) linhas.push(`créditos elevenlabs no ciclo: ${orcamento.gasto} de ${orcamento.limite_aprovado ?? orcamento.limite_creditos}`);
  linhas.push("prévias ficam em dados/noticias/previas. nada foi publicado.");
  return linhas.join("\n");
}

export async function supervisionarMinidoc(raiz = process.cwd()) {
  const dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados");
  const base = path.join(dadosDir, "minidoc");
  const filaDir = path.join(base, "fila");
  if (!fs.existsSync(filaDir)) return { acao: "nada", motivo: "sem fila" };
  const fila = fs.readdirSync(filaDir).filter((f) => f.endsWith(".json")).map((f) => lerJson(path.join(filaDir, f)));
  const executor = lerJson(path.join(base, "executor.json"));
  let acao = "nada";
  if (precisaExecutor(fila, executor)) {
    const [exe, pre] = python();
    const filho = spawn(exe, [...pre, path.join(raiz, "servicos", "minidoc", "worker.py")], {
      cwd: raiz, detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    filho.unref();
    acao = `executor iniciado (pid ${filho.pid})`;
  }
  try {
    const agora = new Date(); const hoje = agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const hora = Number(agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }));
    const marca = path.join(base, "resumo-enviado.txt");
    if (hora >= 21 && (fs.existsSync(marca) ? fs.readFileSync(marca, "utf8").trim() : "") !== hoje) {
      const txt = montarResumo(fila, lerJson(path.join(dadosDir, "biblioteca-audiovisual", "orcamento.json")), lerJson(path.join(base, "aprendizado.json")), hoje);
      if (txt) {
        fs.appendFileSync(path.join(base, "alertas.jsonl"), JSON.stringify({ em: agora.toISOString(), texto: txt, enviado: false, resumo: true }) + "\n");
      }
      fs.writeFileSync(marca, hoje);
    }
  } catch (err) { console.error("[minidoc] resumo:", err instanceof Error ? err.message : String(err)); }
  try { await enviarAlertas(base, dadosDir); } catch (err) { console.error("[minidoc] alertas:", err instanceof Error ? err.message : String(err)); }
  if (acao !== "nada") console.log(`[minidoc] ${acao}`);
  return { acao };
}
