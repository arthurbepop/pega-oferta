"""
Trilhas dos Reels do dois pila, montadas na duracao final (sem esticar audio).

O motor (assets/reel/motor.js) anima sempre na velocidade real e PARA nos pontos assentados
(PAUSAS). Aqui a musica toca no tempo real (120 BPM) do comeco ao fim e cada efeito cai no
segundo em que a sua animacao acontece, calculado com as mesmas pausas. Como cada pausa dura
um multiplo de 0,5 s, a musica nao sai do compasso.

Gera, em assets/reel: trilha-com-de, trilha-sem-de, trilha-top3 (top 3 e setup), trilha-raiox,
trilha-shownota e as versoes -tiktok (com a digitacao do "doispila.me" no fim).

Roda:  python3 scripts/trilha-reels.py
Efeitos: do banco do earshot quando ele esta instalado (pip install "git+https://github.com/Leonxlnx/earshot");
sem ele, sintetizados aqui mesmo em numpy (mesma marcacao de tempo).
Precisa de numpy e ffmpeg.
"""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
R = RAIZ / "assets" / "reel"
SR = 48000
BEAT = 0.5

# iguais a assets/reel/motor.js e src/lib/reel-roteiro.ts: [batida, segundos parados]
PAUSAS = {
    "achado": [(3.4, 1), (6.6, 1.5), (13.5, 2), (17.95, 1), (23.1, 1.5)],
    "top3": [(8.2, 1), (14.2, 1), (20.5, 1.5), (29, 1.5)],
    "raiox": [(5.6, 1), (7.5, 1), (11.4, 1.5), (13.6, 1.5), (16.8, 1), (21.5, 1.5), (23.4, 0.5), (28.5, 1.5)],
    "shownota": [(8.3, 1.5), (14.3, 1.5), (17.5, 1), (23, 1), (28.5, 1)],
    "noticia": [(6, 1), (14, 1), (21.5, 1), (27.5, 1), (33.5, 0.5)],
}
BATIDAS = {"achado": 24, "top3": 32, "raiox": 30, "shownota": 30, "noticia": 36}


def seg(u, pausas):
    """Segundo do video em que a batida u acontece (segDe do motor)."""
    s, ant = 0.0, 0.0
    for b, p in pausas:
        if u <= b:
            return s + (u - ant) * BEAT
        s += (b - ant) * BEAT + p
        ant = b
    return s + (u - ant) * BEAT


rng = np.random.default_rng(7)


def t_(d):
    return np.arange(int(SR * d)) / SR


def lowpass(x, fc):
    # um polo (vetorizado por blocos via lfilter caseiro): suficiente para escurecer ruido
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def hz(n):
    return 440 * 2 ** ((n - 69) / 12)


def env(d, a=0.003, r=None):
    t = t_(d)
    e = np.minimum(1, t / a) if a > 0 else np.ones_like(t)
    if r:
        e = e * np.exp(-t / r)
    return e


# ---------- bateria e efeitos sintetizados (sem earshot) ----------
def kick(g=1.0):
    t = t_(0.45)
    f = 50 + 110 * np.exp(-t / 0.04)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.16) * g


def clap():
    t = t_(0.25)
    return lowpass(rng.standard_normal(len(t)), 3500) * np.exp(-t / 0.07) * 0.45


def hat(aberto=False):
    d = 0.18 if aberto else 0.05
    t = t_(d)
    ru = rng.standard_normal(len(t))
    ru = ru - lowpass(ru, 6000)
    return ru * np.exp(-t / (0.06 if aberto else 0.015)) * 0.22


def s_impacto(g=1.0):
    t = t_(1.2)
    f = 38 + 90 * np.exp(-t / 0.05)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45)
    ru = lowpass(rng.standard_normal(len(t)), 1800) * np.exp(-t / 0.08)
    return (boom * 0.9 + ru * 0.5) * g


def s_soco():
    t = t_(0.35)
    ru = lowpass(rng.standard_normal(len(t)), 2500) * np.exp(-t / 0.03)
    corpo = np.sin(2 * np.pi * 140 * t) * np.exp(-t / 0.09)
    return ru * 0.7 + corpo * 0.6


