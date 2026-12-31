// Central ao vivo do dois pila no terminal.
// Tela cheia que se redesenha a cada segundo: Pilinha animado, letreiro do pregão de ofertas,
// sinais vitais, contagem da proxima garimpada, cotas do dia, placar, seguidores e eventos.
// So le dados (banco em modo leitura e /status dos servicos); nao muda nada no bot.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { desenharCena } from "./cena-terminal.mjs";
import { central, modoDigitado } from "./central-terminal.mjs";

/* ═══════════════════════ cores e utilitarios ═══════════════════════ */

const rgb = (r, g, b) => `\x1b[38;2;${r};${g};${b}m`;
const fundo = (r, g, b) => `\x1b[48;2;${r};${g};${b}m`;
const R = "\x1b[0m";
const N = "\x1b[1m";
const C = {
  azul: rgb(37, 99, 235),
  azulClaro: rgb(96, 165, 250),
  ciano: rgb(125, 211, 252),
  amarelo: rgb(250, 204, 21),
  laranja: rgb(251, 146, 60),
  verde: rgb(34, 197, 94),
  verdeWa: rgb(37, 211, 102),
  vermelho: rgb(239, 68, 68),
  rosa: rgb(244, 114, 182),
  branco: rgb(241, 245, 249),
  cinza: rgb(148, 163, 184),
  cinzaMedio: rgb(100, 116, 139),
  cinzaEscuro: rgb(51, 65, 85),
  quase: rgb(30, 41, 59),
};

const SEM_ANSI = /\x1b\[[0-9;]*m/g;
const largura = (s) => [...s.replace(SEM_ANSI, "")].length;
const ajustar = (s, w) => {
  const v = largura(s);
  if (v <= w) return s + " ".repeat(w - v);
  // corta respeitando as cores
  let out = "";
  let vis = 0;
  for (const parte of s.split(/(\x1b\[[0-9;]*m)/)) {
    if (parte.startsWith("\x1b[")) out += parte;
    else
      for (const ch of parte) {
        if (vis >= w - 1) break;
        out += ch;
        vis++;
      }
  }
  return out + "…" + R;
};
const centro = (s, w) => {
  const v = largura(s);
  const e = Math.max(0, Math.floor((w - v) / 2));
  return ajustar(" ".repeat(e) + s, w);
};
const reais = (v) => (v == null ? "" : `R$ ${Math.round(v).toLocaleString("pt-BR")}`);
const mil = (n) => (n == null ? "—" : n.toLocaleString("pt-BR"));
const duracao = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}`;
  if (m > 0) return `${m}min ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
};

// mistura duas cores (0..1)
function misturar(a, b, t) {
  return a.map((x, i) => Math.round(x + (b[i] - x) * t));
}

// barra com 8 subdivisoes por celula e degrade
const BLOCOS = [" ", "▏", "▎", "▍", "▌", "▋", "▊", "▉", "█"];
function barra(frac, w, cores = [[37, 99, 235], [125, 211, 252]], trilho = true) {
  const f = Math.max(0, Math.min(1, frac || 0));
  const total = f * w;
  const cheias = Math.floor(total);
  const resto = Math.round((total - cheias) * 8);
  let out = "";
  for (let i = 0; i < w; i++) {
    const t = w > 1 ? i / (w - 1) : 0;
    const cor = rgb(...misturar(cores[0], cores[cores.length - 1], t));
    if (i < cheias) out += cor + "█";
    else if (i === cheias && resto > 0) out += cor + BLOCOS[resto];
    else out += trilho ? C.quase + "━" : " ";
  }
  return out + R;
}

// grafico de linha minusculo
const FAISCA = "▁▂▃▄▅▆▇█";
function faisca(valores) {
  const max = Math.max(1, ...valores);
  return valores
    .map((v, i) => {
      const t = i / Math.max(1, valores.length - 1);
      const cor = rgb(...misturar([37, 99, 235], [250, 204, 21], t));
      return cor + (v === 0 ? C.quase + "▁" : FAISCA[Math.min(7, Math.round((v / max) * 7))]);
    })
    .join("") + R;
}

/* ═══════════════════════ arte ═══════════════════════ */

