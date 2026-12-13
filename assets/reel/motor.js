/*
 * Motor do Reels do dois pila (roda dentro do Chrome/Edge, sem rede).
 * window.renderReel(dados) desenha 12s a 30 fps num canvas 1080x1920, gera a trilha original
 * (OfflineAudioContext) e codifica: video H.264 (WebCodecs) e audio AAC quando o navegador tem.
 * Devolve os quadros em base64 para o Node montar o MP4.
 *
 * Identidade: papel com grade, tinta #111827 com borda de 3px e sombra dura, azul, laranja,
 * amarelo, Inter Tight / JetBrains Mono / Archivo italico, stickers e o mascote pilinha.
 */
(() => {
  const W = 1080;
  const H = 1920;
  const FPS = 30;
  const C = {
    papel: "#f8f6f0",
    branco: "#ffffff",
    tinta: "#111827",
    cinza: "#6b7280",
    grade: "rgba(17,24,39,0.06)",
    azul: "#1a56db",
    laranja: "#ff5a1f",
    amarelo: "#faca15",
  };

  // ---------- easing e utilitarios ----------
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  const easeIn = (k) => k * k * k;
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const easeOutBack = (k) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
  };
  const easeOutElastic = (k) => (k === 0 || k === 1 ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);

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

  function rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /** Caixa da marca: sombra dura embaixo, fundo, borda de tinta. */
  function caixa(ctx, x, y, w, h, r, fundo, sombra = 8, borda = 4) {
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
      // sem reticencias: corta na ultima palavra inteira que cabe e tira conectivo solto no fim
      const cortadas = linhas.slice(0, maxLinhas);
      cortadas[maxLinhas - 1] = cortadas[maxLinhas - 1].replace(/\s+(de|da|do|das|dos|com|e|para|pra|em|no|na|\+|-)$/i, "");
      return cortadas;
    }
    return linhas;
  }

  /** Desenha com escala/rotacao/opacidade em volta de um ponto. */
  function comTransform(ctx, cx, cy, escala, rot, alfa, desenhar) {
    if (alfa <= 0.001 || escala <= 0.001) return;
    ctx.save();
    ctx.globalAlpha *= clamp(alfa);
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(escala, escala);
    desenhar();
    ctx.restore();
  }

  function imagemCentrada(ctx, img, cx, cy, largura) {
    if (!img) return;
    const h = (img.height / img.width) * largura;
    ctx.drawImage(img, cx - largura / 2, cy - h / 2, largura, h);
  }

  // ---------- particulas (confete) deterministicas ----------
  function semeado(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 100000) / 100000;
    };
  }
  function criarConfete(n, seed) {
    const r = semeado(seed);
    const cores = [C.amarelo, C.laranja, C.azul, C.tinta, C.branco];
    return Array.from({ length: n }, () => ({
      ang: -Math.PI / 2 + (r() - 0.5) * Math.PI * 1.6,
      vel: 900 + r() * 1300,
      giro: (r() - 0.5) * 14,
      w: 14 + r() * 18,
      h: 8 + r() * 10,
      cor: cores[Math.floor(r() * cores.length)],
    }));
  }

  // ---------- cena ----------
  function criarCena(d, rec) {
    const ctx = rec.ctx;
    const R = d.roteiro;
    const confete = criarConfete(90, 7);
    const precoFinal = reais(R.preco);
    const precoDe = R.precoAntigo ? reais(R.precoAntigo) : "";

    // layouts do card do produto
    const cardA = { x: 80, y: 680, w: 920, h: 760 };
    const cardC = { x: 170, y: 620, w: 740, h: 480 };

    function fundo(t, azul) {
      ctx.fillStyle = azul ? C.azul : C.papel;
      ctx.fillRect(0, 0, W, H);
      const passo = 48;
      const off = (t * 18) % passo;
      ctx.strokeStyle = azul ? "rgba(255,255,255,0.10)" : C.grade;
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

    function marca(alfa, claro) {
      if (alfa <= 0) return;
      ctx.save();
      ctx.globalAlpha = alfa;
      const x = 90;
      const y = 300;
      if (rec.img.avatar) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + 34, y, 34, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(rec.img.avatar, x, y - 34, 68, 68);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(x + 34, y, 34, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = claro ? C.branco : C.tinta;
        ctx.stroke();
      }
      ctx.fillStyle = claro ? C.branco : C.tinta;
      ctx.font = "800 44px Display";
      ctx.textBaseline = "middle";
      ctx.fillText("dois pila", x + 86, y + 2);
      ctx.restore();
    }

    function cardProduto(r, t, escalaExtra = 1, rot = 0, brilho = -1) {
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      comTransform(ctx, cx, cy, escalaExtra, rot, 1, () => {
        const x = -r.w / 2;
        const y = -r.h / 2;
        caixa(ctx, x, y, r.w, r.h, 32, C.branco, 12, 5);
        ctx.save();
        rr(ctx, x + 6, y + 6, r.w - 12, r.h - 12, 26);
        ctx.clip();
        const foto = rec.img.foto;
        if (foto) {
          const zoom = 1 + 0.06 * easeInOut(clamp(t / 12));
          const maxW = (r.w - 70) * zoom;
          const maxH = (r.h - 70) * zoom;
          const k = Math.min(maxW / foto.width, maxH / foto.height);
          ctx.drawImage(foto, -foto.width * k * 0.5, -foto.height * k * 0.5, foto.width * k, foto.height * k);
        }
        if (brilho > 0 && brilho < 1) {
          // reflexo passando pelo card
          const bx = lerp(-r.w, r.w, brilho);
          const g = ctx.createLinearGradient(bx - 160, 0, bx + 160, 0);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(0.5, "rgba(255,255,255,0.55)");
          g.addColorStop(1, "rgba(255,255,255,0)");
          ctx.save();
          ctx.rotate(0.35);
          ctx.fillStyle = g;
          ctx.fillRect(bx - 160, -r.h * 1.5, 320, r.h * 3);
          ctx.restore();
        }
        ctx.restore();
      });
    }

    function pilulaDesconto(cx, cy, escala, rot) {
      if (!R.pct) return;
      comTransform(ctx, cx, cy, escala, rot, 1, () => {
        ctx.font = "800 104px Mono";
        const txt = `-${R.pct}%`;
        const w = ctx.measureText(txt).width + 76;
        const h = 150;
        caixa(ctx, -w / 2, -h / 2, w, h, 75, C.laranja, 10, 5);
        ctx.fillStyle = C.branco;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, 6);
      });
    }

    function pilulaLoja(cx, cy, escala) {
      if (!R.loja) return;
      comTransform(ctx, cx, cy, escala, 0, 1, () => {
        const logo = rec.img.logo;
        const h = 82;
        if (logo) {
          const lh = 48;
          const lw = Math.min(230, (logo.width / logo.height) * lh);
          const w = lw + 64;
          caixa(ctx, -w / 2, -h / 2, w, h, 41, C.branco, 6, 4);
          ctx.drawImage(logo, -lw / 2, -lh / 2, lw, lh);
          return;
        }
        ctx.font = "800 40px Mono";
        const w = ctx.measureText(R.loja).width + 64;
        caixa(ctx, -w / 2, -h / 2, w, h, 41, C.branco, 6, 4);
        ctx.fillStyle = C.tinta;
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillText(R.loja, 0, 3);
      });
    }

    /** Texto com marca-texto amarelo atras. */
    function linhaDestaque(txt, cx, cy, tamanho, alfa, cor = C.tinta, marcaTexto = C.amarelo, larguraMarca = 1) {
      if (alfa <= 0) return;
      ctx.save();
      ctx.globalAlpha *= alfa;
      ctx.font = `800 ${tamanho}px Display`;
      const w = ctx.measureText(txt).width;
      if (marcaTexto) {
        ctx.fillStyle = marcaTexto;
        const mw = (w + 40) * larguraMarca;
        ctx.save();
        ctx.translate(cx - (w + 40) / 2, cy);
        ctx.rotate(-0.012);
        rr(ctx, 0, -tamanho * 0.52, mw, tamanho * 1.04, 10);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = cor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, cx, cy + tamanho * 0.04);
      ctx.restore();
    }

    function linhaSimples(txt, cx, cy, fonte, cor, alfa) {
      if (alfa <= 0) return;
      ctx.save();
      ctx.globalAlpha *= alfa;
      ctx.font = fonte;
      ctx.fillStyle = cor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, cx, cy);
      ctx.restore();
    }

    function sticker(nome, cx, cy, largura, escala, rot) {
      const img = rec.img[`st_${nome}`];
      if (!img) return;
      comTransform(ctx, cx, cy, escala, rot, 1, () => imagemCentrada(ctx, img, 0, 0, largura));
    }

    // tremida de camera (decai rapido)
    function tremida(t, inicio, forca) {
      const k = prog(t, inicio, inicio + 0.35);
      if (k <= 0 || k >= 1) return [0, 0];
      const a = forca * (1 - k);
      return [Math.sin(t * 97) * a, Math.cos(t * 83) * a];
    }

    /** Elementos da cena de gancho (tambem usada no fecho do loop). */
    function cenaGancho(t, k, entrada) {
      // k = 1 visivel; entrada (0..1) controla o deslize de volta no fecho
      const dx = (1 - k) * -W;
      ctx.save();
      ctx.translate(dx, 0);
      const linhas = R.gancho;
      linhaSimples(linhas[0], W / 2, 430, "800 92px Display", C.tinta, 1);
      linhaDestaque(linhas[1], W / 2, 545, 92, 1);
      const slam = entrada ? 1 : easeOutBack(prog(t, 0, 0.28));
      const rotCard = entrada ? 0 : lerp(-0.035, 0, easeOutElastic(prog(t, 0, 0.9)));
      cardProduto(cardA, t, 1, rotCard);
      pilulaDesconto(240, 690, entrada ? 1 : lerp(1.45, 1, slam), -0.08);
      const kSelo = entrada ? 1 : easeOutBack(prog(t, 0.45, 0.75));
      sticker(R.seloGancho, 790, 1430, 320, kSelo, 0.12);
      const kLoja = entrada ? 1 : easeOutBack(prog(t, 0.8, 1.1));
      pilulaLoja(290, 1440, kLoja);

      ctx.restore();
    }

    function cenaPreco(t) {
      marca(1, false);
      // ---- titulo (2s) e transicao do gancho ----
      const kSaida = easeIn(prog(t, 2.0, 2.28));
      if (kSaida < 1) {
        ctx.save();
        ctx.globalAlpha = 1 - kSaida;
        ctx.translate(0, -kSaida * 120);
        linhaSimples(R.gancho[0], W / 2, 430, "800 92px Display", C.tinta, 1);
        linhaDestaque(R.gancho[1], W / 2, 545, 92, 1);
        ctx.restore();
      }
      // nome inteiro em ate 2 linhas: diminui a letra antes de cortar palavra
      ctx.save();
      let tamTit = 76;
      let linhasTit = [];
      for (tamTit of [76, 68, 60]) {
        ctx.font = `800 ${tamTit}px Display`;
        linhasTit = quebrarLinhas(ctx, R.titulo, 900, 99);
        if (linhasTit.length <= 2) break;
      }
      if (linhasTit.length > 2) linhasTit = quebrarLinhas(ctx, R.titulo, 900, 2);
      ctx.restore();
      const passoTit = Math.round(tamTit * 1.16);
      const tituloY = linhasTit.length > 1 ? 492 - passoTit / 2 : 492;
      linhasTit.forEach((l, i) => {
        const ki = easeOut(prog(t, 2.12 + i * 0.08, 2.5 + i * 0.08));
        ctx.save();
        ctx.translate((1 - ki) * 80, 0);
        linhaSimples(l, W / 2, tituloY + i * passoTit, `800 ${tamTit}px Display`, C.tinta, ki);
        ctx.restore();
      });

      // ---- card: do layout A para o compacto C (4s) ----
      const kCard = easeInOut(prog(t, 4.0, 4.45));
      const card = {
        x: lerp(cardA.x, cardC.x, kCard),
        y: lerp(cardA.y, cardC.y, kCard),
        w: lerp(cardA.w, cardC.w, kCard),
        h: lerp(cardA.h, cardC.h, kCard),
      };
      const pulso = 1 + 0.035 * Math.max(0, 1 - prog(t, 2.0, 2.3)) + 0.025 * Math.max(0, 1 - prog(t, 6.0, 6.35));
      cardProduto(card, t, pulso, 0, prog(t, 2.45, 3.1));
      pilulaDesconto(lerp(240, 290, kCard), lerp(690, card.y + 20, kCard), lerp(1, 0.8, kCard), -0.08);
      const kSeloSai = easeIn(prog(t, 2.0, 2.25));
      if (kSeloSai < 1) sticker(R.seloGancho, 790, 1430, 320, 1 - kSeloSai, 0.12);
      pilulaLoja(lerp(290, W / 2, kCard), lerp(1440, card.y + card.h + 2, kCard), lerp(1, 0.9, kCard));

      // ---- preco ----
      const yDe = 1215;
      const yPor = 1360;
      if (R.precoAntigo) {
        const kDe = easeOut(prog(t, 4.35, 4.7));
        const saiDe = easeIn(prog(t, 7.0, 7.25));
        ctx.save();
        ctx.translate((1 - kDe) * -140, 0);
        linhaSimples(`de ${precoDe}`, W / 2, yDe, "500 64px Mono", C.cinza, kDe * (1 - saiDe));
        const kRisco = easeOut(prog(t, 4.95, 5.2));
        if (kRisco > 0 && saiDe < 1) {
          ctx.font = "500 64px Mono";
          const lw = ctx.measureText(`de ${precoDe}`).width + 30;
          ctx.globalAlpha = 1 - saiDe;
          ctx.strokeStyle = C.laranja;
          ctx.lineWidth = 10;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(W / 2 - lw / 2, yDe + 10);
          ctx.lineTo(W / 2 - lw / 2 + lw * kRisco, yDe + 10 - 8 * kRisco);
          ctx.stroke();
        }
        ctx.restore();
      }
      const inicioPreco = R.precoAntigo ? 4.95 : 4.4;
      if (t >= inicioPreco) {
        const kConta = R.precoAntigo ? easeInOut(prog(t, 5.0, 6.0)) : 1;
        const valor = R.precoAntigo ? lerp(R.precoAntigo, R.preco, kConta) : R.preco;
        const passo = R.preco >= 100 ? 1 : 0.01;
        const texto = t >= 6.0 ? precoFinal : reais(Math.round(valor / passo) * passo);
        const kSlam = easeOutBack(prog(t, 6.0, 6.25));
        const batida = t >= 6.5 ? Math.pow(1 - ((t - 6.0) % 0.5) / 0.5, 4) * 0.035 : 0;
        const escala = (t < 6.0 ? lerp(0.85, 1, easeOut(prog(t, inicioPreco, inicioPreco + 0.25))) : lerp(1.35, 1, kSlam)) + batida;
        const yP = t < 7.0 ? yPor : lerp(yPor, 1250, easeInOut(prog(t, 7.0, 7.35)));
        comTransform(ctx, W / 2, yP, escala, t >= 6.0 ? -0.02 : 0, 1, () => {
          ctx.font = "800 150px Mono";
          const tw = ctx.measureText(texto).width;
          if (t >= 6.0) caixa(ctx, -tw / 2 - 40, -100, tw + 80, 200, 26, C.amarelo, 12, 5);
          ctx.fillStyle = C.tinta;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(texto, 0, 10);
        });
      }
      if (R.economia > 0) {
        const kEco = easeOutBack(prog(t, 6.3, 6.6));
        const saiEco = easeIn(prog(t, 7.0, 7.2));
        comTransform(ctx, W / 2, 1530, kEco, 0, 1 - saiEco, () => {
          ctx.font = "800 46px Display";
          const txt = `economia de ${reais(R.economia)}`;
          const w = ctx.measureText(txt).width + 70;
          caixa(ctx, -w / 2, -42, w, 84, 42, C.azul, 6, 4);
          ctx.fillStyle = C.branco;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, 0, 3);
        });
      }
      if (t >= 7.0) {
        const kProva = easeOutBack(prog(t, 7.15, 7.5));
        if (R.prova.tipo === "cupom") {
          comTransform(ctx, W / 2, 1470, kProva, -0.015, 1, () => {
            ctx.font = "800 74px Mono";
            const txt = R.prova.codigo;
            const w = Math.max(520, ctx.measureText(txt).width + 120);
            caixa(ctx, -w / 2, -90, w, 180, 22, C.branco, 10, 5);
            ctx.setLineDash([16, 12]);
            ctx.lineWidth = 4;
            ctx.strokeStyle = C.laranja;
            rr(ctx, -w / 2 + 16, -74, w - 32, 148, 14);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = C.cinza;
            ctx.font = "500 34px Mono";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("use o cupom", 0, -36);
            ctx.fillStyle = C.tinta;
            ctx.font = "800 74px Mono";
            ctx.fillText(txt, 0, 26);
          });
        } else {
          comTransform(ctx, W / 2, 1470, kProva, 0, 1, () => {
            ctx.font = "800 50px Display";
            const txt = R.prova.linha;
            const w = ctx.measureText(txt).width + 80;
            caixa(ctx, -w / 2, -48, w, 96, 48, C.tinta, 0, 0);
            ctx.fillStyle = C.amarelo;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(txt, 0, 3);
          });
        }
        const kSt = easeOutBack(prog(t, 7.0, 7.35));
        const balanco = Math.sin((t - 7) * Math.PI * 2) * 0.04;
        sticker(R.prova.selo, 850, card.y + card.h * 0.42, 330, kSt, 0.14 + balanco);
      }
      // confete e flash no preco
      if (t >= 6.0 && t < 6.9) {
        const dt = t - 6.0;
        confete.forEach((p, i) => {
          const x = W / 2 + Math.cos(p.ang) * p.vel * dt;
          const y = yPor + Math.sin(p.ang) * p.vel * dt + 1600 * dt * dt;
          if (y > H + 50) return;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(p.giro * dt + i);
          ctx.globalAlpha = clamp((0.85 - dt) / 0.3);
          ctx.fillStyle = p.cor;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        });
        const flash = 1 - prog(t, 6.0, 6.16);
        if (flash > 0) {
          ctx.fillStyle = `rgba(255,255,255,${0.55 * flash})`;
          ctx.fillRect(-50, -50, W + 100, H + 100);
        }
      }
    }

    function cenaCta(t, empurra) {
      marca(1, true);
      const kMasc = easeOutElastic(prog(t, 9.75, 10.45));
      const pulo = Math.abs(Math.sin((t - 9.75) * Math.PI * 2)) * -18;
      const xMasc = lerp(W + 300, W / 2, kMasc) + empurra;
      if (rec.img.st_mascote) imagemCentrada(ctx, rec.img.st_mascote, xMasc, 790 + pulo, 470);
      ctx.save();
      ctx.translate(empurra, 0);
      const k1 = easeOut(prog(t, 9.85, 10.15));
      ctx.save();
      ctx.translate(0, (1 - k1) * 40);
      linhaSimples(R.cta.linha1, W / 2, 1150, "800 84px Display", C.branco, k1);
      ctx.restore();
      const k2 = easeOutBack(prog(t, 10.0, 10.3));
      comTransform(ctx, W / 2, 1262, k2, -0.02, 1, () => linhaDestaque(R.cta.destaque, 0, 0, 96, 1));
      const k3 = easeOutBack(prog(t, 10.35, 10.65));
      const flutua = Math.sin((t - 10.35) * Math.PI * 2) * 6;
      comTransform(ctx, W / 2, 1405 + flutua, k3, 0, 1, () => {
        ctx.font = "800 54px Mono";
        const txt = `↑ ${R.cta.pilula}`;
        const w = ctx.measureText(txt).width + 80;
        caixa(ctx, -w / 2, -50, w, 100, 50, C.branco, 8, 4);
        ctx.fillStyle = C.tinta;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, 0, 4);
      });
      const k4 = easeOut(prog(t, 10.7, 11.0));
      linhaSimples(R.cta.envio, W / 2, 1530, "500 44px Display", "rgba(255,255,255,0.92)", k4);
      ctx.restore();
    }

    return function desenhar(f) {
      const t = f / FPS;
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      const [sx1, sy1] = tremida(t, 0.02, 16);
      const [sx2, sy2] = tremida(t, 6.0, 22);
      ctx.translate(sx1 + sx2, sy1 + sy2);

      if (t < 2.0) {
        fundo(t, false);
        marca(1, false);
        cenaGancho(t, 1, false);
      } else if (t < 9.75) {
        fundo(t, false);
        cenaPreco(t);
        if (t >= 9.5) {
          // cortina azul subindo por cima da cena do preco
          const kWipe = easeInOut(prog(t, 9.5, 9.75));
          ctx.fillStyle = C.azul;
          ctx.fillRect(-60, H * (1 - kWipe), W + 120, H * kWipe + 60);
        }
      } else {
        const kVolta = easeInOut(prog(t, 11.5, 12.0));
        fundo(t, true);
        cenaCta(t, kVolta * W * 0.6);
        if (t >= 11.5) {
          // papel volta da esquerda trazendo o gancho; fecha igual ao comeco (loop)
          const xPapel = lerp(-W, 0, kVolta);
          ctx.save();
          ctx.beginPath();
          ctx.rect(xPapel - 60, -60, W + 120, H + 120);
          ctx.clip();
          ctx.save();
          ctx.translate(xPapel, 0);
          fundo(t, false);
          marca(1, false);
          ctx.restore();
          cenaGancho(t, kVolta, true);
          ctx.restore();
          // borda de tinta na frente do papel
          ctx.fillStyle = C.tinta;
          ctx.fillRect(xPapel + W - 2, -60, 10, H + 120);
        }
      }
      ctx.restore();
    };
  }

  // ---------- trilha original (120 BPM, 6 compassos) ----------
  async function gerarTrilha(d) {
    const sr = 48000;
    const dur = d.roteiro.segundos;
    const ac = new OfflineAudioContext(2, Math.round(sr * dur), sr);
    const master = ac.createGain();
    master.gain.value = 0.9;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.12;
    master.connect(comp).connect(ac.destination);
    const musica = ac.createGain();
    musica.gain.value = 0.8;
    musica.connect(master);
    const sfx = ac.createGain();
    sfx.gain.value = 0.9;
    sfx.connect(master);

    const beat = 60 / d.roteiro.bpm;
    const r = semeado(11);
    const ruido = ac.createBuffer(1, sr * 2, sr);
    const dn = ruido.getChannelData(0);
    for (let i = 0; i < dn.length; i++) dn[i] = r() * 2 - 1;

    const nota = (n) => 440 * Math.pow(2, (n - 69) / 12);

    function kick(t, forte = 1) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.frequency.setValueAtTime(160, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(0.95 * forte, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      o.connect(g).connect(musica);
      o.start(t);
      o.stop(t + 0.34);
    }
    function ruidoCurto(t, dur, ganho, filtro, freq, destino = musica) {
      const s = ac.createBufferSource();
      s.buffer = ruido;
      const f = ac.createBiquadFilter();
      f.type = filtro;
      f.frequency.value = freq;
      const g = ac.createGain();
      g.gain.setValueAtTime(ganho, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f).connect(g).connect(destino);
      s.start(t, r() * 1.5);
      s.stop(t + dur + 0.02);
    }
    const hat = (t, g = 0.16) => ruidoCurto(t, 0.05, g, "highpass", 8000);
    const clap = (t) => {
      ruidoCurto(t, 0.16, 0.5, "bandpass", 1500);
      ruidoCurto(t + 0.012, 0.12, 0.3, "bandpass", 2200);
    };
    function baixo(t, n, dur) {
      const o = ac.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = nota(n);
      const f = ac.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(220, t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(f).connect(g).connect(musica);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    function pluck(t, notas, dur, ganho = 0.09) {
      for (const n of notas) {
        for (const [tipo, det] of [["triangle", 0], ["sawtooth", 7]]) {
          const o = ac.createOscillator();
          o.type = tipo;
          o.frequency.value = nota(n);
          o.detune.value = det;
          const f = ac.createBiquadFilter();
          f.type = "lowpass";
          f.frequency.setValueAtTime(5200, t);
          f.frequency.exponentialRampToValueAtTime(700, t + dur);
          const g = ac.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(ganho * (tipo === "sawtooth" ? 0.5 : 1), t + 0.006);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          o.connect(f).connect(g).connect(musica);
          o.start(t);
          o.stop(t + dur + 0.02);
        }
      }
    }
    function sino(t, freqs, dur, ganho) {
      freqs.forEach((fq, i) => {
        const o = ac.createOscillator();
        o.type = "sine";
        o.frequency.value = fq;
        const g = ac.createGain();
        g.gain.setValueAtTime(ganho / (i + 1), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(sfx);
        o.start(t);
        o.stop(t + dur + 0.02);
      });
    }
    function whoosh(t, dur = 0.3) {
      const s = ac.createBufferSource();
      s.buffer = ruido;
      const f = ac.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(400, t);
      f.frequency.exponentialRampToValueAtTime(5000, t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.45, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f).connect(g).connect(sfx);
      s.start(t, r());
      s.stop(t + dur + 0.02);
    }
    function pop(t) {
      const o = ac.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(500, t);
      o.frequency.exponentialRampToValueAtTime(1100, t + 0.06);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g).connect(sfx);
      o.start(t);
      o.stop(t + 0.14);
    }
    function impacto(t) {
      const o = ac.createOscillator();
      o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(30, t + 0.5);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.8, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      o.connect(g).connect(sfx);
      o.start(t);
      o.stop(t + 0.72);
      ruidoCurto(t, 0.25, 0.35, "lowpass", 1800, sfx);
    }
    function tick(t) {
      const o = ac.createOscillator();
      o.type = "square";
      o.frequency.value = 2400;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
      o.connect(g).connect(sfx);
      o.start(t);
      o.stop(t + 0.03);
    }
    function riser(t0, t1) {
      const s = ac.createBufferSource();
      s.buffer = ruido;
      s.loop = true;
      const f = ac.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 2;
      f.frequency.setValueAtTime(300, t0);
      f.frequency.exponentialRampToValueAtTime(7000, t1);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.5, t1 - 0.02);
      g.gain.linearRampToValueAtTime(0.0001, t1);
      s.connect(f).connect(g).connect(sfx);
      s.start(t0);
      s.stop(t1 + 0.02);
    }

    // progressao: C G Am F | C G (compassos de 2s)
    const acordes = [
      { raiz: 36, notas: [60, 64, 67] },
      { raiz: 43, notas: [59, 62, 67] },
      { raiz: 45, notas: [60, 64, 69] },
      { raiz: 41, notas: [60, 65, 69] },
      { raiz: 36, notas: [60, 64, 67] },
      { raiz: 43, notas: [59, 62, 67] },
    ];
    function pad(t, notas, dur) {
      for (const n of notas) {
        for (const det of [-9, 9]) {
          const o = ac.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = nota(n);
          o.detune.value = det;
          const f = ac.createBiquadFilter();
          f.type = "lowpass";
          f.frequency.value = 1100;
          const g = ac.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.022, t + 0.25);
          g.gain.setValueAtTime(0.022, t + dur - 0.2);
          g.gain.linearRampToValueAtTime(0.0001, t + dur);
          o.connect(f).connect(g).connect(musica);
          o.start(t);
          o.stop(t + dur + 0.02);
        }
      }
    }
    for (let bar = 0; bar < 6; bar++) {
      const t0 = bar * 4 * beat;
      const a = acordes[bar];
      pad(t0, a.notas.map((n) => n - 12), 4 * beat);
      const build = bar === 2; // compasso 3: subida para o preco
      for (let b = 0; b < 4; b++) {
        const tb = t0 + b * beat;
        const cheio = bar >= 3;
        if (!build || b < 2) kick(tb, b === 0 ? 1 : 0.85);
        if (cheio && (b === 1 || b === 3)) clap(tb);
        if (!build) {
          hat(tb + beat / 2, cheio ? 0.2 : 0.14);
          if (cheio) {
            hat(tb + beat / 4, 0.07);
            hat(tb + (3 * beat) / 4, 0.07);
          }
        }
        // baixo nos contratempos
        if (!build || b < 2) baixo(tb + beat / 2, a.raiz + 12, beat * 0.45);
        // acordes em stab nos contratempos (cheio) ou em semínimas (intro)
        if (cheio) pluck(tb + beat / 2, a.notas.map((n) => n + 12), beat * 0.4, 0.07);
        else if (b % 2 === 0) pluck(tb, a.notas, beat * 0.9, 0.1);
        else pluck(tb + beat / 2, [a.notas[2] + 12], beat * 0.4, 0.05);
      }
      if (build) {
        // caixa acelerando
        for (let i = 0; i < 16; i++) {
          const tt = t0 + 2 * beat + (i / 16) * 2 * beat;
          ruidoCurto(tt, 0.06, 0.14 + 0.5 * (i / 16), "bandpass", 1800);
          hat(tt + beat / 8, 0.05 + 0.12 * (i / 16));
        }
      }
      // melodia de arpejo no drop
      if (bar >= 3) {
        const arp = [a.notas[0] + 24, a.notas[1] + 24, a.notas[2] + 24, a.notas[1] + 24];
        for (let i = 0; i < 8; i++) pluck(t0 + i * (beat / 2) + beat / 4, [arp[i % 4]], beat * 0.25, 0.035);
      }
    }

    // efeitos sincronizados com a imagem
    impacto(0);
    pop(0.45);
    pop(0.8);
    whoosh(1.85, 0.3);
    pop(2.12);
    whoosh(3.85, 0.3);
    if (d.roteiro.precoAntigo) {
      pop(4.35);
      whoosh(4.95, 0.2);
      for (let tt = 5.0; tt < 6.0; tt += 0.0625) tick(tt);
    }
    riser(4.0, 6.0);
    impacto(6.0);
    sino(6.0, [1318.5, 1975.5, 2637], 0.9, 0.22);
    sino(6.09, [1568, 2349], 0.8, 0.18);
    ruidoCurto(6.0, 0.08, 0.3, "highpass", 6000, sfx);
    pop(6.3);
    pop(7.0);
    pop(7.15);
    whoosh(9.4, 0.35);
    pop(9.85);
    pop(10.0);
    pop(10.35);
    whoosh(11.35, 0.4);

    const buf = await ac.startRendering();
    // volume de rede social: leva a media para ~-16 dBFS e segura os picos com saturacao suave
    const l = buf.getChannelData(0);
    const rgt = buf.getChannelData(1);
    let soma = 0;
    for (let i = 0; i < l.length; i++) soma += l[i] * l[i] + rgt[i] * rgt[i];
    const rms = Math.sqrt(soma / (2 * l.length)) || 1;
    const ganho = 0.16 / rms;
    const teto = 0.93;
    const sat = (x) => teto * Math.tanh((x * ganho) / teto);
    for (let i = 0; i < l.length; i++) {
      l[i] = sat(l[i]);
      rgt[i] = sat(rgt[i]);
    }
    return buf;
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
      const blob = await (await fetch(url)).blob();
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }

  async function codificarAudio(buf) {
    if (typeof AudioEncoder === "undefined") return { motivo: "sem AudioEncoder" };
    const cfg = { codec: "mp4a.40.2", sampleRate: buf.sampleRate, numberOfChannels: 2, bitrate: 160000 };
    let ok = false;
    try {
      ok = (await AudioEncoder.isConfigSupported(cfg)).supported;
    } catch {
      ok = false;
    }
    if (!ok) return { motivo: "navegador sem AAC" };
    const quadros = [];
    let asc = "";
    let falha = "";
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        const u = new Uint8Array(chunk.byteLength);
        chunk.copyTo(u);
        quadros.push(b64(u));
        if (!asc && meta?.decoderConfig?.description) asc = descricao(meta.decoderConfig.description);
      },
      error: (e) => {
        falha = String(e);
      },
    });
    enc.configure(cfg);
    const total = buf.length;
    const bloco = 4800;
    for (let i = 0; i < total; i += bloco) {
      const n = Math.min(bloco, total - i);
      const dados = new Float32Array(n * 2);
      dados.set(buf.getChannelData(0).subarray(i, i + n), 0);
      dados.set(buf.getChannelData(1).subarray(i, i + n), n);
      const ad = new AudioData({ format: "f32-planar", sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / buf.sampleRate) * 1e6), data: dados });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    enc.close();
    if (falha || !quadros.length || !asc) return { motivo: falha || "AAC sem quadros" };
    return { asc, quadros, taxa: buf.sampleRate };
  }

  window.renderReel = async function renderReel(d) {
    // fontes da marca
    for (const f of d.fontes) {
      const face = new FontFace(f.nome, `url(${f.url})`, { weight: f.peso, style: f.estilo || "normal" });
      await face.load();
      document.fonts.add(face);
    }
    const img = {};
    await Promise.all(Object.entries(d.imagens).map(async ([k, url]) => (img[k] = await carregarImagem(url))));

    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    const desenhar = criarCena(d, { ctx, img });
    const total = Math.round(d.roteiro.segundos * FPS);

    // quadros soltos para conferencia (sem codificar)
    if (d.soQuadros) {
      const saida = {};
      for (const f of d.soQuadros) {
        desenhar(f);
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
        saida[f] = b64(new Uint8Array(await blob.arrayBuffer()));
      }
      return { quadrosJpeg: saida };
    }

    let codec = "";
    for (const c of ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.42002a"]) {
      const s = await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 10_000_000, framerate: FPS, avc: { format: "avc" } });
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
    enc.configure({ codec, width: W, height: H, bitrate: 10_000_000, framerate: FPS, latencyMode: "quality", avc: { format: "avc" } });
    for (let f = 0; f < total; f++) {
      desenhar(f);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(vf, { keyFrame: f % FPS === 0 });
      vf.close();
      while (enc.encodeQueueSize > 6) await new Promise((ok) => setTimeout(ok, 4));
      if (falha) break;
    }
    await enc.flush().catch((e) => (falha = falha || String(e)));
    enc.close();
    if (falha) return { erro: falha };
    // quadros B mudariam a ordem: o mp4 simples nao tem ctts, entao confere
    for (let i = 1; i < quadros.length; i++) if (quadros[i].ts <= quadros[i - 1].ts) return { erro: "codificador gerou quadros fora de ordem" };

    const trilha = await gerarTrilha(d);
    const audio = await codificarAudio(trilha);
    let pcm = null;
    if (d.devolverPcm) {
      const l = trilha.getChannelData(0);
      const r = trilha.getChannelData(1);
      const inter = new Int16Array(l.length * 2);
      for (let i = 0; i < l.length; i++) {
        inter[i * 2] = Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767)));
        inter[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767)));
      }
      pcm = b64(new Uint8Array(inter.buffer));
    }
    return { codec, avcC, quadros: quadros.map((q) => ({ b64: q.b64, chave: q.chave })), audio, pcm };
  };
})();
