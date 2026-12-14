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
# gancho rapido; o meio (raio-x, prova, virada) 2,2x mais lento para ler; veredito e chamada 1,5x
TRECHOS = [(0, 1.0), (2, 2.2), (9, 1.25)]  # (segundo no ritmo original, quanto mais lento); igual ao motor


def T(seg):
    out = 0.0
    for i, (a, f) in enumerate(TRECHOS):
        b = TRECHOS[i + 1][0] if i + 1 < len(TRECHOS) else 1e9
        if seg <= a:
            break
        out += (min(seg, b) - a) * f
    return out


DUR = T(15.0)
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


# ---------- musica ----------
# MUSICA=sintetica (feita em codigo, segue a estrutura do video) ou o nome de um arquivo em assets/reel/musica
import os

MUSICA = os.environ.get("MUSICA", "sintetica")
if MUSICA == "sintetica":
    # 0-2s: gancho esparso (pulso grave + chimbal), tensao
    for k in range(4):
        por(baixo(33, 0.4), k * BEAT, 0.9)
        por(hat(), k * BEAT + 0.25, 0.7)
    por(pad([57, 60, 64], 2.0, 0.05), 0)

    # 2-4s: scanner (bumbo abafado + arpejo)
    b = 2.0
    while b < T(4) - 1e-6:
        por(lowpass(kick(0.8), 300), b)
        b += BEAT
    arp = [57, 60, 64, 69, 64, 60, 57, 60]
    for k in range(int((T(4) - 2) / 0.125)):
        por(pluck(arp[k % 8] + 12, 0.2, 2200), 2 + k * 0.125, 0.8, pan=0.2 if k % 2 else -0.2)
    por(pad([45, 52, 57], T(4) - 2, 0.05), 2)

    # 4-7s: prova (groove cheio)
    compasso_groove(T(4), T(7))
    linha_baixo(T(4), T(7), [33, 33, 29, 31])
    por(pad([57, 60, 64], T(7) - T(4), 0.045), T(4))

    # 7-8,5s: a finta. Musica some: so relogio e drone
    for k in range(int((T(8.5) - T(7)) / 0.25)):
        por(relogio(), T(7) + 0.05 + k * 0.25)
    t = t_(T(8.5) - T(7))
    por(np.sin(2 * np.pi * hz(33) * t) * np.minimum(1, t / 0.2) * 0.18, T(7))

    # 8,5-12s: veredito (drop maior, brilhante)
    compasso_groove(T(8.5), T(12))
    linha_baixo(T(8.5), T(12), [36, 36, 41, 43])
    for k in range(int((T(12) - T(8.5)) / BEAT)):
        acorde = [[60, 64, 67], [60, 64, 67], [65, 69, 72], [67, 71, 74]][(k // 2) % 4]
        for n in acorde:
            por(pluck(n + 12, 0.3, 4000), T(8.5) + k * BEAT + 0.25, 0.7)
    por(pad([60, 64, 67, 72], T(12) - T(8.5), 0.05), T(8.5))

    # 12-15s: chamada (groove leve) e o riser de volta ao comeco
    compasso_groove(T(12), T(14.5), cheio=False, leve=True)
    linha_baixo(T(12), T(15), [36, 41])
    por(pad([60, 64, 67], T(15) - T(12), 0.04), T(12))
    por(riser(T(15) - T(14.3)), T(14.3), 0.8)

    # abre a musica no estereo (Haas 12 ms), como pediu a critica do earshot
    _m = (L + Rr) / 2
    _d = int(0.012 * SR)
    _lado = np.zeros(N)
    _lado[_d:] = _m[:-_d] * 0.35
    L[:] = _m + _lado
    Rr[:] = _m - _lado
else:
    # ---------- musica: loop real CC0 (Openverse / freesound, josefpres, 120 BPM) ----------
    # Toca no tempo real (120 BPM) por baixo de tudo; some na finta (so relogio e drone) e volta no carimbo.
    _mp3 = Path(__file__).resolve().parent.parent / "assets" / "reel" / "musica" / MUSICA
    _pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(_mp3), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    loop = np.frombuffer(_pcm, dtype="<f4").astype(float).reshape(-1, 2)
    if len(loop) < N:  # loop curto (16s, 8 compassos): repete inteiro
        loop = loop[: int(16.0 * SR)]
    cama2 = np.tile(loop, (int(np.ceil(N / len(loop))) + 1, 1))[:N]
    # abre a cama no estereo (o loop vem quase mono): lado = diferenca atrasada 12 ms (Haas)
    _d = int(0.012 * SR)
    _mid = cama2.mean(axis=1)
    _lado = np.zeros(N)
    _lado[_d:] = _mid[:-_d] * 0.35
    cama = _mid
    ganho = np.ones(N) * 0.55
    f1, f2 = int(T(7) * SR), int(T(8.5) * SR)
    ganho[f1:f2] = 0.0
    ganho[f1 - int(0.15 * SR) : f1] = np.linspace(0.55, 0.0, int(0.15 * SR))
    ganho[f2:] = 0.62  # o drop volta um pouco mais forte
    cama = cama * ganho
    L += cama + _lado * ganho
    Rr += cama - _lado * ganho

    # a finta: relogio e drone no silencio
    for k in range(int((T(8.5) - T(7)) / 0.25)):
        por(relogio(), T(7) + 0.05 + k * 0.25)
    t = t_(T(8.5) - T(7))
    por(np.sin(2 * np.pi * hz(33) * t) * np.minimum(1, t / 0.2) * 0.18, T(7))
    por(riser(T(15) - T(14.3)), T(14.3), 0.6)


# ---------- design de som (banco do earshot), nos mesmos instantes do motor ----------
# Cada efeito e renderizado pelo earshot (MIT, sem rede) e posicionado pelo PICO que o ouvido escuta,
# nao pelo inicio do arquivo: o impacto cai exatamente no quadro do carimbo.
import json
import shutil
import tempfile

import soundfile as sf

if not shutil.which("earshot"):
    sys.exit("earshot nao instalado: pip install 'git+https://github.com/Leonxlnx/earshot'")
_tmp = Path(tempfile.mkdtemp())
_cache = {}


def banco(som, ganho=1.0, **knobs):
    chave = (som, tuple(sorted(knobs.items())))
    if chave not in _cache:
        out = _tmp / f"{len(_cache)}.wav"
        args = ["earshot", "sfx", "render", som, "-o", str(out), "--json", "--sr", str(SR)]
        for k, v in knobs.items():
            args += [f"--{k}", str(v)]
        r = subprocess.run(args, capture_output=True, text=True, check=True)
        info = json.loads(r.stdout)
        x, _ = sf.read(out, always_2d=True)
        pico = info.get("meta", {}).get("peak_s")
        if pico is None:
            pico = float(np.argmax(np.abs(x).sum(axis=1))) / SR
        _cache[chave] = (x.mean(axis=1), float(pico))
    x, pico = _cache[chave]
    return x * ganho, pico


def efeito(som, t_pico, ganho=1.0, pan=0.0, **knobs):
    t_pico = T(t_pico)
    x, pico = banco(som, ganho, **knobs)
    t0 = t_pico - pico
    if t0 < 0:
        x = x[int(-t0 * SR):]
        t0 = 0
    por(x, t0, 1.0, pan)


efeito("pro_impact/short", 0.0, 0.55)
efeito("cut_hit/punch", 0.3, 0.8)  # -41% bate
efeito("pro_typing_key/soft", 0.7, 0.5)
efeito("pro_pop/thup", 1.1, 0.5)
efeito("swish/flick", 1.2, 0.5)  # "sera?"
efeito("pro_riser/nblips", 1.85, 0.4)
efeito("whoosh_fast/tight", 2.0, 0.7)  # zoom para o scanner
for k in range(6):
    efeito("pro_hover_tick/ping", 2.1 + k * 0.33, 0.35, pan=0.3 if k % 2 else -0.3)
efeito("pro_typing_run/standard", 2.9, 0.4)  # leitura sendo digitada
efeito("whoosh_fast/whip", 4.0, 0.8, pan=-0.5)  # chicote para o grafico
for k, n in enumerate(["C6", "D6", "E6", "G6", "A6", "C7"]):
    efeito("mallet/celesta", 4.35 + k * 0.2, 0.3, pitch=n)  # linha desenhando
efeito("swish/blade", 4.6, 0.45, pan=0.4)  # "de" da loja
efeito("cut_hit/punch", 6.0, 1.0)  # MAQUIADO: tapa do carimbo
efeito("pro_impact/deep", 6.0, 0.8)
efeito("downlifter/tape", 7.0, 0.7)  # "mas..." a fita para
efeito("pro_glitch/framelock", 7.05, 0.35)
efeito("pro_zip/down_warm", 7.6, 0.6, pan=0.35)  # hoje despenca
efeito("pro_sub_drop/quick", 7.65, 0.6)
efeito("pro_notify/ding_1822", 7.85, 0.5)
efeito("reverse_swell/cymbal", 8.5, 0.5)  # suga ate o carimbo
efeito("cut_hit/kick", 8.5, 1.0)  # DESCONTO DE VERDADE
efeito("pro_impact/swell", 8.5, 0.8)
efeito("pro_shimmer/m1", 8.6, 0.35)
efeito("whoosh_fast/crisp", 8.95, 0.6)  # sobe para o veredito
efeito("pro_typing_run/tick", 9.6, 0.45)  # contador do preco
efeito("pro_notify/ding_2167", 10.0, 0.55)
efeito("pro_pop_in/round", 10.2, 0.6)  # pilula do desconto real
efeito("whoosh_big/thump_airy", 12.05, 0.6)  # sobe para a chamada
efeito("pro_tap/glass", 12.8, 0.7)  # toque
efeito("pro_notify/ding_2296", 12.9, 0.45)
efeito("ui_pop/soft", 13.2, 0.45)
efeito("whoosh_fast/sleeve", 14.9, 0.7, pan=-0.5)  # volta ao comeco
shutil.rmtree(_tmp, ignore_errors=True)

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
        "-af", os.environ.get("EQ", "") + "loudnorm=I=-14:TP=-1.5:LRA=9",
        "-ar", str(SR), "-c:a", "aac", "-b:a", "192k", "-f", "adts", str(saida),
    ],
    input=pcm,
)
sys.exit(proc.returncode)