// ── pixel art em meio-bloco: cada caractere guarda 2 pixels (cima/baixo) ──
function pixels(grade, paleta) {
  const out = [];
  for (let y = 0; y < grade.length; y += 2) {
    let linha = "";
    const cima = grade[y];
    const baixo = grade[y + 1] || "";
    for (let x = 0; x < cima.length; x++) {
      const a = paleta[cima[x]];
      const b = paleta[baixo[x]];
      if (!a && !b) linha += R + " ";
      else if (a && !b) linha += R + rgb(...a) + "▀";
      else if (!a && b) linha += R + rgb(...b) + "▄";
      else linha += rgb(...a) + fundo(...b) + "▀";
    }
    out.push(linha + R);
  }
  return out;
}

// Pilinha: etiqueta de preco azul com o "2" branco, furo, brilho e cordinha que balanca
const DOIS = [
  ".WWWWWW.",
  "WWWWWWWW",
  "WW....WW",
  "......WW",
  ".....WWW",
  "...WWWW.",
  "..WWW...",
  ".WWW....",
  "WWW.....",
  "WWWWWWWW",
  "WWWWWWWW",
];
function gradePilinha(quadro, piscando) {
  const W = 34;
  const H = 16;
  const g = Array.from({ length: H }, () => Array(W).fill("."));
  const meio = 7.5;
  for (let y = 0; y < H; y++) {
    const esq = 6 + Math.round(Math.abs(y - meio) * 0.95);
    const cantoDir = y === 0 || y === H - 1 ? W - 3 : y === 1 || y === H - 2 ? W - 2 : W - 1;
    for (let x = esq; x <= cantoDir; x++) g[y][x] = "B";
    if (y === 0 || y === 1) for (let x = esq; x <= cantoDir; x++) g[y][x] = y === 0 ? "L" : g[y][x];
    g[y][esq] = "L";
    g[y][cantoDir] = "D";
    if (y === H - 1) for (let x = esq; x <= cantoDir; x++) g[y][x] = "D";
  }
  // furo
  for (const [x, y] of [[11, 7], [12, 7], [11, 8], [12, 8]]) g[y][x] = "h";
  g[6][11] = "D";
  g[6][12] = "D";
  // o 2
  DOIS.forEach((l, y) => [...l].forEach((c, x) => c === "W" && (g[y + 2][x + 18] = piscando && y < 2 ? "A" : "W")));
  // brilho
  g[2][30] = "S";
  g[3][31] = "S";
  // cordinha: onda que muda a cada quadro
  const onda = [
    [7, 8, 8, 7, 6, 6, 7, 8, 8, 7, 6],
    [8, 8, 7, 6, 6, 7, 8, 8, 7, 6, 6],
    [8, 7, 6, 6, 7, 8, 8, 7, 6, 6, 7],
  ][quadro % 3];
  for (let x = 0; x < 11; x++) {
    const y = onda[x];
    if (x < 10 || g[y][x] === ".") g[y][x] = "Y";
  }
  return g.map((l) => l.join(""));
}
const PALETA_PILINHA = {
  B: [37, 99, 235],
  L: [96, 165, 250],
  D: [29, 78, 216],
  W: [248, 250, 252],
  A: [250, 204, 21],
  h: [12, 12, 14],
  S: [219, 234, 254],
  Y: [250, 204, 21],
};
const pintarPilinha = (quadro, piscando) => pixels(gradePilinha(quadro, piscando), PALETA_PILINHA);

