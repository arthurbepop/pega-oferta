"""Efeitos opcionais em CPU, com a aritmética do motor NumPy."""

from functools import lru_cache

import numpy as np
from numba import config, njit, prange, set_num_threads


@njit(cache=True, parallel=True)
def acabamento(img, mul, grao):
    saida = np.empty_like(img)
    for y in prange(img.shape[0]):
        for x in range(img.shape[1]):
            for c in range(3):
                v = np.float32(img[y, x, c]) * mul[y, x, 0] + grao[y, x, 0]
                saida[y, x, c] = min(np.float32(255), max(np.float32(0), v))
    return saida


@njit(cache=True, parallel=True)
def misturar(img, textura, intensidade, tom):
    saida = np.empty_like(img)
    branco = np.float32(255)
    for y in prange(img.shape[0]):
        for x in range(img.shape[1]):
            for c in range(3):
                luz = np.float32(textura[y, x, c]) * intensidade * tom[c]
                inv = branco - np.float32(img[y, x, c])
                saida[y, x, c] = branco - inv * (branco - luz) / branco
    return saida


@njit(cache=True, parallel=True)
def sobrepor(fundo, rgba, opacidade):
    for y in prange(fundo.shape[0]):
        for x in range(fundo.shape[1]):
            a = np.float32(rgba[y, x, 3]) / np.float32(255) * opacidade
            if a == 0:
                continue
            for c in range(3):
                v = np.float32(fundo[y, x, c]) * (np.float32(1) - a)
                fundo[y, x, c] = v + np.float32(rgba[y, x, 2 - c]) * a


@njit(cache=True, parallel=True)
def escurecer(img, fator):
    for y in prange(img.shape[0]):
        for x in range(img.shape[1]):
            for c in range(3):
                img[y, x, c] = img[y, x, c] * fator[y]


def paste(dst, rgba, x, y, alpha=1.0):
    if alpha <= 0.003:
        return dst
    pixels = np.asarray(rgba)
    x, y = round(x), round(y)
    esquerda, topo = max(0, x), max(0, y)
    direita = min(dst.shape[1], x + pixels.shape[1])
    base = min(dst.shape[0], y + pixels.shape[0])
    if direita > esquerda and base > topo:
        recorte = pixels[topo - y : base - y, esquerda - x : direita - x]
        if recorte.ndim != 3 or recorte.shape[2] != 4 or dst.shape[2] != 3:
            raise ValueError("Esperava RGBA sobre BGR")
        sobrepor(dst[topo:base, esquerda:direita], recorte, np.float32(alpha))
    return dst


def fundo_texto(img, y0, y1, a=0.55):
    fator = 1 - np.sin(np.linspace(0, 1, y1 - y0) * np.pi) * a
    escurecer(img[y0:y1], fator)


def screen(dst, ov, amt, tint=(1, 1, 1)):
    cor = np.asarray(tint, dtype=np.float32)
    if dst.shape != ov.shape or dst.ndim != 3 or dst.shape[2] != 3 or cor.shape != (3,):
        raise ValueError("Dimensões incompatíveis na textura")
    return misturar(dst, ov, np.float32(amt), cor)


@njit(cache=True, parallel=True)
def iluminar(pixels, luz, fator):
    altura, largura = pixels.shape[:2]
    produto = np.empty_like(pixels)
    reflexo = np.empty_like(pixels)
    for y in prange(altura):
        ry = altura - 1 - y
        for x in range(largura):
            for c in range(3):
                tom = 255 if c == 0 else (210 if c == 1 else 150)
                v = float(pixels[y, x, c]) + luz[y, x] * tom * 0.5
                produto[y, x, c] = np.float32(min(v, 255.0))
                reflexo[ry, x, c] = produto[y, x, c]
            produto[y, x, 3] = pixels[y, x, 3]
            reflexo[ry, x, 3] = np.float32(pixels[y, x, 3] * fator[ry])
    return produto, reflexo


def frasco(dst, im, cx, cy, esc, t, brilho=True, alpha=1.0):
    from PIL import Image

    w, h = int(im.width * esc), int(im.height * esc)
    pixels = np.asarray(im.resize((w, h), Image.LANCZOS))
    if pixels.shape != (h, w, 4):
        raise ValueError("Produto deve ser RGBA")
    if brilho:
        pos = ((t * 0.35) % 1.6 - 0.3) * (w + h)
        faixa = np.arange(w)[None, :] + np.arange(h)[:, None] * 0.55
        luz = np.exp(-(((faixa - pos) / (w * 0.09)) ** 2))
    else:
        luz = np.zeros((h, w))
    produto, reflexo = iluminar(pixels, luz, np.linspace(0.22, 0, h))
    paste(dst, reflexo, cx - w / 2, cy + h / 2 + 6, alpha)
    paste(dst, produto, cx - w / 2, cy - h / 2, alpha)


def configurar(motor):
    set_num_threads(min(2, config.NUMBA_NUM_THREADS))
    motor.fnt = lru_cache(maxsize=32)(motor.fnt)

    def finish(img, f):
        if img.shape != (motor.H, motor.W, 3):
            raise ValueError("Dimensões incompatíveis no acabamento")
        return acabamento(img, motor.MUL, motor.GRAIN[f % len(motor.GRAIN)])

    motor.finish = finish
    motor.screen = screen
    motor.paste = paste
    motor.fundo_texto = fundo_texto
    motor.frasco = frasco
