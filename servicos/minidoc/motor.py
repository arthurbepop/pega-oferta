"""Motor do minidoc do dois pila: roteiro.json + palavras.json + ativos -> MP4 1080x1920@30 (sem audio).

Generalizacao do renderizador que fez o malbec v3. Cada cena do roteiro comeca na sua "ancora" (palavras
exatas da narracao); o tempo vem do alinhamento da voz, entao imagem, legenda e fala andam juntas.
Corrige o que o revisor apontou no v3: topo com gradiente (logo e avisos sempre legiveis), selo em
minusculas, legenda viva ate o fim do cta, fileira de produtos com foco trocando, cta sem frasco duplicado,
creditos acima da area da interface, fim 0,8 s depois da ultima palavra.

uso: python motor.py <pasta_producao> <ig|tt> [inicio fim]   (quadros, para renderizar em pedacos)
     python motor.py <pasta_producao> <ig|tt> stills t1 t2 ...
"""
import json, math, os, re, subprocess, sys, unicodedata
from pathlib import Path
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 30
AQUI = Path(__file__).resolve().parent
REPO = AQUI.parent.parent
BIB = Path(os.environ.get("BIBLIOTECA_AV", REPO / "dados" / "biblioteca-audiovisual"))
FON = AQUI / "fontes"
AMBAR = (232, 176, 74); CREME = (244, 236, 222); AZUL = (26, 86, 219); AMARELO = (250, 202, 21)


def fnt(nome, s, var=None):
    f = ImageFont.truetype(str(FON / nome), s)
    if var:
        try: f.set_variation_by_name(var)
        except Exception: pass
    return f
SERIF = lambda s: fnt("InstrumentSerif-Regular.ttf", s)
SANS = lambda s, v="Bold": fnt("Inter.ttf", s, v)
MONO = lambda s, v="Medium": fnt("JetBrainsMono.ttf", s, v)
def ease(k): k = min(1, max(0, k)); return k * k * (3 - 2 * k)
def eout(k): k = min(1, max(0, k)); return 1 - (1 - k) ** 3
def clamp(v, a=0, b=1): return min(b, max(a, v))
def limpa(w): return re.sub(r"[^\wà-ú]", "", unicodedata.normalize("NFC", w.lower()))

# ---------- acabamento ----------
_x = np.arange(256) / 255.0
LUT = np.dstack([np.clip((0.035 + _x ** 1.08 * 0.93) * 255, 0, 255), np.clip((0.02 + _x ** 1.04 * 0.95) * 255, 0, 255),
                 np.clip((0.06 + _x ** 0.97 * 0.94) * 255, 0, 255)]).astype(np.uint8).reshape(256, 1, 3)
