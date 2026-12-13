/**
 * Tarefas agendadas sem janela: o bot, o vigia (a cada 5 min) e o backup rodavam em cmd.exe
 * visivel, e cada execucao abria uma janela no meio da tela. Aqui a acao de cada tarefa passa a
 * ser `conhost.exe --headless cmd.exe <mesmos argumentos>`: roda igual, sem janela.
 *
 * Chamado pelo vigia. Faz uma vez so (dados/janelas-ocultas.json) e antes testa se o
 * conhost --headless funciona neste Windows; se nao funcionar, nao mexe em nada.
 * Nao precisa de administrador: as tarefas sao do proprio usuario.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TAREFAS = ["PegaOferta-Vigia", "PegaOferta-BackupDiario", "PegaOferta-Bot"];
export const ARQUIVO_ESTADO = "janelas-ocultas.json";
const MAX_TENTATIVAS = 3;

/** Script PowerShell (puro, testavel). Saida: uma linha "<tarefa>:<resultado>" por tarefa. */
export function scriptOcultar(tarefas = TAREFAS) {
  const lista = tarefas.map((t) => `'${t.replace(/'/g, "")}'`).join(",");
  return [
    "$ErrorActionPreference = 'Stop'",
    "$teste = Join-Path $env:TEMP ('pega-headless-' + [guid]::NewGuid().ToString('N') + '.txt')",
    "Start-Process -FilePath 'conhost.exe' -ArgumentList @('--headless', 'cmd.exe', '/d', '/c', ('echo ok>\"' + $teste + '\"')) -WindowStyle Hidden",
    "for ($i = 0; $i -lt 20 -and -not (Test-Path $teste); $i++) { Start-Sleep -Milliseconds 250 }",
    "if (-not (Test-Path $teste)) { 'SEM_HEADLESS'; exit 3 }",
    "Remove-Item $teste -ErrorAction SilentlyContinue",
    `foreach ($n in @(${lista})) {`,
    "  $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue",
    "  if (-not $t) { \"${n}:ausente\"; continue }",
    "  $a = $t.Actions[0]",
    "  if ($a.Execute -ieq 'conhost.exe') { \"${n}:ja\"; continue }",
    "  if ($a.Execute -ine 'cmd.exe') { \"${n}:outro\"; continue }",
    "  try {",
    "    $nova = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless cmd.exe ' + $a.Arguments) -WorkingDirectory $a.WorkingDirectory",
    "    Set-ScheduledTask -TaskName $n -Action $nova | Out-Null",
    "    \"${n}:ok\"",
    "  } catch { \"${n}:erro \" + $_.Exception.Message }",
    "}",
  ].join("\n");
}

/** Le a saida do PowerShell: terminou quando nenhuma tarefa ficou com erro. */
export function interpretarSaida(saida) {
  const linhas = String(saida || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.includes("SEM_HEADLESS")) return { concluido: true, mudou: false, resumo: "conhost --headless indisponivel; tarefas mantidas" };
  const resultados = linhas.filter((l) => /^PegaOferta-[\w-]+:/.test(l));
  const erros = resultados.filter((l) => /:erro/.test(l));
  return {
    concluido: resultados.length > 0 && erros.length === 0,
    mudou: resultados.some((l) => l.endsWith(":ok")),
    resumo: resultados.join(" | ") || "sem resposta do PowerShell",
  };
}

export function ocultarJanelas({
  raiz = process.cwd(),
  dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados"),
  plataforma = process.platform,
  executar = spawnSync,
  log = (m) => console.log(`[${new Date().toISOString()}] [janelas] ${m}`),
} = {}) {
  if (plataforma !== "win32") return { acao: "nada", motivo: "so no Windows" };
  const estadoPath = path.join(dadosDir, ARQUIVO_ESTADO);
  let estado = {};
  try {
    estado = JSON.parse(fs.readFileSync(estadoPath, "utf8"));
  } catch {
    estado = {};
  }
  if (estado.concluido) return { acao: "nada", motivo: "ja feito" };
  if ((estado.tentativas || 0) >= MAX_TENTATIVAS) return { acao: "nada", motivo: "desistiu" };

  const r = executar("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-Command", scriptOcultar()], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
  });
  const res = interpretarSaida(`${r.stdout || ""}\n${r.stderr || ""}`);
  const novo = { concluido: res.concluido, tentativas: (estado.tentativas || 0) + 1, resumo: res.resumo, em: new Date().toISOString() };
  fs.writeFileSync(estadoPath, JSON.stringify(novo, null, 2), "utf8");
  log(res.resumo);
  return { acao: res.mudou ? "ocultou" : "nada", motivo: res.resumo };
}

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) ocultarJanelas();