def s_whoosh(d=0.45):
    t = t_(d)
    k = t / d
    ru = rng.standard_normal(len(t))
    a, b = lowpass(ru, 700), lowpass(ru, 6000)
    return (a * (1 - k) + b * k) * np.sin(np.pi * k) ** 2 * 0.55


def s_pop(f0=700):
    t = t_(0.12)
    f = f0 * (1 + 1.2 * np.exp(-t / 0.02))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(0.12, 0.001, 0.035) * 0.4


def s_tick():
    t = t_(0.03)
    return lowpass(rng.standard_normal(len(t)), 5000) * np.exp(-t / 0.006) * 0.3


def s_ding(n=88):
    t = t_(0.9)
    x = np.sin(2 * np.pi * hz(n) * t) + 0.5 * np.sin(2 * np.pi * hz(n) * 2.76 * t)
    return x * env(0.9, 0.002, 0.3) * 0.22


def s_shimmer():
    t = t_(1.0)
    x = sum(np.sin(2 * np.pi * hz(n) * t) for n in (84, 88, 91, 96)) / 4
    return x * env(1.0, 0.05, 0.35) * 0.25


def s_riser(d=1.0):
    t = t_(d)
    k = t / d
    ru = lowpass(rng.standard_normal(len(t)), 4000) * k**2 * 0.3
    tom = np.sin(2 * np.pi * np.cumsum(200 + 900 * k**2) / SR) * k**2 * 0.12
    return ru + tom


def s_queda():
    t = t_(0.5)
    f = 1200 * np.exp(-t / 0.12) + 90
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(0.5, 0.003, 0.25) * 0.35


def s_rabisco():
    t = t_(0.4)
    ru = rng.standard_normal(len(t))
    ru = lowpass(ru, 3000) - lowpass(ru, 600)
    return ru * (0.6 + 0.4 * np.sin(2 * np.pi * 9 * t)) * env(0.4, 0.01, 0.2) * 0.5


def s_digitando(d=0.9):
    x = np.zeros(int(SR * d))
    for k in range(int(d / 0.07)):
        c = s_tick() * rng.uniform(0.6, 1.0)
        i = int(k * 0.07 * SR)
        x[i : i + len(c)] += c[: len(x) - i]
    return x


SINTETICOS = {
    "impacto": lambda: s_impacto(0.8),
    "soco": s_soco,
    "whoosh": lambda: s_whoosh(0.45),
    "whoosh_grande": lambda: s_whoosh(0.8),
    "swish": lambda: s_whoosh(0.22) * 0.7,
    "pop": lambda: s_pop(700),
    "pop_agudo": lambda: s_pop(1100),
    "tick": s_tick,
    "ding": lambda: s_ding(88),
    "ding_baixo": lambda: s_ding(81),
    "shimmer": s_shimmer,
    "toque": lambda: s_pop(1500) * 0.8,
    "queda": s_queda,
    "rabisco": s_rabisco,
    "digitando": s_digitando,
    "celesta": lambda: s_ding(93) * 0.7,
}

# mesmos efeitos, no banco do earshot (como nas trilhas antigas do raio-x e do show)
EARSHOT = {
    "impacto": ("pro_impact/short", {}),
    "soco": ("cut_hit/punch", {}),
    "whoosh": ("whoosh_fast/tight", {}),
    "whoosh_grande": ("whoosh_big/thump_airy", {}),
    "swish": ("swish/blade", {}),
    "pop": ("pro_pop_in/round", {}),
    "pop_agudo": ("pro_pop/thup", {}),
    "tick": ("pro_hover_tick/ping", {}),
    "ding": ("pro_notify/ding_2167", {}),
    "ding_baixo": ("pro_notify/ding_1822", {}),
    "shimmer": ("pro_shimmer/m1", {}),
    "toque": ("pro_tap/glass", {}),
    "queda": ("pro_zip/down_warm", {}),
    "rabisco": ("swish/flick", {}),
    "digitando": ("pro_typing_run/tick", {}),
    "celesta": ("mallet/celesta", {"pitch": "E6"}),
}

_tmp = Path(tempfile.mkdtemp())
_cache = {}
TEM_EARSHOT = bool(shutil.which("earshot"))


