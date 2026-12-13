import fs from "node:fs";
import path from "node:path";

/** Navegadores baseados no Chromium que o pega sabe usar (o Playwright controla todos). */
const CANAIS = ["chrome", "msedge", "brave"] as const;

const WINDOWS: Record<string, { subpasta: string; exe: string }> = {
  chrome: { subpasta: "Google/Chrome/Application", exe: "chrome.exe" },
  msedge: { subpasta: "Microsoft/Edge/Application", exe: "msedge.exe" },
  brave: { subpasta: "BraveSoftware/Brave-Browser/Application", exe: "brave.exe" },
};

/** Caminhos possiveis de um navegador neste sistema (puro, testavel). */
export function caminhosDoNavegador(canal: string, plataforma: string = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  const w = WINDOWS[canal];
  if (!w) return [];
  if (plataforma === "win32") {
    // Fork: as variaveis podem faltar em tarefa agendada; os caminhos padrao entram de reserva
    const bases = [
      env.ProgramFiles,
      env["ProgramFiles(x86)"],
      env.LOCALAPPDATA,
      "C:\\Program Files",
      "C:\\Program Files (x86)",
      env.USERPROFILE ? path.win32.join(env.USERPROFILE, "AppData", "Local") : "",
    ].filter((b): b is string => Boolean(b));
    return [
      ...new Set([
        ...bases.map((base) => path.win32.join(base, ...w.subpasta.split("/"), w.exe)),
        ...(env.PATH || env.Path || "").split(";").filter(Boolean).map((base) => path.win32.join(base, w.exe)),
      ]),
    ];
  }
  if (plataforma === "darwin") {
    const nome = { chrome: "Google Chrome", msedge: "Microsoft Edge", brave: "Brave Browser" }[canal]!;
    return [`/Applications/${nome}.app/Contents/MacOS/${nome}`];
  }
  return {
    chrome: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"],
    msedge: ["/usr/bin/microsoft-edge", "/opt/microsoft/msedge/msedge"],
    brave: ["/usr/bin/brave-browser", "/opt/brave.com/brave/brave"],
  }[canal]!;
}

/**
 * Caminho do Chrome, Edge ou Brave instalado no computador que roda o pega.
 * PEGA_NAVEGADOR (caminho do executavel) passa na frente de tudo.
 */
export function localizarNavegador(canalPreferido?: string): string {
  const fixo = (process.env.PEGA_NAVEGADOR || "").trim();
  if (fixo && fs.existsSync(fixo)) return fixo;
  const canais = canalPreferido ? [canalPreferido] : [...CANAIS];
  const tentados = canais.flatMap((c) => caminhosDoNavegador(c));
  const executavel = tentados.find((arquivo) => {
    try {
      return fs.existsSync(arquivo);
    } catch {
      return false;
    }
  });
  if (!executavel) throw new Error(`Google Chrome, Microsoft Edge ou Brave não encontrado (procurado em ${tentados.length} lugares).`);
  return executavel;
}
