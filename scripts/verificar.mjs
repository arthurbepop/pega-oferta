/**
 * Verificacao unica do pega-oferta:
 *   1. Typecheck da aplicacao Next.js (raiz)
 *   2. Typecheck do servico WhatsApp (servicos/whatsapp)
 *   3. Suite completa de testes (npm test)
 *   4. Build de producao (next build) — pulado automaticamente se o servidor estiver ativo na porta 3000,
 *      para nao corromper .next/ em uso (use --forcar-build para forcar, ou --sem-build para pular sempre).
 */
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";

const raiz = process.cwd();
const semBuild = process.argv.includes("--sem-build");
const forcarBuild = process.argv.includes("--forcar-build");
const isWin = process.platform === "win32";

function portaEmUso(porta, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const s = net.createConnection({ port: porta, host });
    s.setTimeout(600);
    s.once("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.once("timeout", () => {
      s.destroy();
      resolve(false);
    });
    s.once("error", () => {
      s.destroy();
      resolve(false);
    });
  });
}

function rodar(nome, comando, args, cwd = raiz) {
  const inicio = Date.now();
  console.log(`\n==> [verificar] ${nome}`);
  const r = isWin
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", `${comando} ${args.join(" ")}`], { cwd, stdio: "inherit" })
    : spawnSync(comando, args, { cwd, stdio: "inherit" });
  const ms = Date.now() - inicio;
  if (r.status !== 0) {
    console.error(`\n[verificar] FALHOU em "${nome}" (codigo ${r.status ?? 1}, ${ms}ms).`);
    process.exit(r.status ?? 1);
  }
  console.log(`[verificar] OK: ${nome} (${ms}ms)`);
}

rodar("Typecheck raiz (tsc --noEmit)", "npm", ["run", "typecheck"], raiz);
rodar("Typecheck WhatsApp (tsc --noEmit)", "npm", ["run", "typecheck"], path.join(raiz, "servicos", "whatsapp"));
rodar("Testes automatizados (npm test)", "npm", ["test"], raiz);

if (semBuild) {
  console.log("\n==> [verificar] Build pulado (--sem-build).");
} else {
  const servidorAtivo = await portaEmUso(3000);
  if (servidorAtivo && !forcarBuild) {
    console.log(
      "\n==> [verificar] AVISO: servidor ativo em 127.0.0.1:3000 — pulando `next build` para nao sobrescrever `.next/` em uso."
    );
    console.log("    Para validar o build completo, pare o bot na janela combinada ou rode: npm run verificar -- --forcar-build");
  } else {
    rodar("Build de producao (next build)", "npm", ["run", "build"], raiz);
  }
}

console.log("\n[verificar] TUDO VERDE.");
