"""Verificacao factual do minidoc: cada afirmacao do roteiro guarda url, trecho literal, data da consulta e resultado.

comprovado     = o trecho esta na pagina da fonte (comparacao normalizada, com tolerancia pequena)
nao_localizado = o trecho nao foi achado (pagina fora do ar, texto mudou, bloqueio). nao prova erro.
contradito     = so por nova conferencia com trecho contrario da fonte (marcado pelo corretor), nunca por busca vazia
Afirmacao sem "comprovado" fica bloqueada: o roteiro so passa com todas comprovadas.
"""
import datetime as dt, difflib, html, json, re, unicodedata, urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
_cache = {}


def norm(t):
    t = unicodedata.normalize("NFKD", html.unescape(t)).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"[“”\"'‘’«»]", "", t)
    return re.sub(r"[^a-z0-9%$., ]+", " ", re.sub(r"\s+", " ", t)).strip()


def texto_da_pagina(url):
    if url not in _cache:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9"})
        bruto = urllib.request.urlopen(req, timeout=40).read().decode("utf8", "ignore")
        bruto = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", bruto)
        _cache[url] = norm(re.sub(r"(?s)<[^>]+>", " ", bruto))
    return _cache[url]


def achar(trecho, pagina):
    t = norm(trecho)
    if not t: return 0.0
    if t in pagina: return 1.0
    pal, tp = pagina.split(), t.split(); n = len(tp); melhor = 0.0
    ancora = tp[0]
    for i, w in enumerate(pal):
        if w != ancora and not (len(tp) > 1 and w == tp[1]): continue
        r = difflib.SequenceMatcher(None, tp, pal[i:i + n + 3]).ratio(); melhor = max(melhor, r)
        if melhor >= 0.97: break
    return melhor


def verificar(fatos):
    out = []
    for f in fatos:
        r = {**f, "data_consulta": dt.datetime.now().isoformat(timespec="seconds")}
        if f.get("resultado") == "contradito":
            out.append(r); continue
        try:
            s = achar(f.get("trecho", ""), texto_da_pagina(f["fonte_url"]))
            r["similaridade"] = round(s, 3)
            r["resultado"] = "comprovado" if s >= 0.88 else "nao_localizado"
        except Exception as e:
            r["resultado"] = "nao_localizado"; r["erro"] = str(e)[:200]
        out.append(r)
    return out


def bloqueadas(verif): return [v for v in verif if v["resultado"] != "comprovado"]


if __name__ == "__main__":
    import sys
    fatos = json.load(open(sys.argv[1], encoding="utf8"))
    print(json.dumps(verificar(fatos.get("fatos", fatos)), ensure_ascii=False, indent=1))