def som(nome):
    """(amostras mono, segundo do pico): o efeito cai pelo pico, nao pelo comeco do arquivo."""
    if nome in _cache:
        return _cache[nome]
    x = None
    if TEM_EARSHOT and nome in EARSHOT:
        try:
            ref, knobs = EARSHOT[nome]
            out = _tmp / f"{len(_cache)}.wav"
            args = ["earshot", "sfx", "render", ref, "-o", str(out), "--json", "--sr", str(SR)]
            for k, v in knobs.items():
                args += [f"--{k}", str(v)]
            info = json.loads(subprocess.run(args, capture_output=True, text=True, check=True).stdout)
            x = ler(out)
            pico = info.get("meta", {}).get("peak_s")
            if pico is None:
                pico = float(np.argmax(np.abs(x))) / SR
        except Exception:
            x = None
    if x is None:
        x = SINTETICOS[nome]()
        pico = float(np.argmax(np.abs(x))) / SR
    _cache[nome] = (x, float(pico))
    return _cache[nome]


def ler(caminho, canais=1):
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(caminho), "-f", "f32le", "-ac", str(canais), "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(pcm, dtype="<f4").astype(float)
    return x.reshape(-1, canais) if canais > 1 else x


class Mix:
    def __init__(self, dur):
        self.n = int(SR * dur)
        self.L = np.zeros(self.n)
        self.R = np.zeros(self.n)

    def por(self, x, t0, ganho=1.0, pan=0.0):
        i = int(round(t0 * SR))
        if i < 0:
            x = x[-i:]
            i = 0
        if i >= self.n:
            return
        x = x[: self.n - i] * ganho
        self.L[i : i + len(x)] += x * (1 - max(0, pan))
        self.R[i : i + len(x)] += x * (1 + min(0, pan))

    def efeito(self, nome, t_pico, ganho=1.0, pan=0.0):
        x, pico = som(nome)
        self.por(x, t_pico - pico, ganho, pan)


def cama(mix, dur, buracos=()):
    """Musica no tempo real: loop CC0 (josefpres, 120 BPM) + bateria no grid; some nos 'buracos' (silencio dramatico)."""
    loop = ler(R / "musica" / "josefpres-bass-loops-002-120bpm.mp3", 2).mean(axis=1)
    loop = loop[: int(16.0 * SR)] if len(loop) > int(16.0 * SR) else loop
    base = np.tile(loop, int(np.ceil(mix.n / len(loop))) + 1)[: mix.n]
    ganho = np.full(mix.n, 0.5)
    for a, b in buracos:
        i, j = int(a * SR), int(b * SR)
        f = int(0.12 * SR)
        ganho[i:j] = 0.0
        ganho[max(0, i - f) : i] = np.linspace(0.5, 0.0, i - max(0, i - f))
        ganho[j : j + f] = np.linspace(0.0, 0.5, len(ganho[j : j + f]))
    base = base * ganho
    # abre no estereo (Haas 12 ms)
    d = int(0.012 * SR)
    lado = np.zeros(mix.n)
    lado[d:] = base[:-d] * 0.35
    mix.L += base + lado
    mix.R += base - lado
    # bateria leve no grid real (bumbo na batida, chimbal no contratempo, palma no 2 e 4)
    b = 0.0
    k = 0
    while b < dur - 0.05:
        dentro = any(a <= b < c for a, c in buracos)
        if not dentro:
            mix.por(kick(0.42), b)
            mix.por(hat(), b + 0.25, 0.8, pan=0.3)
            if k % 2 == 1:
                mix.por(clap(), b, 0.45)
        b += BEAT
        k += 1


def master(mix):
    m = np.stack([mix.L, mix.R], axis=1)
    f = int(0.01 * SR)
    m[:f] *= np.linspace(0, 1, f)[:, None]
    m[-f:] *= np.linspace(1, 0, f)[:, None]
    m /= np.max(np.abs(m)) + 1e-9
    m = np.tanh(m * 1.6) / np.tanh(1.6)
    return m * 0.89


def gravar(m, nome):
    saida = R / f"{nome}.aac"
    pcm = (np.clip(m, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
         "-ar", str(SR), "-c:a", "aac", "-b:a", "192k", "-f", "adts", str(saida)],
        input=pcm,
        check=True,
    )
    print(f"{nome}: {len(m) / SR:.2f}s")


