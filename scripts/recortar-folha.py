# Ferramenta de desenvolvimento: recorta uma folha do Gemini (fundo magenta #FF00FF) em PNGs com transparencia.
# Uso: python3 scripts/recortar-folha.py dados/assets-gemini/folha-02.png public/marca/pilinha nome1 nome2 ...
# Os itens sao lidos por linha, da esquerda para a direita.
import sys, numpy as np
from PIL import Image
from scipy import ndimage
src, saida, *nomes = sys.argv[1:]
im = np.array(Image.open(src).convert('RGB')).astype(np.int32)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
alpha = np.clip((np.sqrt((r-255)**2 + g**2 + (b-255)**2) - 70) / 50, 0, 1)
lab, n = ndimage.label(alpha > 0.5)
objs = ndimage.find_objects(lab)
sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n+1))
keep = [i for i, s in enumerate(sizes) if s > 4000]
H = im.shape[0]
keep.sort(key=lambda i: (round((objs[i][0].start + objs[i][0].stop) / 2 / (H / 4)), objs[i][1].start))
rgba = np.dstack([im.astype(np.uint8), (alpha*255).astype(np.uint8)])
for k, i in enumerate(keep):
    sl = objs[i]; y0, y1 = max(sl[0].start-4, 0), sl[0].stop+4; x0, x1 = max(sl[1].start-4, 0), sl[1].stop+4
    m = ndimage.binary_dilation(lab[y0:y1, x0:x1] == i+1, iterations=3)
    c = rgba[y0:y1, x0:x1].copy(); c[..., 3] = (c[..., 3]*m).astype(np.uint8)
    nome = nomes[k] if k < len(nomes) else f'item-{k}'
    Image.fromarray(c).save(f'{saida}/pilinha-{nome}.png')
    print(nome, c.shape[:2])