// "dois pila" em fonte propria, minuscula e encorpada (10 pixels = 5 linhas)
const FONTE_PX = {
  d: ["....WW", "....WW", "....WW", ".WWWWW", "WW..WW", "WW..WW", "WW..WW", ".WWWWW", "......", "......"],
  o: ["......", "......", "......", ".WWWW.", "WW..WW", "WW..WW", "WW..WW", ".WWWW.", "......", "......"],
  i: ["..", "WW", "..", "WW", "WW", "WW", "WW", "WW", "..", ".."],
  s: [".....", ".....", ".....", ".WWWW", "WW...", ".WWW.", "...WW", "WWWW.", ".....", "....."],
  p: ["......", "......", "......", "WWWWW.", "WW..WW", "WW..WW", "WW..WW", "WWWWW.", "WW....", "WW...."],
  l: ["WW", "WW", "WW", "WW", "WW", "WW", "WW", "WW", "..", ".."],
  a: ["......", "......", "......", ".WWWW.", "....WW", ".WWWWW", "WW..WW", ".WWWWW", "......", "......"],
  " ": ["...", "...", "...", "...", "...", "...", "...", "...", "...", "..."],
};
function marca(texto, t) {
  const linhas = Array.from({ length: 10 }, () => "");
  for (const ch of texto) FONTE_PX[ch].forEach((p, i) => (linhas[i] += p + "."));
  const larg = linhas[0].length;
  // cada coluna ganha uma cor: degrade azul + um brilho que atravessa a palavra
  const paleta = {};
  const grade = linhas.map((l) =>
    [...l]
      .map((c, x) => {
        if (c !== "W") return ".";
        const base = misturar([37, 99, 235], [125, 211, 252], x / larg);
        const onda = Math.max(0, 1 - Math.abs(x - ((t / 40) % (larg + 40)) + 20) / 6);
        const cor = misturar(base, [255, 255, 255], onda * 0.85);
        const k = String.fromCharCode(0x100 + x);
        paleta[k] = cor;
        return k;
      })
      .join("")
  );
  return pixels(grade, paleta);
}

/* ═══════════════════════ dados ═══════════════════════ */

const MARCO_ZERO = new Date("2026-12-07T10:00:00-03:00"); // dia em que o bot entrou no ar
const LIMITES = { whatsapp: 80, telegram: 60, x: 30 };

function inicioDoDiaSP(agora = new Date()) {
  const sp = new Date(agora.getTime() - 3 * 3600_000);
  sp.setUTCHours(0, 0, 0, 0);
  return new Date(sp.getTime() + 3 * 3600_000);
}

function abrirBanco(raiz) {
  try {
    process.removeAllListeners("warning");
    process.on("warning", () => {});
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
    const dir = process.env.PEGA_DADOS_DIR || path.join(raiz, "dados");
    return new DatabaseSync(path.join(dir, "pega-oferta.db"), { readOnly: true });
  } catch {
    return null;
  }
}

function lerConfig(db, chave, padrao) {
  try {
    const r = db.prepare("select valor from configuracoes where chave = ?").get(chave);
    return r?.valor ?? padrao;
  } catch {
    return padrao;
  }
}

function canalBonito(canal, destino) {
  if (canal === "telegram") return "telegram";
  if (canal === "buffer") return "x";
  if (canal?.startsWith("whatsapp")) return destino === "120363431246298694@g.us" ? "perfumes" : "whatsapp";
  return canal || "?";
}

/* ═══════════════════════ estado ═══════════════════════ */