def versao_tiktok(m, dur, nome):
    """Mais 2,5 s com o 'doispila.me' sendo digitado (mesmo tempo do motor: comeca em dur - 1,6)."""
    extra = 2.5
    total = int((dur + extra) * SR) + SR // 10
    a = np.zeros((total, 2))
    a[: len(m)] = m[:total]
    t0 = dur - 1.6
    i0 = int((t0 + 0.3) * SR)
    rampa = np.ones(total)
    rampa[i0:] = 0.55
    rampa[i0 - 4800 : i0] = np.linspace(1, 0.55, 4800)
    a *= rampa[:, None]
    fim = int((dur + extra - 0.6) * SR)
    a[fim:] *= np.linspace(1, 0, total - fim)[:, None]
    teclas = [ler(R / "sfx" / "teclado" / f"k{i}.wav") for i in range(1, 6)]
    enter = ler(R / "sfx" / "teclado" / "enter.wav")
    r = np.random.default_rng(7)
    texto = "doispila.me"
    for k in range(len(texto)):
        t = t0 + 0.5 + (k / len(texto)) * 1.4 + r.uniform(-0.012, 0.012)
        s = teclas[r.integers(len(teclas))] * r.uniform(0.75, 1.0) * 0.5
        pan = r.uniform(-0.25, 0.25)
        i = int(t * SR)
        j = min(total, i + len(s))
        a[i:j, 0] += s[: j - i] * (1 - pan)
        a[i:j, 1] += s[: j - i] * (1 + pan)
    i = int((t0 + 2.1) * SR)
    j = min(total, i + len(enter))
    a[i:j, 0] += enter[: j - i] * 0.5
    a[i:j, 1] += enter[: j - i] * 0.5
    gravar(a, f"{nome}-tiktok")


def montar(nome, modelo, eventos, buracos_u=(), extras=None):
    """eventos: (batida, efeito, ganho[, pan]); buracos_u: (batida inicial, batida final) sem musica."""
    p = PAUSAS[modelo]
    dur = seg(BATIDAS[modelo], p)
    mix = Mix(dur)
    cama(mix, dur, [(seg(a, p), seg(b, p)) for a, b in buracos_u])
    for ev in eventos:
        u, ef, g = ev[:3]
        pan = ev[3] if len(ev) > 3 else 0.0
        mix.efeito(ef, seg(u, p), g, pan)
    if extras:
        extras(mix, p)
    m = master(mix)
    gravar(m, nome)
    versao_tiktok(m, dur, nome)


# ---------- abertura de impacto (comum a todos os modelos) ----------
ABERTURA = [(0, "impacto", 0.8), (0, "soco", 0.7), (0.15, "pop", 0.5), (0.5, "shimmer", 0.3)]

# ---------- achado (adivinha) ----------
def eventos_achado(com_de):
    ev = ABERTURA + [
        (1.7, "whoosh", 0.7),  # abertura sobe
        (2.0, "swish", 0.6), (2.0, "soco", 0.8),  # iris revela + desconto bate
        (2.5, "pop", 0.5), (2.9, "pop_agudo", 0.5),  # loja, selo
        (3.45, "whoosh", 0.6),  # nome entra
        (4.0, "pop_agudo", 0.4), (5.0, "shimmer", 0.35),
        (8.0, "swish", 0.4),  # card assenta
        (12.0, "impacto", 0.9), (12.0, "soco", 0.9), (12.2, "shimmer", 0.4),  # preco bate
        (12.6, "pop", 0.5),  # economia
        (14.0, "whoosh", 0.6, -0.4), (14.3, "pop_agudo", 0.5),  # prova + selo
        (15.5, "toque", 0.7), (15.6, "ding", 0.45),  # copiado / conferido
        (17.0, "rabisco", 0.6),  # caneta em volta do preco
        (18.45, "whoosh_grande", 0.7),  # chamada sobe
        (18.6, "pop", 0.5), (19.3, "pop_agudo", 0.4), (19.7, "swish", 0.45), (20.3, "pop", 0.5),
        (21.6, "toque", 0.7), (21.7, "ding", 0.4),
        (23.15, "whoosh", 0.7, -0.5),  # volta ao comeco
    ]
    if com_de:
        ev += [(8.5, "pop", 0.45), (10.0, "swish", 0.6), (10.0, "digitando", 0.35)]
    else:
        ev += [(9.0, "pop", 0.45), (9.4, "digitando", 0.3)]
    return ev


