"""Estica as trilhas do achado e do top 3/setup nos mesmos trechos de velocidade do motor
(assets/reel/motor.js: TRECHOS_ACHADO e TRECHOS_TOP3), sem mudar o tom (atempo do ffmpeg).
Assim cada efeito continua caindo em cima da sua animacao, so que com o video mais longo.

As originais (12s e 16s) ficam em assets/reel/originais/ e o script sempre parte delas,
entao pode rodar de novo quando os trechos mudarem:  python3 scripts/esticar-trilhas.py
Depois rode scripts/trilha-tiktok.py para refazer as versoes do TikTok.
"""
import os
import shutil
import subprocess

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = os.path.join(RAIZ, "assets", "reel")
ORIG = os.path.join(R, "originais")
BATIDA = 0.5
TRECHOS_ACHADO = [(0, 1.0), (3.44, 1.8), (18.45, 1.4)]
TRECHOS_TOP3 = [(0, 1.0), (4, 1.4), (24, 1.25)]
TRILHAS = {"trilha-com-de": TRECHOS_ACHADO, "trilha-sem-de": TRECHOS_ACHADO, "trilha-top3": TRECHOS_TOP3}


def atempo(fator):
    # atempo aceita 0.5..2; para desacelerar 1/fator encadeia se precisar
    v = 1 / fator
    partes = []
    while v < 0.5:
        partes.append("atempo=0.5")
        v /= 0.5
    partes.append(f"atempo={v:.6f}")
    return ",".join(partes)


def esticar(nome, trechos):
    os.makedirs(ORIG, exist_ok=True)
    original = os.path.join(ORIG, nome + ".aac")
    if not os.path.exists(original):
        shutil.copy(os.path.join(R, nome + ".aac"), original)
    filtros = []
    rotulos = []
    for i, (a, f) in enumerate(trechos):
        ini = a * BATIDA
        fim = f":end={trechos[i + 1][0] * BATIDA}" if i + 1 < len(trechos) else ""
        filtros.append(f"[0:a]atrim=start={ini}{fim},asetpts=PTS-STARTPTS,{atempo(f)}[p{i}]")
        rotulos.append(f"[p{i}]")
    filtros.append(f"{''.join(rotulos)}concat=n={len(rotulos)}:v=0:a=1[s]")
    saida = os.path.join(R, nome + ".aac")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", original, "-filter_complex", ";".join(filtros), "-map", "[s]",
         "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k", "-f", "adts", saida],
        check=True,
    )
    dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", saida], capture_output=True, text=True).stdout.strip()
    print(f"{nome}: {dur}s")


for nome, trechos in TRILHAS.items():
    esticar(nome, trechos)
