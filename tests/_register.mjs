/**
 * Hook ESM sincrono somente para testes (`node --test`).
 * Resolve imports sem extensao (./db -> ./db.ts), alias @/ -> src/, .tsx (via TypeScript)
 * e stubs de next/headers e next/og sem alterar o codigo de producao.
 */
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const raiz = process.cwd();
const STUB_NEXT_HEADERS =
  "data:text/javascript,export async function cookies(){throw new Error('cookies() fora de request');} export async function headers(){return new Headers();}";
const STUB_NEXT_OG =
  "data:text/javascript,export class ImageResponse extends Response { constructor(){ super(new Uint8Array()); } }";

function tentarComExtensao(caminhoBase) {
  for (const ext of [".ts", ".tsx", ".mts", ".js", ".mjs"]) {
    if (fs.existsSync(caminhoBase + ext)) return caminhoBase + ext;
  }
  for (const idx of ["index.ts", "index.tsx", "index.js", "index.mjs"]) {
    const p = path.join(caminhoBase, idx);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/headers") return { url: STUB_NEXT_HEADERS, shortCircuit: true };
    if (specifier === "next/og") return { url: STUB_NEXT_OG, shortCircuit: true };
    if (specifier === "next/server") {
      return { url: pathToFileURL(path.join(raiz, "node_modules", "next", "server.js")).href, shortCircuit: true };
    }

    if (specifier.startsWith("@/")) {
      const base = path.join(raiz, "src", specifier.slice(2));
      const achado = fs.existsSync(base) && fs.statSync(base).isFile() ? base : tentarComExtensao(base);
      if (achado) return { url: pathToFileURL(achado).href, shortCircuit: true };
    }

    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const dirPai = path.dirname(fileURLToPath(context.parentURL));
      const alvo = path.resolve(dirPai, specifier);
      if (!fs.existsSync(alvo) || fs.statSync(alvo).isDirectory()) {
        const achado = tentarComExtensao(alvo);
        if (achado) return { url: pathToFileURL(achado).href, shortCircuit: true };
      }
    }

    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".tsx")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      const out = ts.transpileModule(source, {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      });
      return { format: "module", source: out.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