def riser_volta(u_ini, u_fim):
    def f(mix, p):
        a, b = seg(u_ini, p), seg(u_fim, p)
        mix.por(s_riser(b - a), a, 0.6)
    return f


# ---------- top 3 / setup ----------
def eventos_top3():
    ev = ABERTURA + [(3.5, "whoosh", 0.7)]
    for u0, ouro in [(4, False), (10, False), (16, True)]:
        ev += [
            (u0 + 0.1, "swish", 0.5), (u0 + 0.35, "pop_agudo", 0.5), (u0 + 0.5, "pop", 0.35),
            (u0 + 0.8, "shimmer", 0.25), (u0 + 1.0, "soco", 0.6), (u0 + 1.3, "swish", 0.4), (u0 + 1.4, "tick", 0.4),
            (u0 + (3 if ouro else 2.5), "pop", 0.45),
        ]
        if ouro:
            ev += [(16.0, "impacto", 0.9), (16.2, "shimmer", 0.45)]
    ev += [(9.5, "whoosh", 0.6), (15.5, "whoosh", 0.6), (23.5, "whoosh_grande", 0.7)]
    ev += [(24.1, "pop_agudo", 0.45), (24.4, "pop", 0.4), (24.65, "pop", 0.4), (24.9, "pop", 0.4), (25.6, "pop", 0.5),
           (26.2, "swish", 0.45), (27.0, "toque", 0.7), (27.1, "ding", 0.4), (31.2, "whoosh", 0.7, -0.5)]
    return ev


# ---------- raio-x ----------
def eventos_raiox():
    ev = ABERTURA + [(3.5, "whoosh", 0.7)]
    ev += [(4.2 + k * 0.66, "tick", 0.35, 0.3 if k % 2 else -0.3) for k in range(6)]
    ev += [(5.8, "digitando", 0.35), (6.0, "swish", 0.4), (7.8, "whoosh", 0.7, -0.5)]
    ev += [(8.7 + k * 0.4, "celesta", 0.3) for k in range(6)]  # grafico desenhando
    ev += [(9.6, "swish", 0.45, 0.4), (12.0, "soco", 1.0), (12.0, "impacto", 0.8),  # maquiado / e hoje?
           (14.0, "queda", 0.5), (15.2, "queda", 0.6, 0.35), (15.7, "ding_baixo", 0.5),
           (17.0, "impacto", 1.0), (17.0, "soco", 0.9), (17.2, "shimmer", 0.4),  # desconto de verdade
           (17.8, "whoosh", 0.6), (19.2, "digitando", 0.4), (20.0, "ding", 0.55), (20.4, "pop", 0.6),
           (23.7, "whoosh_grande", 0.6), (25.6, "toque", 0.7), (25.8, "ding", 0.45), (26.4, "pop", 0.45),
           (29.3, "whoosh", 0.7, -0.5)]
    return ev


def finta_raiox(mix, p):
    """Na finta a musica some: fica um relogio e um drone grave (tensao), ate o carimbo."""
    a, b = seg(14.0, p), seg(17.0, p)
    t = a + 0.05
    while t < b - 0.1:
        tt = t_(0.04)
        mix.por(np.sin(2 * np.pi * 2400 * tt) * np.exp(-tt / 0.008) * 0.2, t)
        t += 0.25
    d = b - a
    tt = t_(d)
    drone = np.sin(2 * np.pi * hz(33) * tt) * np.minimum(1, tt / 0.2) * np.minimum(1, (d - tt) / 0.1) * 0.18
    mix.por(drone, a)
    riser_volta(28.9, 29.3)(mix, p)