/** `soTela`: a janela so mostra um bot que roda em outro processo; a contagem da coleta vem do banco. */
export function criarPainel({ raiz, appUrl, segredo, soTela = false }) {
  const iniciadoEm = Date.now();
  const arquivoEstado = path.join(process.env.PEGA_DADOS_DIR || path.join(raiz, "dados"), "terminal-estado.json");
  let db = null;
  let tentouBanco = 0;

  const est = {
    proximaColeta: Date.now() + 6_000,
    coletando: false,
    ultimaColeta: null,
    vitais: {
      painel: { ok: null, quando: 0 },
      whatsapp: { ok: null, quando: 0, numero: "" },
      telegram: { ok: null, quando: 0 },
      tunel: { ok: null, quando: 0 },
    },
    hoje: { fila: 0, economia: 0, garimpadas: 0, enviadas: 0, descartadas: 0, cliques: 0, bugs: 0, porCanal: {}, cliquesHora: [] },
    letreiro: [],
    seguidores: { telegram: null, whatsapp: null, perfumes: null, base: {} },
    eventos: [],
    alerta: null, // { texto, ate }
    ultimoEnvioVisto: null,
    bugsVistos: new Set(),
    destaque: null,
    ultimaGarimpadaVista: null,
    janela: { inicio: "07:00", fim: "00:00" },
  };

  try {
    const salvo = JSON.parse(fs.readFileSync(arquivoEstado, "utf8"));
    if (salvo?.dia === inicioDoDiaSP().toISOString()) est.seguidores.base = salvo.base || {};
  } catch {
    /* primeiro dia */
  }

  function salvarEstado() {
    try {
      fs.writeFileSync(arquivoEstado, JSON.stringify({ dia: inicioDoDiaSP().toISOString(), base: est.seguidores.base }));
    } catch {
      /* sem problema */
    }
  }

  function evento(icone, cor, rotulo, texto) {
    const hora = new Date().toLocaleTimeString("pt-BR", { hour12: false });
    est.eventos.unshift({ hora, icone, cor, rotulo, texto });
    est.eventos.length = Math.min(est.eventos.length, 60);
  }

  function alertar(texto, segundos = 45) {
    est.alerta = { texto, ate: Date.now() + segundos * 1000 };
  }

  /* ---------- leitura do banco ---------- */
  function lerBanco() {
    if (!db && (!tentouBanco || Date.now() - tentouBanco >= 30000)) {
      tentouBanco = Date.now();
      db = abrirBanco(raiz);
    }
    if (!db) return;
    try {
      const desde = inicioDoDiaSP().toISOString();
      const h = est.hoje;
      if (soTela) {
        const ultima = Date.parse(db.prepare("select max(ultima_coleta) u from fontes").get()?.u || "");
        if (ultima) est.proximaColeta = ultima + 20_000;
      }
      h.garimpadas = db.prepare("select count(*) n from ofertas where criado_em >= ?").get(desde).n;
      h.fila = db.prepare("select count(*) n from ofertas where criado_em >= ? and status = 'nova'").get(desde).n;
      h.descartadas = db.prepare("select count(*) n from ofertas where criado_em >= ? and status = 'descartada'").get(desde).n;
      h.porCanal = { whatsapp: 0, perfumes: 0, telegram: 0, x: 0 };
      for (const r of db
        .prepare("select canal, destino, count(*) n from envios where criado_em >= ? and status = 'enviado' group by 1,2")
        .all(desde)) {
        const k = canalBonito(r.canal, r.destino);
        h.porCanal[k] = (h.porCanal[k] || 0) + r.n;
      }
      h.enviadas = db.prepare("select count(distinct oferta_id) n from envios where criado_em >= ? and status = 'enviado'").get(desde).n;
      h.bugs = db
        .prepare("select count(distinct oferta_id) n from envios where criado_em >= ? and status = 'enviado' and mensagem like '%bug de preço%'")
        .get(desde).n;
      h.cliques = db.prepare("select count(*) n from cliques where criado_em >= ?").get(desde).n;
      const porHora = Array(24).fill(0);
      for (const r of db.prepare("select criado_em from cliques where criado_em >= ?").all(desde)) {
        const hr = (new Date(r.criado_em).getUTCHours() + 21) % 24;
        porHora[hr]++;
      }
      h.cliquesHora = porHora;

      est.janela.inicio = lerConfig(db, "horario_inicio", "07:00");
      est.janela.fim = lerConfig(db, "horario_fim", "00:00");
      LIMITES.whatsapp = Number(lerConfig(db, "limite_diario", LIMITES.whatsapp)) || LIMITES.whatsapp;
      LIMITES.telegram = Number(lerConfig(db, "limite_telegram", LIMITES.telegram)) || LIMITES.telegram;

      est.destaque = db
        .prepare(
          `select o.titulo, o.preco, o.preco_antigo, o.desconto_pct, o.loja from envios e join ofertas o on o.id = e.oferta_id
           where e.criado_em >= ? and e.status = 'enviado' and o.desconto_pct is not null
           order by o.desconto_pct desc limit 1`
        )
        .get(desde);
      h.economia =
        db
          .prepare(
            `select sum(o.preco_antigo - o.preco) v from ofertas o where o.id in
             (select oferta_id from envios where criado_em >= ? and status = 'enviado') and o.preco_antigo > o.preco`
          )
          .get(desde)?.v || 0;

      // letreiro do pregao: ultimas ofertas que sairam
      est.letreiro = db
        .prepare(
          `select o.titulo, o.preco, o.loja, o.desconto_pct, max(e.criado_em) quando
           from envios e join ofertas o on o.id = e.oferta_id
           where e.status = 'enviado' group by o.id order by quando desc limit 14`
        )
        .all();

      // novos envios viram eventos
      const novos = db
        .prepare(
          `select e.canal, e.destino, e.criado_em, e.mensagem, o.titulo, o.preco, o.desconto_pct
           from envios e left join ofertas o on o.id = e.oferta_id
           where e.status = 'enviado' and e.criado_em > ? order by e.criado_em asc limit 20`
        )
        .all(est.ultimoEnvioVisto || new Date(Date.now() - 45 * 60_000).toISOString());
      for (const n of novos) {
        est.ultimoEnvioVisto = n.criado_em;
        const canal = canalBonito(n.canal, n.destino);
        const titulo = (n.titulo || "").replace(/\s+/g, " ").slice(0, 70);
        if ((n.mensagem || "").includes("bug de preço") && !est.bugsVistos.has(titulo)) {
          est.bugsVistos.add(titulo);
          evento("!", C.vermelho, "bug", `${C.vermelho}${N}erro de preço saiu${R} ${C.branco}${titulo}${R} ${C.branco}${N}${reais(n.preco)}${R}`);
          alertar(`BUG DE PREÇO NO AR  ·  ${titulo}  ·  ${reais(n.preco)}`);
        }
        // a mesma oferta saindo em varios canais vira um evento so, com os canais em selos
        const existente = est.eventos.find((e) => e.chave === titulo && Date.now() - e.criadoEm < 5 * 60_000);
        if (existente) {
          if (!existente.canais.includes(canal)) existente.canais.push(canal);
          continue;
        }
        est.eventos.unshift({
          hora: new Date(n.criado_em).toLocaleTimeString("pt-BR", { hour12: false }),
          icone: "➜",
          cor: C.azulClaro,
          rotulo: "postou",
          chave: titulo,
          criadoEm: Date.now(),
          canais: [canal],
          oferta: { titulo, preco: n.preco, desconto: n.desconto_pct },
        });
        est.eventos.length = Math.min(est.eventos.length, 60);
      }
      if (!est.ultimoEnvioVisto) est.ultimoEnvioVisto = new Date().toISOString();
      est.bancoEm = Date.now();
    } catch {
      /* banco ocupado: tenta no proximo ciclo */
    }
  }

  /* ---------- sinais vitais ---------- */
  let ultimoErroWa = null;
  async function checar(url, opts = {}, prazo = 4000) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(prazo) });
      if (!r.ok) {
        if (url.includes("4320")) ultimoErroWa = `http ${r.status}`;
        return null;
      }
      return await r.json().catch(() => ({}));
    } catch (err) {
      if (url.includes("4320")) ultimoErroWa = String(err?.cause?.code || err?.message || err);
      return null;
    }
  }

  async function lerVitais() {
    const v = est.vitais;
    const antes = { painel: v.painel.ok, whatsapp: v.whatsapp.ok, tunel: v.tunel.ok };
    let painelOk = false;
    try {
      const r = await fetch(`${appUrl}/api/v1/status`, { headers: { "x-pega-segredo": segredo }, signal: AbortSignal.timeout(3000) });
      painelOk = r.status < 500;
    } catch {
      painelOk = false;
    }
    v.painel = { ok: painelOk, quando: Date.now() };
    const w = await checar("http://127.0.0.1:4320/status", { headers: { "x-whatsapp-token": segredo } });
    const conectada = w?.estado === "conectado" || (w?.instancias || []).some((i) => i?.estado === "conectado");
    v.whatsapp = { ok: w ? conectada : false, quando: Date.now(), numero: w?.numero || "" };
    try {
      fs.writeFileSync(
        path.join(process.env.PEGA_DADOS_DIR || path.join(raiz, "dados"), "terminal-diag.json"),
        JSON.stringify({ quando: new Date().toISOString(), whatsapp: w ? { estado: w.estado, instancias: (w.instancias || []).map((i) => ({ id: i.id, estado: i.estado })) } : ultimoErroWa })
      );
    } catch {
      /* sem problema */
    }
    if (process.platform === "win32") {
      const r = spawnSync("tasklist", ["/FI", "IMAGENAME eq cloudflared.exe", "/NH"], { encoding: "utf8", windowsHide: true });
      v.tunel = { ok: /cloudflared/i.test(r.stdout || ""), quando: Date.now() };
    }
    for (const k of ["painel", "whatsapp", "tunel"]) {
      if (antes[k] === true && v[k].ok === false) {
        evento("✗", C.vermelho, k, `${C.vermelho}${N}caiu${R} ${C.cinza}· o bot tenta subir de novo sozinho${R}`);
        alertar(`${k.toUpperCase()} FORA DO AR  ·  tentando religar`, 30);
      }
      if (antes[k] === false && v[k].ok === true) evento("✓", C.verde, k, `${C.verde}${N}voltou${R}`);
    }
  }

  /* ---------- seguidores ---------- */
  async function lerSeguidores() {
    const s = est.seguidores;
    const antes = { ...s };
    try {
      const cx = db?.prepare("select token, destino from conexoes where tipo = 'telegram' and ativa = 1").get();
      if (cx?.token) {
        const r = await checar(
          `https://api.telegram.org/bot${cx.token}/getChatMemberCount?chat_id=${encodeURIComponent(cx.destino)}`
        );
        if (typeof r?.result === "number") s.telegram = r.result;
        est.vitais.telegram = { ok: typeof r?.result === "number", quando: Date.now() };
      }
    } catch {
      /* sem rede */
    }
    const g = await checar("http://127.0.0.1:4320/grupos", { headers: { "x-whatsapp-token": segredo } }, 30_000);
    for (const grupo of g?.grupos || []) {
      if (grupo.jid === "120363414930467207@g.us") s.whatsapp = grupo.participantes;
      if (grupo.jid === "120363431246298694@g.us") s.perfumes = grupo.participantes;
    }
    let mudouBase = false;
    for (const k of ["telegram", "whatsapp", "perfumes"]) {
      if (s[k] == null) continue;
      if (s.base[k] == null) {
        s.base[k] = s[k];
        mudouBase = true;
      }
      if (antes[k] != null && s[k] > antes[k]) {
        evento("✦", C.amarelo, k, `${C.amarelo}${N}+${s[k] - antes[k]} ${s[k] - antes[k] === 1 ? "pessoa nova" : "pessoas novas"}${R} ${C.cinza}· agora ${mil(s[k])}${R}`);
        const marcoAntes = Math.floor(antes[k] / 50);
        if (Math.floor(s[k] / 50) > marcoAntes) alertar(`${k.toUpperCase()} PASSOU DE ${Math.floor(s[k] / 50) * 50}!`, 60);
      }
    }
    if (mudouBase) salvarEstado();
    if (s.whatsapp == null && !lerSeguidores.reagendado) {
      lerSeguidores.reagendado = true;
      setTimeout(() => {
        lerSeguidores.reagendado = false;
        lerSeguidores();
      }, 60_000);
    }
  }

  /* ═══════════════════════ desenho ═══════════════════════ */

  function caixa(titulo, linhas, w, cor = C.cinzaEscuro) {
    const t = ` ${titulo} `;
    const topo = `${cor}╭─${R}${N}${C.branco}${t}${R}${cor}${"─".repeat(Math.max(0, w - largura(t) - 3))}╮${R}`;
    const corpo = linhas.map((l) => `${cor}│${R} ${ajustar(l, w - 4)} ${cor}│${R}`);
    const base = `${cor}╰${"─".repeat(w - 2)}╯${R}`;
    return [topo, ...corpo, base];
  }

  function sinal(nome, ok, extra, t) {
    if (ok === null) return `${C.cinzaMedio}○${R} ${C.cinza}${nome.padEnd(9)}${R}${C.cinzaMedio}checando…${R}`;
    if (!ok) return `${C.vermelho}${N}✗${R} ${C.branco}${nome.padEnd(9)}${R}${C.vermelho}${N}fora do ar${R}`;
    const pulso = ["·", "•", "●", "•"][Math.floor(t / 250) % 4];
    return `${C.verde}${N}${pulso}${R} ${C.branco}${nome.padEnd(9)}${R}${C.verde}no ar${R}${extra ? ` ${C.cinzaMedio}${extra}${R}` : ""}`;
  }

  function delta(k) {
    const s = est.seguidores;
    if (s[k] == null || s.base[k] == null) return "";
    const d = s[k] - s.base[k];
    if (d > 0) return `${C.verde}▲ +${d} hoje${R}`;
    if (d < 0) return `${C.vermelho}▼ ${d} hoje${R}`;
    return `${C.cinzaMedio}= hoje${R}`;
  }

  function janelaDeEnvio(agora) {
    const [hi, mi] = est.janela.inicio.split(":").map(Number);
    const [hf, mf] = est.janela.fim.split(":").map(Number);
    const sp = new Date(agora.getTime() - 3 * 3600_000);
    const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
    const ini = hi * 60 + (mi || 0);
    let fim = hf * 60 + (mf || 0);
    if (fim <= ini) fim += 24 * 60;
    const m = min < ini && min + 1440 < fim ? min + 1440 : min;
    const aberta = m >= ini && m < fim;
    const frac = aberta ? (m - ini) / (fim - ini) : 0;
    const falta = aberta ? fim - m : (ini - min + 1440) % 1440;
    return { aberta, frac, falta };
  }

  // numeros grandes em pixel art (5x7 pixels = 4 linhas)
  const DIGITOS = {
    0: [".WWW.", "W...W", "W..WW", "W.W.W", "WW..W", "W...W", ".WWW."],
    1: ["..W..", ".WW..", "..W..", "..W..", "..W..", "..W..", ".WWW."],
    2: [".WWW.", "W...W", "....W", "...W.", "..W..", ".W...", "WWWWW"],
    3: ["WWWW.", "....W", "....W", ".WWW.", "....W", "....W", "WWWW."],
    4: ["...W.", "..WW.", ".W.W.", "W..W.", "WWWWW", "...W.", "...W."],
    5: ["WWWWW", "W....", "WWWW.", "....W", "....W", "W...W", ".WWW."],
    6: [".WWW.", "W....", "W....", "WWWW.", "W...W", "W...W", ".WWW."],
    7: ["WWWWW", "....W", "...W.", "..W..", ".W...", ".W...", ".W..."],
    8: [".WWW.", "W...W", "W...W", ".WWW.", "W...W", "W...W", ".WWW."],
    9: [".WWW.", "W...W", "W...W", ".WWWW", "....W", "....W", ".WWW."],
    ".": [".", ".", ".", ".", ".", ".", "W"],
    "—": ["...", "...", "...", "WWW", "...", "...", "..."],
  };
  function numeroGrande(n, de, ate) {
    const txt = n == null ? "—" : Number(n).toLocaleString("pt-BR");
    const linhas = Array.from({ length: 8 }, () => "");
    for (const ch of txt) {
      const d = DIGITOS[ch] || DIGITOS["—"];
      for (let i = 0; i < 8; i++) linhas[i] += (d[i] || ".".repeat(d[0].length)) + "..";
    }
    const larg = linhas[0].length;
    const paleta = {};
    const grade = linhas.map((l, y) =>
      [...l].map((c) => {
        if (c !== "W") return ".";
        const k = String.fromCharCode(0x200 + y);
        paleta[k] = misturar(de, ate, y / 6);
        return k;
      }).join("")
    );
    return { linhas: pixels(grade, paleta), largura: larg };
  }

  // No Windows o Node nao percebe quando a janela muda de tamanho (so percebe se estiver lendo o teclado).
  // Entao pergunta o tamanho real ao console de tempos em tempos.
  let tamanhoReal = null;
  let perguntando = false;
  function perguntarTamanho() {
    if (process.platform !== "win32" || perguntando) return;
    perguntando = true;
    try {
      const p = spawn(
        "powershell",
        ["-NoProfile", "-Command", "$s=$Host.UI.RawUI.WindowSize; \"$($s.Width) $($s.Height)\""],
        { stdio: ["ignore", "pipe", "ignore"] }
      );
      let saida = "";
      p.stdout.on("data", (d) => (saida += d));
      p.on("close", () => {
        perguntando = false;
        const [c, l] = saida.trim().split(/\s+/).map(Number);
        if (c > 20 && l > 10) tamanhoReal = [c, l];
      });
      p.on("error", () => (perguntando = false));
    } catch {
      perguntando = false;
    }
  }
  function tamanho() {
    if (tamanhoReal) return tamanhoReal;
    try {
      const [c, l] = process.stdout.getWindowSize();
      if (c > 0 && l > 0) return [c, l];
    } catch {
      /* sem tty */
    }
    return [process.stdout.columns || 120, process.stdout.rows || 40];
  }

  let modo = process.env.PEGA_PAINEL_AMBIENTE === "1" ? 3 : 1;
  const teclas = Boolean(process.stdin.isTTY);
  function selecionar(dados) {
    modo = modoDigitado(dados, modo);
    ultimoTamanho = "";
    quadroTela();
  }
  function desenhar(t) {
    const [c, l] = tamanho();
    if (modo !== 3 || c < 49 || l < 9) {
      return central(est, t, c, l, { modo, teclas, aberta: janelaDeEnvio(new Date(t)).aberta });
    }
    return desenharCena(est, t, c - 1, l - 1, {
      windows: process.platform === "win32",
      limites: LIMITES,
    });
  }

  /* ═══════════════════════ ciclo de vida ═══════════════════════ */

  let timerTela;
  let timerDados;
  let timerSeg;
  let timerTamanho;
  let ultimoTamanho = "";
  const tty = Boolean(process.stdout.isTTY) && process.env.PEGA_TERMINAL_SIMPLES !== "1";

  function quadroTela() {
    try {
      if (process.stdout.writableNeedDrain) return;
      const l = desenhar(Date.now());
      const tam = tamanho().join("x");
      if (tam !== ultimoTamanho) {
        ultimoTamanho = tam;
        process.stdout.write("\x1b[2J");
      }
      process.stdout.write("\x1b[H" + l.map((x) => x + "\x1b[K").join("\n") + "\x1b[J");
    } catch (err) {
      process.stdout.write(`\x1b[H\x1b[2J  erro no painel do terminal: ${err?.message}\n`);
    }
  }

  return {
    ativo: tty,
    ligar() {
      if (!tty) return;
      process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J");
      const sair = () => process.stdout.write("\x1b[?25h\x1b[?1049l");
      process.on("exit", sair);
      lerBanco();
      lerVitais();
      setTimeout(() => lerSeguidores(), 4000);
      perguntarTamanho();
      timerTamanho = setInterval(perguntarTamanho, 2000);
      if (teclas) process.stdin.on("data", selecionar);
      quadroTela();
      let segundo = -1;
      timerTela = setInterval(() => {
        const s = Math.floor(Date.now() / 1000);
        if (modo === 3 || s !== segundo) quadroTela();
        segundo = s;
      }, 100);
      timerDados = setInterval(() => {
        lerBanco();
        lerVitais();
      }, 5000);
      timerSeg = setInterval(() => lerSeguidores(), 5 * 60_000);
    },
    desligar() {
      if (teclas) process.stdin.off("data", selecionar);
      clearInterval(timerTela);
      clearInterval(timerDados);
      clearInterval(timerSeg);
      clearInterval(timerTamanho);
      if (tty) process.stdout.write("\x1b[?25h\x1b[?1049l");
    },
    // chamados pelo tudo.mjs
    coletaComecou() {
      est.coletando = true;
    },
    coletaTerminou(novas = 0, repetidas = 0) {
      est.coletando = false;
      est.proximaColeta = Date.now() + 20_000;
      est.ultimaColeta = { novas, repetidas };
      if (novas > 0) evento("◆", C.verde, "garimpo", `${C.verde}${N}+${novas}${R} ${C.branco}${novas === 1 ? "oferta nova" : "ofertas novas"}${R} ${C.cinzaMedio}· ${repetidas} repetidas barradas${R}`);
    },
    log(linhaFormatada) {
      // linhas ja formatadas pelo visual.mjs (logs dos servicos)
      const limpa = linhaFormatada.replace(/^\s*(\x1b\[[0-9;]*m)*[\d:]+(\x1b\[[0-9;]*m)*\s*/, "");
      est.eventos.unshift({ hora: new Date().toLocaleTimeString("pt-BR", { hour12: false }), icone: "", cor: "", rotulo: "", texto: limpa, bruto: true });
      est.eventos.length = Math.min(est.eventos.length, 60);
    },
  };
}
