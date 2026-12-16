// Tela ambiente: imagem convertida em ASCII colorido, ao vivo.
// Cada caractere recebe a cor média do pedaço da imagem que cobre e uma letra mais ou menos
// "cheia" conforme o brilho e o detalhe dali. Por cima, animação discreta.
//
// Imagem usada: a primeira .png/.jpg/.webp que estiver em dados/tela/ (coloque lá a que quiser);
// se a pasta estiver vazia, usa a pintura original que vem junto (scripts/arte-pintura.json).
//
// Referências ao bot, sutis: a água cintila quando sai uma oferta,
// gaivotas = cliques, vento mais forte = garimpada, clarão vermelho = bug de preço,
// assinatura no canto = números do dia (vermelha se algum serviço cair).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ESC = "\x1b[";
const R = `${ESC}0m`;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/* ───────── imagem de origem ───────── */
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const img = { w: 0, h: 0, rgb: null, reg: null, info: null, nome: "" };

function carregarPintura() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(AQUI, "arte-pintura.json"), "utf8"));
    img.w = j.w;
    img.h = j.h;
    img.rgb = Buffer.from(j.rgb, "base64");
    img.reg = Buffer.from(j.reg, "base64");
    img.info = j;
    img.nome = "pintura";
  } catch {
    /* sem pintura */
  }
}
carregarPintura();

// se houver imagem do usuário em dados/tela/, ela substitui a pintura (carrega em segundo plano)
(async () => {
  try {
    const pasta = path.join(process.env.PEGA_DADOS_DIR || path.join(RAIZ, "dados"), "tela");
    fs.mkdirSync(pasta, { recursive: true });
    const arquivo = fs.readdirSync(pasta).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort()[0];
    if (!arquivo) return;
    const sharp = createRequire(path.join(RAIZ, "package.json"))("sharp");
    const { data, info } = await sharp(path.join(pasta, arquivo)).removeAlpha().resize(424, 224, { fit: "cover" }).raw().toBuffer({ resolveWithObject: true });
    img.w = info.width;
    img.h = info.height;
    img.rgb = data;
    img.reg = null; // imagem do usuário não tem mapa de regiões: anima só o geral
    img.info = null;
    img.nome = arquivo;
  } catch {
    /* fica com a pintura */
  }
})();

// cor média de um retângulo da imagem (coordenadas 0..1)
function media(u0, v0, u1, v1) {
  const x0 = Math.min(img.w - 1, Math.max(0, Math.floor(u0 * img.w)));
  const y0 = Math.min(img.h - 1, Math.max(0, Math.floor(v0 * img.h)));
  const x1 = Math.min(img.w, Math.max(x0 + 1, Math.ceil(u1 * img.w)));
  const y1 = Math.min(img.h, Math.max(y0 + 1, Math.ceil(v1 * img.h)));
  let r = 0, g = 0, b = 0, n = 0, l2 = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * img.w + x) * 3;
      const rr = img.rgb[i], gg = img.rgb[i + 1], bb = img.rgb[i + 2];
      r += rr; g += gg; b += bb; n++;
      const l = 0.3 * rr + 0.59 * gg + 0.11 * bb;
      l2 += l * l;
    }
  r /= n; g /= n; b /= n;
  const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
  const variancia = Math.max(0, l2 / n / 65025 - l * l);
  return { c: [r, g, b], l, det: Math.sqrt(variancia) };
}
const regiao = (u, v) => (img.reg ? img.reg[Math.min(img.h - 1, Math.floor(v * img.h)) * img.w + Math.min(img.w - 1, Math.floor(u * img.w))] : 255);

// rampas de letras por região (como o conversor: céu pontilhado, mar em ondas, capim em "v")
const RAMPA = " .:-=+*#%@";
const RAMPA_CEU = " .::-=+*%@";
const RAMPA_MAR = " .-~==+*#%";
const RAMPA_CAPIM = " .,;vVwW#M";
const RAMPA_NUVEM = " :+*%@@$#&";

const anim = { brilho: 0, barcos: [], postadas: null, gaivotas: [], relampago: 0, alertaVisto: null };