# ---------- show da nota ----------
def eventos_shownota():
    ev = ABERTURA + [(3.5, "whoosh", 0.7)]
    for u0, u1 in [(4, 10), (10, 16)]:
        ev += [(u0 + 0.2, "swish", 0.5), (u0 + 1.5, "pop", 0.35), (u0 + 2.0, "digitando", 0.3),
               (u0 + 3.2, "ding", 0.5), (u1 - 1.2, "whoosh", 0.5, 0.5), (u1 - 0.1, "tick", 0.4, 0.6)]
    ev += [(18.0, "impacto", 1.0), (18.0, "soco", 0.9), (18.2, "shimmer", 0.4), (19.2, "digitando", 0.32),
           (20.0, "ding", 0.6), (20.4, "pop", 0.6), (21.0, "tick", 0.3), (21.45, "tick", 0.3), (21.9, "tick", 0.3),
           (23.7, "whoosh_grande", 0.6), (25.6, "toque", 0.7), (25.8, "ding", 0.45), (26.4, "pop", 0.45),
           (29.3, "whoosh", 0.7, -0.5)]
    return ev


def rufar_e_aplausos(mix, p):
    a, b = seg(16, p), seg(18, p)
    rufar = ler(R / "sfx" / "adriann-drumroll.mp3")[: int((b - a + 0.05) * SR)].copy()
    f = int(0.04 * SR)
    rufar[-f:] *= np.linspace(1, 0, f)
    mix.por(rufar, a, 0.6)
    mix.por(ler(R / "sfx" / "jayfrosting-cheer.mp3"), seg(18.1, p), 0.35)
    riser_volta(28.9, 29.3)(mix, p)


# ---------- noticia (plantao do dois pila) ----------
def eventos_noticia():
    ev = [(0, "impacto", 0.7), (0, "soco", 0.6), (0.1, "celesta", 0.45), (0.6, "celesta", 0.4), (1.6, "pop", 0.4), (2.2, "swish", 0.35)]
    ev += [(6.8, "whoosh", 0.7), (7.6, "impacto", 1.0), (7.6, "soco", 0.9), (7.8, "shimmer", 0.4)]  # carimbo do numero
    ev += [(8.4, "pop", 0.45), (8.7, "pop", 0.4), (9.2, "swish", 0.45), (9.6, "pop_agudo", 0.4)]
    ev += [(14.6, "whoosh", 0.7, -0.4)]
    ev += [(15.4 + i * 0.25, "tick", 0.4, -0.3 + i * 0.2) for i in range(4)]  # linhas do ranking
    ev += [(18.0, "ding", 0.6), (18.1, "shimmer", 0.4)]  # vencedor no topo
    ev += [(18.4 + i * 0.55, "rabisco", 0.55, 0.3) for i in range(3)]  # rivais riscados
    ev += [(22.1, "whoosh", 0.7, 0.4), (22.7, "pop_agudo", 0.45), (23.6, "swish", 0.4), (24.0, "pop", 0.5)]
    ev += [(28.1, "whoosh_grande", 0.7), (28.7, "pop", 0.5), (30.6, "pop_agudo", 0.45), (31.4, "pop", 0.45), (31.8, "toque", 0.7), (31.9, "ding", 0.4)]
    ev += [(35.3, "whoosh", 0.7, -0.5)]
    return ev


def subida_ranking(mix, p):
    a, b = seg(16.4, p), seg(18.0, p)
    mix.por(s_riser(b - a), a, 0.55)
    riser_volta(34.8, 35.3)(mix, p)


import sys
if sys.argv[1:] == ["noticia"]:
    montar("trilha-noticia", "noticia", eventos_noticia(), extras=subida_ranking)
    shutil.rmtree(_tmp, ignore_errors=True)
    print("efeitos:", "earshot" if TEM_EARSHOT else "sintetizados")
    sys.exit(0)

montar("trilha-com-de", "achado", eventos_achado(True), extras=riser_volta(22.6, 23.15))
montar("trilha-sem-de", "achado", eventos_achado(False), extras=riser_volta(22.6, 23.15))
montar("trilha-top3", "top3", eventos_top3(), extras=riser_volta(30.7, 31.2))
# raio-x: a musica some na finta ("mas...") e volta no carimbo do desconto de verdade
montar("trilha-raiox", "raiox", eventos_raiox(), buracos_u=[(14.0, 17.0)], extras=finta_raiox)
# show: a musica some no rufar e volta na campea
montar("trilha-shownota", "shownota", eventos_shownota(), buracos_u=[(16.0, 18.0)], extras=rufar_e_aplausos)
shutil.rmtree(_tmp, ignore_errors=True)
print("efeitos:", "earshot" if TEM_EARSHOT else "sintetizados")
