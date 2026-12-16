// Visual do terminal do dois pila: banner, passos do reiniciar-bot.cmd e formatacao dos logs ao vivo.
// Uso pelo cmd: node scripts/visual.mjs banner | passo <n> <texto> | ok | falha | pronto | rodando
import path from "node:path";
import { pathToFileURL } from "node:url";

const rgb = (r, g, b) => `\x1b[38;2;${r};${g};${b}m`;
const R = "\x1b[0m";
const B = "\x1b[1m";
const AZUL = rgb(37, 99, 235);
const AZUL_CLARO = rgb(96, 165, 250);
const AMARELO = rgb(250, 204, 21);
const LARANJA = rgb(251, 146, 60);
const VERDE = rgb(34, 197, 94);
const VERMELHO = rgb(239, 68, 68);
const BRANCO = rgb(241, 245, 249);
const CINZA = rgb(100, 116, 139);
const CINZA_ESCURO = rgb(51, 65, 85);

const escrever = (s) => process.stdout.write(s);
const visivel = (s) => s.replace(/\x1b\[[0-9;]*m/g, "").length;

/* ───────────────────────── banner ───────────────────────── */

// fonte propria, minuscula como a marca: 7 linhas (2 de haste, 4 de corpo, 1 de descendente)
const FONTE = {
  d: ["   ##", "   ##", " ####", "## ##", "## ##", " ####", "     "],
  o: ["     ", "     ", " ### ", "## ##", "## ##", " ### ", "     "],
  i: ["##", "  ", "##", "##", "##", "##", "  "],
  s: ["     ", "     ", " ####", "###  ", "  ###", "#### ", "     "],
  p: ["     ", "     ", "#### ", "## ##", "## ##", "#### ", "##   "],
  l: ["##", "##", "##", "##", "##", "##", "  "],
  a: ["     ", "     ", " ####", "## ##", "## ##", " ####", "     "],
  " ": ["   ", "   ", "   ", "   ", "   ", "   ", "   "],
};

function palavra(texto) {
  const linhas = Array.from({ length: 7 }, () => "");
  for (const ch of texto) {
    const g = FONTE[ch];
    for (let i = 0; i < 7; i++) linhas[i] += g[i] + " ";
  }
  return linhas;
}

// degrade azul-escuro -> azul-claro da esquerda para a direita
function pintarGradiente(linha, largura) {
  let out = "";
  for (let x = 0; x < linha.length; x++) {
    const t = largura > 1 ? x / (largura - 1) : 0;
    const r = Math.round(37 + (125 - 37) * t);
    const g = Math.round(99 + (190 - 99) * t);
    const b = Math.round(235 + (252 - 235) * t);
    const c = linha[x];
    if (c === "#") out += rgb(r, g, b) + "█";
    else if (c === "s") out += CINZA_ESCURO + "▒";
    else out += " ";
  }
  return out + R;
}

// sombra: projeta cada bloco uma coluna para a direita e uma linha para baixo
function comSombra(linhas) {
  const alt = linhas.length + 1;
  const larg = Math.max(...linhas.map((l) => l.length)) + 1;
  const grade = Array.from({ length: alt }, () => Array(larg).fill(" "));
  linhas.forEach((l, y) => [...l].forEach((c, x) => c === "#" && (grade[y + 1][x + 1] = "s")));
  linhas.forEach((l, y) => [...l].forEach((c, x) => c === "#" && (grade[y][x] = "#")));
  return grade.map((l) => l.join(""));
}

// Pilinha: a etiqueta azul com o "2", furo e cordinha amarela
const ETIQUETA = [
  "        BBBBBBBBBBBBBB",
  "      BBBBBBBBBBBBBBBB",
  "    BBBBBBBBB2222BBBBB",
  "~~ BBBooBBBBBBBB22BBBB",
  "  ~BBBooBBBBBB22BBBBBB",
  "    BBBBBBBBB22BBBBBBB",
  "      BBBBBBB22222BBBB",
  "        BBBBBBBBBBBBBB",
];

function pintarEtiqueta(linha) {
  let out = "";
  for (const c of linha) {
    if (c === "B") out += AZUL + "█";
    else if (c === "2") out += BRANCO + "█";
    else if (c === "o") out += "\x1b[38;2;15;23;42m█";
    else if (c === "~") out += AMARELO + "∿";
    else out += " ";
  }
  return out + R;
}

export function banner() {
  const marca = comSombra(palavra("dois pila"));
  const largMarca = Math.max(...marca.map((l) => l.length));
  const linhas = [];
  for (let i = 0; i < ETIQUETA.length; i++) {
    const esq = pintarEtiqueta(ETIQUETA[i]);
    const dir = marca[i] ? pintarGradiente(marca[i], largMarca) : "";
    linhas.push(`  ${esq}    ${dir}`);
  }
  const brilho = `${AMARELO}✦${R}`;
  const sub =
    `${CINZA}cada pila conferido${R}  ${CINZA_ESCURO}│${R}  ` +
    `${AZUL_CLARO}tech${R} ${CINZA_ESCURO}·${R} ${AZUL_CLARO}perfumes${R} ${CINZA_ESCURO}·${R} ${AZUL_CLARO}acessórios${R}`;
  const largura = 30 + largMarca;
  escrever("\n");
  escrever(`  ${" ".repeat(largura - 4)}${brilho}\n`);
  for (const l of linhas) escrever(l + "\n");
  escrever(`  ${" ".repeat(26)}${sub}\n`);
  escrever(`  ${CINZA_ESCURO}${"─".repeat(largura)}${R}\n\n`);
}

/* ───────────────────────── passos do cmd ───────────────────────── */

const LARGURA_PASSO = 48;

export function passo(n, texto) {
  const rotulo = `${AZUL}${B}◆${R} ${CINZA}${n}/5${R}  ${BRANCO}${texto}${R} `;
  const pontos = Math.max(2, LARGURA_PASSO - visivel(rotulo));
  escrever(`  ${rotulo}${CINZA_ESCURO}${"·".repeat(pontos)}${R} `);
}

export const ok = () => escrever(`${VERDE}${B}✓ ok${R}\n`);
export const falha = () => escrever(`${VERMELHO}${B}✗ falhou${R}\n`);

export function pronto() {
  const L = 52;
  const linha = (conteudo) => {
    const pad = Math.max(0, L - visivel(conteudo));
    return `  ${VERDE}│${R} ${conteudo}${" ".repeat(pad)}${VERDE}│${R}\n`;
  };
  escrever("\n");
  escrever(`  ${VERDE}╭${"─".repeat(L + 1)}╮${R}\n`);
  escrever(linha(`${VERDE}${B}●  tudo no ar${R}`));
  escrever(linha(""));
  escrever(linha(`${CINZA}painel  ${R}  ${AZUL_CLARO}http://127.0.0.1:3000${R}`));
  escrever(linha(`${CINZA}túnel   ${R}  ${BRANCO}doispila${R} ${CINZA}(escondido)${R}`));
  escrever(linha(`${CINZA}coleta  ${R}  ${BRANCO}a cada 20 s${R}`));
  escrever(linha(""));
  escrever(linha(`${CINZA_ESCURO}pode minimizar esta janela${R}`));
  escrever(`  ${VERDE}╰${"─".repeat(L + 1)}╯${R}\n\n`);
  escrever(`  ${AZUL}${B}▌${R} ${BRANCO}${B}ao vivo${R}\n\n`);
}

/* ───────────────────────── logs ao vivo ───────────────────────── */

const TAGS = {
  coleta: { cor: VERDE, icone: "◆" },
  piloto: { cor: CINZA, icone: "◇" },
  whatsapp: { cor: rgb(37, 211, 102), icone: "●" },
  telegram: { cor: rgb(56, 189, 248), icone: "●" },
  painel: { cor: AZUL_CLARO, icone: "▲" },
  envio: { cor: AMARELO, icone: "➜" },
  preço: { cor: LARANJA, icone: "$" },
  bot: { cor: AZUL, icone: "◆" },
};

const IGNORAR = [
  /DeprecationWarning/,
  /^\(Use `node --trace-deprecation/,
  /^\s*▲ Next\.js/,
  /^\s*- (Local|Network|Environments?):/,
  /^\s*✓ Starting/,
  /^\[tudo\] Subindo/,
  /^\s*$/,
  /^>\s/,
];

function hora() {
  return new Date().toLocaleTimeString("pt-BR", { hour12: false });
}

function nivel(texto) {
  texto = texto.replace(/\b0 (alertas?|erros?|falhas?)\b/gi, "");
  if (/\b(erro|error|falha|falhou|failed|exception|fora do ar|caiu)\b/i.test(texto)) return "erro";
  if (/\b(aviso|warn|warning|alerta|tentando|retry|reconect)/i.test(texto)) return "aviso";
  return "info";
}

function tagDe(prefixo, origem) {
  const p = (prefixo || "").toLowerCase();
  if (p.startsWith("coletor")) return "coleta";
  if (p.startsWith("piloto")) return "piloto";
  if (p.includes("whatsapp")) return "whatsapp";
  if (p.includes("telegram")) return "telegram";
  if (p.includes("envio") || p.includes("disparo")) return "envio";
  if (p.includes("preco") || p.includes("preço") || p.includes("monitor")) return "preço";
  if (p) return p.slice(0, 9);
  if (origem === "web") return "painel";
  if (origem === "whatsapp") return "whatsapp";
  return "bot";
}

function reescrever(tag, msg) {
  let m;
  if (tag === "coleta" && (m = msg.match(/\+(\d+) novas ofertas \((\d+) duplicadas/))) {
    const n = Number(m[1]);
    return `${BRANCO}${B}+${n}${R} ${BRANCO}${n === 1 ? "oferta nova" : "ofertas novas"}${R} ${CINZA}· ${m[2]} repetidas barradas${R}`;
  }
  if (tag === "piloto" && /Ciclo conclu/i.test(msg)) {
    return `${CINZA}ciclo ok · ${msg.replace(/^.*Ciclo conclu[ií]do:\s*/i, "").replace(/\s*\|\s*/g, " · ")}${R}`;
  }
  if (tag === "whatsapp" && (m = msg.match(/conectado:\s*(\S+)/))) {
    return `${VERDE}${B}conectado${R} ${CINZA}· ${m[1]}${R}`;
  }
  if (tag === "whatsapp" && /ouvindo em/.test(msg)) return `${BRANCO}serviço pronto${R} ${CINZA}· porta 4320${R}`;
  if (tag === "whatsapp" && /sessao encontrada/.test(msg)) return `${BRANCO}sessão encontrada, reconectando${R}`;
  if (tag === "painel" && (m = msg.match(/Ready in (.+)$/))) {
    return `${VERDE}${B}no ar${R} ${CINZA}· pronto em ${m[1].replace(".", ",")}${R}`;
  }
  return null;
}

export function formatarLinha(bruta, origem = "") {
  const linha = bruta.replace(/\r$/, "");
  if (IGNORAR.some((r) => r.test(linha))) return null;
  const m = linha.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
  const prefixo = m ? m[1].split(":")[0] : "";
  const msg = (m ? m[2] : linha.replace(/^\s*[✓✔]\s*/, "")).trim();
  const tag = tagDe(prefixo, origem);
  const estilo = TAGS[tag] || { cor: AZUL_CLARO, icone: "•" };
  const nv = nivel(msg);
  const cor = nv === "erro" ? VERMELHO : nv === "aviso" ? AMARELO : estilo.cor;
  const icone = nv === "erro" ? "✗" : nv === "aviso" ? "!" : estilo.icone;
  const corpo =
    reescrever(tag, msg) ??
    (nv === "erro" ? `${VERMELHO}${msg}${R}` : nv === "aviso" ? `${AMARELO}${msg}${R}` : `${BRANCO}${msg}${R}`);
  return `  ${CINZA_ESCURO}${hora()}${R}  ${cor}${icone}${R} ${cor}${B}${tag.padEnd(9)}${R} ${corpo}`;
}

/* ───────────────────────── CLI ───────────────────────── */

const ehPrincipal = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (ehPrincipal) {
  const [cmd, ...resto] = process.argv.slice(2);
  if (cmd === "banner") banner();
  else if (cmd === "passo") passo(resto[0], resto.slice(1).join(" "));
  else if (cmd === "ok") ok();
  else if (cmd === "falha") falha();
  else if (cmd === "pronto") pronto();
}