export function desenharCena(est, t, W, H, extras) {
  if (!img.rgb) return Array(H).fill("sem imagem: coloque uma em dados/tela/");
  const h = est.hoje;
  const v = est.vitais;
  const s = est.seguidores;
  const bug = est.alerta && est.alerta.ate > Date.now();
  const fora = [v.painel.ok, v.whatsapp.ok, v.telegram.ok].some((x) => x === false);
  if (bug && anim.alertaVisto !== est.alerta.texto) {
    anim.alertaVisto = est.alerta.texto;
    anim.relampago = t;
  }
  const clarao = anim.relampago && t - anim.relampago < 1200 && Math.floor((t - anim.relampago) / 100) % 3 !== 1 ? 1 - (t - anim.relampago) / 1200 : 0;
  const vento = est.coletando ? 1 : 0.2;

  // a imagem preenche a tela inteira mantendo proporção (corta o excesso)
  const proporcaoTela = W / (H * 2);
  const proporcaoImg = img.w / img.h;
  let uL = 1, vL = 1;
  if (proporcaoTela > proporcaoImg) vL = proporcaoImg / proporcaoTela;
  else uL = proporcaoTela / proporcaoImg;
  const u0 = (1 - uL) / 2;
  const v0 = (1 - vL) / 2;
  const du = uL / W;
  const dv = vL / H;

  // barcos e gaivotas (só na pintura, que sabe onde fica o horizonte)
  const horizV = img.info ? img.info.horiz : null;
  const postadas = h.enviadas || 0;
  if (anim.postadas !== null && postadas > anim.postadas) anim.brilho = t;
  anim.postadas = postadas;
  const qtdG = Math.min(12, (h.cliques || 0) + 1);
  while (anim.gaivotas.length < qtdG) anim.gaivotas.push({ x: Math.random(), y: 0.08 + Math.random() * 0.3, f: Math.random() * 6, vel: 0.00002 + Math.random() * 0.00003 });
  anim.gaivotas.length = qtdG;

  // textos por cima
  const sobre = new Map();
  const escrever = (x0, y0, txt, fg, bg = null) => {
    let i = 0;
    for (const ch of txt) sobre.set(y0 * 100000 + x0 + i++, [ch, fg, bg]);
  };
  const pessoas = (s.telegram || 0) + (s.whatsapp || 0) + (s.perfumes || 0);
  const assin = ` dois pila · ${postadas} · ${pessoas || "—"} · ${h.cliques || 0}${est.coletando ? " · ~" : ""} `;
  escrever(W - [...assin].length - 2, H - 1, assin, fora ? [255, 110, 100] : [235, 230, 215], [20, 18, 16]);
  if (bug) {
    const txt = ` ${est.alerta.texto.toLowerCase()} `;
    escrever(Math.round((W - [...txt].length) / 2), 1, txt, [255, 240, 230], [150, 30, 30]);
  }
  if (horizV) {
    const hy = Math.round((horizV - v0) / dv);
    for (const g of anim.gaivotas) {
      const gx = Math.round((((g.x + t * g.vel) % 1.1) - 0.05) * W);
      const gy = Math.round((g.y - v0) / dv + Math.sin(t / 1300 + g.f) * 1.2);
      escrever(gx, gy, Math.floor(t / 260 + g.f) % 2 ? "^v^" : "-v-", [52, 58, 78]);
    }
  }

  const out = [];
  for (let y = 0; y < H; y++) {
    let l = "";
    let ult = "";
    const vv = v0 + y * dv;
    for (let x = 0; x < W; x++) {
      let uu = u0 + x * du;
      const reg = regiao(uu + du / 2, vv + dv / 2);
      // movimento: nuvens derivam, capim balança, mar ondula
      if (reg === 0 || reg === 6) uu += Math.sin(t / 9000 + vv * 6) * 0.004;
      if (reg === 3) uu += Math.sin(t / (vento > 0.5 ? 260 : 1500) + x * 0.12) * (0.0015 + vento * 0.004) * (vv - 0.6) * 3;
      if (reg === 1) uu += Math.sin(t / 1400 + y * 1.3) * 0.002;
      const m = media(uu + du * 0.2, vv + dv * 0.2, uu + du * 0.8, vv + dv * 0.8);
      const cinza = 0.3 * m.c[0] + 0.59 * m.c[1] + 0.11 * m.c[2];
      let c = m.c.map((x2) => clamp((cinza + (x2 - cinza) * 1.18 - 128) * 1.08 + 128, 0, 255));
      let lum = m.l;
      // brilho que corre na água
      if (reg === 1 && hash(x + Math.floor(t / 400), y) > 0.93) lum = Math.min(1, lum + 0.25);
      // oferta saiu: a água cintila por alguns segundos
      const brilho = anim.brilho ? clamp(1 - (t - anim.brilho) / 5000) : 0;
      if (reg === 1 && brilho > 0 && hash(x + Math.floor(t / 120), y + 7) > 1 - brilho * 0.25) {
        lum = 1;
        c = mix(c, [255, 244, 210], 0.75);
      }
      if (clarao) c = mix(c, [255, 70, 60], clarao * 0.35);
      const rampa = reg === 1 ? RAMPA_MAR : reg === 3 ? RAMPA_CAPIM : reg === 6 ? RAMPA_NUVEM : reg === 0 || reg === 7 ? RAMPA_CEU : RAMPA;
      // letra pelo brilho + detalhe (áreas com detalhe ganham letras mais cheias)
      const k = clamp(lum * 0.85 + m.det * 1.4);
      let ch = rampa[Math.min(rampa.length - 1, Math.floor(k * rampa.length))];
      // fundo = cor da imagem um pouco mais escura; letra = cor mais clara (é o que dá o efeito do conversor)
      const bg = mix(c, [0, 0, 0], 0.3);
      let fg = mix(c, [255, 255, 255], 0.42);
      let bgF = bg;
      let bold = false;
      const sob = sobre.get(y * 100000 + x);
      if (sob) {
        ch = sob[0];
        fg = sob[1];
        if (sob[2]) bgF = sob[2];
        bold = true;
      }
      const cod = `${ESC}${bold ? "1" : "22"};38;2;${fg[0] | 0};${fg[1] | 0};${fg[2] | 0};48;2;${bgF[0] | 0};${bgF[1] | 0};${bgF[2] | 0}m`;
      if (cod !== ult) {
        l += cod;
        ult = cod;
      }
      l += ch;
    }
    out.push(l + R);
  }
  return out;
}
