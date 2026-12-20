/*
 * Motor do Reels do dois pila (roda dentro do Chrome/Edge/Brave, sem rede).
 * window.renderReel(dados) desenha 12s a 30 fps num canvas 1080x1920 e codifica H.264 pelo
 * WebCodecs. A trilha (musica + efeitos, masterizada a -14 LUFS) vem pronta em assets/reel e o
 * Node junta tudo no MP4.
 *
 * Regras de estudio (motion-reel): o filme e uma funcao pura do tempo; tudo cronometrado em
 * batidas (120 BPM, 1 batida = 0,5s); molas em forma fechada; zoom em escala log; o quadro da
 * batida ja mostra a imagem nova; troca de cena e um empurrao com as duas cenas na tela; nada
 * de "tudo aparecendo com fade" nem confete generico; desfoque de movimento so onde ha pressa.
 *
 * Identidade: papel com grade, tinta #111827 com borda grossa e sombra dura, azul, laranja,
 * amarelo, Inter Tight (titulos) e JetBrains Mono (precos), stickers e o mascote pilinha.
 */
(() => {
  const W = 1080;
  const H = 1920;
  const FPS = 30;
  const BEAT = 0.5;
  /**
   * Relogio com pausas: a animacao corre SEMPRE na velocidade real (1 batida = 0,5s) e, nos pontos
   * em que a cena ja assentou, o tempo da cena para por alguns segundos (a narracao fala, o olho le).
   * Nada de camera lenta: as molas e os empurroes sempre na velocidade certa, e a trilha e montada
   * na duracao final (scripts/trilha-reels.py), sem esticar audio. Durante a pausa o que e "vivo"
   * (brilhos, grade do fundo, raios) segue no relogio real (VIVO) e a camera respira de leve.
   * PAUSAS: [[batida, segundos parados], ...], em ordem. Duracoes multiplas de 0,5s: a musica
   * continua no compasso. Iguais em src/lib/reel-roteiro.ts e scripts/trilha-reels.py.
   */
  function relogioDe(PAUSAS) {
    const uDe = (t) => {
      let s = 0;
      let uAnt = 0;
      for (const [b, p] of PAUSAS) {
        const anda = (b - uAnt) * BEAT;
        if (t <= s + anda) return uAnt + (t - s) / BEAT;
        s += anda;
        if (t <= s + p) return b;
        s += p;
        uAnt = b;
      }
      return uAnt + (t - s) / BEAT;
    };
    const segDe = (u) => {
      let s = 0;
      let uAnt = 0;
      for (const [b, p] of PAUSAS) {
        if (u <= b) return s + (u - uAnt) * BEAT;
        s += (b - uAnt) * BEAT + p;
        uAnt = b;
      }
      return s + (u - uAnt) * BEAT;
    };
    /** 0 fora das pausas; dentro, sobe e desce (seno) para a camera respirar sem "voltar" de repente. */
    const respiro = (t) => {
      let s = 0;
      let uAnt = 0;
      for (const [b, p] of PAUSAS) {
        s += (b - uAnt) * BEAT;
        if (t >= s && t <= s + p) return Math.sin((Math.PI * (t - s)) / p);
        s += p;
        uAnt = b;
      }
      return 0;
    };
    return { uDe, segDe, respiro };
  }
  // pausas de cada modelo (batida, segundos); o total fica igual ao de antes (~19 a 25s)
  const PAUSAS_ACHADO = [[3.4, 1], [6.6, 1.5], [13.5, 2], [17.95, 1], [23.1, 1.5]];
  const PAUSAS_TOP3 = [[8.2, 1], [14.2, 1], [20.5, 1.5], [29, 1.5]];
  const PAUSAS_RAIOX = [[5.6, 1], [7.5, 1], [11.4, 1.5], [13.6, 1.5], [16.8, 1], [21.5, 1.5], [23.4, 0.5], [28.5, 1.5]];
  const PAUSAS_SHOWNOTA = [[8.3, 1.5], [14.3, 1.5], [17.5, 1], [23, 1], [28.5, 1]];
  /** Relogio real em batidas, para o que e "vivo" (brilhos, fundo) seguir mexendo durante as pausas. */
  let VIVO = 0;
  /** Familia dos numeros grandes (preco, desconto, podio): "Numeros" quando a fonte pincelada vem, senao Mono. */
  let NUM = "Mono";
  /** "chapado" (cor solida, padrao) ou "figurinha" (miolo branco, contorno e sombra). */
  let ESTILO_NUM = "chapado";
  /** Critica automatica: avisos do desenho (texto cortado) e medidas dos quadros (tela vazia). */
  let AVISOS = [];
  const aviso = (txt) => {
    if (!AVISOS.includes(txt) && AVISOS.length < 20) AVISOS.push(txt);
  };
  const C = {
    papel: "#f8f6f0",
    branco: "#ffffff",
    tinta: "#111827",
    cinza: "#6b7280",
    grade: "rgba(17,24,39,0.055)",
    azul: "#1a56db",
    laranja: "#ff5a1f",
    amarelo: "#faca15",
  };

  // ---------- tempo e movimento ----------
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const prog = (u, a, b) => clamp((u - a) / (b - a));
  const E = {
    outCubic: (k) => 1 - (1 - k) ** 3,
    inCubic: (k) => k * k * k,
    inOutCubic: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
    outExpo: (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k)),
    inOutExpo: (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? 2 ** (20 * k - 10) / 2 : (2 - 2 ** (-20 * k + 10)) / 2),
  };
  /** Resposta de uma mola amortecida em forma fechada (t em segundos). */
  function spring(t, { stiffness = 170, damping = 18, mass = 1 } = {}) {
    if (t <= 0) return 0;
    const w0 = Math.sqrt(stiffness / mass);
    const z = damping / (2 * Math.sqrt(stiffness * mass));
    if (z < 1) {
      const wd = w0 * Math.sqrt(1 - z * z);
      return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  const MOLA = {
    rapida: { stiffness: 420, damping: 30 },
    pulo: { stiffness: 300, damping: 14 },
    suave: { stiffness: 140, damping: 20 },
    geleia: { stiffness: 220, damping: 9 },
  };
  const mola = (u, u0, cfg = MOLA.rapida) => spring((u - u0) * BEAT, cfg);
  /** Balanco amortecido (comeca em 1), du em batidas. */
  const balanco = (du, freq = 2.4, amort = 4.5) => (du < 0 ? 0 : Math.exp(-amort * du) * Math.cos(TAU * freq * du));
  /** Zoom com velocidade constante (escala log). */
  const zoomLog = (a, b, k) => a * (b / a) ** k;

  function mulberry32(a) {
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hash01 = (i, seed = 1) => mulberry32((i * 374761393 + seed * 668265263) | 0)();
  function ruido1(x, seed = 1) {
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return lerp(hash01(i, seed), hash01(i + 1, seed), s) * 2 - 1;
  }

  function reais(v) {
    const semCentavos = v >= 100 || Number.isInteger(v);
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: semCentavos ? 0 : 2,
      maximumFractionDigits: semCentavos ? 0 : 2,
    })
      .format(v)
      .replace(/\s/g, " ");
  }
  /** "R$ 1.299,90" -> { inteiro: "1.299", centavos: "90" } */
  function partesPreco(v) {
    const txt = reais(v).replace(/^R\$\s*/, "");
    const [inteiro, centavos] = txt.split(",");
    return { inteiro, centavos: centavos || "" };
  }

  // ---------- desenho ----------
  function rr(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  /** Caixa da marca: sombra dura embaixo, fundo, borda de tinta. */
  function caixa(ctx, x, y, w, h, r, fundo, sombra = 8, borda = 5) {
    if (sombra) {
      rr(ctx, x, y + sombra, w, h, r);
      ctx.fillStyle = C.tinta;
      ctx.fill();
    }
    rr(ctx, x, y, w, h, r);
    ctx.fillStyle = fundo;
    ctx.fill();
    if (borda) {
      ctx.lineWidth = borda;
      ctx.strokeStyle = C.tinta;
      ctx.stroke();
    }
  }
  function fonte(ctx, peso, tam, familia) {
    ctx.font = `${peso} ${tam}px ${familia}`;
    try {
      ctx.letterSpacing = familia === "Display" ? `${(-0.025 * tam).toFixed(1)}px` : familia === "Numeros" ? `${((ESTILO_NUM === "figurinha" ? 0.05 : 0) * tam).toFixed(1)}px` : `${(-0.03 * tam).toFixed(1)}px`;
    } catch {
      /* navegador sem letterSpacing: segue sem */
    }
  }
  /** Numero grande: na fonte pincelada vira figurinha (sombra deslocada, contorno tinta, miolo branco). */
  function numero(ctx, txt, x, y, tam, cor) {
    if (NUM !== "Numeros" || ESTILO_NUM !== "figurinha") {
      ctx.fillStyle = cor;
      ctx.fillText(txt, x, y);
      return;
    }
    const sombra = Math.max(3, tam * 0.06);
    ctx.save();
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.lineWidth = tam * 0.13;
    ctx.strokeStyle = C.tinta;
    ctx.fillStyle = C.tinta;
    ctx.strokeText(txt, x + sombra, y + sombra);
    ctx.fillText(txt, x + sombra, y + sombra);
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = C.branco;
    ctx.fillText(txt, x, y);
    ctx.restore();
  }
  function quebrarLinhas(ctx, texto, largura, maxLinhas) {
    const palavras = texto.split(/\s+/).filter(Boolean);
    const linhas = [];
    let atual = "";
    for (const p of palavras) {
      const teste = atual ? `${atual} ${p}` : p;
      if (ctx.measureText(teste).width <= largura || !atual) atual = teste;
      else {
        linhas.push(atual);
        atual = p;
      }
    }
    if (atual) linhas.push(atual);
    if (linhas.length > maxLinhas) {
      aviso(`texto cortado: ${texto.slice(0, 60)}`);
      const cortadas = linhas.slice(0, maxLinhas);
      cortadas[maxLinhas - 1] = cortadas[maxLinhas - 1].replace(/\s+(de|da|do|das|dos|com|e|para|pra|em|no|na|\+|-)$/i, "");
      return cortadas;
    }
    return linhas;
  }
  function em(ctx, cx, cy, sx, sy, rot, alfa, desenhar) {
    if (alfa <= 0.002 || Math.abs(sx) < 0.002 || Math.abs(sy) < 0.002) return;
    ctx.save();
    ctx.globalAlpha *= clamp(alfa);
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.scale(sx, sy);
    desenhar();
    ctx.restore();
  }
  function imagemCentrada(ctx, img, cx, cy, largura) {
    if (!img) return;
    const h = (img.height / img.width) * largura;
    ctx.drawImage(img, cx - largura / 2, cy - h / 2, largura, h);
  }
  /** Estrela de 4 pontas (o brilho dos stickers da marca). */
  function brilho(ctx, cx, cy, r, rot, cor = C.amarelo) {
    if (r <= 0.5) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const rr2 = i % 2 === 0 ? r : r * 0.28;
      ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2);
    }
    ctx.closePath();
    ctx.fillStyle = cor;
    ctx.fill();
    ctx.lineWidth = Math.max(3, r * 0.12);
    ctx.lineJoin = "round";
    ctx.strokeStyle = C.tinta;
    ctx.stroke();
    ctx.restore();
  }

  // ---------- cena ----------
  function criarCena(d, rec) {
    const { uDe, segDe, respiro } = relogioDe(PAUSAS_ACHADO);
    const R = d.roteiro;
    const img = rec.img;
    const temDe = Boolean(R.precoAntigo);
    const precoFinal = partesPreco(R.preco);
    const precoDe = temDe ? reais(R.precoAntigo) : "";

    // textura de papel (fixa, semeada): da materia ao fundo sem pesar no video
    const papel = new OffscreenCanvas(W, H);
    {
      const p = papel.getContext("2d");
      p.fillStyle = C.papel;
      p.fillRect(0, 0, W, H);
      const rnd = mulberry32(42);
      for (let i = 0; i < 9000; i++) {
        const x = rnd() * W;
        const y = rnd() * H;
        p.fillStyle = rnd() < 0.5 ? "rgba(17,24,39,0.035)" : "rgba(255,255,255,0.5)";
        p.fillRect(x, y, 2, 2);
      }
    }

    // silhueta do produto (o que nao e fundo branco vira tinta): o "adivinha" do comeco
    let silhueta = null;
    if (img.foto) {
      const c = new OffscreenCanvas(img.foto.width, img.foto.height);
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img.foto, 0, 0);
      const dados = g.getImageData(0, 0, c.width, c.height);
      const px = dados.data;
      for (let i = 0; i < px.length; i += 4) {
        const claro = Math.min(px[i], px[i + 1], px[i + 2]);
        // borda suave: 235..250 vira transparencia parcial
        const a = clamp((250 - claro) / 15);
        px[i] = 17;
        px[i + 1] = 24;
        px[i + 2] = 39;
        px[i + 3] = Math.round(255 * a);
      }
      g.putImageData(dados, 0, 0);
      silhueta = c;
    }

    // meio-tom (pontos de impressao) para o card do misterio e para o fundo azul
    function meioTom(cor, passo, rMin, rMax, direcao) {
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext("2d");
      g.fillStyle = cor;
      for (let y = 0; y < H + passo; y += passo) {
        for (let x = (Math.round(y / passo) % 2) * (passo / 2); x < W + passo; x += passo) {
          const k = direcao ? clamp((x / W) * 0.45 + (y / H) * 0.75 - 0.25) : 1;
          const r = lerp(rMin, rMax, k);
          if (r < 0.6) continue;
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
        }
      }
      return c;
    }
    const tomAmarelo = meioTom("rgba(17,24,39,0.10)", 20, 3.2, 3.2, false);
    const tomAzul = meioTom("rgba(10,20,90,0.35)", 26, 0, 9, true);
    const vinheta = new OffscreenCanvas(W, H);
    {
      const g = vinheta.getContext("2d");
      const grad = g.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.45, H * 0.78);
      grad.addColorStop(0, "rgba(17,24,39,0)");
      grad.addColorStop(1, "rgba(17,24,39,0.10)");
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    }

    // brilhos soltos no ar (semeados, longe do centro): profundidade sem roubar a cena
    const ar = Array.from({ length: 6 }, (_, i) => {
      const r = mulberry32(900 + i);
      const lado = i % 2 === 0 ? -1 : 1;
      return { x: W / 2 + lado * (430 + r() * 80), y: 420 + r() * 1100, tam: 14 + r() * 14, fase: r() * TAU, vel: 0.25 + r() * 0.35 };
    });
    function brilhosNoAr(ctx, _u, cor) {
      // relogio real: os brilhos seguem flutuando durante as pausas
      const u = VIVO;
      for (const b of ar) {
        const y = b.y + Math.sin(u * b.vel + b.fase) * 26 - u * 3;
        const pisca = 0.75 + 0.25 * Math.sin(u * Math.PI + b.fase);
        brilho(ctx, b.x + Math.cos(u * 0.4 + b.fase) * 12, y, b.tam * pisca, u * 0.15 + b.fase, cor);
      }
    }

    function fundo(ctx, u, azul) {
      if (azul) {
        ctx.fillStyle = C.azul;
        ctx.fillRect(-80, -80, W + 160, H + 160);
        ctx.drawImage(tomAzul, 0, 0);
      } else {
        ctx.drawImage(papel, 0, 0);
        ctx.drawImage(vinheta, 0, 0);
      }
      const passo = 54;
      const off = (VIVO * 7) % passo;
      ctx.strokeStyle = azul ? "rgba(255,255,255,0.09)" : C.grade;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = -passo + off; x < W + passo; x += passo) {
        ctx.moveTo(x, -80);
        ctx.lineTo(x, H + 80);
      }
      for (let y = -passo + off; y < H + passo; y += passo) {
        ctx.moveTo(-80, y);
        ctx.lineTo(W + 80, y);
      }
      ctx.stroke();
    }

    function marca(ctx, claro) {
      const x = 90;
      const y = 300;
      if (img.avatar) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + 34, y, 34, 0, TAU);
        ctx.clip();
        ctx.drawImage(img.avatar, x, y - 34, 68, 68);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(x + 34, y, 34, 0, TAU);
        ctx.lineWidth = 4;
        ctx.strokeStyle = claro ? C.branco : C.tinta;
        ctx.stroke();
      }
      fonte(ctx, 800, 44, "Display");
      ctx.fillStyle = claro ? C.branco : C.tinta;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText("dois pila", x + 88, y + 2);
    }

    /** Linha de texto que sobe de tras de uma mascara (revelacao com direcao). */
    function linhaMascara(ctx, txt, cx, cy, tam, peso, familia, cor, k, { marcaTexto = "", kMarca = 1 } = {}) {
      if (k <= 0) return;
      fonte(ctx, peso, tam, familia);
      const w = ctx.measureText(txt).width;
      const alto = tam * 1.25;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-80, cy - alto / 2 - 8, W + 160, alto + 16);
      ctx.clip();
      const dy = (1 - k) * alto;
      if (marcaTexto && kMarca > 0) {
        ctx.save();
        ctx.translate(cx - w / 2 - 22, cy + dy);
        ctx.rotate(-0.012);
        rr(ctx, 0, -tam * 0.56, (w + 44) * kMarca, tam * 1.1, 12);
        ctx.fillStyle = marcaTexto;
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = cor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, cx, cy + dy + tam * 0.04);
      ctx.restore();
    }

    function cardProduto(ctx, r, u, esc = 1, rot = 0, kBrilho = -1, kRevela = 1) {
      // o card flutua de leve no relogio real: a cena assentada continua viva
      const fase = (r.x + r.y) * 0.01;
      const boia = 7 * Math.sin(VIVO * Math.PI * 0.5 + fase);
      const giro = 0.01 * Math.sin(VIVO * Math.PI * 0.33 + fase);
      em(ctx, r.x + r.w / 2, r.y + r.h / 2 + boia, esc, esc, rot + giro, 1, () => {
        const x = -r.w / 2;
        const y = -r.h / 2;
        caixa(ctx, x, y, r.w, r.h, 34, kRevela >= 1 ? C.branco : C.amarelo, 14, 6);
        ctx.save();
        rr(ctx, x + 7, y + 7, r.w - 14, r.h - 14, 28);
        ctx.clip();
        const foto = img.foto;
        const z = zoomLog(1, 1.07, clamp(u / 24));
        const k = foto ? Math.min((r.w - 90) / foto.width, (r.h - 90) / foto.height) * z : 1;
        if (kRevela < 1) ctx.drawImage(tomAmarelo, x, y, r.w, r.h, x, y, r.w, r.h);
        if (kRevela < 1 && silhueta) {
          // misterio: silhueta balancando no tempo, em cima do amarelo
          ctx.save();
          ctx.rotate(0.035 * Math.sin(u * Math.PI));
          ctx.drawImage(silhueta, (-silhueta.width * k) / 2, (-silhueta.height * k) / 2, silhueta.width * k, silhueta.height * k);
          ctx.restore();
        }
        if (kRevela > 0) {
          // revelacao em iris a partir do centro
          ctx.save();
          if (kRevela < 1) {
            ctx.beginPath();
            ctx.arc(0, 0, Math.hypot(r.w, r.h) * 0.55 * kRevela, 0, TAU);
            ctx.clip();
          }
          ctx.fillStyle = C.branco;
          ctx.fillRect(x, y, r.w, r.h);
          if (foto) ctx.drawImage(foto, (-foto.width * k) / 2, (-foto.height * k) / 2, foto.width * k, foto.height * k);
          ctx.restore();
          if (kRevela < 1) {
            ctx.beginPath();
            ctx.arc(0, 0, Math.hypot(r.w, r.h) * 0.55 * kRevela, 0, TAU);
            ctx.lineWidth = 14;
            ctx.strokeStyle = C.tinta;
            ctx.stroke();
          }
        }
        if (kBrilho > 0 && kBrilho < 1) {
          const bx = lerp(-r.w * 0.9, r.w * 0.9, E.inOutCubic(kBrilho));
          ctx.save();
          ctx.rotate(0.38);
          const g = ctx.createLinearGradient(bx - 140, 0, bx + 140, 0);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.5, "rgba(255,255,255,0.6)");
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = g;
          ctx.fillRect(bx - 140, -r.h * 1.6, 280, r.h * 3.2);
          ctx.restore();
        }
        ctx.restore();
      });
    }

    function pilulaDesconto(ctx, cx, cy, sx, sy, rot, kBrilho = -1) {
      if (!R.pct) return;
      em(ctx, cx, cy + 5 * Math.sin(VIVO * Math.PI * 0.5 + 1.3), sx, sy, rot + 0.035 * Math.sin(VIVO * Math.PI * 0.4), 1, () => {
        fonte(ctx, 800, 100, NUM);
        const txt = `-${R.pct}%`;
        const w = ctx.measureText(txt).width + 80;
        const h = 150;
        caixa(ctx, -w / 2, -h / 2, w, h, 75, C.laranja, 11, 6);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        numero(ctx, txt, 0, 6, 100, C.branco);
        if (kBrilho > 0 && kBrilho < 1) {
          ctx.save();
          rr(ctx, -w / 2 + 3, -h / 2 + 3, w - 6, h - 6, 72);
          ctx.clip();
          const bx = lerp(-w, w, E.inOutCubic(kBrilho));
          ctx.rotate(0.4);
          const g = ctx.createLinearGradient(bx - 50, 0, bx + 50, 0);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.5, "rgba(255,255,255,0.75)");
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = g;
          ctx.fillRect(bx - 50, -h * 2, 100, h * 4);
          ctx.restore();
        }
      });
    }

    /** Toque na tela: o dedo chega, aperta, solta ondas e sai. u0 = batida do aperto. */
    function toque(ctx, u, u0, x, y) {
      if (u < u0 - 0.6 || u > u0 + 1.4) return 0;
      const chega = mola(u, u0 - 0.6, MOLA.rapida);
      const sai = E.inCubic(prog(u, u0 + 0.8, u0 + 1.3));
      const aperto = u >= u0 ? Math.max(0, 1 - (u - u0) / 0.35) : prog(u, u0 - 0.15, u0);
      for (let i = 0; i < 2; i++) {
        const k = prog(u, u0 + i * 0.12, u0 + 0.9 + i * 0.12);
        if (k <= 0 || k >= 1) continue;
        ctx.beginPath();
        ctx.arc(x, y, lerp(40, 150, E.outCubic(k)), 0, TAU);
        ctx.lineWidth = 8 * (1 - k);
        ctx.strokeStyle = C.tinta;
        ctx.stroke();
      }
      const px = x + (1 - chega) * 90 + sai * 70;
      const py = y + (1 - chega) * 180 + sai * 140;
      em(ctx, px, py, 1 - 0.18 * aperto, 1 - 0.18 * aperto, 0, chega * (1 - sai), () => {
        ctx.beginPath();
        ctx.arc(0, 6, 40, 0, TAU);
        ctx.fillStyle = "rgba(17,24,39,0.35)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 40, 0, TAU);
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = C.tinta;
        ctx.stroke();
      });
      return aperto;
    }

    /** Aviso curto que pula (tipo notificacao): "copiado" / "preco conferido", com o check desenhado. */
    function aviso(ctx, u, u0, x, y, txt) {
      const k = mola(u, u0, MOLA.pulo);
      const sai = E.inCubic(prog(u, u0 + 2.4, u0 + 2.8));
      if (k <= 0 || sai >= 1) return;
      em(ctx, x, y - sai * 30, k, k, -0.03, 1 - sai, () => {
        fonte(ctx, 800, 42, "Display");
        const w = ctx.measureText(txt).width + 120;
        caixa(ctx, -w / 2, -40, w, 80, 40, C.tinta, 0, 0);
        ctx.beginPath();
        ctx.arc(-w / 2 + 44, 0, 20, 0, TAU);
        ctx.fillStyle = C.amarelo;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 35, 1);
        ctx.lineTo(-w / 2 + 42, 9);
        ctx.lineTo(-w / 2 + 55, -8);
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = C.tinta;
        ctx.stroke();
        ctx.fillStyle = C.branco;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, -w / 2 + 78, 3);
      });
    }

    function pilulaLoja(ctx, cx, cy, esc) {
      em(ctx, cx, cy, esc, esc, 0, 1, () => {
        const h = 84;
        if (img.logo) {
          const lh = 48;
          const lw = Math.min(240, (img.logo.width / img.logo.height) * lh);
          const w = lw + 68;
          caixa(ctx, -w / 2, -h / 2, w, h, 42, C.branco, 7, 5);
          ctx.drawImage(img.logo, -lw / 2, -lh / 2, lw, lh);
          return;
        }
        if (!R.loja) return;
        fonte(ctx, 800, 40, "Mono");
        const w = ctx.measureText(R.loja).width + 68;
        caixa(ctx, -w / 2, -h / 2, w, h, 42, C.branco, 7, 5);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(R.loja, 0, 3);
      });
    }

    function sticker(ctx, nome, cx, cy, largura, sx, sy, rot) {
      const s = img[`st_${nome}`];
      if (!s) return;
      em(ctx, cx, cy, sx, sy, rot, 1, () => imagemCentrada(ctx, s, 0, 0, largura));
    }

    /** Preco grande: "R$" pequeno no alto, inteiro enorme, centavos sobrescritos. */
    function blocoPreco(ctx, valor, comCaixa, aperto = 0) {
      const p = typeof valor === "number" ? partesPreco(valor) : valor;
      fonte(ctx, 800, 66, NUM);
      const wRs = ctx.measureText("R$").width;
      fonte(ctx, 800, 168, NUM);
      const wInt = ctx.measureText(p.inteiro).width;
      fonte(ctx, 800, 72, NUM);
      const wCent = p.centavos ? ctx.measureText(`,${p.centavos}`).width : 0;
      const gap = NUM === "Numeros" && ESTILO_NUM === "figurinha" ? 30 : 18;
      const total = wRs + gap + wInt + (p.centavos ? gap / 2 + wCent : 0);
      if (aperto) ctx.translate(0, 10 * aperto);
      if (comCaixa) caixa(ctx, -total / 2 - 46, -112, total + 92, 214, 28, C.amarelo, 14 - 10 * aperto, 6);
      let x = -total / 2;
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
      fonte(ctx, 800, 66, NUM);
      numero(ctx, "R$", x, -14, 66, C.tinta);
      x += wRs + gap;
      fonte(ctx, 800, 168, NUM);
      numero(ctx, p.inteiro, x, 62, 168, C.tinta);
      x += wInt + gap / 2;
      if (p.centavos) {
        fonte(ctx, 800, 72, NUM);
        numero(ctx, `,${p.centavos}`, x, -6, 72, C.tinta);
      }
    }

    /**
     * Abertura de impacto (0 a ~1,7s): o gancho no quadro 0, sem logo nem introducao.
     * Numero gigante (ou "?") no centro, uma linha curta em cima e a pergunta embaixo com marca amarela.
     * Tudo ja legivel no 1o quadro; o movimento vem da camera (soco de zoom), dos raios girando
     * e do quique na batida. O fundo fica por conta de quem chama (cada modelo tem o seu).
     * A = roteiro.abertura: { topo, numero, sufixo?, base, foto? }.
     */
    function abertura(ctx, u, A, parado = false, { escuro = false } = {}) {
      if (!A) return;
      const uu = parado ? 8 : u;
      const comFoto = Boolean(A.foto && img.foto);
      const yNum = comFoto ? 720 : 930;
      // raios saindo do numero (a "explosao" do quadro 0), girando devagar
      ctx.save();
      ctx.translate(W / 2, yNum);
      ctx.rotate((parado ? 0 : VIVO) * 0.06);
      const nRaios = 18;
      for (let i = 0; i < nRaios; i++) {
        const a0 = (i / nRaios) * TAU;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 1700, a0, a0 + (TAU / nRaios) * 0.5);
        ctx.closePath();
        ctx.fillStyle = "rgba(255,255,255,0.07)";
        ctx.fill();
      }
      ctx.restore();
      // soco de zoom: comeca grande no quadro 0 e assenta com mola; quique em cada batida
      const kSoco = parado ? 1 : mola(uu, 0, MOLA.pulo);
      const quique = parado ? 0 : 0.035 * Math.max(0, balanco(uu - Math.max(1, Math.floor(uu)), 2, 6)) * (uu >= 1 ? 1 : 0);
      const escNum = lerp(1.14, 1, kSoco) + quique;
      const misterio = /\?/.test(A.numero);
      const familia = misterio ? "Display" : NUM;
      // tamanho do numero: o maior que cabe em 900px (com o sufixo)
      let tam = comFoto ? 250 : 320;
      const largura = () => {
        fonte(ctx, 800, tam, familia);
        let w = ctx.measureText(A.numero).width;
        if (A.sufixo) {
          fonte(ctx, 800, tam * 0.36, NUM);
          w += ctx.measureText(A.sufixo).width + 16;
        }
        return w;
      };
      while (tam > 120 && largura() > 840) tam -= 10;
      const wTotal = largura();
      // brilhos em volta do numero, piscando na batida
      [
        [-1, -0.9, 46, 0.2],
        [1, -0.75, 34, 0.45],
        [0.92, 0.95, 40, 0.7],
        [-0.95, 0.85, 28, 0.95],
      ].forEach(([sx, sy, r, u0], i) => {
        const k = parado ? 1 : mola(uu, u0 - 0.3, MOLA.geleia);
        const pisca = 0.82 + 0.18 * Math.cos((uu - u0) * Math.PI * 2);
        brilho(ctx, W / 2 + sx * (wTotal / 2 + 40), yNum + sy * tam * 0.55, r * k * pisca, uu * 0.3 + i, i % 2 ? C.branco : C.amarelo);
      });
      em(ctx, W / 2, yNum, escNum, escNum, -0.035 + 0.02 * (parado ? 0 : balanco(uu, 1.6, 3)), 1, () => {
        fonte(ctx, 800, tam, familia);
        const wN = ctx.measureText(A.numero).width;
        const x0 = -wTotal / 2;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        const sombra = tam * 0.07;
        const pintar = (txt, x, y, t, fam) => {
          fonte(ctx, 800, t, fam);
          ctx.lineWidth = t * 0.12;
          ctx.strokeStyle = C.tinta;
          ctx.fillStyle = C.tinta;
          ctx.strokeText(txt, x + sombra, y + sombra);
          ctx.fillText(txt, x + sombra, y + sombra);
          ctx.strokeText(txt, x, y);
          ctx.fillStyle = C.amarelo;
          ctx.fillText(txt, x, y);
        };
        pintar(A.numero, x0, tam * 0.04, tam, familia);
        if (A.sufixo) pintar(A.sufixo, x0 + wN + 16, tam * 0.2, tam * 0.36, NUM);
      });
      // linha de cima: pilula de tinta, entra girando de leve
      const yTopo = yNum - tam * 0.5 - 120;
      const kTopo = parado ? 1 : mola(uu, -0.35, MOLA.rapida);
      em(ctx, W / 2, yTopo + (1 - kTopo) * 30, 1, 1, -0.03 + 0.03 * (parado ? 0 : balanco(uu, 1.8, 4)), 1, () => {
        let t = 76;
        fonte(ctx, 800, t, "Display");
        while (t > 44 && ctx.measureText(A.topo).width > 820) fonte(ctx, 800, (t -= 4), "Display");
        const w = ctx.measureText(A.topo).width + 80;
        // no fundo escuro (raio-x, show) a pilula vira branca para nao sumir
        caixa(ctx, -w / 2, -t * 0.82, w, t * 1.64, t * 0.82, escuro ? C.branco : C.tinta, 0, 0);
        ctx.fillStyle = escuro ? C.tinta : C.branco;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(A.topo, 0, t * 0.05);
      });
      // foto do produto (raio-x / caro ou barato): polaroide torta que balanca na batida
      let yBase = yNum + tam * 0.55 + 120;
      if (comFoto) {
        const f = img.foto;
        const kF = parado ? 1 : mola(uu, -0.2, MOLA.pulo);
        const cw = 560;
        const ch = 440;
        const cy = yNum + tam * 0.5 + 60 + ch / 2;
        em(ctx, W / 2, cy + (1 - kF) * 60, lerp(0.9, 1, kF), lerp(0.9, 1, kF), 0.045 + 0.02 * (parado ? 0 : Math.sin(uu * Math.PI)), 1, () => {
          caixa(ctx, -cw / 2, -ch / 2, cw, ch, 26, C.branco, 12, 6);
          const k = Math.min((cw - 70) / f.width, (ch - 70) / f.height);
          ctx.drawImage(f, (-f.width * k) / 2, (-f.height * k) / 2, f.width * k, f.height * k);
        });
        yBase = cy + ch / 2 + 110;
      }
      // pergunta embaixo com a marca amarela correndo por tras
      let tb = 92;
      fonte(ctx, 800, tb, "Display");
      while (tb > 56 && ctx.measureText(A.base).width > 900) fonte(ctx, 800, (tb -= 4), "Display");
      // a marca ja vem inteira no quadro 0 (legivel em qualquer fundo); o movimento e o soco + um brilho passando
      const kBase = parado ? 1 : mola(uu, 0.15, MOLA.pulo);
      const escBase = lerp(1.1, 1, kBase);
      ctx.save();
      ctx.translate(W / 2, yBase);
      ctx.rotate(0.012);
      ctx.scale(escBase, escBase);
      ctx.translate(-W / 2, -yBase);
      linhaMascara(ctx, A.base, W / 2, yBase, tb, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo, kMarca: 1 });
      const kBr = parado ? -1 : prog(uu, 0.5, 1.4);
      if (kBr > 0 && kBr < 1) {
        fonte(ctx, 800, tb, "Display");
        const w = ctx.measureText(A.base).width + 44;
        ctx.translate(W / 2, yBase);
        rr(ctx, -w / 2, -tb * 0.56, w, tb * 1.1, 12);
        ctx.clip();
        const bx = lerp(-w * 0.7, w * 0.7, E.inOutCubic(kBr));
        ctx.rotate(0.35);
        const g = ctx.createLinearGradient(bx - 60, 0, bx + 60, 0);
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(0.5, "rgba(255,255,255,0.7)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(bx - 60, -tb * 2, 120, tb * 4);
      }
      ctx.restore();
    }

    // ---------- cenas ----------
    const cardA = { x: 80, y: 680, w: 920, h: 760 };
    const cardC = { x: 170, y: 616, w: 740, h: 480 };

    /** Gancho (0 a 2s) e o fecho do loop. `parado` = desenhado ja assentado (fecho). */
    function cenaGancho(ctx, u, parado) {
      brilhosNoAr(ctx, parado ? 0 : u, C.amarelo);
      marca(ctx, false);
      linhaMascara(ctx, R.gancho[0], W / 2, 428, 96, 800, "Display", C.tinta, 1);
      // tudo ja montado no quadro 0 (o loop fecha igual); o movimento vem da batida
      linhaMascara(ctx, R.gancho[1], W / 2, 546, 96, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
      // misterio ate a batida 2 (1s): silhueta + "?"; ai a iris revela o produto e o desconto bate
      const uu = parado ? 0 : u;
      const kRevela = E.inOutCubic(prog(uu, 1.8, 2.25));
      const batida = Math.max(0, balanco(uu - Math.floor(Math.min(uu, 1.99)), 2, 6));
      const pulsoRevela = 0.05 * Math.max(0, balanco(uu - 2, 1.8, 5));
      cardProduto(ctx, cardA, uu, 1 + 0.015 * batida * (uu < 2 ? 1 : 0) + pulsoRevela, 0, -1, kRevela);
      if (kRevela < 1) {
        const kQ = 1 - E.inCubic(prog(uu, 1.75, 2.05));
        const pulo = 0.12 * batida;
        em(ctx, W / 2, cardA.y + cardA.h / 2, kQ * (1 + pulo), kQ * (1 - pulo * 0.6), 0.08 * Math.sin(uu * Math.PI), 1, () => {
          ctx.beginPath();
          ctx.arc(0, 8, 118, 0, TAU);
          ctx.fillStyle = C.tinta;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(0, 0, 118, 0, TAU);
          ctx.fillStyle = C.branco;
          ctx.fill();
          ctx.lineWidth = 7;
          ctx.strokeStyle = C.tinta;
          ctx.stroke();
          fonte(ctx, 800, 170, "Display");
          ctx.fillStyle = C.tinta;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("?", 4, 8);
        });
      }
      // depois da revelacao: desconto bate com amasso, loja e selo entram em seguida
      const kSlam = mola(uu, 2, MOLA.pulo);
      const amasso = 0.16 * balanco(uu - 2, 2.2, 5);
      pilulaDesconto(ctx, 240, 690, kSlam * (1 + amasso), kSlam * (1 - amasso), -0.08, prog(uu, 2.4, 2.95));
      const kLoja = mola(uu, 2.5, MOLA.pulo);
      pilulaLoja(ctx, 300, 1440 + (1 - kLoja) * 50, kLoja);
      const kSelo = mola(uu, 2.9, MOLA.geleia);
      sticker(ctx, R.seloGancho, 790, 1430, 320, kSelo, kSelo, 0.12 + 0.08 * balanco(uu - 2.9, 1.4, 3));
    }

    function cenaPreco(ctx, u) {
      brilhosNoAr(ctx, u, C.amarelo);
      marca(ctx, false);
      // empurrao do texto: gancho sobe e o nome entra por baixo (u 3.7 a 4.25), na mesma mascara
      const kPush = E.inOutExpo(prog(u, 3.45, 4));
      ctx.save();
      ctx.beginPath();
      ctx.rect(-80, 352, W + 160, 262);
      ctx.clip();
      if (kPush < 1) {
        ctx.save();
        ctx.translate(0, -kPush * 270);
        linhaMascara(ctx, R.gancho[0], W / 2, 428, 96, 800, "Display", C.tinta, 1);
        linhaMascara(ctx, R.gancho[1], W / 2, 546, 96, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
        ctx.restore();
      }
      ctx.save();
      ctx.translate(0, (1 - kPush) * 270);
      let tamTit = 80;
      let linhasTit = [];
      for (tamTit of [80, 72, 64]) {
        fonte(ctx, 800, tamTit, "Display");
        linhasTit = quebrarLinhas(ctx, R.titulo, 900, 99);
        if (linhasTit.length <= 2) break;
      }
      if (linhasTit.length > 2) linhasTit = quebrarLinhas(ctx, R.titulo, 900, 2);
      const passo = Math.round(tamTit * 1.12);
      const y0 = linhasTit.length > 1 ? 487 - passo / 2 : 487;
      linhasTit.forEach((l, i) => linhaMascara(ctx, l, W / 2, y0 + i * passo, tamTit, 800, "Display", C.tinta, 1));
      ctx.restore();
      ctx.restore();

      // card: assenta no layout compacto (u 8) com mola
      const kCard = mola(u, 8, MOLA.suave);
      const card = {
        x: lerp(cardA.x, cardC.x, kCard),
        y: lerp(cardA.y, cardC.y, kCard),
        w: lerp(cardA.w, cardC.w, kCard),
        h: lerp(cardA.h, cardC.h, kCard),
      };
      const bump = 0.035 * Math.max(0, balanco(u - 4, 1.8, 6)) + 0.03 * Math.max(0, balanco(u - 12, 1.8, 6));
      cardProduto(ctx, card, u, 1 + bump, 0, prog(u, 5, 6.4));
      const wig = u >= 16 ? 0.1 * balanco(u - 16, 2.6, 3.5) : 0;
      pilulaDesconto(ctx, lerp(240, 300, kCard), lerp(690, card.y + 14, kCard), lerp(1, 0.82, kCard), lerp(1, 0.82, kCard), -0.08 + wig);
      // selo do gancho sai girando no empurrao
      const kSai = E.inCubic(prog(u, 3.45, 3.95));
      if (kSai < 1) sticker(ctx, R.seloGancho, 790 + kSai * 300, 1430, 320, 1 - kSai * 0.4, 1 - kSai * 0.4, 0.12 + kSai * 0.8);
      pilulaLoja(ctx, lerp(300, W / 2, kCard), lerp(1440, card.y + card.h + 4, kCard), lerp(1, 0.92, kCard));

      // ---- preco ----
      const yDe = 1212;
      const yPor = 1372;
      if (temDe) {
        const kDe = mola(u, 8.5, MOLA.rapida);
        const kSaiDe = E.inCubic(prog(u, 14, 14.45));
        if (kSaiDe < 1) {
          ctx.save();
          ctx.translate(-kSaiDe * 700 + 12 * Math.max(0, balanco(u - 10.15, 5, 7)), 0);
          linhaMascara(ctx, `de ${precoDe}`, W / 2, yDe, 64, 500, "Mono", C.cinza, kDe);
          const kRisco = E.outExpo(prog(u, 10, 10.45));
          if (kRisco > 0) {
            fonte(ctx, 500, 64, "Mono");
            const lw = ctx.measureText(`de ${precoDe}`).width + 34;
            ctx.strokeStyle = C.laranja;
            ctx.lineWidth = 11;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(W / 2 - lw / 2, yDe + 12);
            ctx.lineTo(W / 2 - lw / 2 + lw * kRisco, yDe + 12 - 10 * kRisco);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      const inicio = temDe ? 10 : 9;
      if (u >= inicio) {
        let valor;
        if (u < 12 && temDe) {
          const k = E.inOutCubic(prog(u, 10, 12));
          const passoV = R.preco >= 100 ? 1 : 0.01;
          valor = Math.round(zoomLog(R.precoAntigo, R.preco, k) / passoV) * passoV;
        } else valor = R.preco;
        const kEntra = mola(u, inicio, MOLA.rapida);
        const kSlam = mola(u, 12, MOLA.pulo);
        const amasso = u >= 12 ? 0.14 * balanco(u - 12, 2.2, 5) : 0;
        const esc = u < 12 ? lerp(0.7, 0.92, kEntra) : lerp(1.45, 1, kSlam);
        const yP = u < 14 ? yPor : lerp(yPor, 1252, mola(u, 14, MOLA.suave));
        em(ctx, W / 2, yP, esc * (1 + amasso), esc * (1 - amasso), u >= 12 ? -0.022 : 0, 1, () => blocoPreco(ctx, u >= 12 ? precoFinal : valor, u >= 12));
        // linhas de impacto (no traco dos stickers) e brilhos no tempo forte
        if (u >= 12 && u < 13.4) {
          const k = prog(u, 12, 13.2);
          ctx.save();
          ctx.translate(W / 2, yP);
          ctx.strokeStyle = C.tinta;
          ctx.lineCap = "round";
          ctx.lineWidth = 10 * (1 - k);
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * TAU + 0.2;
            const r1 = lerp(250, 520, E.outCubic(k));
            const r2 = r1 + lerp(90, 10, k);
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * r1 * 1.55, Math.sin(a) * r1 * 0.62);
            ctx.lineTo(Math.cos(a) * r2 * 1.55, Math.sin(a) * r2 * 0.62);
            ctx.stroke();
          }
          ctx.restore();
        }
        // rabisco de caneta em volta do preco (u 16): o "olha isso" de quem marcou a oferta
        if (u >= 17) {
          const k = E.outCubic(prog(u, 17, 17.9));
          ctx.save();
          ctx.translate(W / 2, yP + 4);
          ctx.rotate(-0.06);
          ctx.strokeStyle = C.laranja;
          ctx.lineWidth = 10;
          ctx.lineCap = "round";
          ctx.beginPath();
          const voltas = 1.12;
          const passos = Math.max(2, Math.round(90 * k));
          for (let i = 0; i <= passos; i++) {
            const a = -2.4 + (i / 90) * TAU * voltas;
            const rx = 385 + 12 * Math.sin(a * 3 + 1);
            const ry = 126 + 8 * Math.cos(a * 2);
            const x = Math.cos(a) * rx;
            const y = Math.sin(a) * ry;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();
        }
        if (u >= 12.2) {
          const pos = [
            [-330, -120, 46],
            [345, -95, 36],
            [-300, 120, 30],
            [320, 130, 42],
          ];
          pos.forEach(([dx, dy, r], i) => {
            const k = mola(u, 12.2 + i * 0.12, MOLA.geleia);
            const some = E.inCubic(prog(u, 15.5 + i * 0.1, 16));
            if (some >= 1) return;
            brilho(ctx, W / 2 + dx, yP + dy, r * k * (1 - some), (u - 12) * 0.4 + i);
          });
        }
      }
      // economia (u 12.6) e prova (u 14): troca em empurrao lateral, as duas na tela
      const kTroca = E.inOutExpo(prog(u, 14, 14.55));
      if (R.economia > 0 && u >= 12.6 && kTroca < 1) {
        const k = mola(u, 12.6, MOLA.pulo);
        em(ctx, W / 2 - kTroca * W, 1532 + (1 - k) * 80, 1, 1, 0, clamp(k * 3), () => {
          fonte(ctx, 800, 46, "Display");
          const txt = `economia de ${reais(R.economia)}`;
          const w = ctx.measureText(txt).width + 76;
          caixa(ctx, -w / 2, -44, w, 88, 44, C.azul, 7, 5);
          ctx.fillStyle = C.branco;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, 0, 3);
        });
      }
      if (u >= 14) {
        const x = W / 2 + (1 - kTroca) * W;
        if (R.prova.tipo === "cupom") {
          const ap = apertoEm(u, U_TOQUE);
          em(ctx, x, 1468 + 8 * ap, 1, 1, -0.015, 1, () => {
            fonte(ctx, 800, 76, "Mono");
            const txt = R.prova.codigo;
            const w = Math.max(540, ctx.measureText(txt).width + 130);
            caixa(ctx, -w / 2, -92, w, 184, 24, u >= U_TOQUE && u < U_TOQUE + 0.5 ? "#fff7d6" : C.branco, 11 - 8 * ap, 6);
            ctx.setLineDash([18, 13]);
            ctx.lineWidth = 5;
            ctx.strokeStyle = C.laranja;
            rr(ctx, -w / 2 + 17, -75, w - 34, 150, 15);
            ctx.stroke();
            ctx.setLineDash([]);
            // depois do toque o rotulo troca: "use o cupom" -> check + "copiado!"
            trocaRotulo(ctx, u, 0, -38, 40, () => {
              fonte(ctx, 500, 34, "Mono");
              ctx.fillStyle = C.cinza;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText("usa o cupom", 0, 0);
            }, () => rotuloComCheck(ctx, "copiado!", 34, "Mono", C.laranja, C.branco));
            fonte(ctx, 800, 76, "Mono");
            ctx.fillStyle = C.tinta;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(txt, 0, 26);
          });
        } else {
          const ap = apertoEm(u, U_TOQUE);
          em(ctx, x, 1468 + 6 * ap, 1 - 0.03 * ap, 1 - 0.03 * ap, 0, 1, () => {
            fonte(ctx, 800, 52, "Display");
            const txt = R.prova.linha;
            const w = ctx.measureText(txt).width + 88;
            caixa(ctx, -w / 2, -50, w, 100, 50, C.tinta, 0, 0);
            trocaRotulo(ctx, u, 0, 4, 100, () => {
              fonte(ctx, 800, 52, "Display");
              ctx.fillStyle = C.amarelo;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(txt, 0, 0);
            }, () => rotuloComCheck(ctx, "preço conferido", 52, "Display", C.amarelo, C.tinta));
          });
        }
        const kSt = mola(u, 14.3, MOLA.geleia);
        sticker(ctx, R.prova.selo, 856, card.y + card.h * 0.4, 330, kSt, kSt, 0.14 + 0.05 * Math.sin((u - 14) * Math.PI * 0.5));
      }
    }

    const U_TOQUE = 15.5;
    /** Abertura de impacto do achado: ate a batida 1,7; o empurrao pousa na revelacao (batida 2,1). */
    const U_ABRE = 1.7;
    const U_ABRE_FIM = 2.1;
    function apertoEm(u, u0) {
      return u >= u0 ? Math.max(0, 1 - (u - u0) / 0.35) : prog(u, u0 - 0.15, u0);
    }
    /** Interacao na cena do preco: o dedo toca o cupom (copiado!) ou o selo do preco (conferido hoje). */
    function interacaoPreco(ctx, u) {
      toque(ctx, u, U_TOQUE, W / 2 + 170, R.prova.tipo === "cupom" ? 1500 : 1482);
    }
    /** Troca de rotulo com mascara: o antigo sobe e sai, o novo sobe e entra. */
    function trocaRotulo(ctx, u, x, y, alto, antigo, novo) {
      const k = E.inOutCubic(prog(u, U_TOQUE + 0.05, U_TOQUE + 0.45));
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 600, y - alto / 2, 1200, alto);
      ctx.clip();
      if (k < 1) {
        ctx.save();
        ctx.translate(x, y - k * alto);
        antigo();
        ctx.restore();
      }
      if (k > 0) {
        ctx.save();
        ctx.translate(x, y + (1 - k) * alto);
        novo();
        ctx.restore();
      }
      ctx.restore();
    }
    /** Rotulo com o check desenhado na frente (sem depender de glifo da fonte). */
    function rotuloComCheck(ctx, txt, tam, familia, cor, corCheck) {
      fonte(ctx, 800, tam, familia);
      const w = ctx.measureText(txt).width;
      const r = tam * 0.48;
      const total = w + r * 2 + 14;
      const cx = -total / 2 + r;
      ctx.beginPath();
      ctx.arc(cx, 0, r, 0, TAU);
      ctx.fillStyle = cor;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.45, r * 0.02);
      ctx.lineTo(cx - r * 0.1, r * 0.38);
      ctx.lineTo(cx + r * 0.5, -r * 0.35);
      ctx.lineWidth = Math.max(4, tam * 0.11);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = corCheck;
      ctx.stroke();
      ctx.fillStyle = cor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, cx + r + 14, tam * 0.04);
    }

    function cenaCta(ctx, u) {
      brilhosNoAr(ctx, u, C.amarelo);
      marca(ctx, true);
      const kM = mola(u, 18.6, MOLA.pulo);
      // o mascote segue pulando no relogio real (tambem na pausa da chamada)
      const pulo = u > 19.8 ? -Math.abs(Math.sin((VIVO - segDe(19.8) / BEAT) * Math.PI)) * 16 : 0;
      const amasso = 0.1 * balanco(u - 19.15, 2, 4);
      // sombra no chao: o mascote pisa em algum lugar
      if (kM > 0.05) {
        const esc = 1 + pulo / 80;
        ctx.beginPath();
        ctx.ellipse(W / 2, 1052, 150 * esc, 22 * esc, 0, 0, TAU);
        ctx.fillStyle = `rgba(10,20,80,${0.35 * clamp(kM)})`;
        ctx.fill();
      }
      // brilhos em volta do mascote, piscando na batida
      [
        [-250, -170, 34, 19.4],
        [240, -210, 26, 19.6],
        [270, 80, 30, 19.9],
        [-230, 110, 22, 20.1],
      ].forEach(([dx, dy, r, u0], i) => {
        const k = mola(u, u0, MOLA.geleia);
        const pisca = 0.8 + 0.2 * Math.cos((u - u0) * Math.PI * 2);
        brilho(ctx, W / 2 + dx, 800 + dy, r * k * pisca, u * 0.3 + i, i % 2 ? C.branco : C.amarelo);
      });
      if (img.st_mascote)
        em(ctx, W / 2, lerp(1350, 800, kM) + pulo, 1 + amasso, 1 - amasso, -0.05 * balanco(u - 18.9, 1.2, 2.5), clamp(kM * 4), () =>
          imagemCentrada(ctx, img.st_mascote, 0, 0, 480)
        );
      linhaMascara(ctx, R.cta.linha1, W / 2, 1150, 86, 800, "Display", C.branco, mola(u, 19.3, MOLA.rapida));
      const kMarca = E.outExpo(prog(u, 19.8, 20.4));
      linhaMascara(ctx, R.cta.destaque, W / 2, 1264, 98, 800, "Display", C.tinta, mola(u, 19.7, MOLA.rapida), { marcaTexto: C.amarelo, kMarca });
      const k3 = mola(u, 20.3, MOLA.pulo);
      const flutua = u > 20.9 ? Math.sin((VIVO - segDe(20.9) / BEAT) * Math.PI) * 7 : 0;
      const apBio = apertoEm(u, 21.6);
      em(ctx, W / 2, 1408 + flutua + (1 - k3) * 40 + 7 * apBio, k3, k3, 0, 1, () => {
        fonte(ctx, 800, 54, "Mono");
        const txt = `↑ ${R.cta.pilula}`;
        const w = ctx.measureText(txt).width + 84;
        caixa(ctx, -w / 2, -52, w, 104, 52, u >= 21.6 && u < 22.1 ? C.amarelo : C.branco, 9 - 7 * apBio, 5);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, 4);
      });
      linhaMascara(ctx, R.cta.envio, W / 2, 1534, 48, 500, "Display", "rgba(255,255,255,0.94)", mola(u, 21.2, MOLA.rapida));
      toque(ctx, u, 21.6, W / 2 + 120, 1418);
    }

    /** Mais amostras (desfoque de movimento) so onde a imagem anda rapido. */
    function amostras(t) {
      const u = uDe(t);
      // empurroes de tela inteira andam muito por quadro: mais sub-quadros para nao virar "eco"
      const empurrao = [
        [U_ABRE, U_ABRE_FIM + 0.05],
        [3.4, 4.05],
        [18.4, 19.05],
        [23.1, 24],
      ];
      if (empurrao.some(([a, b]) => u >= a && u <= b)) return 12;
      const rapido = [
        [1.8, 2.3],
        [9.9, 11.95],
        [13.9, 14.7],
      ];
      return rapido.some(([a, b]) => u >= a && u <= b) ? 4 : 1;
    }

    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const tremer = (u0, amp) => {
        if (u < u0) return;
        const a = amp * Math.exp(-(u - u0) / 0.35);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      };
      if (R.abertura) tremer(0, 16);
      tremer(2, 12);
      tremer(12, 14);

      const kCta = E.inOutExpo(prog(u, 18.45, 19));
      const kVolta = E.inOutExpo(prog(u, 23.15, 24));
      const zFim = (uu) => (uu > 15.5 ? zoomLog(1, 1.045, E.inOutCubic(prog(uu, 15.5, 18.45))) : 1);
      const cenaPrecoComCamera = (uu) => {
        const z = zFim(uu);
        ctx.save();
        ctx.translate(W / 2, 980);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -980);
        cenaPreco(ctx, uu);
        interacaoPreco(ctx, uu);
        ctx.restore();
      };
      if (R.abertura && u < U_ABRE) {
        fundo(ctx, u, true);
        abertura(ctx, u, R.abertura);
      } else if (R.abertura && u < U_ABRE_FIM) {
        // empurrao vertical: a abertura sobe e a revelacao do produto chega por baixo
        const k = E.inOutExpo(prog(u, U_ABRE, U_ABRE_FIM));
        ctx.save();
        ctx.translate(0, -k * H);
        fundo(ctx, u, true);
        abertura(ctx, u, R.abertura);
        ctx.restore();
        ctx.save();
        ctx.translate(0, (1 - k) * H);
        fundo(ctx, u, false);
        cenaGancho(ctx, u, false);
        ctx.restore();
      } else if (u < 3.44) {
        fundo(ctx, u, false);
        cenaGancho(ctx, u, false);
      } else if (u < 18.45) {
        fundo(ctx, u, false);
        cenaPrecoComCamera(u);
      } else if (u < 23.15) {
        // empurrao vertical: preco sobe, chamada vem de baixo (as duas na tela)
        if (kCta < 1) {
          ctx.save();
          ctx.translate(0, -kCta * H);
          fundo(ctx, u, false);
          cenaPrecoComCamera(Math.min(u, 18.45));
          ctx.restore();
        }
        ctx.save();
        ctx.translate(0, (1 - kCta) * H);
        fundo(ctx, u, true);
        cenaCta(ctx, u);
        ctx.restore();
        // linhas de velocidade enquanto a tela sobe
        const vel = kCta > 0 && kCta < 1 ? Math.sin(Math.PI * kCta) : 0;
        if (vel > 0.05) {
          for (let i = 0; i < 9; i++) {
            const r = mulberry32(300 + i);
            const x = r() * W;
            const comp = 300 + r() * 500;
            const y = ((r() * H - u * 900) % (H + comp)) + H * 0.1;
            ctx.fillStyle = i % 3 === 0 ? `rgba(250,202,21,${0.8 * vel})` : `rgba(255,255,255,${0.55 * vel})`;
            ctx.fillRect(x, y, 6 + r() * 6, comp * vel);
          }
        }
      } else {
        // empurrao lateral de volta ao gancho: fecha em loop
        ctx.save();
        ctx.translate(-kVolta * W, 0);
        fundo(ctx, u, true);
        cenaCta(ctx, u);
        ctx.restore();
        ctx.save();
        ctx.translate((1 - kVolta) * W, 0);
        if (R.abertura) {
          // fecha em loop no quadro da abertura
          fundo(ctx, 0, true);
          abertura(ctx, 0, R.abertura, true);
        } else {
          fundo(ctx, u, false);
          cenaGancho(ctx, 24, true);
        }
        ctx.restore();
      }
      // flash curto so no tempo forte do preco (o momento estrutural)
      if (u >= 12 && u < 12.25) {
        ctx.fillStyle = `rgba(255,255,255,${0.25 * (1 - prog(u, 12, 12.25))})`;
        ctx.fillRect(-100, -100, W + 200, H + 200);
      }
      ctx.restore();
    }

    return {
      // inicio de cada cena, em segundos: a narracao fala cada frase no comeco da sua cena
      marcas: { gancho: 0, preco: segDe(3.44), chamada: segDe(18.45) },
      respiro,
      desenhar,
      amostras,
      kit: { fundo, marca, linhaMascara, cardProduto, pilulaDesconto, pilulaLoja, blocoPreco, sticker, brilhosNoAr, toque, apertoEm, abertura },
    };
  }

  // ---------- modelo "top 3 do dia" (16s, 32 batidas) ----------
  // 0-2s podio com "?" | 2-5s 3o lugar | 5-8s 2o | 8-12s 1o (drop) | 12-16s resumo salvavel | volta ao podio
  function criarCenaTop3(d, rec) {
    const { uDe, segDe, respiro } = relogioDe(PAUSAS_TOP3);
    const R = d.roteiro;
    const img = rec.img;
    const itens = R.itens;
    // um "kit" por item: reaproveita card, pilulas e preco do modelo principal com a foto e a loja de cada um
    const kits = itens.map((it, i) =>
      criarCena(
        { roteiro: { ...it, gancho: ["", ""], prova: { tipo: "urgencia", linha: "", selo: "corre" }, seloGancho: "achadao", cta: {} } },
        { img: { ...img, foto: img[`foto${i}`], logo: img[`logo${i}`] } }
      ).kit
    );
    const K = kits[0];
    const MEDALHA = [
      { cor: C.amarelo, texto: C.tinta },
      { cor: "#d9dde3", texto: C.tinta },
      { cor: C.laranja, texto: C.branco },
    ];
    // ordem de entrada: 3o, 2o, 1o
    const ENTRADA = [
      { i: 2, u0: 4, u1: 10 },
      { i: 1, u0: 10, u1: 16 },
      { i: 0, u0: 16, u1: 24 },
    ];

    function medalha(ctx, cx, cy, r, pos, esc, rot) {
      em(ctx, cx, cy, esc, esc, rot, 1, () => {
        ctx.beginPath();
        ctx.arc(0, 8, r, 0, TAU);
        ctx.fillStyle = C.tinta;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fillStyle = MEDALHA[pos].cor;
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = C.tinta;
        ctx.stroke();
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.8, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        fonte(ctx, 800, r * 1.05, "Display");
        ctx.fillStyle = MEDALHA[pos].texto;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(pos + 1), -r * 0.12, 6);
        fonte(ctx, 800, r * 0.42, "Display");
        ctx.fillText("º", r * 0.34, -r * 0.22);
      });
    }

    function podio(ctx, u, k) {
      // tres blocos: 2o (esq), 1o (centro, mais alto), 3o (dir)
      const base = 1430;
      const blocos = [
        { pos: 1, x: 150, w: 260, h: 300 },
        { pos: 0, x: 410, w: 260, h: 420 },
        { pos: 2, x: 670, w: 260, h: 220 },
      ];
      blocos.forEach((b, j) => {
        const kb = mola(u, -0.4 + j * 0.15, MOLA.pulo) * k;
        const h = b.h * kb;
        if (h < 2) return;
        caixa(ctx, b.x, base - h, b.w, h, 18, b.pos === 0 ? C.amarelo : b.pos === 1 ? C.branco : C.laranja, 10, 6);
        fonte(ctx, 800, 110, NUM);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        numero(ctx, String(b.pos + 1), b.x + b.w / 2, base - h + 90, 110, b.pos === 2 ? C.branco : C.tinta);
        // cartinha com "?" pulando em cima de cada bloco
        const pulo = Math.abs(Math.sin((u + j * 0.33) * Math.PI)) * -22;
        em(ctx, b.x + b.w / 2, base - h - 110 + pulo, kb, kb, (j - 1) * 0.06, 1, () => {
          caixa(ctx, -85, -95, 170, 190, 22, C.branco, 9, 5);
          fonte(ctx, 800, 120, "Display");
          ctx.fillStyle = C.azul;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("?", 0, 8);
        });
      });
    }

    // abertura de impacto (numero absurdo no quadro 0, sem logo) quando o roteiro traz uma
    const AZ = Boolean(R.abertura);
    function cenaAbertura(ctx, u, parado) {
      if (R.abertura) return K.abertura(ctx, parado ? 0 : u, R.abertura, parado);
      const uu = parado ? 6 : u;
      K.brilhosNoAr(ctx, uu, C.amarelo);
      K.marca(ctx, false);
      K.linhaMascara(ctx, "as 3 melhores", W / 2, 440, 104, 800, "Display", C.tinta, 1);
      K.linhaMascara(ctx, "ofertas de hoje", W / 2, 560, 104, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
      podio(ctx, uu, 1);
    }

    function cenaItem(ctx, u, e) {
      const it = itens[e.i];
      const kit = kits[e.i];
      kit.brilhosNoAr(ctx, u, C.amarelo);
      kit.marca(ctx, false);
      const ouro = e.i === 0;
      const rotulo = ouro ? "1º lugar de hoje" : `${e.i + 1}º lugar`;
      kit.linhaMascara(ctx, rotulo, W / 2, 438, 96, 800, "Display", C.tinta, mola(u, e.u0 + 0.1, MOLA.rapida), {
        marcaTexto: ouro ? C.amarelo : "",
      });
      const card = { x: 150, y: 520, w: 780, h: 540 };
      const bump = 0.04 * Math.max(0, balanco(u - e.u0, 1.8, 5)) + (ouro ? 0.05 * Math.max(0, balanco(u - 16, 2, 4)) : 0);
      kit.cardProduto(ctx, card, u - e.u0 + 4, 1 + bump, 0, prog(u, e.u0 + 0.8, e.u0 + 2));
      if (it.pct) kit.pilulaDesconto(ctx, 285, 540, 0.85, 0.85, -0.08);
      const kMed = mola(u, e.u0 + 0.35, MOLA.geleia);
      medalha(ctx, 850, 565, 92, e.i, kMed, 0.12 + 0.08 * balanco(u - e.u0 - 0.35, 1.4, 3));
      kit.pilulaLoja(ctx, W / 2, card.y + card.h + 4, 0.92);
      // nome
      fonte(ctx, 800, 66, "Display");
      let linhas = quebrarLinhas(ctx, it.titulo, 900, 99);
      let tam = 66;
      if (linhas.length > 2) {
        tam = 58;
        fonte(ctx, 800, tam, "Display");
        linhas = quebrarLinhas(ctx, it.titulo, 900, 2);
      }
      const yNome = linhas.length > 1 ? 1156 : 1186;
      linhas.forEach((l, j) => kit.linhaMascara(ctx, l, W / 2, yNome + j * tam * 1.1, tam, 800, "Display", C.tinta, mola(u, e.u0 + 0.5 + j * 0.1, MOLA.rapida)));
      // preco: "de" pequeno + valor na caixa amarela
      const kP = mola(u, e.u0 + 1, MOLA.pulo);
      const amasso = 0.12 * balanco(u - e.u0 - 1, 2.2, 5);
      em(ctx, W / 2, 1440, lerp(0.6, 1, kP) * (1 + amasso) * 0.82, lerp(0.6, 1, kP) * (1 - amasso) * 0.82, -0.02, clamp(kP * 3), () =>
        kit.blocoPreco(ctx, it.preco, true)
      );
      if (it.precoAntigo) {
        fonte(ctx, 500, 44, "Mono");
        const txt = `de ${reais(it.precoAntigo)}`;
        const k = mola(u, e.u0 + 0.8, MOLA.rapida);
        ctx.save();
        ctx.globalAlpha = clamp(k * 2);
        ctx.fillStyle = C.cinza;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, W / 2, 1306);
        const lw = ctx.measureText(txt).width + 20;
        const kr = E.outExpo(prog(u, e.u0 + 1.3, e.u0 + 1.7));
        ctx.strokeStyle = C.laranja;
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(W / 2 - lw / 2, 1312);
        ctx.lineTo(W / 2 - lw / 2 + lw * kr, 1306);
        ctx.stroke();
        ctx.restore();
      }
      // economia em reais, um tempo depois do preco
      if (it.precoAntigo && it.precoAntigo > it.preco) {
        const kE = mola(u, e.u0 + (ouro ? 3 : 2.5), MOLA.pulo);
        em(ctx, W / 2, 1640, kE, kE, 0.03, clamp(kE * 3), () => {
          fonte(ctx, 800, 46, "Mono");
          const txt = `economiza ${reais(it.precoAntigo - it.preco)}`;
          const w = ctx.measureText(txt).width + 64;
          caixa(ctx, -w / 2, -42, w, 84, 42, C.laranja, 7, 4);
          ctx.fillStyle = C.branco;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, 0, 3);
        });
      }
      // primeiro lugar: linhas de impacto e brilhos
      if (ouro && u >= 16 && u < 17.4) {
        const k = prog(u, 16, 17.2);
        ctx.save();
        ctx.translate(W / 2, 790);
        ctx.strokeStyle = C.tinta;
        ctx.lineCap = "round";
        ctx.lineWidth = 10 * (1 - k);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU + 0.1;
          const r1 = lerp(470, 640, E.outCubic(k));
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1 * 1.05);
          ctx.lineTo(Math.cos(a) * (r1 + lerp(90, 10, k)), Math.sin(a) * (r1 + lerp(90, 10, k)) * 1.05);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (ouro && u >= 16.2) {
        [
          [-430, -250, 44],
          [420, -180, 34],
          [-440, 170, 30],
          [450, 190, 40],
        ].forEach(([dx, dy, r], i) => {
          const k = mola(u, 16.2 + i * 0.12, MOLA.geleia);
          brilho(ctx, W / 2 + dx, 790 + dy, r * k, (u - 16) * 0.4 + i);
        });
      }
    }

    function cenaResumo(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, true);
      K.linhaMascara(ctx, "o top 3 de hoje", W / 2, 430, 92, 800, "Display", C.branco, mola(u, 24.1, MOLA.rapida));
      [0, 1, 2].forEach((i) => {
        const it = itens[i];
        const k = mola(u, 24.4 + i * 0.25, MOLA.pulo);
        const y = 600 + i * 230;
        em(ctx, W / 2 + (1 - k) * 700, y, 1, 1, 0, 1, () => {
          caixa(ctx, -470, -95, 940, 190, 26, C.branco, 10, 6);
          const foto = img[`foto${i}`];
          if (foto) {
            ctx.save();
            rr(ctx, -330, -78, 156, 156, 16);
            ctx.clip();
            ctx.fillStyle = C.branco;
            ctx.fillRect(-330, -78, 156, 156);
            const kk = Math.min(140 / foto.width, 140 / foto.height);
            ctx.drawImage(foto, -252 - (foto.width * kk) / 2, -(foto.height * kk) / 2, foto.width * kk, foto.height * kk);
            ctx.restore();
          }
          fonte(ctx, 800, 40, "Display");
          let nome = it.titulo;
          while (ctx.measureText(nome).width > 430 && nome.includes(" ")) nome = nome.slice(0, nome.lastIndexOf(" "));
          ctx.fillStyle = C.tinta;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(nome, -150, -30);
          fonte(ctx, 800, 56, "Mono");
          ctx.fillText(reais(it.preco), -150, 36);
          if (it.pct) {
            fonte(ctx, 800, 40, "Mono");
            const t = `-${it.pct}%`;
            const w = ctx.measureText(t).width + 36;
            const x0 = -150 + ctx.measureText(reais(it.preco)).width;
            fonte(ctx, 800, 56, "Mono");
            const xp = -150 + ctx.measureText(reais(it.preco)).width + 24;
            void x0;
            rr(ctx, xp, 12, w, 50, 25);
            ctx.fillStyle = C.laranja;
            ctx.fill();
            fonte(ctx, 800, 40, "Mono");
            ctx.fillStyle = C.branco;
            ctx.fillText(t, xp + 18, 38);
          }
        });
        medalha(ctx, W / 2 - 440, y - 60, 52, i, k, -0.1);
      });
      const k3 = mola(u, 25.6, MOLA.pulo);
      em(ctx, W / 2, 1335, k3, k3, 0, 1, () => {
        fonte(ctx, 800, 54, "Mono");
        const txt = "↑ link na bio";
        const w = ctx.measureText(txt).width + 84;
        caixa(ctx, -w / 2, -52, w, 104, 52, u >= 27 && u < 27.5 ? C.amarelo : C.branco, 9 - 7 * K.apertoEm(u, 27), 5);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, 4);
      });
      K.linhaMascara(ctx, "salva antes que suma", W / 2, 1470, 52, 800, "Display", C.amarelo, mola(u, 26.2, MOLA.rapida));
      K.toque(ctx, u, 27, W / 2 - 160, 1350);
    }

    function amostras(t) {
      const u = uDe(t);
      const empurrao = [
        [3.5, 4.1],
        [9.5, 10.1],
        [15.5, 16.1],
        [23.5, 24.1],
        [31.1, 32],
      ];
      return empurrao.some(([a, b]) => u >= a && u <= b) ? 6 : 1;
    }

    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const tremer = (u0, amp) => {
        if (u < u0) return;
        const a = amp * Math.exp(-(u - u0) / 0.35);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      };
      if (AZ) tremer(0, 16);
      tremer(16, 18);
      // empurrao lateral entre as cenas (as duas na tela), sempre pousando na batida
      const empurra = (a, b, desenhaA, desenhaB, azulB = false, azulA = false) => {
        const k = E.inOutExpo(prog(u, a, b));
        ctx.save();
        ctx.translate(-k * W, 0);
        K.fundo(ctx, u, azulA);
        desenhaA();
        ctx.restore();
        ctx.save();
        ctx.translate((1 - k) * W, 0);
        K.fundo(ctx, u, azulB);
        desenhaB();
        ctx.restore();
      };
      if (u < 3.5) {
        K.fundo(ctx, u, AZ);
        cenaAbertura(ctx, u, false);
      } else if (u < 4) {
        empurra(3.5, 4, () => cenaAbertura(ctx, u, false), () => cenaItem(ctx, u, ENTRADA[0]), false, AZ);
      } else if (u < 9.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[0]);
      } else if (u < 10) {
        empurra(9.5, 10, () => cenaItem(ctx, u, ENTRADA[0]), () => cenaItem(ctx, u, ENTRADA[1]));
      } else if (u < 15.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[1]);
      } else if (u < 16) {
        empurra(15.5, 16, () => cenaItem(ctx, u, ENTRADA[1]), () => cenaItem(ctx, u, ENTRADA[2]));
      } else if (u < 23.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[2]);
      } else if (u < 24) {
        empurra(23.5, 24, () => cenaItem(ctx, u, ENTRADA[2]), () => cenaResumo(ctx, u), true);
      } else if (u < 31.2) {
        K.fundo(ctx, u, true);
        cenaResumo(ctx, u);
      } else {
        empurra(31.2, 32, () => cenaResumo(ctx, u), () => cenaAbertura(ctx, u, true), AZ, true);
      }
      if (u >= 16 && u < 16.25) {
        ctx.fillStyle = `rgba(255,255,255,${0.25 * (1 - prog(u, 16, 16.25))})`;
        ctx.fillRect(-100, -100, W + 200, H + 200);
      }
      ctx.restore();
    }
    return { desenhar, amostras, respiro, marcas: { gancho: 0, terceiro: segDe(4), segundo: segDe(10), primeiro: segDe(16), resumo: segDe(24) } };
  }


  // ---------- modelo "setup com ofertas de hoje" (16s, 32 batidas, mesma batida do top 3) ----------
  // 0-2s   gancho: "montei um setup / só com ofertas de hoje", 3 caixas "?" e o total zerado
  // 2-12s  3 pecas, uma por vez: papel da peca, card, preco, e o total sobe a cada uma
  // 12-16s resumo: as 3 pecas, o total grande, link e "salva"
  function criarCenaSetup(d, rec) {
    const { uDe, segDe, respiro } = relogioDe(PAUSAS_TOP3);
    const R = d.roteiro;
    const img = rec.img;
    const itens = R.itens;
    const kits = itens.map((it, i) =>
      criarCena(
        { roteiro: { ...it, gancho: ["", ""], prova: { tipo: "urgencia", linha: "", selo: "corre" }, seloGancho: "achadao", cta: {} } },
        { img: { ...img, foto: img[`foto${i}`], logo: img[`logo${i}`] } }
      ).kit
    );
    const K = kits[0];
    const ENTRADA = [
      { i: 0, u0: 4, u1: 10 },
      { i: 1, u0: 10, u1: 16 },
      { i: 2, u0: 16, u1: 24 },
    ];
    // total acumulado ate a batida u (cada peca soma quando o preco pousa)
    function totalEm(u) {
      let t = 0;
      ENTRADA.forEach((e) => {
        const k = E.outExpo(prog(u, e.u0 + 1, e.u0 + 2.2));
        t += itens[e.i].preco * k;
      });
      return t;
    }
    function pilulaTotal(ctx, u, y, esc = 1) {
      const v = totalEm(u);
      const pulso = ENTRADA.reduce((a, e) => a + 0.08 * Math.max(0, balanco(u - e.u0 - 1.6, 2, 5)), 0);
      em(ctx, W / 2, y, esc * (1 + pulso), esc * (1 - pulso * 0.6), -0.02, 1, () => {
        fonte(ctx, 700, 40, "Mono");
        const rot = "total";
        const wr = ctx.measureText(rot).width;
        fonte(ctx, 800, 60, NUM);
        const txt = reais(Math.round(v));
        const wv = ctx.measureText(txt).width;
        const w = wr + wv + 110;
        caixa(ctx, -w / 2, -52, w, 104, 52, C.tinta, 8, 5);
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        fonte(ctx, 700, 40, "Mono");
        ctx.fillStyle = C.amarelo;
        ctx.fillText(rot, -w / 2 + 40, 4);
        fonte(ctx, 800, 60, NUM);
        ctx.fillStyle = C.branco;
        ctx.fillText(txt, -w / 2 + 70 + wr, 6);
      });
    }
    function caixasMisterio(ctx, u, k) {
      const base = 1330;
      [0, 1, 2].forEach((j) => {
        const kb = mola(u, -0.3 + j * 0.15, MOLA.pulo) * k;
        const x = W / 2 + (j - 1) * 290;
        const pulo = Math.abs(Math.sin((u + j * 0.33) * Math.PI)) * -22;
        em(ctx, x, base + pulo, kb, kb, (j - 1) * 0.07, 1, () => {
          caixa(ctx, -120, -140, 240, 280, 26, j === 1 ? C.amarelo : C.branco, 10, 6);
          fonte(ctx, 800, 150, "Display");
          ctx.fillStyle = C.azul;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("?", 0, 10);
          fonte(ctx, 700, 30, "Mono");
          ctx.fillStyle = C.tinta;
          ctx.fillText(itens[j].papel, 0, 104);
        });
      });
    }
    const AZ = Boolean(R.abertura);
    function cenaAbertura(ctx, u, parado) {
      if (R.abertura) return K.abertura(ctx, parado ? 0 : u, R.abertura, parado);
      const uu = parado ? 6 : u;
      K.brilhosNoAr(ctx, uu, C.amarelo);
      K.marca(ctx, false);
      K.linhaMascara(ctx, "montei um setup", W / 2, 440, 104, 800, "Display", C.tinta, 1);
      K.linhaMascara(ctx, "só com ofertas de hoje", W / 2, 560, 86, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
      K.linhaMascara(ctx, "chuta quanto deu", W / 2, 700, 56, 700, "Display", C.cinza, parado ? 1 : mola(uu, 1.2, MOLA.rapida));
      caixasMisterio(ctx, uu, 1);
      pilulaTotal(ctx, parado ? 40 : 0, 1640, parado ? 1 : mola(uu, 1.6, MOLA.pulo));
    }
    function cenaItem(ctx, u, e) {
      const it = itens[e.i];
      const kit = kits[e.i];
      kit.brilhosNoAr(ctx, u, C.amarelo);
      kit.marca(ctx, false);
      kit.linhaMascara(ctx, it.papel, W / 2, 438, 104, 800, "Display", C.tinta, mola(u, e.u0 + 0.1, MOLA.rapida), { marcaTexto: C.amarelo });
      fonte(ctx, 700, 36, "Mono");
      ctx.fillStyle = C.cinza;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.globalAlpha = clamp(prog(u, e.u0 + 0.2, e.u0 + 0.6));
      ctx.fillText(`peça ${e.i + 1} de 3`, W / 2, 340);
      ctx.globalAlpha = 1;
      const card = { x: 150, y: 520, w: 780, h: 540 };
      const bump = 0.04 * Math.max(0, balanco(u - e.u0, 1.8, 5));
      kit.cardProduto(ctx, card, u - e.u0 + 4, 1 + bump, 0, prog(u, e.u0 + 0.8, e.u0 + 2));
      if (it.pct) kit.pilulaDesconto(ctx, 285, 540, 0.85, 0.85, -0.08);
      kit.pilulaLoja(ctx, W / 2, card.y + card.h + 4, 0.92);
      fonte(ctx, 800, 62, "Display");
      let linhas = quebrarLinhas(ctx, it.titulo, 900, 99);
      let tam = 62;
      if (linhas.length > 2) {
        tam = 54;
        fonte(ctx, 800, tam, "Display");
        linhas = quebrarLinhas(ctx, it.titulo, 900, 2);
      }
      const yNome = linhas.length > 1 ? 1150 : 1180;
      linhas.forEach((l, j) => kit.linhaMascara(ctx, l, W / 2, yNome + j * tam * 1.1, tam, 800, "Display", C.tinta, mola(u, e.u0 + 0.5 + j * 0.1, MOLA.rapida)));
      const kP = mola(u, e.u0 + 1, MOLA.pulo);
      const amasso = 0.12 * balanco(u - e.u0 - 1, 2.2, 5);
      em(ctx, W / 2, 1420, lerp(0.6, 1, kP) * (1 + amasso) * 0.78, lerp(0.6, 1, kP) * (1 - amasso) * 0.78, -0.02, clamp(kP * 3), () => kit.blocoPreco(ctx, it.preco, true));
      // total sobe com um "+R$" voando do preco ate a pilula
      const kV = prog(u, e.u0 + 1.4, e.u0 + 2.1);
      if (kV > 0 && kV < 1) {
        const y = lerp(1420, 1640, E.inOutCubic(kV));
        ctx.save();
        ctx.globalAlpha = 1 - kV * 0.6;
        fonte(ctx, 800, 50, NUM);
        ctx.fillStyle = C.laranja;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`+${reais(it.preco)}`, W / 2 + 180, y);
        ctx.restore();
      }
      pilulaTotal(ctx, u, 1640, 1);
    }
    function cenaResumo(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, true);
      K.linhaMascara(ctx, "kit upgrade", W / 2, 400, 96, 800, "Display", C.branco, mola(u, 24.1, MOLA.rapida));
      [0, 1, 2].forEach((i) => {
        const it = itens[i];
        const k = mola(u, 24.4 + i * 0.25, MOLA.pulo);
        const y = 570 + i * 215;
        em(ctx, W / 2 + (1 - k) * 700, y, 1, 1, 0, 1, () => {
          caixa(ctx, -470, -90, 940, 180, 26, C.branco, 10, 6);
          const foto = img[`foto${i}`];
          if (foto) {
            ctx.save();
            rr(ctx, -450, -72, 144, 144, 16);
            ctx.clip();
            ctx.fillStyle = C.branco;
            ctx.fillRect(-450, -72, 144, 144);
            const kk = Math.min(130 / foto.width, 130 / foto.height);
            ctx.drawImage(foto, -378 - (foto.width * kk) / 2, -(foto.height * kk) / 2, foto.width * kk, foto.height * kk);
            ctx.restore();
          }
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          fonte(ctx, 700, 32, "Mono");
          ctx.fillStyle = C.cinza;
          ctx.fillText(it.papel, -280, -40);
          fonte(ctx, 800, 40, "Display");
          let nome = it.titulo;
          while (ctx.measureText(nome).width > 700 && nome.includes(" ")) nome = nome.slice(0, nome.lastIndexOf(" "));
          ctx.fillStyle = C.tinta;
          ctx.fillText(nome, -280, 4);
          fonte(ctx, 800, 48, NUM);
          ctx.fillText(reais(it.preco), -280, 54);
        });
      });
      // total grande
      const kT = mola(u, 25.4, MOLA.geleia);
      const am = 0.12 * balanco(u - 25.4, 2.2, 5);
      em(ctx, W / 2, 1270, kT * (1 + am), kT * (1 - am), -0.03, 1, () => {
        fonte(ctx, 700, 44, "Mono");
        const rot = "tudo por";
        const wr = ctx.measureText(rot).width;
        fonte(ctx, 800, 96, NUM);
        const txt = reais(R.total);
        const wv = ctx.measureText(txt).width;
        const w = wr + wv + 130;
        caixa(ctx, -w / 2, -80, w, 160, 40, C.amarelo, 10, 6);
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        fonte(ctx, 700, 44, "Mono");
        ctx.fillStyle = C.tinta;
        ctx.fillText(rot, -w / 2 + 44, 6);
        fonte(ctx, 800, 96, NUM);
        ctx.fillText(txt, -w / 2 + 86 + wr, 8);
      });
      if (u >= 25.4) {
        [
          [-430, -120, 40],
          [430, -90, 34],
          [-400, 110, 28],
          [420, 120, 38],
        ].forEach(([dx, dy, r], i) => brilho(ctx, W / 2 + dx, 1270 + dy, r * mola(u, 25.5 + i * 0.1, MOLA.geleia), (u - 25) * 0.4 + i));
      }
      const k3 = mola(u, 26, MOLA.pulo);
      em(ctx, W / 2, 1470, k3, k3, 0, 1, () => {
        fonte(ctx, 800, 50, "Mono");
        const txt = "↑ link na bio";
        const w = ctx.measureText(txt).width + 84;
        caixa(ctx, -w / 2, -50, w, 100, 50, u >= 27 && u < 27.5 ? C.amarelo : C.branco, 9 - 7 * K.apertoEm(u, 27), 5);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, 4);
      });
      K.linhaMascara(ctx, "salva pra montar o teu", W / 2, 1600, 50, 800, "Display", C.amarelo, mola(u, 26.4, MOLA.rapida));
      K.toque(ctx, u, 27, W / 2 - 150, 1485);
    }
    function amostras(t) {
      const u = uDe(t);
      return [
        [3.5, 4.1],
        [9.5, 10.1],
        [15.5, 16.1],
        [23.5, 24.1],
        [31.1, 32],
      ].some(([a, b]) => u >= a && u <= b)
        ? 6
        : 1;
    }
    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const empurra = (a, b, desenhaA, desenhaB, azulB = false, azulA = false) => {
        const k = E.inOutExpo(prog(u, a, b));
        ctx.save();
        ctx.translate(-k * W, 0);
        K.fundo(ctx, u, azulA);
        desenhaA();
        ctx.restore();
        ctx.save();
        ctx.translate((1 - k) * W, 0);
        K.fundo(ctx, u, azulB);
        desenhaB();
        ctx.restore();
      };
      // soco de camera no quadro 0 da abertura
      if (AZ) {
        const a = 16 * Math.exp(-u / 0.35);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      }
      if (u < 3.5) {
        K.fundo(ctx, u, AZ);
        cenaAbertura(ctx, u, false);
      } else if (u < 4) empurra(3.5, 4, () => cenaAbertura(ctx, u, false), () => cenaItem(ctx, u, ENTRADA[0]), false, AZ);
      else if (u < 9.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[0]);
      } else if (u < 10) empurra(9.5, 10, () => cenaItem(ctx, u, ENTRADA[0]), () => cenaItem(ctx, u, ENTRADA[1]));
      else if (u < 15.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[1]);
      } else if (u < 16) empurra(15.5, 16, () => cenaItem(ctx, u, ENTRADA[1]), () => cenaItem(ctx, u, ENTRADA[2]));
      else if (u < 23.5) {
        K.fundo(ctx, u, false);
        cenaItem(ctx, u, ENTRADA[2]);
      } else if (u < 24) empurra(23.5, 24, () => cenaItem(ctx, u, ENTRADA[2]), () => cenaResumo(ctx, u), true);
      else if (u < 31.2) {
        K.fundo(ctx, u, true);
        cenaResumo(ctx, u);
      } else empurra(31.2, 32, () => cenaResumo(ctx, u), () => cenaAbertura(ctx, u, true), AZ, true);
      if (u >= 25.4 && u < 25.65) {
        ctx.fillStyle = `rgba(255,255,255,${0.22 * (1 - prog(u, 25.4, 25.65))})`;
        ctx.fillRect(-100, -100, W + 200, H + 200);
      }
      ctx.restore();
    }
    return { desenhar, amostras, respiro, marcas: { gancho: 0, peca1: segDe(4), peca2: segDe(10), peca3: segDe(16), resumo: segDe(24) } };
  }

  // ---------- modelo "raio-x do preco" (16s, 32 batidas): o loop da dopamina ----------
  // 0-2s   o que esta em jogo: produto, "-41%", pergunta "esse desconto e de verdade?"
  // 2-4s   a grande pergunta: o raio-x varre o produto, a loja diz "era R$ X"
  // 4-7s   prova: 30 dias de preco; o "de" nunca existiu -> carimbo MAQUIADO (ou "o de e real")
  // 7-9s   a finta: tudo congela, "mas..." e o ponto de hoje despenca: menor preco em 30 dias -> DESCONTO DE VERDADE
  // 9-12s  veredito: preco, desconto real, pilinha comemora
  // 12-15s novo gancho: link no grupo + "segue: amanha tem outro raio-x"
  // 15-16s volta ao comeco (loop)
  function criarCenaRaioX(d, rec) {
    const R = d.roteiro;
    const img = rec.img;
    const base = criarCena(
      { roteiro: { titulo: R.titulo, loja: R.loja, preco: R.preco, precoAntigo: R.deLoja, pct: R.pctLoja, gancho: ["", ""], prova: { tipo: "urgencia", linha: "", selo: "corre" }, seloGancho: "achadao", cta: {} } },
      { img }
    );
    const K = base.kit;
    const ESC = "#0b1020";
    const CIANO = "#5eead4";
    const VERM = "#ff5a1f";

    // ---- texturas fixas ----
    const escuro = new OffscreenCanvas(W, H);
    {
      const g = escuro.getContext("2d");
      const grad = g.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H * 0.42, H * 0.8);
      grad.addColorStop(0, "#18203a");
      grad.addColorStop(1, ESC);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      const rnd = mulberry32(77);
      for (let i = 0; i < 7000; i++) {
        g.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.25)";
        g.fillRect(rnd() * W, rnd() * H, 2, 2);
      }
    }
    // versao raio-x da foto: escala de cinza invertida, tingida de ciano, fundo transparente
    let raiox = null;
    if (img.foto) {
      const c = new OffscreenCanvas(img.foto.width, img.foto.height);
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img.foto, 0, 0);
      const dd = g.getImageData(0, 0, c.width, c.height);
      const p = dd.data;
      for (let i = 0; i < p.length; i += 4) {
        const l = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
        const claro = Math.min(p[i], p[i + 1], p[i + 2]);
        const a = clamp((250 - claro) / 15);
        const v = 255 - l;
        p[i] = v * 0.45;
        p[i + 1] = Math.min(255, v * 1.05 + 30);
        p[i + 2] = Math.min(255, v * 1.0 + 40);
        p[i + 3] = 255 * a;
      }
      g.putImageData(dd, 0, 0);
      raiox = c;
    }

    // ---- utilitarios desta cena ----
    function fundoEscuro(ctx, u) {
      ctx.drawImage(escuro, 0, 0);
      const passo = 60;
      const off = (VIVO * 9) % passo;
      ctx.strokeStyle = "rgba(94,234,212,0.06)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = -passo + off; x < W + passo; x += passo) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let y = -passo + off; y < H + passo; y += passo) {
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();
    }
    /** Etiqueta-legenda: palavra-chave em caixa preta, mono maiusculo, com destaque amarelo opcional. */
    function etiqueta(ctx, u, u0, u1, txt, y, { destaque = "", claro = false, tam = 50 } = {}) {
      if (u < u0 - 0.05 || u > u1 + 0.3) return;
      const k = mola(u, u0, MOLA.pulo);
      const sai = E.inCubic(prog(u, u1, u1 + 0.25));
      fonte(ctx, 800, tam, "Mono");
      const partes = destaque ? txt.split(destaque) : [txt];
      const wTxt = ctx.measureText(txt.toUpperCase()).width;
      const w = wTxt + 64;
      em(ctx, W / 2, y + sai * 20, k * (1 - sai * 0.3), k, 0, 1 - sai, () => {
        caixa(ctx, -w / 2, -tam * 0.88, w, tam * 1.76, 14, claro ? C.branco : C.tinta, 0, claro ? 0 : 0);
        let x = -wTxt / 2;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        partes.forEach((p, i) => {
          const s = p.toUpperCase();
          ctx.fillStyle = claro ? C.tinta : C.branco;
          ctx.fillText(s, x, 4);
          x += ctx.measureText(s).width;
          if (i < partes.length - 1) {
            const d2 = destaque.toUpperCase();
            const wd = ctx.measureText(d2).width;
            rr(ctx, x - 6, -tam * 0.6, wd + 12, tam * 1.24, 8);
            ctx.fillStyle = C.amarelo;
            ctx.fill();
            ctx.fillStyle = C.tinta;
            ctx.fillText(d2, x, 4);
            x += wd;
          }
        });
      });
    }
    /** Barra de capitulos (como um player): mostra que a historia anda e quanto falta. */
    const CAPS = [
      [0, "GANCHO"],
      [4, "RAIO-X"],
      [8, "PROVA"],
      [14, "VIRADA"],
      [18, "VEREDITO"],
    ];
    function barra(ctx, u, claro) {
      const x0 = 110;
      const x1 = W - 110;
      const y = 1740;
      const k = clamp(u / 30);
      ctx.fillStyle = claro ? "rgba(17,24,39,0.18)" : "rgba(255,255,255,0.18)";
      ctx.fillRect(x0, y, x1 - x0, 6);
      ctx.fillStyle = C.amarelo;
      ctx.fillRect(x0, y, (x1 - x0) * k, 6);
      let atual = CAPS[0];
      for (const c of CAPS) if (u >= c[0]) atual = c;
      for (const c of CAPS) {
        const x = x0 + (x1 - x0) * (c[0] / 30);
        ctx.beginPath();
        ctx.arc(x, y + 3, c === atual ? 11 : 6, 0, TAU);
        ctx.fillStyle = u >= c[0] ? C.amarelo : claro ? "#c9ccd2" : "#3a4256";
        ctx.fill();
      }
      fonte(ctx, 800, 28, "Mono");
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = claro ? C.tinta : C.branco;
      const seg = Math.floor(segDe(u));
      ctx.fillText(`0:${String(seg).padStart(2, "0")} / 0:25`, x0, y + 46);
      ctx.textAlign = "right";
      ctx.fillStyle = claro ? C.tinta : C.amarelo;
      ctx.fillText(atual[1], x1, y + 46);
    }
    function marcaEscura(ctx) {
      K.marca(ctx, true);
      fonte(ctx, 800, 30, "Mono");
      const t = R.variante === "caroubarato" ? "CARO OU BARATO?" : "RAIO-X DO PREÇO";
      const w = ctx.measureText(t).width + 40;
      caixa(ctx, W - 90 - w, 300 - 28, w, 56, 10, CIANO, 0, 0);
      ctx.fillStyle = ESC;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(t, W - 90 - w / 2, 302);
    }
    function carimbo(ctx, im, cx, cy, largura, u, u0, rot) {
      if (!im || u < u0) return;
      const k = prog(u, u0, u0 + 0.35);
      const s = lerp(2.6, 1, E.outExpo(k)) * (1 + 0.06 * balanco(u - u0 - 0.35, 2.5, 6));
      const a = clamp(k * 3);
      // poeira de tinta no impacto
      if (u > u0 + 0.3 && u < u0 + 1.5) {
        const kk = prog(u, u0 + 0.3, u0 + 1.5);
        for (let i = 0; i < 14; i++) {
          const r = mulberry32(500 + i);
          const ang = r() * TAU;
          const dist = lerp(largura * 0.35, largura * 0.75, E.outCubic(kk)) * (0.7 + r() * 0.5);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist * 0.7, (1 - kk) * (6 + r() * 10), 0, TAU);
          ctx.fillStyle = i % 2 ? C.amarelo : "rgba(255,255,255,0.8)";
          ctx.fill();
        }
      }
      em(ctx, cx, cy, s, s, rot, a, () => {
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = 30;
        ctx.shadowOffsetY = 14 * (1 - k * 0.6);
        imagemCentrada(ctx, im, 0, 0, largura);
      });
    }

    // ---- cenas ----
    const card = { x: 170, y: 640, w: 740, h: 620 };

    function cenaGancho(ctx, u, parado) {
      const uu = parado ? 3 : u;
      marcaEscura(ctx);
      K.linhaMascara(ctx, R.gancho[0], W / 2, 450, 92, 800, "Display", C.branco, 1);
      K.linhaMascara(ctx, R.gancho[1], W / 2, 562, 92, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
      const resp = 0.012 * Math.max(0, balanco(uu - Math.floor(uu), 2, 6));
      K.cardProduto(ctx, card, uu, 1 + resp, -0.015, prog(uu, 1.2, 1.9), 1);
      const kP = parado ? 1 : mola(uu, 0.6, MOLA.pulo);
      const am = parado ? 0 : 0.18 * balanco(uu - 0.6, 2.2, 5);
      K.pilulaDesconto(ctx, 300, 690, kP * (1 + am), kP * (1 - am), -0.1, prog(uu, 1.6, 2.2));
      if (R.deLoja) {
        const kd = parado ? 1 : mola(uu, 1.4, MOLA.rapida);
        em(ctx, W / 2, 1352 + (1 - kd) * 40, 1, 1, 0, kd, () => {
          fonte(ctx, 800, 58, "Mono");
          const t = `de ${reais(R.deLoja)} por ${reais(R.preco)}`;
          const w = ctx.measureText(t).width + 70;
          caixa(ctx, -w / 2, -48, w, 96, 48, C.branco, 8, 5);
          ctx.fillStyle = C.tinta;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(t, 0, 4);
        });
      }
      // pilinha desconfiado espiando no canto
      const kPl = parado ? 1 : mola(uu, 2.2, MOLA.geleia);
      if (img.pl_desconfiado) em(ctx, 905, 1150 + (1 - kPl) * 160, kPl, kPl, 0.12, 1, () => imagemCentrada(ctx, img.pl_desconfiado, 0, 0, 220));
      const chute = R.variante === "caroubarato";
      etiqueta(ctx, uu, parado ? -1 : 2.4, 3.7, chute ? "chuta aí" : "será?", 1560, { destaque: chute ? "chuta aí" : "será?", tam: 72 });
    }

    function cenaScan(ctx, u) {
      marcaEscura(ctx);
      // camera aproxima do card enquanto o raio-x varre
      const z = zoomLog(1, 1.12, E.inOutCubic(prog(u, 4, 8)));
      ctx.save();
      ctx.translate(W / 2, card.y + card.h / 2);
      ctx.scale(z, z);
      ctx.translate(-W / 2, -(card.y + card.h / 2));
      const kScan = (u - 4) / 2; // duas passadas (uma por compasso)
      const fase = kScan - Math.floor(kScan);
      const yScan = card.y + 20 + (card.h - 40) * E.inOutCubic(fase);
      K.cardProduto(ctx, card, u, 1, -0.015 * (1 - prog(u, 4, 5)), -1, 1);
      // por cima: a versao raio-x, revelada ate a linha de varredura (e mantida depois da 1a passada)
      ctx.save();
      rr(ctx, card.x + 7, card.y + 7, card.w - 14, card.h - 14, 28);
      ctx.clip();
      const ate = u >= 6 ? card.y + card.h : yScan;
      ctx.beginPath();
      ctx.rect(card.x, card.y, card.w, ate - card.y);
      ctx.clip();
      ctx.fillStyle = "#0e1a2e";
      ctx.fillRect(card.x, card.y, card.w, card.h);
      // grade de medicao
      ctx.strokeStyle = "rgba(94,234,212,0.18)";
      ctx.lineWidth = 2;
      for (let x = card.x; x < card.x + card.w; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, card.y);
        ctx.lineTo(x, card.y + card.h);
        ctx.stroke();
      }
      for (let y = card.y; y < card.y + card.h; y += 40) {
        ctx.beginPath();
        ctx.moveTo(card.x, y);
        ctx.lineTo(card.x + card.w, y);
        ctx.stroke();
      }
      if (raiox) {
        const k = Math.min((card.w - 90) / raiox.width, (card.h - 90) / raiox.height) * zoomLog(1, 1.07, clamp(u / 24));
        ctx.drawImage(raiox, W / 2 - (raiox.width * k) / 2, card.y + card.h / 2 - (raiox.height * k) / 2, raiox.width * k, raiox.height * k);
      }
      ctx.restore();
      // feixe
      const g = ctx.createLinearGradient(0, yScan - 90, 0, yScan + 10);
      g.addColorStop(0, "rgba(94,234,212,0)");
      g.addColorStop(1, "rgba(94,234,212,0.55)");
      ctx.fillStyle = g;
      ctx.fillRect(card.x - 30, yScan - 90, card.w + 60, 100);
      ctx.fillStyle = CIANO;
      ctx.fillRect(card.x - 40, yScan - 3, card.w + 80, 6);
      ctx.restore();
      // leitura digitada ao lado (dados de verdade do historico)
      const linhas = [
        `> histórico: ${R.dias} dias`,
        `> leituras: ${R.leituras}`,
        `> "de" da loja: ${R.deLoja ? reais(R.deLoja) : "—"}`,
        `> conferindo...`,
      ];
      fonte(ctx, 500, 36, "Mono");
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      linhas.forEach((l, i) => {
        const k = prog(u, 4.3 + i * 0.7, 4.9 + i * 0.7);
        if (k <= 0) return;
        const n = Math.round(l.length * k);
        ctx.fillStyle = i === 3 ? C.amarelo : CIANO;
        const cursor = k < 1 || (i === 3 && Math.floor(u * 2) % 2 === 0) ? "▌" : "";
        ctx.fillText(l.slice(0, n) + cursor, 130, 1360 + i * 52);
      });
      // pilinha com lupa
      const kPl = mola(u, 4.4, MOLA.geleia);
      if (img.pl_lupa) em(ctx, 900, 1430 + (1 - kPl) * 200, kPl, kPl, -0.08 + 0.05 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.pl_lupa, 0, 0, 250));
      etiqueta(ctx, u, 4.2, 5.8, "a loja diz", 520);
      etiqueta(ctx, u, 6, 7.8, R.deLoja ? `era ${reais(R.deLoja)}` : "baixou", 520, { destaque: R.deLoja ? reais(R.deLoja) : "" });
    }

    // ---- grafico de 30 dias ----
    const G = { x: 110, y: 560, w: 860, h: 760 };
    const serie = R.serie.length ? R.serie : [R.referencia];
    const n = serie.length;
    const vMax = Math.max(R.deLoja || 0, ...serie, R.preco) * 1.06;
    const vMin = Math.min(...serie, R.preco) * 0.86;
    const px = (i) => G.x + 90 + ((G.w - 140) * i) / n; // ultimo ponto (hoje) em i = n
    const py = (v) => G.y + 130 + (G.h - 230) * (1 - (v - vMin) / (vMax - vMin));

    function grafico(ctx, u, kLinha, kHoje, cinza) {
      caixa(ctx, G.x, G.y, G.w, G.h, 30, C.branco, 12, 6);
      fonte(ctx, 800, 46, "Display");
      ctx.fillStyle = C.tinta;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("preço nos últimos 30 dias", G.x + 50, G.y + 70);
      // eixo
      fonte(ctx, 500, 28, "Mono");
      ctx.fillStyle = C.cinza;
      ctx.fillText("30 dias atrás", G.x + 90, G.y + G.h - 50);
      ctx.textAlign = "right";
      ctx.fillText("hoje", px(n) + 10, G.y + G.h - 50);
      ctx.strokeStyle = "rgba(17,24,39,0.08)";
      ctx.lineWidth = 2;
      for (let j = 0; j < 4; j++) {
        const y = G.y + 130 + ((G.h - 230) * j) / 3;
        ctx.beginPath();
        ctx.moveTo(G.x + 60, y);
        ctx.lineTo(G.x + G.w - 40, y);
        ctx.stroke();
      }
      // "de" da loja (tracejado)
      if (R.deLoja) {
        const kDe = prog(u, 9.2, 10);
        if (kDe > 0) {
          const y = py(R.deLoja);
          ctx.save();
          ctx.setLineDash([18, 14]);
          ctx.lineWidth = 6;
          ctx.strokeStyle = VERM;
          ctx.beginPath();
          ctx.moveTo(G.x + 60, y);
          ctx.lineTo(lerp(G.x + 60, G.x + G.w - 40, E.outCubic(kDe)), y);
          ctx.stroke();
          ctx.restore();
          fonte(ctx, 800, 32, "Mono");
          const t = `"de" da loja: ${reais(R.deLoja)}`;
          const w = ctx.measureText(t).width + 30;
          em(ctx, G.x + G.w - 50 - w / 2, y - 40, 1, 1, 0, kDe, () => {
            caixa(ctx, -w / 2, -26, w, 52, 10, VERM, 0, 0);
            ctx.fillStyle = C.branco;
            ctx.textAlign = "center";
            ctx.fillText(t, 0, 3);
          });
        }
      }
      // linha do historico, desenhada da esquerda para a direita
      const cor = cinza ? "#9aa1ad" : C.azul;
      const ate = kLinha * (n - 1);
      ctx.save();
      ctx.lineWidth = 9;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = cor;
      ctx.beginPath();
      for (let i = 0; i <= Math.floor(ate); i++) ctx.lineTo(px(i), py(serie[i]));
      const f = ate - Math.floor(ate);
      if (f > 0 && Math.floor(ate) + 1 < n) {
        const i = Math.floor(ate);
        ctx.lineTo(lerp(px(i), px(i + 1), f), lerp(py(serie[i]), py(serie[i + 1]), f));
      }
      ctx.stroke();
      // area sob a linha
      if (kLinha >= 1) {
        ctx.lineTo(px(n - 1), G.y + G.h - 90);
        ctx.lineTo(px(0), G.y + G.h - 90);
        ctx.closePath();
        ctx.fillStyle = cinza ? "rgba(154,161,173,0.12)" : "rgba(26,86,219,0.10)";
        ctx.fill();
      }
      ctx.restore();
      // cabeca da linha
      if (kLinha > 0 && kLinha < 1) {
        const i = Math.min(n - 1, Math.floor(ate));
        ctx.beginPath();
        ctx.arc(lerp(px(i), px(Math.min(n - 1, i + 1)), f), lerp(py(serie[i]), py(serie[Math.min(n - 1, i + 1)]), f), 14, 0, TAU);
        ctx.fillStyle = cor;
        ctx.fill();
      }
      // preco normal (referencia)
      if (kLinha >= 1) {
        const kR = mola(u, 11, MOLA.rapida);
        const y = py(R.referencia);
        em(ctx, G.x + 230, y + 46, kR, kR, 0, 1, () => {
          fonte(ctx, 800, 30, "Mono");
          const t = `normal: ${reais(R.referencia)}`;
          const w = ctx.measureText(t).width + 28;
          caixa(ctx, -w / 2, -24, w, 48, 10, cinza ? "#9aa1ad" : C.azul, 0, 0);
          ctx.fillStyle = C.branco;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(t, 0, 3);
        });
      }
      // hoje: o ponto despenca (a finta)
      if (kHoje > 0) {
        const yA = py(serie[n - 1]);
        const yH = py(R.preco);
        const k = E.inOutExpo(kHoje);
        const x = lerp(px(n - 1), px(n), k);
        const y = lerp(yA, yH, k) + (k >= 1 ? 0 : 0);
        ctx.save();
        ctx.lineWidth = 11;
        ctx.lineCap = "round";
        ctx.strokeStyle = C.laranja;
        ctx.beginPath();
        ctx.moveTo(px(n - 1), yA);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.restore();
        const pulso = k >= 1 ? 1 + 0.25 * Math.abs(Math.sin((u - 15.5) * Math.PI)) : 1;
        for (let r = 0; r < 2; r++) {
          const kk = ((u - 15.5) * 0.9 + r * 0.5) % 1;
          if (k >= 1 && u > 15.5) {
            ctx.beginPath();
            ctx.arc(x, y, lerp(18, 80, kk), 0, TAU);
            ctx.lineWidth = 5 * (1 - kk);
            ctx.strokeStyle = C.laranja;
            ctx.stroke();
          }
        }
        ctx.beginPath();
        ctx.arc(x, y, 20 * pulso, 0, TAU);
        ctx.fillStyle = C.laranja;
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = C.tinta;
        ctx.stroke();
        if (k >= 1) {
          const kT = mola(u, 15.7, MOLA.pulo);
          em(ctx, x - 150, y + 90, kT, kT, -0.04, 1, () => {
            fonte(ctx, 800, 40, "Mono");
            const t = `hoje: ${reais(R.preco)}`;
            const w = ctx.measureText(t).width + 36;
            caixa(ctx, -w / 2, -34, w, 68, 12, C.laranja, 6, 4);
            ctx.fillStyle = C.branco;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(t, 0, 3);
          });
        }
      }
    }

    function cenaProva(ctx, u) {
      marcaEscura(ctx);
      const congela = u >= 14 && u < 15.5;
      const kLinha = E.inOutCubic(prog(u, 8.6, 11));
      const kHoje = prog(u, 15.2, 15.6);
      // a finta: congelar com zoom lento no fim da linha
      const zF = u >= 14 ? zoomLog(1, 1.16, E.inOutCubic(prog(u, 14, 15.4))) * (u >= 15.5 ? zoomLog(1.16, 1, E.inOutCubic(prog(u, 15.5, 16.6))) / 1.16 : 1) : 1;
      ctx.save();
      ctx.translate(px(n - 1), G.y + G.h * 0.55);
      ctx.scale(zF, zF);
      ctx.translate(-px(n - 1), -(G.y + G.h * 0.55));
      grafico(ctx, u, kLinha, kHoje, congela);
      // MAQUIADO (so quando o "de" e inflado): bate em 12, voa embora quando vira
      if (R.inflado) {
        const voa = E.inCubic(prog(u, 16.8, 17.3));
        if (voa < 1) {
          ctx.save();
          ctx.translate(voa * 900, -voa * 300);
          ctx.rotate(voa * 0.8);
          carimbo(ctx, img.cb_maquiado, W / 2 + 60, G.y + 330, 560, u, 12, -0.14);
          ctx.restore();
        }
      }
      carimbo(ctx, img.cb_verdade, W / 2, G.y + 360, 600, u, 17, 0.1);
      ctx.restore();
      // pilinha reage: bravo no maquiado, chocado na virada, comemora no carimbo
      const pl = u >= 17 ? img.pl_comemorando : u >= 15.4 ? img.pl_chocado : u >= 12 ? img.pl_bravo : null;
      if (pl) {
        const u0 = u >= 17 ? 17 : u >= 15.4 ? 15.4 : 12;
        const k = mola(u, u0, MOLA.geleia);
        em(ctx, 870, 1530, k, k, 0.06, 1, () => imagemCentrada(ctx, pl, 0, 0, u >= 17 ? 270 : 220));
      }
      if (R.inflado) {
        etiqueta(ctx, u, 9.6, 11.8, "nunca custou isso", 470, { destaque: "nunca" });
        etiqueta(ctx, u, 12, 13.9, "maquiado", 470);
      } else {
        etiqueta(ctx, u, 9.6, 11.8, `o "de" é real`, 470, { destaque: "real" });
        etiqueta(ctx, u, 12, 13.9, "e hoje?", 470);
      }
      etiqueta(ctx, u, 14, 15.4, "mas...", 470, { destaque: "mas..." });
      etiqueta(ctx, u, 15.5, 17.9, "menor preço em 30 dias", 470, { destaque: "menor" });
      // a finta congela: vinheta e "pausa"
      if (congela) {
        const k = prog(u, 14, 14.3);
        ctx.fillStyle = `rgba(11,16,32,${0.35 * k})`;
        ctx.fillRect(0, 0, W, H);
        fonte(ctx, 800, 30, "Mono");
        ctx.fillStyle = `rgba(255,255,255,${k})`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        if (Math.floor(u * 2) % 2 === 0) {
          ctx.fillRect(110, 1590, 14, 44);
          ctx.fillRect(134, 1590, 14, 44);
        }
      }
    }

    function cenaVeredito(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, false);
      K.linhaMascara(ctx, R.variante === "caroubarato" ? "barato, de verdade" : "desconto de verdade", W / 2, 430, 84, 800, "Display", C.tinta, mola(u, 18.3, MOLA.rapida), { marcaTexto: C.amarelo, kMarca: E.outCubic(prog(u, 18.5, 19.2)) });
      const cardV = { x: 250, y: 540, w: 580, h: 470 };
      K.cardProduto(ctx, cardV, u, mola(u, 18.1, MOLA.pulo), 0.02, prog(u, 19, 19.8), 1);
      // preco conta ate o valor (contador desacelerando)
      const kC = E.outExpo(prog(u, 18.6, 20));
      const v = lerp(R.deLoja || R.referencia, R.preco, kC);
      const am = 0.14 * balanco(u - 20, 2.2, 5);
      em(ctx, W / 2, 1150, 1 + am, 1 - am, -0.02, clamp(prog(u, 18.5, 18.8) * 3), () => K.blocoPreco(ctx, kC >= 1 ? R.preco : Math.round(v), true));
      // desconto real (contra o preco normal), honesto
      const kR = mola(u, 20.4, MOLA.pulo);
      em(ctx, W / 2, 1345, kR, kR, 0.03, 1, () => {
        fonte(ctx, 800, 52, "Display");
        const t = R.pctReal > 0 ? `-${R.pctReal}% de verdade` : "o menor preço do mês";
        const w = ctx.measureText(t).width + 80;
        caixa(ctx, -w / 2, -50, w, 100, 50, C.laranja, 8, 5);
        ctx.fillStyle = C.branco;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t, 0, 4);
      });
      if (R.inflado && R.pctLoja) {
        const kL = mola(u, 21, MOLA.rapida);
        K.linhaMascara(ctx, `(não ${R.pctLoja}% como a loja diz)`, W / 2, 1450, 40, 500, "Display", C.cinza, kL);
      }
      const kPl = mola(u, 19.2, MOLA.geleia);
      if (img.pl_comemorando) em(ctx, 900, 760 + (1 - kPl) * 140, kPl, kPl, 0.1 + 0.06 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.pl_comemorando, 0, 0, 250));
      K.pilulaLoja(ctx, W / 2, 1030, mola(u, 19.4, MOLA.pulo) * 0.9);
    }

    function cenaCta(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, true);
      const kPl = mola(u, 23.8, MOLA.pulo);
      if (img.pl_celular) em(ctx, W / 2, 690 + (1 - kPl) * 120, kPl * 0.9, kPl * 0.9, 0.04 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.pl_celular, 0, 0, 400));
      K.linhaMascara(ctx, R.cta.linha1, W / 2, 1140, 84, 800, "Display", C.branco, mola(u, 24, MOLA.rapida));
      K.linhaMascara(ctx, R.cta.destaque, W / 2, 1250, 84, 800, "Display", C.tinta, mola(u, 24.3, MOLA.rapida), { marcaTexto: C.amarelo, kMarca: E.outCubic(prog(u, 24.6, 25.2)) });
      K.toque(ctx, u, 25.6, W / 2 + 230, 1262);
      etiqueta(ctx, u, 26.4, 30, R.cta.envio, 1440, { claro: true, destaque: R.variante === "caroubarato" ? "chute" : "raio-x", tam: 40 });
    }

    const { uDe, segDe, respiro } = relogioDe(PAUSAS_RAIOX);
    function amostras(t) {
      const u = uDe(t);
      const rapido = [
        [3.45, 4.1],
        [7.7, 8.3],
        [15.15, 15.7],
        [17.7, 18.3],
        [23.6, 24.2],
        [29.2, 30],
      ];
      return rapido.some(([a, b]) => u >= a && u <= b) ? 8 : 1;
    }

    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const tremer = (u0, amp) => {
        if (u < u0) return;
        const a = amp * Math.exp(-(u - u0) / 0.3);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      };
      const AB = R.abertura;
      if (AB) tremer(0, 16);
      else tremer(0.6, 8);
      if (R.inflado) tremer(12.3, 22);
      tremer(15.6, 10);
      tremer(17.3, 26);
      tremer(20, 10);
      const empurra = (a, b, desA, desB, dir = "x") => {
        const k = E.inOutExpo(prog(u, a, b));
        const dx = dir === "x" ? W : 0;
        const dy = dir === "y" ? H : 0;
        ctx.save();
        ctx.translate(-k * dx, -k * dy);
        desA();
        ctx.restore();
        ctx.save();
        ctx.translate((1 - k) * dx, (1 - k) * dy);
        desB();
        ctx.restore();
      };
      const A = () => {
        fundoEscuro(ctx, u);
        cenaGancho(ctx, u, false);
      };
      const S = () => {
        fundoEscuro(ctx, u);
        cenaScan(ctx, u);
      };
      const P = () => {
        fundoEscuro(ctx, u);
        cenaProva(ctx, u);
      };
      const V = () => {
        K.fundo(ctx, u, false);
        cenaVeredito(ctx, u);
      };
      const T = () => {
        K.fundo(ctx, u, true);
        cenaCta(ctx, u);
      };
      // abertura de impacto: a pergunta com o numero no quadro 0, depois empurrao direto pro raio-x
      const AB0 = () => {
        fundoEscuro(ctx, u);
        K.abertura(ctx, u, AB, false, { escuro: true });
      };
      if (AB && u < 3.5) AB0();
      else if (AB && u < 4) empurra(3.5, 4, AB0, S);
      else if (u < 3.7) A();
      else if (u < 4) {
        // corte em zoom: o card cresce e vira o scanner
        const k = E.inOutExpo(prog(u, 3.7, 4));
        ctx.save();
        ctx.translate(W / 2, card.y + card.h / 2);
        const z = zoomLog(1, 1.25, k);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -(card.y + card.h / 2));
        A();
        ctx.restore();
      } else if (u < 7.8) S();
      else if (u < 8.3) empurra(7.8, 8.3, S, P);
      else if (u < 17.8) P();
      else if (u < 18.3) empurra(17.8, 18.3, P, V, "y");
      else if (u < 23.7) V();
      else if (u < 24.2) empurra(23.7, 24.2, V, T, "y");
      else if (u < 29.3) T();
      else empurra(29.3, 30, T, () => {
        fundoEscuro(ctx, u);
        if (AB) K.abertura(ctx, 0, AB, true, { escuro: true });
        else cenaGancho(ctx, 3, true);
      });
      const claro = u >= 18.3 && u < 29.3;
      // a barra de capitulos so entra depois da abertura (o quadro 0 fica limpo)
      if (u < 29.3 && (!AB || u >= 3.75)) barra(ctx, u, claro && u < 24.2);
      // flashes so nos dois momentos estruturais (maquiado e virada)
      for (const [u0, a] of [
        [R.inflado ? 12 : -9, 0.3],
        [17, 0.45],
      ]) {
        if (u >= u0 && u < u0 + 0.3) {
          ctx.fillStyle = `rgba(255,255,255,${a * (1 - prog(u, u0, u0 + 0.3))})`;
          ctx.fillRect(-100, -100, W + 200, H + 200);
        }
      }
      ctx.restore();
    }
    return { desenhar, amostras, respiro, marcas: { gancho: 0, scan: segDe(4), prova: segDe(8.3), veredito: segDe(18.3), chamada: segDe(24.2) } };
  }

  // ---------- modelo "noticia" (~22,5s): plantao do dois pila ----------
  // 0s     abertura: manchete + foto ja no quadro 0, faixa de plantao com a fonte
  // ~4,5s  o numero: o dado central bate na tela (carimbo), com a fonte embaixo
  // ~9s    o ranking: o vencedor sobe ao topo e os rivais sao riscados um a um
  // ~13,5s a curiosidade: o "por que" em uma frase
  // ~17,5s a chamada: pergunta para os comentarios + grupo
  // fim    empurrao de volta para a abertura (loop)
  const PAUSAS_NOTICIA = [[6, 1], [14, 1], [21.5, 1], [27.5, 1], [33.5, 0.5]];
  function criarCenaNoticia(d, rec) {
    const R = d.roteiro;
    const img = rec.img;
    const base = criarCena(
      { roteiro: { titulo: R.vencedor, loja: "", preco: 1, precoAntigo: null, pct: 0, gancho: ["", ""], prova: { tipo: "urgencia", linha: "", selo: "corre" }, seloGancho: "achadao", cta: {} } },
      { img }
    );
    const K = base.kit;
    const ESC = "#0b1020";
    const VERM = "#ff3b30";
    const { uDe, segDe, respiro } = relogioDe(PAUSAS_NOTICIA);
    const FIM = 36;

    const escuro = new OffscreenCanvas(W, H);
    {
      const g = escuro.getContext("2d");
      const grad = g.createRadialGradient(W / 2, H * 0.4, 80, W / 2, H * 0.4, H * 0.85);
      grad.addColorStop(0, "#1b2442");
      grad.addColorStop(1, ESC);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      const rnd = mulberry32(31);
      for (let i = 0; i < 7000; i++) {
        g.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.25)";
        g.fillRect(rnd() * W, rnd() * H, 2, 2);
      }
    }
    function fundoEscuro(ctx) {
      ctx.drawImage(escuro, 0, 0);
      const passo = 60;
      const off = (VIVO * 9) % passo;
      ctx.strokeStyle = "rgba(250,202,21,0.05)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = -passo + off; x < W + passo; x += passo) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let y = -passo + off; y < H + passo; y += passo) {
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();
    }
    /** Faixa de plantao: "AO VIVO" piscando + fonte e data correndo (relogio real). */
    function faixa(ctx, y, k = 1) {
      if (k <= 0) return;
      ctx.save();
      ctx.translate(0, (1 - k) * -140);
      ctx.fillStyle = C.tinta;
      ctx.fillRect(0, y, W, 76);
      ctx.fillStyle = C.amarelo;
      ctx.fillRect(0, y + 76, W, 6);
      // selo fixo
      fonte(ctx, 800, 34, "Mono");
      const selo = "PLANTÃO";
      const ws = ctx.measureText(selo).width + 70;
      ctx.fillStyle = VERM;
      ctx.fillRect(0, y, ws + 20, 76);
      const pisca = 0.55 + 0.45 * Math.sin(VIVO * Math.PI * 2);
      ctx.beginPath();
      ctx.arc(30, y + 38, 9, 0, TAU);
      ctx.fillStyle = `rgba(255,255,255,${pisca})`;
      ctx.fill();
      ctx.fillStyle = C.branco;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(selo, 52, y + 40);
      // letreiro correndo
      ctx.save();
      ctx.beginPath();
      ctx.rect(ws + 20, y, W, 76);
      ctx.clip();
      fonte(ctx, 800, 32, "Mono");
      const txt = `   ${R.fonte.toUpperCase()} · ${R.data}   ·   ${R.vencedor.toUpperCase()}   ·  CADA PILA CONFERIDO  `;
      const wt = ctx.measureText(txt).width;
      const off = (VIVO * 110) % wt;
      ctx.fillStyle = C.branco;
      for (let x = ws + 20 - off; x < W; x += wt) ctx.fillText(txt, x, y + 40);
      ctx.restore();
      ctx.restore();
    }
    function etiqueta(ctx, u, u0, u1, txt, y, { destaque = "", claro = false, tam = 50 } = {}) {
      if (u < u0 - 0.05 || u > u1 + 0.3) return;
      const k = u0 < 0 ? 1 : mola(u, u0, MOLA.pulo);
      const sai = E.inCubic(prog(u, u1, u1 + 0.25));
      fonte(ctx, 800, tam, "Mono");
      const partes = destaque ? txt.split(destaque) : [txt];
      const wTxt = ctx.measureText(txt.toUpperCase()).width;
      const w = wTxt + 64;
      em(ctx, W / 2, y + sai * 20, k * (1 - sai * 0.3), k, 0, 1 - sai, () => {
        caixa(ctx, -w / 2, -tam * 0.88, w, tam * 1.76, 14, claro ? C.branco : C.tinta, 0, 0);
        let x = -wTxt / 2;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        partes.forEach((p, i) => {
          const s = p.toUpperCase();
          ctx.fillStyle = claro ? C.tinta : C.branco;
          ctx.fillText(s, x, 4);
          x += ctx.measureText(s).width;
          if (i < partes.length - 1) {
            const d2 = destaque.toUpperCase();
            const wd = ctx.measureText(d2).width;
            rr(ctx, x - 6, -tam * 0.6, wd + 12, tam * 1.24, 8);
            ctx.fillStyle = C.amarelo;
            ctx.fill();
            ctx.fillStyle = C.tinta;
            ctx.fillText(d2, x, 4);
            x += wd;
          }
        });
      });
    }
    /** Chip da fonte (sempre com a data): a prova de que a noticia foi conferida. */
    function chipFonte(ctx, y, k, claro) {
      if (k <= 0) return;
      em(ctx, W / 2, y + (1 - k) * 30, 1, 1, 0, k, () => {
        fonte(ctx, 500, 34, "Mono");
        const t = `fonte: ${R.fonte} · ${R.data}`;
        const w = ctx.measureText(t).width + 56;
        rr(ctx, -w / 2, -32, w, 64, 32);
        ctx.fillStyle = claro ? "rgba(17,24,39,0.08)" : "rgba(255,255,255,0.10)";
        ctx.fill();
        ctx.fillStyle = claro ? C.tinta : "rgba(255,255,255,0.85)";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t, 0, 2);
      });
    }
    /** Barra de progresso fina no pe (mostra que e curto e quanto falta). */
    function progresso(ctx, u, claro) {
      const k = clamp(u / FIM);
      ctx.fillStyle = claro ? "rgba(17,24,39,0.15)" : "rgba(255,255,255,0.15)";
      ctx.fillRect(110, 1760, W - 220, 6);
      ctx.fillStyle = C.amarelo;
      ctx.fillRect(110, 1760, (W - 220) * k, 6);
    }
    function pilinha(ctx, im, x, y, largura, k, rot = 0) {
      if (!im || k <= 0) return;
      em(ctx, x, y + (1 - k) * 160, k, k, rot, 1, () => imagemCentrada(ctx, im, 0, 0, largura));
    }

    // ---- cenas ----
    const card = { x: 190, y: 760, w: 700, h: 640 };
    function cenaGancho(ctx, u, parado) {
      const uu = parado ? 5 : u;
      faixa(ctx, 150, 1);
      // manchete ja inteira no quadro 0; o marca-texto passa por baixo nos primeiros meio segundo
      const tam = R.manchete[0].length > 20 || R.manchete[1].length > 20 ? 80 : 94;
      K.linhaMascara(ctx, R.manchete[0], W / 2, 430, tam, 800, "Display", C.branco, 1);
      K.linhaMascara(ctx, R.manchete[1], W / 2, 430 + tam * 1.22, tam, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo, kMarca: 1 });
      const resp = 0.012 * Math.max(0, balanco(uu - Math.floor(uu), 2, 6));
      K.cardProduto(ctx, card, uu, 1 + resp, -0.02, prog(uu, 1, 1.8), 1);
      pilinha(ctx, img.pl_chocado, 900, 1330, 240, parado ? 1 : mola(uu, 1.6, MOLA.geleia), 0.12);
      chipFonte(ctx, 1520, parado ? 1 : mola(uu, 2.2, MOLA.rapida), false);
    }
    function cenaNumero(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      faixa(ctx, 150, 1);
      // carimbo do numero com poeira de tinta no impacto
      const u0 = 7.6;
      const kk = prog(u, u0, u0 + 0.35);
      const s = lerp(2.4, 1, E.outExpo(kk)) * (1 + 0.06 * balanco(u - u0 - 0.35, 2.5, 6));
      if (u > u0 + 0.3 && u < u0 + 1.6) {
        const kp = prog(u, u0 + 0.3, u0 + 1.6);
        for (let i = 0; i < 16; i++) {
          const r = mulberry32(700 + i);
          const ang = r() * TAU;
          const dist = lerp(160, 420, E.outCubic(kp)) * (0.7 + r() * 0.5);
          ctx.beginPath();
          ctx.arc(W / 2 + Math.cos(ang) * dist, 720 + Math.sin(ang) * dist * 0.6, (1 - kp) * (7 + r() * 11), 0, TAU);
          ctx.fillStyle = i % 2 ? C.amarelo : C.laranja;
          ctx.fill();
        }
      }
      em(ctx, W / 2, 720, s, s, -0.03, clamp(kk * 3), () => {
        const v = R.numero.valor;
        const tam = v.length <= 3 ? 400 : v.length <= 5 ? 300 : 220;
        fonte(ctx, 900, tam, NUM === "Numeros" ? "Numeros" : "Display");
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const w = ctx.measureText(v).width + 120;
        caixa(ctx, -w / 2, -tam * 0.62, w, tam * 1.24, 40, C.amarelo, 16, 8);
        numero(ctx, v, 0, tam * 0.04, tam, C.tinta);
      });
      // rotulo em ate 2 linhas, subindo da mascara
      fonte(ctx, 800, 70, "Display");
      const linhas = quebrarLinhas(ctx, R.numero.rotulo, 900, 2);
      linhas.forEach((l, i) => K.linhaMascara(ctx, l, W / 2, 1110 + i * 88, 70, 800, "Display", C.tinta, mola(u, 8.4 + i * 0.3, MOLA.rapida)));
      // miniatura do produto entrando pela lateral
      const km = mola(u, 9.2, MOLA.pulo);
      if (img.foto && km > 0) em(ctx, 230 - (1 - km) * 400, 1400, km, km, -0.08, 1, () => {
        caixa(ctx, -120, -120, 240, 240, 30, C.branco, 10, 5);
        ctx.save();
        rr(ctx, -112, -112, 224, 224, 24);
        ctx.clip();
        const k = Math.min(200 / img.foto.width, 200 / img.foto.height);
        ctx.drawImage(img.foto, (-img.foto.width * k) / 2, (-img.foto.height * k) / 2, img.foto.width * k, img.foto.height * k);
        ctx.restore();
      });
      pilinha(ctx, img.pl_surpreso, 930, 1530, 190, mola(u, 9.6, MOLA.geleia), 0.08);
      chipFonte(ctx, 1640, mola(u, 9, MOLA.rapida), true);
    }
    function cenaRanking(ctx, u) {
      faixa(ctx, 150, 1);
      etiqueta(ctx, u, 15.2, 40, "o ranking", 360, { destaque: "ranking", tam: 56 });
      const nomes = [...R.rivais, R.vencedor];
      const n = nomes.length;
      const alto = 150;
      const gap = 34;
      const y0 = 520;
      // vencedor comeca embaixo e sobe para o topo (16,5 a 18); os rivais descem uma posicao
      const kSobe = E.inOutCubic(prog(u, 16.4, 18));
      const posDe = (i) => (i === n - 1 ? lerp(n - 1, 0, kSobe) : lerp(i, i + 1, kSobe));
      nomes.forEach((nome, i) => {
        const ehV = i === n - 1;
        const kE = mola(u, 15.4 + i * 0.25, MOLA.pulo);
        if (kE <= 0) return;
        const pos = posDe(i);
        const y = y0 + pos * (alto + gap);
        const x = W / 2 + (1 - kE) * (i % 2 ? 900 : -900);
        const esc = ehV ? 1 + 0.06 * Math.sin(Math.PI * kSobe) : 1;
        // risco do rival: um por um depois da subida
        const kR = ehV ? 0 : E.outCubic(prog(u, 18.4 + i * 0.55, 18.8 + i * 0.55));
        em(ctx, x, y + alto / 2, esc, esc, ehV ? -0.01 * kSobe : 0, 1, () => {
          const w = 860;
          caixa(ctx, -w / 2, -alto / 2, w, alto, 26, ehV ? C.amarelo : kR > 0 ? "#e5e7eb" : C.branco, ehV ? 14 : 8, 6);
          // posicao
          const lugar = Math.round(pos) + 1;
          fonte(ctx, 800, 58, "Mono");
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillStyle = C.tinta;
          ctx.fillText(`${lugar}º`, -w / 2 + 40, 4);
          fonte(ctx, 800, nome.length > 16 ? 52 : 62, "Display");
          ctx.fillStyle = kR > 0 ? C.cinza : C.tinta;
          ctx.fillText(nome, -w / 2 + 170, 4);
          if (ehV && img.foto) {
            ctx.save();
            rr(ctx, w / 2 - 140, -alto / 2 + 14, 122, alto - 28, 18);
            ctx.clip();
            ctx.fillStyle = C.branco;
            ctx.fill();
            const k = Math.min(110 / img.foto.width, (alto - 36) / img.foto.height);
            ctx.drawImage(img.foto, w / 2 - 79 - (img.foto.width * k) / 2, -(img.foto.height * k) / 2, img.foto.width * k, img.foto.height * k);
            ctx.restore();
          }
          if (kR > 0) {
            ctx.save();
            ctx.strokeStyle = VERM;
            ctx.lineWidth = 12;
            ctx.lineCap = "round";
            ctx.beginPath();
            const xa = -w / 2 + 150;
            const xb = lerp(xa, w / 2 - 40, kR);
            ctx.moveTo(xa, 8);
            ctx.lineTo(xb, -2);
            ctx.stroke();
            ctx.restore();
          }
        });
      });
      const kc = mola(u, 18.2, MOLA.geleia);
      pilinha(ctx, img.pl_comemorando, 880, 1520, 300, kc, 0.06 * Math.sin(u * Math.PI));
      chipFonte(ctx, 1640, mola(u, 16, MOLA.rapida), false);
    }
    function cenaCuriosidade(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, false);
      etiqueta(ctx, u, 22.7, 40, "por quê?", 470, { destaque: "por quê?", tam: 52 });
      fonte(ctx, 800, 84, "Display");
      const tl = quebrarLinhas(ctx, R.curiosidade.titulo, 920, 2);
      tl.forEach((l, i) => K.linhaMascara(ctx, l, W / 2, 640 + i * 104, 84, 800, "Display", C.tinta, mola(u, 23.1 + i * 0.25, MOLA.rapida), i === tl.length - 1 ? { marcaTexto: C.amarelo, kMarca: E.outCubic(prog(u, 23.6, 24.3)) } : {}));
      const yT = 640 + tl.length * 104 + 60;
      const kc = mola(u, 24, MOLA.pulo);
      em(ctx, W / 2, yT + 170, kc, kc, -0.012, 1, () => {
        caixa(ctx, -450, -170, 900, 340, 30, C.branco, 12, 6);
        fonte(ctx, 500, 46, "Display");
        const ls = quebrarLinhas(ctx, R.curiosidade.texto, 800, 4);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const y0 = -((ls.length - 1) * 62) / 2;
        ls.forEach((l, i) => {
          const k = clamp(prog(u, 24.3 + i * 0.35, 24.7 + i * 0.35));
          ctx.globalAlpha = k;
          ctx.fillText(l, -400, y0 + i * 62 + (1 - k) * 14);
        });
        ctx.globalAlpha = 1;
      });
      pilinha(ctx, img.pl_lupa, 860, 1560, 300, mola(u, 25, MOLA.geleia), 0.05 * Math.sin(u * Math.PI * 0.5));
    }
    function cenaCta(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, true);
      pilinha(ctx, img.pl_celular, W / 2, 700, 380, mola(u, 28.7, MOLA.pulo) * 0.92, 0.04 * Math.sin(u * Math.PI));
      fonte(ctx, 800, 84, "Display");
      const pl = quebrarLinhas(ctx, R.pergunta, 900, 2);
      pl.forEach((l, i) => K.linhaMascara(ctx, l, W / 2, 1140 + i * 106, 84, 800, "Display", i === pl.length - 1 ? C.tinta : C.branco, mola(u, 29 + i * 0.3, MOLA.rapida), i === pl.length - 1 ? { marcaTexto: C.amarelo, kMarca: E.outCubic(prog(u, 29.5, 30.2)) } : {}));
      etiqueta(ctx, u, 30.6, 40, "responde nos comentários", 1420, { claro: true, destaque: "comentários", tam: 40 });
      etiqueta(ctx, u, 31.4, 40, `${R.grupo}, de graça: link na bio`, 1540, { claro: true, destaque: "de graça", tam: 36 });
      K.toque(ctx, u, 31.8, W / 2 + 300, 1540);
    }

    function amostras(t) {
      const u = uDe(t);
      const rapido = [
        [6.8, 7.4],
        [7.6, 8.1],
        [14.6, 15.2],
        [16.4, 18],
        [22.1, 22.6],
        [28.1, 28.6],
        [35.3, 36],
      ];
      return rapido.some(([a, b]) => u >= a && u <= b) ? 8 : 1;
    }

    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const tremer = (u0, amp) => {
        if (u < u0) return;
        const a = amp * Math.exp(-(u - u0) / 0.3);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      };
      tremer(0, 14);
      tremer(7.6, 26);
      tremer(18, 12);
      const empurra = (a, b, desA, desB, dir = "x") => {
        const k = E.inOutExpo(prog(u, a, b));
        const dx = dir === "x" ? W : 0;
        const dy = dir === "y" ? H : 0;
        ctx.save();
        ctx.translate(-k * dx, -k * dy);
        desA();
        ctx.restore();
        ctx.save();
        ctx.translate((1 - k) * dx, (1 - k) * dy);
        desB();
        ctx.restore();
      };
      // camera: avanco lento na abertura (escala log)
      const A = () => {
        fundoEscuro(ctx);
        ctx.save();
        const z = zoomLog(1, 1.04, clamp(u / 7));
        ctx.translate(W / 2, H / 2);
        ctx.scale(z, z);
        ctx.translate(-W / 2, -H / 2);
        cenaGancho(ctx, u, false);
        ctx.restore();
      };
      const N = () => {
        K.fundo(ctx, u, false);
        cenaNumero(ctx, u);
      };
      const RK = () => {
        fundoEscuro(ctx);
        cenaRanking(ctx, u);
      };
      const CU = () => {
        K.fundo(ctx, u, false);
        cenaCuriosidade(ctx, u);
      };
      const T = () => {
        K.fundo(ctx, u, true);
        cenaCta(ctx, u);
      };
      if (u < 6.8) A();
      else if (u < 7.3) empurra(6.8, 7.3, A, N, "y");
      else if (u < 14.6) N();
      else if (u < 15.1) empurra(14.6, 15.1, N, RK);
      else if (u < 22.1) RK();
      else if (u < 22.6) empurra(22.1, 22.6, RK, CU, "y");
      else if (u < 28.1) CU();
      else if (u < 28.6) empurra(28.1, 28.6, CU, T);
      else if (u < 35.3) T();
      else empurra(35.3, 36, T, () => {
        fundoEscuro(ctx);
        cenaGancho(ctx, 5, true);
      });
      const claro = (u >= 7.3 && u < 14.6) || (u >= 22.6 && u < 28.1);
      if (u < 35.3) progresso(ctx, u, claro);
      // flash no carimbo do numero e na subida do vencedor
      for (const [u0, a] of [
        [7.6, 0.4],
        [18, 0.3],
      ]) {
        if (u >= u0 && u < u0 + 0.3) {
          ctx.fillStyle = `rgba(255,255,255,${a * (1 - prog(u, u0, u0 + 0.3))})`;
          ctx.fillRect(-100, -100, W + 200, H + 200);
        }
      }
      ctx.restore();
    }
    return { desenhar, amostras, respiro, marcas: { gancho: 0, numero: segDe(7), ranking: segDe(15), curiosidade: segDe(22.5), chamada: segDe(28.5) } };
  }

  // ---------- modelo "show da nota" (~21s): game show das notas do dois pila ----------
  // 0-2s   gancho: palco, 3 silhuetas misteriosas, "qual oferta leva a maior nota hoje?"
  // 2-7s   3o lugar: iris revela o produto, anel de nota enche, vai pro placar
  // 7-12s  2o lugar: idem
  // 12-14s suspense: rufar de tambor, a ultima silhueta treme
  // 14-18s vencedor: revela, nota cheia, medalha de ouro, por que ganhou (partes da nota), aplausos
  // 18-21s chamada: link no grupo + "segue: amanha tem outro show"
  function criarCenaShowNota(d, rec) {
    const R = d.roteiro;
    const img = rec.img;
    const itens = R.itens; // 1o lugar primeiro
    const kits = itens.map((it, i) =>
      criarCena(
        { roteiro: { ...it, gancho: ["", ""], prova: { tipo: "urgencia", linha: "", selo: "corre" }, seloGancho: "achadao", cta: {} } },
        { img: { ...img, foto: img[`foto${i}`], logo: img[`logo${i}`] } }
      ).kit
    );
    const K = kits[0];
    const ESC = "#0b1020";
    const ENTRADA = [
      { i: 2, u0: 4, u1: 10 },
      { i: 1, u0: 10, u1: 16 },
    ];
    const { uDe, segDe, respiro } = relogioDe(PAUSAS_SHOWNOTA);
    const TOTAL = Math.round(segDe(30));

    const palco = new OffscreenCanvas(W, H);
    {
      const g = palco.getContext("2d");
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#101a3a");
      grad.addColorStop(0.7, ESC);
      grad.addColorStop(1, "#060912");
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      // piso do palco com reflexo
      g.fillStyle = "rgba(255,255,255,0.04)";
      g.beginPath();
      g.ellipse(W / 2, 1480, 620, 120, 0, 0, TAU);
      g.fill();
      const rnd = mulberry32(91);
      for (let i = 0; i < 5000; i++) {
        g.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.25)";
        g.fillRect(rnd() * W, rnd() * H, 2, 2);
      }
    }
    function fundoPalco(ctx, u, alvoX = W / 2) {
      ctx.drawImage(palco, 0, 0);
      // canhoes de luz balancando, convergindo no alvo
      for (let k = 0; k < 2; k++) {
        const ox = k === 0 ? 120 : W - 120;
        const balanco = 0.08 * Math.sin(VIVO * Math.PI * 0.5 + k * 2);
        const ang = Math.atan2(1300, alvoX - ox) + balanco;
        ctx.save();
        ctx.translate(ox, -40);
        ctx.rotate(ang - Math.PI / 2);
        const g = ctx.createLinearGradient(0, 0, 0, 1700);
        g.addColorStop(0, "rgba(255,214,0,0.28)");
        g.addColorStop(1, "rgba(255,214,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-30, 0);
        ctx.lineTo(30, 0);
        ctx.lineTo(260, 1700);
        ctx.lineTo(-260, 1700);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    function etiqueta(ctx, u, u0, u1, txt, y, { destaque = "", claro = false, tam = 50 } = {}) {
      if (u < u0 - 0.05 || u > u1 + 0.3) return;
      const k = mola(u, u0, MOLA.pulo);
      const sai = E.inCubic(prog(u, u1, u1 + 0.25));
      fonte(ctx, 800, tam, "Mono");
      const partes = destaque ? txt.split(destaque) : [txt];
      const wTxt = ctx.measureText(txt.toUpperCase()).width;
      const w = wTxt + 64;
      em(ctx, W / 2, y + sai * 20, k * (1 - sai * 0.3), k, 0, 1 - sai, () => {
        caixa(ctx, -w / 2, -tam * 0.88, w, tam * 1.76, 14, claro ? C.branco : C.tinta, 0, 0);
        let x = -wTxt / 2;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        partes.forEach((p, i) => {
          const s = p.toUpperCase();
          ctx.fillStyle = claro ? C.tinta : C.branco;
          ctx.fillText(s, x, 4);
          x += ctx.measureText(s).width;
          if (i < partes.length - 1) {
            const d2 = destaque.toUpperCase();
            const wd = ctx.measureText(d2).width;
            rr(ctx, x - 6, -tam * 0.6, wd + 12, tam * 1.24, 8);
            ctx.fillStyle = C.amarelo;
            ctx.fill();
            ctx.fillStyle = C.tinta;
            ctx.fillText(d2, x, 4);
            x += wd;
          }
        });
      });
    }
    const CAPS = [
      [0, "GANCHO"],
      [4, "3º LUGAR"],
      [10, "2º LUGAR"],
      [16, "SUSPENSE"],
      [18, "CAMPEÃ"],
    ];
    function barra(ctx, u) {
      const x0 = 110;
      const x1 = W - 110;
      const y = 1740;
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(x0, y, x1 - x0, 6);
      ctx.fillStyle = C.amarelo;
      ctx.fillRect(x0, y, (x1 - x0) * clamp(u / 24), 6);
      let atual = CAPS[0];
      for (const c of CAPS) if (u >= c[0]) atual = c;
      for (const c of CAPS) {
        const x = x0 + (x1 - x0) * (c[0] / 24);
        ctx.beginPath();
        ctx.arc(x, y + 3, c === atual ? 11 : 6, 0, TAU);
        ctx.fillStyle = u >= c[0] ? C.amarelo : "#3a4256";
        ctx.fill();
      }
      fonte(ctx, 800, 28, "Mono");
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = C.branco;
      ctx.fillText(`0:${String(Math.floor(segDe(u))).padStart(2, "0")} / 0:${TOTAL}`, x0, y + 46);
      ctx.textAlign = "right";
      ctx.fillStyle = C.amarelo;
      ctx.fillText(atual[1], x1, y + 46);
    }
    const corDaNota = (n) => (n >= 80 ? C.amarelo : n >= 60 ? "#5eead4" : C.laranja);
    /** Anel de nota: enche de 0 ate a nota, numero contando no meio. */
    function anel(ctx, cx, cy, r, nota, k, esc = 1) {
      const v = Math.round(nota * E.outCubic(k));
      em(ctx, cx, cy, esc, esc, 0, 1, () => {
        ctx.beginPath();
        ctx.arc(0, 0, r + 26, 0, TAU);
        ctx.fillStyle = C.tinta;
        ctx.fill();
        ctx.lineWidth = 22;
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.stroke();
        if (v > 0) {
          ctx.strokeStyle = corDaNota(nota);
          ctx.beginPath();
          ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + (TAU * v) / 100);
          ctx.stroke();
        }
        fonte(ctx, 800, r * 0.95, NUM);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        numero(ctx, String(v), 0, 6, r * 0.95, C.branco);
        fonte(ctx, 800, 26, "Mono");
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.fillText("NOTA", 0, r * 0.62);
      });
    }
    /** Ficha do placar (canto de cima) com foto miniatura e nota. */
    function ficha(ctx, i, x, y, k) {
      if (k <= 0) return;
      const it = itens[i];
      em(ctx, x, y, k * 0.78, k * 0.78, 0, 1, () => {
        caixa(ctx, -150, -62, 300, 124, 26, C.branco, 6, 4);
        const f = img[`foto${i}`];
        if (f) imagemCentrada(ctx, f, -88, 0, 96);
        fonte(ctx, 800, 56, NUM);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        numero(ctx, String(it.nota), 62, 6, 56, C.tinta);
        ctx.beginPath();
        ctx.arc(62, 44, 6, 0, TAU);
        ctx.fillStyle = corDaNota(it.nota);
        ctx.fill();
      });
    }
    const card = { x: 230, y: 560, w: 620, h: 560 };
    const POS_FICHA = [null, { x: W - 140, y: 300 }, { x: W - 390, y: 300 }];

    function nomeEPreco(ctx, i, u, u0) {
      const it = itens[i];
      const k = mola(u, u0, MOLA.rapida);
      fonte(ctx, 800, 48, "Display");
      const linhas = quebrarLinhas(ctx, it.titulo, 860, 2);
      em(ctx, W / 2, 1185 + (1 - k) * 30, 1, 1, 0, clamp(k * 2), () => {
        ctx.fillStyle = C.branco;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        linhas.forEach((l, j) => ctx.fillText(l, 0, j * 58));
      });
    }

    function revelacao(ctx, u, e, ehVencedor) {
      const i = e.i;
      const kit = kits[i];
      const it = itens[i];
      const kRev = E.inOutCubic(prog(u, e.u0 + 0.2, e.u0 + 1.4));
      const vai = ehVencedor ? 0 : E.inOutExpo(prog(u, e.u1 - 1.2, e.u1 - 0.1));
      const entra = mola(u, e.u0 - 0.5, MOLA.pulo);
      // card vai encolhendo ate a ficha do placar
      const alvo = POS_FICHA[i] || { x: W / 2, y: 330 };
      const cx = lerp(W / 2, alvo.x, vai);
      const cy = lerp(card.y + card.h / 2, alvo.y, vai);
      const esc = lerp(1, 0.2, vai) * entra;
      if (vai < 0.98) {
        ctx.save();
        ctx.translate(cx - (card.x + card.w / 2), cy - (card.y + card.h / 2));
        ctx.translate(card.x + card.w / 2, card.y + card.h / 2);
        ctx.scale(esc, esc);
        ctx.translate(-(card.x + card.w / 2), -(card.y + card.h / 2));
        kit.cardProduto(ctx, card, u, 1, ehVencedor ? 0.02 * Math.sin(u * Math.PI) : -0.02, prog(u, e.u0 + 1.4, e.u0 + 2.2), kRev);
        ctx.restore();
      }
      if (vai > 0) return;
      if (u > e.u0 + 1) nomeEPreco(ctx, i, u, e.u0 + 1);
      // preco
      const kP = mola(u, e.u0 + 1.5, MOLA.pulo);
      if (kP > 0) em(ctx, W / 2 + (ehVencedor ? 0 : -170), 1380, kP * 0.62, kP * 0.62, -0.02, 1, () => kit.blocoPreco(ctx, it.preco, true));
      // anel
      const kA = prog(u, e.u0 + 2, e.u0 + (ehVencedor ? 3.6 : 3.2));
      const kAe = mola(u, e.u0 + 1.8, MOLA.pulo);
      if (kAe > 0) anel(ctx, ehVencedor ? W / 2 + 300 : W / 2 + 250, ehVencedor ? 600 : 1380, ehVencedor ? 120 : 92, it.nota, kA, kAe);
    }

    function cenaGancho(ctx, u, parado) {
      const uu = parado ? 3 : u;
      fundoPalco(ctx, uu);
      K.marca(ctx, true);
      K.linhaMascara(ctx, R.gancho[0], W / 2, 450, 88, 800, "Display", C.branco, 1);
      K.linhaMascara(ctx, R.gancho[1], W / 2, 560, 88, 800, "Display", C.tinta, 1, { marcaTexto: C.amarelo });
      // 3 silhuetas misteriosas pulando no ritmo
      [2, 1, 0].forEach((i, j) => {
        const k = parado ? 1 : Math.max(0.35, mola(uu, -0.25 + j * 0.15, MOLA.pulo));
        const pulo = parado ? 0 : -18 * Math.max(0, Math.sin((uu - j * 0.33) * Math.PI));
        const r = { x: 90 + j * 310, y: 760 + pulo, w: 280, h: 300 };
        ctx.save();
        ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
        ctx.scale(k, k);
        ctx.translate(-(r.x + r.w / 2), -(r.y + r.h / 2));
        kits[i].cardProduto(ctx, r, uu, 1, (j - 1) * 0.06, -1, 0);
        ctx.restore();
        fonte(ctx, 800, 110, NUM);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        numero(ctx, "?", r.x + r.w / 2, r.y + r.h + 70, 110, C.amarelo);
      });
      const kPl = parado ? 1 : mola(uu, 1.2, MOLA.geleia);
      if (img.pl_apontando) em(ctx, W / 2, 1400 + (1 - kPl) * 200, kPl, kPl, 0, 1, () => imagemCentrada(ctx, img.pl_apontando, 0, 0, 300));
      etiqueta(ctx, uu, parado ? -1 : 2.2, 3.8, "nota de 0 a 100", 1620, { destaque: "0 a 100" });
    }

    function cenaRodada(ctx, u) {
      const atual = u < ENTRADA[0].u1 - 0.05 ? ENTRADA[0] : ENTRADA[1];
      fundoPalco(ctx, u);
      K.marca(ctx, true);
      // placar: fichas das notas ja reveladas
      for (const e of ENTRADA) {
        if (u >= e.u1 - 0.1) ficha(ctx, e.i, POS_FICHA[e.i].x, POS_FICHA[e.i].y, mola(u, e.u1 - 0.1, MOLA.pulo));
      }
      if (u < ENTRADA[0].u1) revelacao(ctx, u, ENTRADA[0], false);
      if (u >= ENTRADA[1].u0 - 0.5) revelacao(ctx, u, ENTRADA[1], false);
      const lugar = atual.i === 2 ? "3º lugar" : "2º lugar";
      etiqueta(ctx, u, atual.u0, atual.u0 + 2.4, lugar, 470, { destaque: lugar.split(" ")[0] });
      const it = itens[atual.i];
      etiqueta(ctx, u, atual.u0 + 3.2, atual.u1 - 1.2, `nota ${it.nota}`, 470, { destaque: String(it.nota) });
      const kPl = mola(u, atual.u0 + 3.2, MOLA.geleia);
      const pl = it.nota >= 60 ? img.pl_joinha : img.pl_entediado;
      if (pl && u < atual.u1 - 1.2) em(ctx, 940, 1590, kPl, kPl, -0.06, 1, () => imagemCentrada(ctx, pl, 0, 0, 190));
    }

    function cenaSuspense(ctx, u) {
      fundoPalco(ctx, u);
      K.marca(ctx, true);
      for (const e of ENTRADA) ficha(ctx, e.i, POS_FICHA[e.i].x, POS_FICHA[e.i].y, 1);
      const tremor = 8 * prog(u, 16, 18) * Math.sin(u * 60);
      const k = mola(u, 15.9, MOLA.pulo);
      ctx.save();
      ctx.translate(tremor, 0);
      kits[0].cardProduto(ctx, card, u, k * (1 + 0.04 * prog(u, 16, 18)), 0.02 * Math.sin(u * 30) * prog(u, 16, 18), -1, 0);
      ctx.restore();
      etiqueta(ctx, u, 16.1, 17.9, "e a maior nota vai para...", 470, { destaque: "maior" });
      const kPl = mola(u, 16.3, MOLA.geleia);
      if (img.pl_surpreso) em(ctx, 880, 1440, kPl, kPl, 0.06, 1, () => imagemCentrada(ctx, img.pl_surpreso, 0, 0, 240));
      // vinheta apertando
      const v = 0.45 * prog(u, 16, 18);
      const g = ctx.createRadialGradient(W / 2, H * 0.45, 300, W / 2, H * 0.45, 1100);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${v})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    function confete(ctx, u, u0) {
      if (u < u0) return;
      const t = (u - u0) * BEAT;
      for (let i = 0; i < 70; i++) {
        const r = mulberry32(300 + i);
        const x = r() * W + Math.sin(t * 3 + i) * 40;
        const y = -60 + (r() * 0.6 + 0.6) * 900 * t - 400 * r() + 80;
        if (y > H) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * (3 + r() * 6) + i);
        ctx.fillStyle = [C.amarelo, C.laranja, C.azul, C.branco][i % 4];
        ctx.fillRect(-9, -5, 18, 10);
        ctx.restore();
      }
    }

    function cenaVencedor(ctx, u) {
      fundoPalco(ctx, u);
      K.marca(ctx, true);
      for (const e of ENTRADA) ficha(ctx, e.i, POS_FICHA[e.i].x, POS_FICHA[e.i].y, 1);
      revelacao(ctx, u, { i: 0, u0: 18, u1: 24 }, true);
      // medalha de ouro e trofeu
      const kM = mola(u, 20.4, MOLA.pulo);
      if (img.medalha_ouro && kM > 0) em(ctx, 250, 620, kM, kM, -0.15 + 0.05 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.medalha_ouro, 0, 0, 200));
      // por que ganhou: as 3 partes que mais pontuaram
      const partes = (itens[0].partes || []).slice(0, 3);
      partes.forEach((p, j) => {
        const k = mola(u, 21 + j * 0.45, MOLA.rapida);
        if (k <= 0) return;
        const y = 1500 + j * 66;
        em(ctx, W / 2 + (1 - k) * 60, y, 1, 1, 0, clamp(k * 2), () => {
          caixa(ctx, -400, -26, 800, 52, 14, "rgba(255,255,255,0.08)", 0, 0);
          fonte(ctx, 800, 30, "Mono");
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillStyle = C.branco;
          ctx.fillText(p.nome.toUpperCase().slice(0, 26), -380, 2);
          const kb = E.outCubic(prog(u, 21.2 + j * 0.45, 22.2 + j * 0.45));
          rr(ctx, 100, -12, 220, 24, 12);
          ctx.fillStyle = "rgba(255,255,255,0.15)";
          ctx.fill();
          rr(ctx, 100, -12, Math.max(24, 220 * (p.pontos / p.max) * kb), 24, 12);
          ctx.fillStyle = C.amarelo;
          ctx.fill();
          ctx.textAlign = "right";
          ctx.fillStyle = C.branco;
          ctx.fillText(`${Math.round(p.pontos * kb)}/${p.max}`, 390, 2);
        });
      });
      etiqueta(ctx, u, 18.2, 20.2, "campeã do dia", 470, { destaque: "campeã" });
      const kPl = mola(u, 19.6, MOLA.geleia);
      if (img.pl_comemorando) em(ctx, 965, 965, kPl * 0.72, kPl * 0.72, 0.1 + 0.06 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.pl_comemorando, 0, 0, 260));
      confete(ctx, u, 18.1);
    }

    function cenaCta(ctx, u) {
      K.brilhosNoAr(ctx, u, C.amarelo);
      K.marca(ctx, true);
      const kPl = mola(u, 23.8, MOLA.pulo);
      if (img.pl_celular) em(ctx, W / 2, 690 + (1 - kPl) * 120, kPl * 0.9, kPl * 0.9, 0.04 * Math.sin(u * Math.PI), 1, () => imagemCentrada(ctx, img.pl_celular, 0, 0, 400));
      K.linhaMascara(ctx, R.cta.linha1, W / 2, 1140, 84, 800, "Display", C.branco, mola(u, 24, MOLA.rapida));
      K.linhaMascara(ctx, R.cta.destaque, W / 2, 1250, 84, 800, "Display", C.tinta, mola(u, 24.3, MOLA.rapida), { marcaTexto: C.amarelo, kMarca: E.outCubic(prog(u, 24.6, 25.2)) });
      K.toque(ctx, u, 25.6, W / 2 + 230, 1262);
      etiqueta(ctx, u, 26.4, 30, R.cta.envio, 1440, { claro: true, destaque: "show", tam: 40 });
    }

    function amostras(t) {
      const u = uDe(t);
      const rapido = [
        [3.45, 4.1],
        [8.8, 9.9],
        [14.8, 15.9],
        [17.8, 18.4],
        [23.6, 24.2],
        [29.2, 30],
      ];
      return rapido.some(([a, b]) => u >= a && u <= b) ? 8 : 1;
    }

    function desenhar(ctx, t) {
      const u = uDe(t);
      ctx.save();
      const tremer = (u0, amp) => {
        if (u < u0) return;
        const a = amp * Math.exp(-(u - u0) / 0.3);
        if (a > 0.1) ctx.translate(a * ruido1(u * 24, 3), a * ruido1(u * 24, 12));
      };
      const AB = R.abertura;
      if (AB) tremer(0, 16);
      tremer(18.2, 24);
      tremer(20.4, 10);
      const empurra = (a, b, desA, desB) => {
        const k = E.inOutExpo(prog(u, a, b));
        ctx.save();
        ctx.translate(0, -k * H);
        desA();
        ctx.restore();
        ctx.save();
        ctx.translate(0, (1 - k) * H);
        desB();
        ctx.restore();
      };
      const T = () => {
        K.fundo(ctx, u, true);
        cenaCta(ctx, u);
      };
      const AB0 = () => {
        fundoPalco(ctx, u);
        K.abertura(ctx, u, AB, false, { escuro: true });
      };
      if (AB && u < 3.5) AB0();
      else if (AB && u < 4) empurra(3.5, 4, AB0, () => cenaRodada(ctx, u));
      else if (u < 4) cenaGancho(ctx, u, false);
      else if (u < 16) cenaRodada(ctx, u);
      else if (u < 18) cenaSuspense(ctx, u);
      else if (u < 23.7) cenaVencedor(ctx, u);
      else if (u < 24.2) empurra(23.7, 24.2, () => cenaVencedor(ctx, u), T);
      else if (u < 29.3) T();
      else {
        const k = E.inOutExpo(prog(u, 29.3, 30));
        ctx.save();
        ctx.translate(-k * W, 0);
        T();
        ctx.restore();
        ctx.save();
        ctx.translate((1 - k) * W, 0);
        if (AB) {
          fundoPalco(ctx, 0);
          K.abertura(ctx, 0, AB, true, { escuro: true });
        } else cenaGancho(ctx, 3, true);
        ctx.restore();
      }
      if (u < 23.7 && (!AB || u >= 3.75)) barra(ctx, u);
      // flash so na revelacao da campea
      if (u >= 18.2 && u < 18.5) {
        ctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - prog(u, 18.2, 18.5))})`;
        ctx.fillRect(-100, -100, W + 200, H + 200);
      }
      ctx.restore();
    }
    return { desenhar, amostras, respiro, marcas: { gancho: 0, terceiro: segDe(4), segundo: segDe(10), suspense: segDe(16), vencedor: segDe(18), chamada: segDe(24) } };
  }

  // ---------- codificacao ----------
  function b64(u) {
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function descricao(d) {
    if (!d) return "";
    return b64(d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
  }
  async function carregarImagem(url) {
    if (!url) return null;
    try {
      return await createImageBitmap(await (await fetch(url)).blob());
    } catch {
      return null;
    }
  }

  /**
   * Instante do desfecho de um clipe sem corte marcado: amostra o clipe a cada 0,1 s numa miniatura
   * cinza e devolve o ponto logo antes da maior mudanca de imagem (o estouro, a queda, o jato). Deixa
   * espaco para a entrada antes e para o desfecho depois.
   */
  async function acharDesfecho(video, intro, outro) {
    const dur = video.duration || 0;
    const passo = 0.1;
    const cv = new OffscreenCanvas(48, 48);
    const c = cv.getContext("2d", { willReadFrequently: true });
    const ir = (t) =>
      new Promise((ok) => {
        let feito = false;
        const fim = () => {
          if (feito) return;
          feito = true;
          video.removeEventListener("seeked", fim);
          ok();
        };
        video.addEventListener("seeked", fim);
        video.currentTime = t;
        setTimeout(fim, 4000);
      });
    const cinzaEm = async (t) => {
      await ir(t);
      c.drawImage(video, 0, 0, 48, 48);
      const px = c.getImageData(0, 0, 48, 48).data;
      const cinza = new Float32Array(48 * 48);
      for (let i = 0; i < cinza.length; i++) cinza[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
      return cinza;
    };
    const diferenca = (a, b) => {
      let dif = 0;
      for (let i = 0; i < a.length; i++) dif += Math.abs(a[i] - b[i]);
      return dif / a.length;
    };
    // 1a passada a cada 0,1 s acha o trecho; a 2a, quadro a quadro, acha o quadro exato da virada
    let antes = null;
    let melhor = { t: Math.min(dur / 2, intro + 1), dif: -1 };
    for (let t = 0; t < dur - 0.05; t += passo) {
      const cinza = await cinzaEm(t);
      if (antes) {
        const dif = diferenca(cinza, antes);
        if (t - passo >= intro && t <= dur - outro && dif > melhor.dif) melhor = { t: t - passo, dif };
      }
      antes = cinza;
    }
    const q = 1 / 30;
    let fino = { t: melhor.t, dif: -1 };
    antes = await cinzaEm(melhor.t);
    for (let t = melhor.t + q; t <= melhor.t + passo + q / 2; t += q) {
      const cinza = await cinzaEm(t);
      const dif = diferenca(cinza, antes);
      if (dif > fino.dif) fino = { t: t - q, dif };
      antes = cinza;
    }
    // o corte fica no ultimo quadro antes da virada: o desfecho comeca exatamente quando o clipe volta
    return Math.max(intro, fino.t + q / 2);
  }

  window.renderReel = async function renderReel(d) {
    AVISOS = [];
    NUM = d.fontes.some((f) => f.nome === "Numeros") ? "Numeros" : "Mono";
    ESTILO_NUM = d.estiloNumeros === "figurinha" ? "figurinha" : "chapado";
    for (const f of d.fontes) {
      const face = new FontFace(f.nome, `url(${f.url})`, { weight: f.peso, style: f.estilo || "normal" });
      await face.load();
      document.fonts.add(face);
    }
    const img = {};
    await Promise.all(Object.entries(d.imagens).map(async ([k, url]) => (img[k] = await carregarImagem(url))));

    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext("2d", { alpha: false });
    const buf = new OffscreenCanvas(W, H);
    const bctx = buf.getContext("2d", { alpha: false });
    ctx.imageSmoothingQuality = "high";
    bctx.imageSmoothingQuality = "high";
    const cena = d.roteiro.modelo === "setup" ? criarCenaSetup(d, { img }) : d.roteiro.modelo === "top3" ? criarCenaTop3(d, { img }) : d.roteiro.modelo === "raiox" ? criarCenaRaioX(d, { img }) : d.roteiro.modelo === "shownota" ? criarCenaShowNota(d, { img }) : d.roteiro.modelo === "noticia" ? criarCenaNoticia(d, { img }) : criarCena(d, { img });
    // TikTok ganha um final mais longo (o endereco parado na tela pra dar tempo de ler)
    const EXTRA = d.buscaFinal ? 2.5 : 0;
    // Clipe real de antecipacao (so nas previas por enquanto): abre com o clipe ate o instante antes do
    // desfecho (INTRO), corta pro video do dois pila e mostra o desfecho no fim (OUTRO), antes de recomecar.
    // d.clipe = { url, inicio, corte, intro, outro } em segundos do clipe.
    // Sem corte marcado, o motor acha sozinho o instante do desfecho (a maior virada de imagem do clipe).
    const CL = d.clipe ? { ...d.clipe } : null;
    const INTRO_Q = CL ? Math.round(CL.intro * FPS) : 0;
    const OUTRO_Q = CL ? Math.round(CL.outro * FPS) : 0;
    const CENA_Q = Math.round((d.roteiro.segundos + EXTRA) * FPS);
    const total = CENA_Q + INTRO_Q + OUTRO_Q;
    let video = null;
    if (CL) {
      const blob = await (await fetch(CL.url)).blob();
      video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.src = URL.createObjectURL(blob);
      await new Promise((ok, erro) => {
        video.onloadeddata = ok;
        video.onerror = () => erro(new Error("o clipe não abriu no navegador"));
        setTimeout(() => erro(new Error("o clipe demorou demais para abrir")), 30000);
      });
      if (!(CL.corte > 0)) {
        CL.corte = await acharDesfecho(video, CL.intro, CL.outro);
        CL.inicio = Math.max(0, CL.corte - CL.intro);
        CL.auto = true;
      }
    }
    /** Segundo do clipe que o quadro f mostra, ou null quando o quadro e do video do dois pila. */
    const tempoDoClipe = (f) => {
      if (!CL) return null;
      if (f < INTRO_Q) {
        // os 2 ultimos quadros antes do corte ficam parados no instante decisivo
        const fc = Math.min(f, INTRO_Q - 3);
        return CL.inicio + fc / FPS;
      }
      const depois = f - INTRO_Q - CENA_Q;
      return depois >= 0 ? CL.corte + depois / FPS : null;
    };
    const buscarClipe = (t) =>
      new Promise((ok) => {
        if (Math.abs(video.currentTime - t) < 0.002) return ok();
        let feito = false;
        const fim = () => {
          if (feito) return;
          feito = true;
          video.removeEventListener("seeked", fim);
          ok();
        };
        video.addEventListener("seeked", fim);
        video.currentTime = Math.min(t, Math.max(0, (video.duration || t) - 0.04));
        setTimeout(fim, 4000);
      });
    /** Desenha o quadro atual do clipe preenchendo a tela 9:16 (corta as sobras), com um leve avanco de camera. */
    const desenharClipe = (c, f) => {
      const vw = video.videoWidth || W;
      const vh = video.videoHeight || H;
      const intro = f < INTRO_Q;
      const k = intro ? f / Math.max(1, INTRO_Q) : (f - INTRO_Q - CENA_Q) / Math.max(1, OUTRO_Q);
      const z = Math.max(W / vw, H / vh) * (intro ? 1 + 0.05 * k : 1.05 - 0.05 * E.outCubic(k));
      c.fillStyle = "#000";
      c.fillRect(0, 0, W, H);
      c.drawImage(video, (W - vw * z) / 2, (H - vh * z) / 2, vw * z, vh * z);
      // vinheta curta para o olho ir pro centro
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.35)");
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    };

    // selo da serie ("raio-x do preço #12") no alto, so no comeco: diz o que e e puxa o proximo episodio
    const seloSerie = (c, t) => {
      if (!d.selo || d.roteiro.modelo === "noticia") return;
      // com a abertura de impacto o selo so entra depois dela: o quadro 0 e so o gancho
      const s0 = d.roteiro.abertura ? 2.1 : 0.25;
      const a = Math.min(prog(t, s0, s0 + 0.35), 1 - prog(t, s0 + 3.35, s0 + 3.75));
      if (a <= 0) return;
      const m = d.selo.match(/^(.*?)(#\d+)$/) || [null, d.selo, ""];
      const nome = m[1].trim().toUpperCase();
      const num = m[2];
      c.save();
      c.globalAlpha = a;
      c.font = "700 36px Mono";
      const wn = c.measureText(nome).width;
      c.font = `800 40px ${NUM}`;
      const wk = num ? c.measureText(num).width : 0;
      const pad = 26;
      const gap = num ? 22 : 0;
      const w = pad * 2 + wn + gap + wk + (num ? 24 : 0);
      const h = 72;
      const x = (W - w) / 2;
      const y = 92 + (1 - E.outCubic(prog(t, s0, s0 + 0.35))) * -40;
      c.shadowColor = "rgba(0,0,0,0.35)";
      c.shadowBlur = 18;
      c.fillStyle = "#111";
      c.beginPath();
      c.roundRect(x, y, w, h, h / 2);
      c.fill();
      c.shadowBlur = 0;
      c.textBaseline = "middle";
      c.textAlign = "left";
      c.fillStyle = "#fff";
      c.font = "700 36px Mono";
      c.fillText(nome, x + pad, y + h / 2 + 2);
      if (num) {
        const bx = x + pad + wn + gap;
        c.fillStyle = C.amarelo;
        c.beginPath();
        c.roundRect(bx - 12, y + 10, wk + 24, h - 20, 12);
        c.fill();
        c.fillStyle = "#111";
        c.font = `800 40px ${NUM}`;
        c.fillText(num, bx, y + h / 2 + 3);
      }
      c.restore();
    };

    // fim do TikTok: o endereco sendo digitado numa barra de busca (la nao tem link clicavel)
    const fimBusca = (c, t) => {
      if (!d.buscaFinal) return;
      const t0 = d.roteiro.segundos - 1.6;
      if (t < t0) return;
      const e = E.outCubic(prog(t, t0, t0 + 0.35));
      c.save();
      c.fillStyle = `rgba(10,10,14,${0.95 * e})`;
      c.fillRect(0, 0, W, H);
      const w = 880, h = 128, x = (W - w) / 2;
      const y = 860 + (1 - e) * 60;
      c.globalAlpha = e;
      c.font = "600 44px Display";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = "#fff";
      c.fillText("entra no grupo, de graça:", W / 2, y - 90);
      c.shadowColor = "rgba(0,0,0,0.4)";
      c.shadowBlur = 30;
      c.fillStyle = "#fff";
      c.beginPath();
      c.roundRect(x, y, w, h, h / 2);
      c.fill();
      c.shadowBlur = 0;
      // lupa
      c.strokeStyle = "#8a8a8a";
      c.lineWidth = 7;
      c.beginPath();
      c.arc(x + 74, y + h / 2 - 6, 20, 0, Math.PI * 2);
      c.moveTo(x + 88, y + h / 2 + 8);
      c.lineTo(x + 104, y + h / 2 + 24);
      c.stroke();
      // digitando
      const txt = d.buscaFinal;
      const n = Math.floor(clamp((t - (t0 + 0.5)) / 1.4) * txt.length);
      const parte = txt.slice(0, n);
      c.textAlign = "left";
      c.font = "700 58px Mono";
      c.fillStyle = "#111";
      const tx = x + 138;
      c.fillText(parte, tx, y + h / 2 + 3);
      const wt = c.measureText(parte).width;
      const digitou = n >= txt.length;
      if (!digitou || Math.floor((t - t0) * 2.5) % 2 === 0) c.fillRect(tx + wt + 6, y + 34, 5, h - 68);
      // botao de buscar
      const ok = E.outCubic(prog(t, t0 + 2.1, t0 + 2.35));
      c.fillStyle = C.amarelo;
      c.beginPath();
      c.arc(x + w - 64, y + h / 2, 46 * (0.85 + 0.15 * ok), 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#111";
      c.font = "800 50px Mono";
      c.textAlign = "center";
      c.fillText("→", x + w - 64, y + h / 2 + 3);
      c.globalAlpha = e * ok;
      c.font = "500 38px Display";
      c.fillStyle = "rgba(255,255,255,0.9)";
      c.fillText("digita aí no navegador, a gente espera", W / 2, y + h + 80);
      c.restore();
    };

    // desfoque de movimento por acumulacao de sub-quadros onde ha pressa
    // a cena desenhada com o relogio real (VIVO) e a camera respirando nas pausas
    const desenharEm = (c, t) => {
      VIVO = t / BEAT;
      const r = cena.respiro ? cena.respiro(t) : 0;
      c.save();
      // camera viva o tempo todo (flutua devagar, nunca abaixo de 1x para nao mostrar borda) + respiro nas pausas
      const z = 1.012 + 0.01 * Math.sin((TAU * t) / 7) + 0.022 * r;
      c.translate(W / 2 + 6 * Math.sin((TAU * t) / 9), H * 0.46 + 5 * Math.sin((TAU * t) / 11));
      c.scale(z, z);
      c.translate(-W / 2, -H * 0.46);
      cena.desenhar(c, t);
      c.restore();
    };
    const quadro = (fTotal) => {
      if (CL && tempoDoClipe(fTotal) !== null) {
        desenharClipe(ctx, fTotal);
        return;
      }
      const f = fTotal - INTRO_Q;
      const tr = f / FPS;
      const t0 = Math.min(tr, d.roteiro.segundos - 1 / FPS);
      const n = cena.amostras(t0);
      if (n <= 1) {
        desenharEm(ctx, t0);
      } else {
        for (let k = 0; k < n; k++) {
          desenharEm(bctx, t0 + (k / n) * (0.5 / FPS));
          ctx.globalAlpha = 1 / (k + 1);
          ctx.drawImage(buf, 0, 0);
        }
        ctx.globalAlpha = 1;
      }
      seloSerie(ctx, tr);
      fimBusca(ctx, tr);
      // corte seco do clipe pro dois pila: um clarao de 3 quadros marca a virada
      if (CL && f < 3) {
        ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - f / 3)})`;
        ctx.fillRect(0, 0, W, H);
      }
    };
    const prepararQuadro = async (f) => {
      const tc = tempoDoClipe(f);
      if (tc !== null) await buscarClipe(tc);
    };

    if (d.soQuadros) {
      const saida = {};
      for (const f of d.soQuadros) {
        await prepararQuadro(f);
        quadro(f);
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
        saida[f] = b64(new Uint8Array(await blob.arrayBuffer()));
      }
      return { quadrosJpeg: saida, ...(CL ? { corteClipe: CL.corte, corteAuto: Boolean(CL.auto) } : {}) };
    }

    let codec = "";
    for (const c of ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.42002a"]) {
      const s = await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 12_000_000, framerate: FPS, avc: { format: "avc" } });
      if (s.supported) {
        codec = c;
        break;
      }
    }
    if (!codec) return { erro: "O navegador não codifica H.264." };
    const quadros = [];
    let avcC = "";
    let falha = "";
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        const u = new Uint8Array(chunk.byteLength);
        chunk.copyTo(u);
        quadros.push({ b64: b64(u), chave: chunk.type === "key", ts: chunk.timestamp });
        if (!avcC && meta?.decoderConfig?.description) avcC = descricao(meta.decoderConfig.description);
      },
      error: (e) => {
        falha = String(e);
      },
    });
    enc.configure({ codec, width: W, height: H, bitrate: 12_000_000, framerate: FPS, latencyMode: "quality", avc: { format: "avc" } });
    // quadros medidos: o primeiro (gancho), a capa e um a cada 2s
    const capa = INTRO_Q + Math.round(((d.roteiro.capaMs || 0) / 1000) * FPS);
    const medidas = [];
    const medir = (f) => {
      const im = ctx.getImageData(0, 0, W, H).data;
      let n = 0;
      let soma = 0;
      let soma2 = 0;
      for (let i = 0; i < im.length; i += 4 * 97) {
        const l = 0.3 * im[i] + 0.59 * im[i + 1] + 0.11 * im[i + 2];
        soma += l;
        soma2 += l * l;
        n++;
      }
      const media = soma / n;
      medidas.push({ t: +(f / FPS).toFixed(2), desvio: +Math.sqrt(Math.max(0, soma2 / n - media * media)).toFixed(1) });
    };
    for (let f = 0; f < total; f++) {
      await prepararQuadro(f);
      quadro(f);
      if (f === 0 || f === capa || f % (FPS * 2) === 0) medir(f);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(vf, { keyFrame: f % FPS === 0 });
      vf.close();
      while (enc.encodeQueueSize > 6) await new Promise((ok) => setTimeout(ok, 4));
      if (falha) break;
    }
    await enc.flush().catch((e) => (falha = falha || String(e)));
    enc.close();
    if (falha) return { erro: falha };
    for (let i = 1; i < quadros.length; i++) if (quadros[i].ts <= quadros[i - 1].ts) return { erro: "codificador gerou quadros fora de ordem" };
    return { codec, avcC, quadros: quadros.map((q) => ({ b64: q.b64, chave: q.chave })), critica: { avisos: AVISOS, medidas }, marcas: cena.marcas || {}, duracao: CENA_Q / FPS, intro: INTRO_Q / FPS, outro: OUTRO_Q / FPS, ...(CL ? { corteClipe: CL.corte, corteAuto: Boolean(CL.auto) } : {}) };
  };
})();
