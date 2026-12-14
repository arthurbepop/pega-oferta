# Ferramenta de desenvolvimento: recorta uma folha do Gemini (fundo magenta #FF00FF) em PNGs com transparencia.
# Uso:
#   python3 scripts/recortar-folha.py FOLHA.png PASTA [--grade COLxLIN] [--juntar PX] [--prefixo P] nome1 nome2 ...
# Sem --grade: cada peca e um "componente" (partes a menos de PX pixels viram uma peca so, padrao 0),
# lidas por linha, da esquerda para a direita. Com --grade: corta em celulas iguais (pecas com partes soltas,
# como "R$" ou "%").
import sys, numpy as np
from PIL import Image
from scipy import ndimage

args = sys.argv[1:]
src, saida = args[0], args[1]
grade, juntar, prefixo, nomes = None, 0, "pilinha", []
MIN_AREA = 4000
FAIXAS = 0
i = 2
while i < len(args):
    if args[i] == "--grade": grade = tuple(int(x) for x in args[i + 1].split("x")); i += 2
    elif args[i] == "--juntar": juntar = int(args[i + 1]); i += 2
    elif args[i] == "--prefixo": prefixo = args[i + 1]; i += 2
    elif args[i] == "--min-area": MIN_AREA = int(args[i + 1]); i += 2
    elif args[i] == "--faixas": FAIXAS = int(args[i + 1]); i += 2
    else: nomes.append(args[i]); i += 1

im = np.array(Image.open(src).convert("RGB")).astype(np.int32)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
alpha = np.clip((np.sqrt((r - 255) ** 2 + g ** 2 + (b - 255) ** 2) - 70) / 50, 0, 1)
# Tira o rosa que vaza na borda (despill): onde vermelho e azul passam do verde, puxa os dois para baixo
rgb = im.copy()
spill = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1], 0, None)
rgb[..., 0] -= spill
rgb[..., 2] -= spill
rgba = np.dstack([rgb.clip(0, 255).astype(np.uint8), (alpha * 255).astype(np.uint8)])
H, W = alpha.shape
pecas = []

def runs(vazio, minimo):
    """Trechos ocupados separados por pelo menos `minimo` pixels vazios."""
    trechos, ini, vaz = [], None, 0
    for k, v in enumerate(vazio):
        if not v:
            if ini is None: ini = k
            vaz = 0
            fim = k
        elif ini is not None:
            vaz += 1
            if vaz >= minimo:
                trechos.append((ini, fim + 1)); ini = None; vaz = 0
    if ini is not None: trechos.append((ini, fim + 1))
    return trechos

if FAIXAS:
    # Linhas separadas por faixas horizontais vazias; dentro da linha, pecas separadas por FAIXAS px vazios
    m = alpha > 0.5
    for (y0, y1) in runs(~m.any(axis=1), 12):
        sub = m[y0:y1]
        for (x0, x1) in runs(~sub.any(axis=0), FAIXAS):
            bloco = sub[:, x0:x1]
            if bloco.sum() < 300: continue
            ys = np.where(bloco.any(axis=1))[0]
            pecas.append((y0 + ys.min(), y0 + ys.max() + 1, x0, x1, None))
elif grade:
    cols, lins = grade
    for li in range(lins):
        for ci in range(cols):
            y0, y1 = li * H // lins, (li + 1) * H // lins
            x0, x1 = ci * W // cols, (ci + 1) * W // cols
            m = alpha[y0:y1, x0:x1] > 0.5
            if m.sum() < 500: continue
            ys, xs = np.where(m)
            pecas.append((y0 + ys.min(), y0 + ys.max() + 1, x0 + xs.min(), x0 + xs.max() + 1, None))
else:
    base = alpha > 0.5
    unido = ndimage.binary_dilation(base, iterations=juntar) if juntar else base
    lab, n = ndimage.label(unido)
    objs = ndimage.find_objects(lab)
    for k, sl in enumerate(objs):
        regiao = (lab[sl] == k + 1) & base[sl]
        if regiao.sum() < MIN_AREA: continue
        pecas.append((sl[0].start, sl[0].stop, sl[1].start, sl[1].stop, k + 1))
    # agrupa em linhas pelo centro vertical (nova linha quando o centro pula mais que meia altura media)
    pecas.sort(key=lambda p: (p[0] + p[1]) / 2)
    alt = np.mean([p[1] - p[0] for p in pecas]) if pecas else 1
    linhas, atual, ultimo = [], [], None
    for p in pecas:
        c = (p[0] + p[1]) / 2
        if ultimo is not None and c - ultimo > alt * 0.5:
            linhas.append(atual); atual = []
        atual.append(p); ultimo = c
    if atual: linhas.append(atual)
    pecas = [p for linha in linhas for p in sorted(linha, key=lambda q: q[2])]
    if not grade:
        lab_global = lab
for idx, (y0, y1, x0, x1, rot) in enumerate(pecas):
    y0, x0 = max(y0 - 6, 0), max(x0 - 6, 0)
    y1, x1 = min(y1 + 6, H), min(x1 + 6, W)
    c = rgba[y0:y1, x0:x1].copy()
    if rot is not None:
        m = ndimage.binary_dilation(lab_global[y0:y1, x0:x1] == rot, iterations=3)
        c[..., 3] = (c[..., 3] * m).astype(np.uint8)
    nome = nomes[idx] if idx < len(nomes) else f"item-{idx}"
    Image.fromarray(c).save(f"{saida}/{prefixo}-{nome}.png")
    print(nome, c.shape[:2])