def grade(img): return cv2.LUT(img, LUT)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
_d = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H * 0.47) / (H * 0.6)) ** 2)
VIG = np.clip(1.0 - 0.55 * np.clip(_d - 0.55, 0, 1) ** 1.6, 0, 1)
TOPO = np.clip(1 - 0.55 * np.clip((420 - yy) / 420, 0, 1) ** 1.5, 0, 1)  # protege logo e avisos
MUL = (VIG * TOPO)[..., None].astype(np.float32)
rng = np.random.default_rng(3)
GRAIN = [cv2.resize(rng.normal(0, 7.0, (H // 2, W // 2)).astype(np.float32), (W, H))[..., None] for _ in range(6)]
def finish(img, f): return np.clip(img.astype(np.float32) * MUL + GRAIN[f % 6], 0, 255).astype(np.uint8)
def camera(img, z, dx=0, dy=0):
    if abs(z - 1) < 1e-4 and dx == 0 and dy == 0: return img
    M = cv2.getRotationMatrix2D((W / 2 + dx, H / 2 + dy), 0, z); M[0, 2] -= dx; M[1, 2] -= dy
    return cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
def screen(dst, ov, amt, tint=(1, 1, 1)):
    o = ov.astype(np.float32) * amt * np.array(tint, np.float32)
    return (255 - (255 - dst.astype(np.float32)) * (255 - o) / 255).astype(np.uint8)
def fundo_texto(img, y0, y1, a=0.55):
    g = np.sin(np.linspace(0, 1, y1 - y0)[:, None, None] * np.pi) * a
    img[y0:y1] = (img[y0:y1].astype(np.float32) * (1 - g)).astype(np.uint8)

class Clip:
    def __init__(s, p):
        s.cap = cv2.VideoCapture(str(p)); s.i = -1; s.fr = None; s.n = max(1, int(s.cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    def at(s, i):
        i = max(0, min(s.n - 1, i))
        if i < s.i: s.cap.set(cv2.CAP_PROP_POS_FRAMES, i); s.i = i - 1
        while s.i < i:
            ok, fr = s.cap.read()
            if not ok: break
            s.fr = fr; s.i += 1
        return s.fr if s.fr is not None else np.zeros((H, W, 3), np.uint8)
CLIPS = {}
def clip(p, k):
    p = str(p)
    if p not in CLIPS: CLIPS[p] = Clip(p)
    c = CLIPS[p]; return c.at(k % c.n).copy()

TXT = {}
def text_rgba(key, fn, size):
    if key not in TXT:
        im = Image.new("RGBA", size, (0, 0, 0, 0)); fn(ImageDraw.Draw(im), im); TXT[key] = im
    return TXT[key]
def paste(dst, rgba, x, y, alpha=1.0):
    if alpha <= 0.003: return dst
    a = np.asarray(rgba); h, w = a.shape[:2]; x0, y0 = int(round(x)), int(round(y))
    sx0, sy0 = max(0, -x0), max(0, -y0); x1, y1 = min(W, x0 + w), min(H, y0 + h)
    if x1 <= max(0, x0) or y1 <= max(0, y0): return dst
    roi = dst[max(0, y0):y1, max(0, x0):x1].astype(np.float32)
    src = a[sy0:sy0 + (y1 - max(0, y0)), sx0:sx0 + (x1 - max(0, x0))].astype(np.float32)
    al = src[..., 3:4] / 255.0 * alpha
    dst[max(0, y0):y1, max(0, x0):x1] = (roi * (1 - al) + src[..., 2::-1] * al).astype(np.uint8)
    return dst
def sombra(fn, size, blur=16, op=170):
    im = Image.new("RGBA", size, (0, 0, 0, 0)); fn(ImageDraw.Draw(im), im)
    sh = Image.new("RGBA", size, (0, 0, 0, 0)); sh.putalpha(im.split()[3].filter(ImageFilter.GaussianBlur(blur)).point(lambda v: v * op // 255))
    out = Image.new("RGBA", size, (0, 0, 0, 0)); out.alpha_composite(sh, (0, 6)); out.alpha_composite(im); return out
def quebra(texto, fonte, largura):
    dd = ImageDraw.Draw(Image.new("RGBA", (1, 1))); ps = texto.split()
    if dd.textlength(texto, font=fonte) > largura and len(ps) > 1:  # 2 linhas equilibradas quando couber
        melhor = min(range(1, len(ps)), key=lambda i: max(dd.textlength(" ".join(ps[:i]), font=fonte), dd.textlength(" ".join(ps[i:]), font=fonte)))
        l1, l2 = " ".join(ps[:melhor]), " ".join(ps[melhor:])
        if max(dd.textlength(l1, font=fonte), dd.textlength(l2, font=fonte)) <= largura: return [l1, l2]
    linhas = [""]
    for p in texto.split():
        t = (linhas[-1] + " " + p).strip()
        if dd.textlength(t, font=fonte) > largura and linhas[-1]: linhas.append(p)
        else: linhas[-1] = t
    return linhas
def titulo(dst, texto, y, a, size=112):
    key = f"tit|{texto}|{size}"
    if key not in TXT:
        f = SERIF(size); ls = quebra(texto, f, 940)
        def dr_(dr, im):
            for i, l in enumerate(ls): w = dr.textlength(l, font=f); dr.text(((W - w) / 2, i * size * 1.05), l, font=f, fill=CREME + (255,))
        TXT[key] = sombra(dr_, (W, int(size * 1.1 * len(ls) + 40)), 18, 190)
    im = TXT[key]; fundo_texto(dst, max(0, int(y) - 60), min(H, int(y) + im.height + 40), 0.55 * a); paste(dst, im, 0, y, a)
def tag(dst, txt, x, y, a, size=38, cor=(255, 255, 255, 235), fundo=(0, 0, 0, 160)):
    def dr_(dr, im):
        f = MONO(size, "Medium"); w = dr.textlength(txt, font=f)
        if fundo: dr.rounded_rectangle((0, 0, w + 40, size + 28), radius=(size + 28) // 2, fill=fundo)
        dr.text((20 if fundo else 0, 12 if fundo else 0), txt, font=f, fill=cor)
    paste(dst, text_rgba(f"tag|{txt}|{size}|{bool(fundo)}", dr_, (1000, size + 40)), x, y, a)

# ---------- produto recortado da foto oficial (fundo claro liso) ----------
def recorte(path, alt):
    im = Image.open(path).convert("RGBA"); a = np.asarray(im)
    if a[..., 3].min() < 250:  # ja tem transparencia
        al = a[..., 3].astype(np.float32) / 255; rgb = a[..., :3]
    else:
        rgb = a[..., :3]; mn = rgb.min(axis=2).astype(np.int16); mx = rgb.max(axis=2).astype(np.int16)
        fundo = ((mn > 205) & ((mx - mn) < 22)).astype(np.uint8)
        borda = np.concatenate([fundo[0], fundo[-1], fundo[:, 0], fundo[:, -1]])
        if borda.mean() < 0.8: return cartao(Image.fromarray(rgb), alt)  # fundo nao e liso: recorte sairia serrilhado
        n, lbl = cv2.connectedComponents(fundo, connectivity=4)
        bordas = set(np.unique(np.concatenate([lbl[0], lbl[-1], lbl[:, 0], lbl[:, -1]]))) - {0}
        al = 1.0 - np.isin(lbl, list(bordas)).astype(np.float32)
        al = cv2.GaussianBlur(cv2.morphologyEx(al, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)), (0, 0), 1.0)
    ys, xs = np.where(al > 0.05)
    out = np.dstack([rgb, (al * 255).astype(np.uint8)])[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    p = Image.fromarray(out, "RGBA"); return p.resize((max(1, int(p.width * alt / p.height)), alt), Image.LANCZOS)
def cartao(im, alt):
    """Foto sem fundo liso: vira cartao com cantos arredondados (nunca recorte serrilhado)."""
    im = im.convert("RGBA"); im = im.resize((max(1, int(im.width * alt / im.height)), alt), Image.LANCZOS)
    m = Image.new("L", im.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=int(alt * 0.05), fill=255)
    im.putalpha(m); return im


def frasco(dst, im, cx, cy, esc, t, brilho=True, alpha=1.0):
    bw, bh = int(im.width * esc), int(im.height * esc); im = im.resize((bw, bh), Image.LANCZOS)
    if brilho:
        arr = np.asarray(im).astype(np.float32).copy(); X = np.arange(bw)[None, :]; Y = np.arange(bh)[:, None]
        pos = ((t * 0.35) % 1.6 - 0.3) * (bw + bh)
        arr[..., :3] = np.clip(arr[..., :3] + np.exp(-(((X + Y * 0.55) - pos) / (bw * 0.09)) ** 2)[..., None] * np.array([255, 210, 150]) * 0.5, 0, 255)
        im = Image.fromarray(arr.astype(np.uint8), "RGBA")
    ref = im.transpose(Image.FLIP_TOP_BOTTOM); ra = np.asarray(ref).astype(np.float32).copy(); ra[..., 3] *= np.linspace(0.22, 0, bh)[:, None]
    paste(dst, Image.fromarray(ra.astype(np.uint8), "RGBA"), cx - bw / 2, cy + bh / 2 + 6, alpha); paste(dst, im, cx - bw / 2, cy - bh / 2, alpha)


class Producao:
    def __init__(s, pasta, ver):
        s.P = Path(pasta); s.ver = ver
        s.r = json.loads((s.P / "roteiro.json").read_text(encoding="utf8"))
        s.pal = [w for w in json.loads((s.P / f"palavras_{ver}.json").read_text(encoding="utf8")) if not w[0].startswith("[")]
        s.cta_ini = next((w[1] for w in s.pal if list(w[3:4]) == ["cta"]), s.r.get("cta_inicio", s.pal[-1][2]))
        s.total = round(s.pal[-1][2] + 0.8, 2)
        s.nf = int(s.total * FPS)
        s.fumaca = BIB / "texturas" / "smoke.mp4"; s.poeira = BIB / "texturas" / "dust.mp4"
        fotos = s.P / "fotos"
        s.prod = recorte(fotos / "produto.png", 1250) if (fotos / "produto.png").exists() else None
        s.prods = [(p.stem.split("_", 1)[-1].replace("-", " "), recorte(p, 1250)) for p in sorted((fotos / "produtos").glob("*.png"))] if (fotos / "produtos").exists() else []
        s.cenas = s._tempos()
        base = s._fundo_base(); s.blur = (cv2.GaussianBlur(base, (0, 0), 16) * 0.36).astype(np.uint8)
        s.destaque = s._destaques(); s.grupos = s._grupos()

    def _palavra_em(s, ancora, depois=0.0):
        alvo = [limpa(x) for x in re.sub(r"\[[^\]]*\]", " ", ancora).split() if limpa(x)]
        ws = [limpa(w[0]) for w in s.pal]
        for i in range(len(ws)):
            if s.pal[i][1] + 1e-3 < depois: continue
            if ws[i:i + len(alvo)] == alvo: return s.pal[i][1]
        for i in range(len(ws)):  # aproximado: 2 primeiras palavras
            if s.pal[i][1] + 1e-3 >= depois and ws[i:i + 2] == alvo[:2]: return s.pal[i][1]
        raise ValueError(f"ancora nao encontrada na narracao: {ancora!r}")

    def _tempos(s):
        cs, t_ant = [], 0.0
        for i, c in enumerate(s.r["cenas"]):
            t0 = 0.0 if i == 0 else max(t_ant + 0.6, s._palavra_em(c["ancora"], t_ant) - 0.12)
            cs.append({**c, "t0": t0}); t_ant = t0
        for i, c in enumerate(cs): c["t1"] = cs[i + 1]["t0"] if i + 1 < len(cs) else s.cta_ini
        cs.append({"tipo": "cta", "t0": s.cta_ini, "t1": s.total})
        return cs

    def _fundo_base(s):
        for c in s.cenas:
            if c["tipo"] == "broll" and (s.P / "broll" / f"{s.cenas.index(c)}.mp4").exists():
                return clip(s.P / "broll" / f"{s.cenas.index(c)}.mp4", 15)
        return np.full((H, W, 3), (30, 20, 40), np.uint8)

    def _destaques(s):
        d = set()
        for c in s.r["cenas"]:
            for k in ("texto_tela", "etiqueta"):
                for w in (c.get(k) or "").split():
                    if len(limpa(w)) > 3 or any(ch.isdigit() for ch in w): d.add(limpa(w))
        for w in s.r.get("titulo", "").split():
            if len(limpa(w)) > 3: d.add(limpa(w))
        return d - {"para", "como", "mais", "isso", "esse", "essa", "porque", "quando", "sobre", "depois"}

    def _grupos(s):
        gs, cur = [], []
        for w in s.pal:
            cur.append(w)
            if w[0][-1] in ".?!:," or len(cur) >= 4: gs.append(cur); cur = []
        if cur: gs.append(cur)
        out = []
        for i, g in enumerate(gs):
            fim = gs[i + 1][0][1] if i + 1 < len(gs) else g[-1][2] + 0.8
            out.append((g, min(fim, g[-1][2] + 0.6)))
        return out

    def fundo_cine(s, t): return camera(s.blur, 1.12 + 0.01 * math.sin(t * 0.4), 20 * math.sin(t * 0.3))

    def legenda(s, dst, t, y=1230):
        for g, fim in s.grupos:
            ini = g[0][1] - 0.08
            if not (ini <= t < fim): continue
            f = SANS(68, "ExtraBold"); dd = ImageDraw.Draw(Image.new("RGBA", (1, 1))); sp = dd.textlength(" ", font=f)
            words = [re.sub(r"[.,:;!]+$", "", w[0].lower()) for w in g]; widths = [dd.textlength(x, font=f) for x in words]
            lines = [[]]; lw = 0
            for k, (x, wd) in enumerate(zip(words, widths)):
                if lw + wd > 880 and lines[-1]: lines.append([]); lw = 0
                lines[-1].append((k, x, wd)); lw += wd + sp
            fundo_texto(dst, y - 50, min(H, y + 110 * len(lines) + 60), 0.5)
            cv = Image.new("RGBA", (W, 104 * len(lines) + 40), (0, 0, 0, 0)); dr = ImageDraw.Draw(cv)
            for li, ln in enumerate(lines):
                x0 = (W - (sum(wd for _, _, wd in ln) + sp * (len(ln) - 1))) / 2
                for k, x, wd in ln:
                    ativo = g[k][1] - 0.05 <= t
                    cor = (AMARELO + (255,)) if ativo and limpa(g[k][0]) in s.destaque else ((255, 255, 255, 255) if ativo else (255, 255, 255, 125))
                    dr.text((x0, 20 + li * 96), x, font=f, fill=cor, stroke_width=3, stroke_fill=(0, 0, 0, 160)); x0 += wd + sp
            paste(dst, cv, 0, y, clamp((t - ini) / 0.12)); break

    def marca(s, dst):
        def dr_(dr, im):
            av = BIB.parent.parent / "public" / "marca-dagua" / "avatar.png"
            if av.exists():
                a = Image.open(av).convert("RGBA").resize((56, 56)); m = Image.new("L", (56, 56), 0); ImageDraw.Draw(m).ellipse((0, 0, 55, 55), fill=255); im.paste(a, (0, 0), m)
            dr.text((68, 6), "dois pila", font=SANS(34, "Bold"), fill=(255, 255, 255, 240))
        paste(dst, text_rgba("marca", dr_, (300, 60)), 64, 200, 0.9)

    # ---------- cenas ----------
    def broll(s, c, t, f):
        i = s.cenas.index(c); p = s.P / "broll" / f"{i}.mp4"
        k = t - c["t0"]; dur = max(0.5, c["t1"] - c["t0"]); e = k / dur
        z0, z1 = (1.0, 1.08) if i % 2 == 0 else (1.08, 1.0)
        img = grade(camera(clip(p, int(k * FPS)), z0 + (z1 - z0) * e)) if p.exists() else s.fundo_cine(t)
        return img
    def foto(s, c, t, f):
        k = t - c["t0"]; dur = max(0.5, c["t1"] - c["t0"]); nome = c.get("foto") or "produto"
        arq = s.P / "fotos" / f"{nome}.png"
        if nome != "produto" and arq.exists():
            im = cv2.resize(cv2.imread(str(arq)), (W, H)) if cv2.imread(str(arq)).shape[:2] != (H, W) else cv2.imread(str(arq))
            return screen(camera(im, 1.14 - 0.1 * ease(k / dur), 0, -60 * (1 - ease(k / dur))), clip(s.poeira, f), 0.2, (0.9, 0.7, 0.5))
        base = screen(s.fundo_cine(t), clip(s.fumaca, f), 0.45, (0.55, 0.35, 0.95))
        if s.prod is not None: frasco(base, s.prod, W / 2, 1020, 0.78 + 0.05 * ease(k / dur), t)
        return base
    def manchete(s, c, t, f):
        return screen(s.fundo_cine(t), clip(s.poeira, f), 0.4, (0.9, 0.8, 0.7))
    def fonte(s, c, t, f):
        base = screen((s.fundo_cine(t) * 0.8).astype(np.uint8), clip(s.poeira, f), 0.35, (0.6, 0.8, 1.0)); k = t - c["t0"]
        key = "jornal|" + c.get("fonte_titulo", "")
        if key not in TXT:
            cw = 900; fl = SERIF(74); ls = quebra(c.get("fonte_titulo", ""), fl, cw - 120)[:5]; ch = 220 + 82 * len(ls)
            p_ = np.clip(np.full((ch, cw, 3), CREME, np.float32) + rng.normal(0, 5, (ch, cw, 1)), 0, 255).astype(np.uint8)
            im = Image.fromarray(p_).convert("RGBA"); dr = ImageDraw.Draw(im)
            dr.text((60, 56), f"{c.get('fonte_veiculo', '').upper()}  ·  {c.get('fonte_data', '')}", font=MONO(26, "Bold"), fill=(60, 50, 45, 255))
            dr.line((60, 104, cw - 60, 104), fill=(60, 50, 45, 255), width=2)
            TXT[key] = (im, ls, fl)
        im, ls, fl = TXT[key]; im = im.copy()
        km = eout((k - 1.0) / 0.7)
        if km > 0 and len(ls) > 1:
            dr = ImageDraw.Draw(im); w = dr.textlength(ls[1], font=fl); dr.rectangle((54, 140 + 84 + 10, 54 + (w + 12) * km, 140 + 84 + 80), fill=AMBAR + (150,))
        dr = ImageDraw.Draw(im)
        for i, l in enumerate(ls): dr.text((60, 140 + i * 84), l, font=fl, fill=(25, 20, 20, 255))
        rot = im.rotate(-3 + 1.2 * ease(k / 4), resample=Image.BICUBIC, expand=True)
        sh = Image.new("RGBA", rot.size, (0, 0, 0, 0)); sh.putalpha(rot.split()[3].filter(ImageFilter.GaussianBlur(26)).point(lambda v: v * 0.6))
        yv = 420 + 40 * (1 - eout(k / 0.6)); paste(base, sh, (W - rot.width) / 2 + 10, yv + 24, 1); paste(base, rot, (W - rot.width) / 2, yv, clamp(k / 0.25))
        return base
    def ano(s, c, t, f):
        base = screen((s.fundo_cine(t) * 0.7).astype(np.uint8), clip(s.poeira, f), 0.5, (0.9, 0.8, 0.7))
        dur = max(0.6, c["t1"] - c["t0"]); a0, a1 = int(c.get("ano_de", 2025)), int(c.get("ano_para", 2000))
        n = int(round(a0 + (a1 - a0) * ease((t - c["t0"] - 0.15) / (dur * 0.7))))
        paste(base, text_rgba(f"ano{n}", lambda dr, im: dr.text(((W - dr.textlength(str(n), font=SERIF(300))) / 2, 0), str(n), font=SERIF(300), fill=CREME + (255,)), (W, 360)), 0, 680, 1)
        return base
    def produtos(s, c, t, f):
        base = screen(s.fundo_cine(t), clip(s.fumaca, f + 90), 0.3, (0.55, 0.35, 0.95)); ps = s.prods[:4] or ([("", s.prod)] if s.prod is not None else [])
        n = len(ps); xs = [W * (i + 0.5) / n for i in range(n)]; k = t - c["t0"]; esc0 = 0.42 if n >= 3 else 0.58
        foco = int((k - 0.9) / 0.8) % n if k > 0.9 and n > 1 else None
        for i, ((nome, im), x_) in enumerate(zip(ps, xs)):
            ka = eout((k - i * 0.15) / 0.5)
            if ka <= 0: continue
            on = 1.0 if foco is None or foco == i else 0.35
            frasco(base, im, x_, 950 + 40 * (1 - ka), esc0 * (1.1 if foco == i else 1.0), t + i, brilho=(foco == i), alpha=ka * on)
        if foco is not None and ps[foco][0]: tag(base, ps[foco][0], (W - len(ps[foco][0]) * 23) / 2, 560, 1, size=40)
        return base
    def cta(s, c, t, f):
        k = t - c["t0"]
        base = cv2.GaussianBlur((s.fundo_cine(t) * 1.0).astype(np.uint8), (0, 0), 4); base = screen(base, clip(s.fumaca, f + 200), 0.3, (0.55, 0.35, 0.95))
        titulo(base, s.r.get("cta_titulo", "preço conferido, sem pagar a mais"), 300, clamp(k / 0.5), 104)
        if s.prod is not None: frasco(base, s.prod, W / 2, 770, 0.33, t, alpha=clamp(k / 0.6))
        kc = eout((k - 0.6) / 0.5)
        if kc > 0:
            grupo = s.r.get("grupo", "grupo de ofertas")
            def card(dr, im):
                dr.rounded_rectangle((10, 10, 870, 190), radius=44, fill=AZUL + (255,))
                dr.text((60, 44), grupo, font=SANS(50, "ExtraBold"), fill=(255, 255, 255, 255)); dr.text((60, 112), "do dois pila · preço conferido", font=SANS(32, "Medium"), fill=(255, 255, 255, 225))
            paste(base, TXT.setdefault("card|" + grupo, sombra(card, (900, 230), 20, 160)), (W - 900) / 2, 995 + 50 * (1 - kc), kc)
        kp = eout((k - 1.4) / 0.4)
        if kp > 0:
            s_ = "entra de graça · link na bio" if s.ver == "ig" else "doispila.me"
            def pill(dr, im):
                fz = SANS(42, "ExtraBold"); w_ = dr.textlength(s_, font=fz); dr.rounded_rectangle((0, 0, w_ + 70, 88), radius=44, fill=AMARELO + (255,)); dr.text((35, 18), s_, font=fz, fill=(17, 24, 39, 255))
            im = text_rgba("pill|" + s_, pill, (760, 92)); bb = im.getbbox(); paste(base, im, (W - (bb[2] if bb else 600)) / 2, 1460, kp)
        return base

    def quadro(s, f):
        t = f / FPS
        idx = next((i for i, c in enumerate(s.cenas) if c["t0"] <= t < c["t1"]), len(s.cenas) - 1); c = s.cenas[idx]
        img = getattr(s, c["tipo"])(c, t, f)
        if idx > 0 and t - c["t0"] < 0.3 and s.cenas[idx - 1]["tipo"] == "broll" and c["tipo"] == "broll":
            img = cv2.addWeighted(s.broll(s.cenas[idx - 1], t, f), 1 - ease((t - c["t0"]) / 0.3), img, ease((t - c["t0"]) / 0.3), 0)
        if c["tipo"] in ("manchete", "foto") and c.get("texto_tela"):
            titulo(img, c["texto_tela"], 360 if idx == 0 or c["tipo"] == "manchete" else 340, clamp((t - c["t0"]) / 0.35) if idx else 1.0, 118 if c["tipo"] == "manchete" or idx == 0 else 100)
        elif c["tipo"] == "broll" and c.get("texto_tela"):
            titulo(img, c["texto_tela"], 400, clamp((t - c["t0"] - 0.3) / 0.35), 96)
        if c.get("etiqueta") and "plantão" not in c["etiqueta"].lower(): tag(img, c["etiqueta"], 66, 340 if not c.get("texto_tela") or c["tipo"] == "fonte" else 620, clamp((t - c["t0"] - 0.25) / 0.3), 40)
        if idx == 0 and t < c["t1"]:
            def pl(dr, im):
                fz = SANS(32, "ExtraBold"); w_ = dr.textlength("plantão dois pila", font=fz); dr.rounded_rectangle((0, 0, w_ + 44, 58), radius=29, fill=AMARELO + (255,)); dr.text((22, 10), "plantão dois pila", font=fz, fill=(17, 24, 39, 255))
            paste(img, text_rgba("selo", pl, (420, 60)), 64, 272, 1)
        if c["tipo"] in ("broll", "foto") and c.get("foto") != "produto" and idx > 0: tag(img, "imagens ilustrativas", 66, 270, 0.8, 20, (255, 255, 255, 210), (0, 0, 0, 120))
        s.legenda(img, t)
        if 0 <= t - c["t0"] < 0.1 and idx > 0 and c["tipo"] in ("fonte", "manchete", "ano"): img = cv2.addWeighted(img, 1, np.full_like(img, 255), 0.3, 0)
        s.marca(img)
        return finish(img, f)


def codificador(saida):
    return subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", saida], stdin=subprocess.PIPE)


def render(pasta, ver, a=None, b=None, saida=None):
    pr = Producao(pasta, ver); a = a or 0; b = b or pr.nf
    saida = saida or str(Path(pasta) / f"quadros_{ver}_{a:05d}.mp4")
    p = codificador(saida)
    for f in range(a, min(b, pr.nf)): p.stdin.write(pr.quadro(f).tobytes())
    p.stdin.close(); p.wait(); return saida, pr.nf


if __name__ == "__main__":
    pasta, ver = sys.argv[1], sys.argv[2]
    if len(sys.argv) > 3 and sys.argv[3] == "stills":
        pr = Producao(pasta, ver)
        for t in map(float, sys.argv[4:]): cv2.imwrite(str(Path(pasta) / f"still_{ver}_{t:05.2f}.jpg"), pr.quadro(int(t * FPS)), [cv2.IMWRITE_JPEG_QUALITY, 85])
    else:
        a = int(sys.argv[3]) if len(sys.argv) > 3 else None; b = int(sys.argv[4]) if len(sys.argv) > 4 else None
        print(render(pasta, ver, a, b))
