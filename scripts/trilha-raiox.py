"""
Trilha + design de som do Reels "raio-x do preco" (16s, 120 BPM), sintetizada em codigo.
Gera assets/reel/trilha-raiox.aac (ADTS, 48 kHz estereo) usando ffmpeg para o AAC.

Roda uma vez quando a trilha muda:  python3 scripts/trilha-raiox.py
Cada efeito bate no mesmo instante do motor (assets/reel/motor.js, criarCenaRaioX): 1 batida = 0,5s.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 48000
DUR = 16.0
BEAT = 0.5
N = int(SR * DUR)
rng = np.random.default_rng(7)

L = np.zeros(N)
Rr = np.zeros(N)


def t_(d):
    return np.arange(int(SR * d)) / SR


def por(sinal, t0, ganho=1.0, pan=0.0):
    i = int(t0 * SR)
    if i >= N:
        return
    s = sinal[: N - i] * ganho
    L[i : i + len(s)] += s * (1 - max(0, pan))
    Rr[i : i + len(s)] += s * (1 + min(0, pan))


def env(d, a=0.003, r=None):
    t = t_(d)
    e = np.minimum(1, t / a) if a > 0 else np.ones_like(t)
    if r:
        e *= np.exp(-t / r)
    return e


def lowpass(x, fc):
    # um polo, suficiente para escurecer ruido
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.zeros_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def hz(nota):  # midi
    return 440 * 2 ** ((nota - 69) / 12)


# ---------- instrumentos ----------
def kick(g=1.0):
    t = t_(0.45)
    f = 50 + 110 * np.exp(-t / 0.04)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.16) * g


def clap():
    t = t_(0.25)
    ru = rng.standard_normal(len(t))
    e = np.exp(-t / 0.07) * (1 + 0.6 * (np.sin(2 * np.pi * 90 * t) > 0))
    return lowpass(ru, 3500) * e * 0.5


def hat(aberto=False):
    d = 0.18 if aberto else 0.05
    t = t_(d)
    ru = rng.standard_normal(len(t))
    ru = ru - lowpass(ru, 6000)
    return ru * np.exp(-t / (0.06 if aberto else 0.015)) * 0.25


def baixo(nota, d):
    t = t_(d)
    f = hz(nota)
    x = np.sign(np.sin(2 * np.pi * f * t)) * 0.4 + np.sin(2 * np.pi * f * t) * 0.6
    return lowpass(x, 500) * env(d, 0.005, d * 0.7) * 0.45


def pluck(nota, d=0.35, brilho=3000):
    t = t_(d)
    f = hz(nota)
    x = sum(np.sin(2 * np.pi * f * k * t) / k for k in (1, 2, 3, 4))
    return lowpass(x, brilho) * env(d, 0.002, 0.12) * 0.18


def pad(notas, d, g=0.06):
    t = t_(d)
    x = sum(np.sin(2 * np.pi * hz(n) * t + 0.3 * np.sin(2 * np.pi * 0.3 * t)) for n in notas)
    e = np.minimum(1, t / 0.25) * np.minimum(1, (d - t) / 0.3)
    return x * e * g


# ---------- efeitos ----------
def impacto(g=1.0):
    t = t_(1.2)
    f = 38 + 90 * np.exp(-t / 0.05)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45)
    ru = lowpass(rng.standard_normal(len(t)), 1800) * np.exp(-t / 0.08)
    return (boom * 0.9 + ru * 0.5) * g


def tapa():  # carimbo / pilula batendo
    t = t_(0.35)
    ru = lowpass(rng.standard_normal(len(t)), 2500) * np.exp(-t / 0.03)
    corpo = np.sin(2 * np.pi * 140 * t) * np.exp(-t / 0.09)
    return ru * 0.7 + corpo * 0.6


def whoosh(d=0.5, sobe=True):
    t = t_(d)
    ru = rng.standard_normal(len(t))
    k = t / d
    e = np.sin(np.pi * k) ** 2
    fc = 400 + 5000 * (k if sobe else 1 - k)
    # filtro variavel aproximado: mistura de dois passa-baixas
    a = lowpass(ru, 800)
    b = lowpass(ru, 6000)
    return (a * (1 - fc / 5400) + b * (fc / 5400)) * e * 0.5


def riser(d=1.0):
    t = t_(d)
    k = t / d
    ru = lowpass(rng.standard_normal(len(t)), 4000) * k**2 * 0.35
    tom = np.sin(2 * np.pi * np.cumsum(200 + 900 * k**2) / SR) * k**2 * 0.15
    return ru + tom


def bip(f=1800, d=0.06):
    t = t_(d)
    return np.sin(2 * np.pi * f * t) * env(d, 0.002, 0.02) * 0.18


def tecla():
    t = t_(0.03)
    return lowpass(rng.standard_normal(len(t)), 5000) * np.exp(-t / 0.006) * 0.25


def scratch():
    t = t_(0.45)
    f = 900 * np.abs(np.sin(2 * np.pi * 3.2 * t)) + 120
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) + 0.4 * lowpass(rng.standard_normal(len(t)), 3000)
    return x * env(0.45, 0.005, 0.25) * 0.35


def despenca():  # o ponto de hoje caindo
    t = t_(0.5)
    f = 1200 * np.exp(-t / 0.12) + 90
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(0.5, 0.003, 0.25) * 0.35


def ding(nota=88):
    t = t_(0.9)
    x = np.sin(2 * np.pi * hz(nota) * t) + 0.5 * np.sin(2 * np.pi * hz(nota) * 2.76 * t)
    return x * env(0.9, 0.002, 0.3) * 0.22


def prato():
    t = t_(1.6)
    ru = rng.standard_normal(len(t))
    ru = ru - lowpass(ru, 4000)
    return ru * np.exp(-t / 0.6) * 0.3


def relogio():
    t = t_(0.04)
    return np.sin(2 * np.pi * 2400 * t) * np.exp(-t / 0.008) * 0.2


# ---------- musica (Lá menor -> Dó maior no veredito) ----------
def compasso_groove(t0, t1, cheio=True, leve=False):
    b = t0
    i = 0
    while b < t1 - 1e-6:
        por(kick(0.9 if not leve else 0.6), b)
        if cheio and i % 2 == 1:
            por(clap(), b, 0.8)
        por(hat(), b + 0.25, 0.9, pan=0.3)
        if cheio:
            por(hat(), b + 0.125, 0.5, pan=-0.3)
            por(hat(), b + 0.375, 0.5, pan=-0.3)
        b += BEAT
        i += 1


def linha_baixo(t0, t1, raizes):
    b = t0
    j = 0
    while b < t1 - 1e-6:
        n = raizes[(j // 4) % len(raizes)]
        por(baixo(n, 0.22), b)
        por(baixo(n + 12 if j % 2 else n, 0.2), b + 0.25, 0.8)
        b += BEAT
        j += 1


# 0-2s: gancho esparso (pulso grave + chimbal), tensao
for k in range(4):
    por(baixo(33, 0.4), k * BEAT, 0.9)
    por(hat(), k * BEAT + 0.25, 0.7)
por(pad([57, 60, 64], 2.0, 0.05), 0)

# 2-4s: scanner (bumbo abafado + arpejo)
for k in range(4):
    por(lowpass(kick(0.8), 300), 2 + k * BEAT)
arp = [57, 60, 64, 69, 64, 60, 57, 60]
for k in range(16):
    por(pluck(arp[k % 8] + 12, 0.2, 2200), 2 + k * 0.125, 0.8, pan=0.2 if k % 2 else -0.2)
por(pad([45, 52, 57], 2.0, 0.05), 2)

# 4-7s: prova (groove cheio)
compasso_groove(4, 7)
linha_baixo(4, 7, [33, 33, 29, 31])
por(pad([57, 60, 64], 3.0, 0.045), 4)

# 7-8,5s: a finta. Musica some: so relogio e drone
for k in range(6):
    por(relogio(), 7.05 + k * 0.25)
t = t_(1.5)
por(np.sin(2 * np.pi * hz(33) * t) * np.minimum(1, t / 0.2) * 0.18, 7.0)

# 8,5-12s: veredito (drop maior, brilhante)
compasso_groove(8.5, 12)
linha_baixo(8.5, 12, [36, 36, 41, 43])
for k in range(7):
    acorde = [[60, 64, 67], [60, 64, 67], [65, 69, 72], [67, 71, 74]][(k // 2) % 4]
    for n in acorde:
        por(pluck(n + 12, 0.3, 4000), 8.5 + k * BEAT + 0.25, 0.7)
por(pad([60, 64, 67, 72], 3.5, 0.05), 8.5)

# 12-15s: chamada (groove leve) e 15-16s riser de volta ao comeco
compasso_groove(12, 15, cheio=False, leve=True)
linha_baixo(12, 15, [36, 41])
por(pad([60, 64, 67], 3.0, 0.04), 12)
por(riser(1.0), 15.0, 0.8)

# ---------- design de som, nos mesmos instantes do motor ----------
por(impacto(0.7), 0.0)
por(tapa(), 0.3, 1.0)  # -41% bate
por(tecla(), 0.7)
por(bip(900, 0.08), 1.1)
por(whoosh(0.35), 1.2, 0.6)  # "sera?"
por(riser(0.4), 1.5, 0.6)
por(whoosh(0.3), 1.85, 0.9)  # zoom para o scanner
for k in range(6):
    por(bip(1600 + 200 * (k % 2), 0.05), 2.1 + k * 0.33, 0.9)
for k in range(28):
    por(tecla(), 2.15 + k * 0.065, 0.8)
por(whoosh(0.3, sobe=False), 3.9, 1.0)  # chicote para o grafico
for k in range(10):
    por(pluck(69 + k, 0.08, 6000), 4.3 + k * 0.12, 0.5)  # linha desenhando
por(whoosh(0.4), 4.6, 0.5)  # "de" da loja
por(impacto(1.0), 6.0)  # MAQUIADO
por(tapa(), 6.0, 1.2)
por(scratch(), 7.0, 1.0)  # "mas..."
por(despenca(), 7.6, 1.2)  # hoje despenca
por(ding(84), 7.85)
por(impacto(1.1), 8.5)  # DESCONTO DE VERDADE
por(tapa(), 8.5, 1.3)
por(prato(), 8.5, 1.0)
por(whoosh(0.3), 8.9, 0.8)  # sobe para o veredito
for k in range(14):
    por(tecla(), 9.3 + k * 0.05 * (1 + k * 0.08), 1.0)  # contador
por(ding(88), 10.0)
por(tapa(), 10.2, 0.7)  # pilula do desconto real
por(whoosh(0.3), 11.85, 0.8)  # sobe para a chamada
por(tecla(), 12.8, 1.2)  # toque
por(ding(91), 12.85, 0.8)
por(tapa(), 13.2, 0.5)
por(whoosh(0.4), 14.65, 0.9)  # volta ao comeco

# ---------- master ----------
mix = np.stack([L, Rr], axis=1)
# fade curto nas pontas para o loop nao estalar
f = int(0.01 * SR)
mix[:f] *= np.linspace(0, 1, f)[:, None]
mix[-f:] *= np.linspace(1, 0, f)[:, None]
mix /= np.max(np.abs(mix)) + 1e-9
mix = np.tanh(mix * 1.6) / np.tanh(1.6)
pcm = (mix * 0.89 * 32767).astype("<i2").tobytes()

saida = Path(__file__).resolve().parent.parent / "assets" / "reel" / "trilha-raiox.aac"
proc = subprocess.run(
    [
        "ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=9",
        "-ar", str(SR), "-c:a", "aac", "-b:a", "192k", "-f", "adts", str(saida),
    ],
    input=pcm,
)
sys.exit(proc.returncode)
