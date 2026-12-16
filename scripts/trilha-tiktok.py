"""Versao TikTok das trilhas: digitacao de teclado de notebook nos ~4 s finais
(o "doispila.me" sendo digitado na barra de busca). Teclas geradas no Earshot."""
import subprocess, sys, os
import numpy as np
import soundfile as sf

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = os.path.join(RAIZ, "assets", "reel")
SR = 48000
# trilha -> duracao do video (o fim da busca comeca em dur - 2.6)
# achado e top 3/setup: duracoes depois de scripts/esticar-trilhas.py (iguais a reel-roteiro.ts)
TRILHAS = {"trilha-com-de": 19.114, "trilha-sem-de": 19.114, "trilha-top3": 21, "trilha-raiox": 24.9, "trilha-shownota": 20.9}
TEXTO = "doispila.me"

def ler(p):
    a, sr = sf.read(p, always_2d=True)
    assert sr == SR
    return a.mean(axis=1)

teclas = [ler(os.path.join(R, "sfx", "teclado", f"k{i}.wav")) for i in range(1, 6)]
enter = ler(os.path.join(R, "sfx", "teclado", "enter.wav"))
rng = np.random.default_rng(7)

def decodificar(p):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

for nome, dur in TRILHAS.items():
    entrada = os.path.join(R, nome + ".aac")
    if not os.path.exists(entrada):
        continue
    a = decodificar(entrada)
    EXTRA = 2.5
    total = int((dur + EXTRA) * SR) + SR // 10
    a = a[:total]
    if len(a) < total:
        a = np.vstack([a, np.zeros((total - len(a), 2), np.float32)])
    t0 = dur - 1.6
    # musica abaixa um pouco para a digitacao aparecer
    i0 = int((t0 + 0.3) * SR)
    rampa = np.ones(len(a), np.float32)
    rampa[i0:] = 0.55
    rampa[i0 - 4800:i0] = np.linspace(1, 0.55, 4800)
    a *= rampa[:, None]
    # musica some no fim do trecho extra
    fim = int((dur + EXTRA - 0.6) * SR)
    a[fim:] *= np.linspace(1, 0, len(a) - fim)[:, None]
    # uma tecla por letra (mesmo tempo do motor: 0.45 s + 0.9 s para o texto todo)
    n = len(TEXTO)
    for k in range(n):
        t = t0 + 0.5 + (k / n) * 1.4 + rng.uniform(-0.012, 0.012)
        s = teclas[rng.integers(len(teclas))] * rng.uniform(0.75, 1.0) * 0.5
        pan = rng.uniform(-0.25, 0.25)
        i = int(t * SR)
        j = min(len(a), i + len(s))
        a[i:j, 0] += s[: j - i] * (1 - pan)
        a[i:j, 1] += s[: j - i] * (1 + pan)
    # enter no botao de buscar
    i = int((t0 + 2.1) * SR)
    j = min(len(a), i + len(enter))
    a[i:j] += (enter[: j - i] * 0.6)[:, None]
    a = np.clip(a, -0.98, 0.98).astype(np.float32)
    saida = os.path.join(R, nome + "-tiktok.aac")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-", "-c:a", "aac", "-b:a", "192k", "-f", "adts", saida], input=a.tobytes(), check=True)
    print(saida)
