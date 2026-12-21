"""Linha de producao autonoma do minidoc do dois pila (roda no PC, sem conversa com o claude).

pauta -> verificacao + roteiro + storyboard (agy) -> voz (ElevenLabs) -> b-roll (pexels/biblioteca) -> fotos
-> trilha e efeitos (biblioteca) -> render (motor.py) -> mixagem (ffmpeg) -> qa tecnico -> revisor independente
(agy assistindo o MP4) -> ate 2 rodadas de correcao -> previa aprovada (ou descartada).

uso:
  python produzir.py descobrir                 # o agy acha a pauta e produz
  python produzir.py pauta caminho/pauta.json  # produz a partir de uma pauta pronta
Travas: orcamento de creditos ElevenLabs (dados/biblioteca-audiovisual/orcamento.json), no maximo 2 correcoes,
pauta repetida bloqueada (historico), nada e publicado daqui (so previa).
"""
import base64, datetime as dt, hashlib, json, os, re, shutil, subprocess, sys, urllib.parse, urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
REPO = AQUI.parent.parent
BIB = Path(os.environ.get("BIBLIOTECA_AV", REPO / "dados" / "biblioteca-audiovisual"))
SAIDA = REPO / "dados" / "minidoc"
MAX_CORRECOES = 2
NOTA_MINIMA = 8.0
sys.path.insert(0, str(AQUI))
import revisor  # noqa: E402


def env(k, padrao=""):
    if os.environ.get(k): return os.environ[k].strip()
    for arq in (REPO / ".env", REPO / ".env.local"):
        if arq.exists():
            for l in arq.read_text(encoding="utf8").splitlines():
                if l.startswith(k + "="): return l.split("=", 1)[1].strip().strip('"')
    return padrao


def log(pasta, msg):
    linha = f"{dt.datetime.now():%H:%M:%S} {msg}"; print(linha, flush=True)
    with open(Path(pasta) / "registro.log", "a", encoding="utf8") as f: f.write(linha + "\n")


class SemSaldo(Exception): pass


def gastar(creditos, motivo):
    arq = BIB / "orcamento.json"
    o = json.loads(arq.read_text(encoding="utf8")) if arq.exists() else {"limite_creditos": 4000, "gasto": 0, "lancamentos": []}
    if o["gasto"] + creditos > o["limite_creditos"]:
        raise SemSaldo(f"orcamento: {o['gasto']}+{creditos} passa do limite {o['limite_creditos']}")
    o["gasto"] += creditos; o["lancamentos"].append({"em": dt.datetime.now().isoformat(timespec="seconds"), "creditos": creditos, "motivo": motivo})
    arq.write_text(json.dumps(o, ensure_ascii=False, indent=1), encoding="utf8")


# ---------- agy (Antigravity CLI) ----------
def agy_json(prompt, schema, cwd=REPO, minutos=15):
    """agy roda na pasta da producao (nao no repo) e so le a biblia: contencao contra edicao acidental."""
    cmd = [revisor.agy(), "--mode", "auto", "--add-dir", str(REPO / "docs" / "audiovisual"), "--print-timeout", f"{minutos}m",
           "--output-format", "json", "--json-schema", str(schema), "-p", prompt]
    p = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, encoding="utf8", timeout=minutos * 60 + 120, creationflags=FLAGS)
    bruto = p.stdout[p.stdout.find("{"):] if "{" in p.stdout else ""
    try:
        d = json.loads(bruto)
    except json.JSONDecodeError:
        raise RuntimeError(f"agy sem json (saida {p.returncode}): {(p.stderr or p.stdout)[-600:]}")
    if d.get("status") == "ERROR": raise RuntimeError(f"agy: {d.get('error')}")
    return d.get("structured_output") or json.loads(d["response"])


def descobrir(historico, tema, pasta):
    prompt = (AQUI / "roteirista" / "descobrir.md").read_text(encoding="utf8").replace("{TEMA}", tema or "livre") + \
        "\n\nJá produzidas (não repetir):\n" + "\n".join(historico[-30:])
    return agy_json(prompt, AQUI / "roteirista" / "pauta.schema.json", cwd=pasta, minutos=12)


def normal(t): return [w for w in re.sub(r"[^\wà-ú ]", " ", re.sub(r"\[[^\]]*\]", " ", t.lower())).split() if w]


def normalizar_roteiro(r):
    """Conserta confusoes comuns do roteirista antes de validar: "foto" so existe para foto do produto;
    foto com busca vira b-roll; contador de ano sem anos vira manchete."""
    for c in r.get("cenas", []):
        if c["tipo"] == "foto" and c.get("foto") not in ("produto", "produto_cena"):
            if c.get("busca") or c.get("foto"): c["busca"] = c.get("busca") or c.get("foto"); c["tipo"] = "broll"; c.pop("foto", None)
            else: c["foto"] = "produto"
        if c["tipo"] == "ano" and not (c.get("ano_de") and c.get("ano_para")): c["tipo"] = "manchete"
        if c["tipo"] == "manchete" and not c.get("texto_tela"): c["tipo"] = "broll" if c.get("busca") else "foto"; c.setdefault("foto", "produto")
    return r


def validar_roteiro(r):
    normalizar_roteiro(r)
    erros = []; nar = normal(r["narracao"]); n = len(nar)
    if not 130 <= n <= 210: erros.append(f"narracao com {n} palavras (alvo 150 a 190)")
    if len([f for f in r["fatos"] if f.get("fonte_url", "").startswith("http") and f.get("trecho")]) < 2: erros.append("menos de 2 fatos com fonte e trecho")
    texto = " ".join(nar)
    for c in r["cenas"]:
        a = " ".join(normal(c["ancora"]))
        if a not in texto: erros.append(f"ancora fora da narracao: {c['ancora']!r}")
        if c["tipo"] == "broll" and not c.get("busca"): erros.append("broll sem busca")
    if len(r["cenas"]) < 12: erros.append(f"so {len(r['cenas'])} cenas (minimo 12)")
    return erros


def escrever_roteiro(pauta, pasta, correcao=None):
    prompt = (AQUI / "roteirista" / "prompt.md").read_text(encoding="utf8") + "\n" + json.dumps(pauta, ensure_ascii=False, indent=1)
    if correcao: prompt += "\n\nCORREÇÃO: refaça o roteiro abaixo resolvendo SÓ estes pontos, sem mexer no que funciona:\n" + correcao
    for tentativa in range(2):
        r = agy_json(prompt, AQUI / "roteirista" / "schema.json", cwd=pasta, minutos=15)
        erros = validar_roteiro(r)
        if not erros: return r
        log(pasta, f"roteiro invalido ({'; '.join(erros)}), pedindo de novo")
        prompt += "\n\nSeu roteiro anterior falhou na validação: " + "; ".join(erros) + ". Corrija."
    raise RuntimeError("roteiro invalido duas vezes: " + "; ".join(erros))


# ---------- voz ----------
PRONUNCIA = {r"\bcaves?\b": "adega", r"\b1 million\b": "uan milion"}


def tts(texto, pasta, nome):
    for padrao, troca in PRONUNCIA.items(): texto = re.sub(padrao, troca, texto, flags=re.I)
    cache = BIB / "voz-cache"; cache.mkdir(parents=True, exist_ok=True)
    voz = env("ELEVENLABS_VOICE_CELINA"); modelo = env("ELEVENLABS_MODEL_ID", "eleven_v4")
    h = hashlib.sha1(f"{voz}|{modelo}|{texto}".encode()).hexdigest()[:16]
    if not (cache / f"{h}.json").exists():
        gastar(len(texto), f"voz {nome}")
        req = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{voz}/with-timestamps?output_format=mp3_44100_128",
                                     data=json.dumps({"text": texto, "model_id": modelo}).encode(),
                                     headers={"xi-api-key": env("ELEVENLABS_API_KEY"), "Content-Type": "application/json"})
        d = json.loads(urllib.request.urlopen(req, timeout=180).read())
        (cache / f"{h}.mp3").write_bytes(base64.b64decode(d["audio_base64"]))
        (cache / f"{h}.json").write_text(json.dumps(d.get("alignment") or d.get("normalized_alignment")), encoding="utf8")
    shutil.copy(cache / f"{h}.mp3", Path(pasta) / f"{nome}.mp3")
    al = json.loads((cache / f"{h}.json").read_text(encoding="utf8"))
    palavras, cur, ini, fim, tag = [], "", None, None, 0
    for ch, s, e in zip(al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]):
        if ch == "[": tag += 1
        if tag: 
            if ch == "]": tag -= 1
            continue
        if ch.isspace():
            if cur: palavras.append([cur, ini, fim]); cur = ""
            continue
        if not cur: ini = s
        cur += ch; fim = e
    if cur: palavras.append([cur, ini, fim])
    return palavras


def duracao(arq):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(arq)], capture_output=True, text=True).stdout.strip() or 0)


def vozes(r, pauta, pasta):
    pal = tts(r["narracao"], pasta, "voz_narracao"); d0 = duracao(Path(pasta) / "voz_narracao.mp3")
    produto = pauta.get("produto_curto", "")
    ctas = {"ig": f"e se quiser {produto} sem pagar a mais: o preço conferido tá no {pauta['grupo']} do dois pila. entra de graça, o link tá na bio.",
            "tt": f"e se quiser {produto} sem pagar a mais: o preço conferido tá no {pauta['grupo']} do dois pila. digita aí: dois pila ponto me."}
    for rede, txt in ctas.items():
        pc = tts(re.sub(r"\s+", " ", txt), pasta, f"voz_cta_{rede}"); gap = 0.35
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(Path(pasta) / "voz_narracao.mp3"), "-i", str(Path(pasta) / f"voz_cta_{rede}.mp3"),
                        "-filter_complex", f"[0:a]apad=pad_dur={gap}[a];[a][1:a]concat=n=2:v=0:a=1[o]", "-map", "[o]", "-c:a", "libmp3lame", "-b:a", "160k",
                        str(Path(pasta) / f"voz_{rede}.mp3")], check=True)
        (Path(pasta) / f"palavras_{rede}.json").write_text(json.dumps(pal + [[w, s + d0 + gap, e + d0 + gap, "cta"] for w, s, e in pc], ensure_ascii=False), encoding="utf8")


# ---------- imagens ----------
def baixar(url, destino):
    import gzip, zlib
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Accept-Encoding": "identity", "Accept": "*/*"})
    resp = urllib.request.urlopen(req, timeout=120); dados = resp.read(); enc = (resp.headers.get("Content-Encoding") or "").lower()
    if enc == "gzip" or dados[:2] == b"\x1f\x8b": dados = gzip.decompress(dados)
    elif enc == "deflate": dados = zlib.decompress(dados)
    elif enc == "br":
        try:
            import brotli; dados = brotli.decompress(dados)
        except ImportError: raise RuntimeError("resposta em brotli sem modulo brotli")
    Path(destino).write_bytes(dados)


def indice():
    return json.loads((BIB / "indice.json").read_text(encoding="utf8"))


def salvar_indice(i): (BIB / "indice.json").write_text(json.dumps(i, ensure_ascii=False, indent=1), encoding="utf8")


def pexels(busca, usados):
    chave = env("PEXELS_API_KEY")
    if not chave: return None
    for ori in ("portrait", "landscape"):
        req = urllib.request.Request(f"https://api.pexels.com/videos/search?query={urllib.parse.quote(busca)}&orientation={ori}&per_page=15&size=medium",
                                     headers={"Authorization": chave})
        for v in json.loads(urllib.request.urlopen(req, timeout=30).read()).get("videos", []):
            if f"pexels-{v['id']}" in usados or v.get("duration", 0) < 4: continue
            fs = sorted([f for f in v["video_files"] if f.get("height") and f["file_type"] == "video/mp4" and min(f["width"], f["height"]) >= 1080],
                        key=lambda f: f["width"] * f["height"])
            if fs: return {"id": f"pexels-{v['id']}", "url": fs[0]["link"], "autor": v.get("user", {}).get("name", ""), "pagina": v.get("url", "")}
    return None


def pixabay(busca, usados):
    """Banco gratuito com licenca comercial sem atribuicao obrigatoria (chave gratis em pixabay.com/api/docs)."""
    chave = env("PIXABAY_API_KEY")
    if not chave: return None
    url = f"https://pixabay.com/api/videos/?key={chave}&q={urllib.parse.quote(busca)}&per_page=20&safesearch=true"
    for v in json.loads(urllib.request.urlopen(url, timeout=30).read()).get("hits", []):
        if f"pixabay-{v['id']}" in usados or v.get("duration", 0) < 4: continue
        for tam in ("large", "medium"):
            f = v.get("videos", {}).get(tam) or {}
            if f.get("url") and min(f.get("width", 0), f.get("height", 0)) >= 1080:
                return {"id": f"pixabay-{v['id']}", "url": f["url"], "autor": v.get("user", ""), "pagina": v.get("pageURL", ""), "tags_fonte": v.get("tags", "")}
    return None


def buscar_video(busca, usados):
    for fonte in (pexels, pixabay):
        try:
            achado = fonte(busca, usados)
        except Exception:
            achado = None
        if achado: return achado
    return None


def broll(r, pasta, cenas):
    idx = indice(); usados = {u for it in idx["itens"] for u in [it["id"]]}
    nesta, trocas = set(), []
    (Path(pasta) / "broll").mkdir(exist_ok=True)
    for i, c in enumerate(cenas):
        if c.get("tipo") != "broll": continue
        dur = max(1.5, c["t1"] - c["t0"]) + 0.6; src = None
        achado = buscar_video(c["busca"], {x.split("/")[-1] for x in usados} | nesta)
        if achado:
            src = BIB / "broll" / f"{achado['id']}.mp4"
            if not src.exists(): baixar(achado["url"], src)
            idx["itens"].append({"id": f"broll/{achado['id']}", "tipo": "broll", "arquivo": f"broll/{achado['id']}.mp4", "tags": (c["busca"] + " " + achado.get("tags_fonte", "")).replace(",", " "), "origem": achado["id"].split("-")[0],
                                 "licenca": "pixabay content license" if achado["id"].startswith("pixabay") else "pexels license", "busca_pt": c["ancora"], "autor": achado["autor"], "pagina": achado["pagina"], "custo_creditos": 0, "usos": [pasta.name]})
            nesta.add(achado["id"])
        else:  # biblioteca: maior sobreposicao de palavras da busca com as tags, evitando repetir
            q = set(c["busca"].lower().split())
            cand = [it for it in idx["itens"] if it["tipo"] == "broll" and not it.get("nota", "").startswith(("tem letreiros", "prateleira")) and it["id"] not in nesta]
            melhor = max(cand, key=lambda it: (len(q & set(it["tags"].split())), -len(it.get("usos", [])))) if cand else None
            if melhor and len(q & set(melhor["tags"].split())) >= max(1, len(q) // 2):
                src = BIB / melhor["arquivo"]; nesta.add(melhor["id"]); melhor.setdefault("usos", []).append(pasta.name)
            else:  # nunca preencher com imagem sem relacao: vira cena do produto (foto oficial)
                trocas.append(i); log(pasta, f"cena {i}: sem b-roll relacionado a {c['busca']!r}, virou foto do produto")
        if src:
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-t", f"{dur:.2f}", "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
                            "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", str(Path(pasta) / "broll" / f"{i}.mp4")], check=True)
    salvar_indice(idx)
    return trocas


def fotos(pauta, pasta):
    f = Path(pasta) / "fotos"; (f / "produtos").mkdir(parents=True, exist_ok=True)
    from PIL import Image
    for k, item in enumerate(pauta.get("fotos", [])):
        tmp = f / f"_tmp{k}"
        try:
            baixar(item["url"], tmp); im = Image.open(tmp).convert("RGB")
        except Exception as e:  # foto ruim nao derruba a producao: pula para a proxima
            log(pasta, f"foto {item.get('nome')} ignorada: {e}"); continue
        if not (f / "produto.png").exists(): im.save(f / "produto.png")
        if item.get("nome"): im.save(f / "produtos" / f"{k + 1}_{re.sub(r'[^a-z0-9]+', '-', item['nome'].lower())}.png")
        tmp.unlink()


# ---------- render e mixagem ----------
FLAGS = (0x08000000 | 0x00000200) if os.name == "nt" else 0  # sem console e grupo proprio: ctrl+c/fechamento de console nao mata o render


def mixar(pasta, rede, cenas, total, destino=None):
    P = Path(pasta); trilha = BIB / "trilhas" / "documental-escuro.mp3"
    ins = ["-i", f"video_{rede}.mp4", "-i", f"voz_{rede}.mp3", "-stream_loop", "-1", "-i", str(trilha)]
    fx, n = [], 3
    for c in cenas:
        e = c.get("efeito")
        if e and e != "nenhum":
            arq = next((x for x in (BIB / "efeitos").glob(f"{e}*.mp3")), None) or (BIB / "efeitos" / "whoosh.mp3")
            ins += ["-i", str(arq)]; fx.append(f"[{n}:a]adelay={int(c['t0'] * 1000)}|{int(c['t0'] * 1000)},volume=0.3[f{n}]"); n += 1
    ins += ["-i", str(BIB / "efeitos" / "assinatura.mp3")]; fx.append(f"[{n}:a]adelay={int((total - 1.6) * 1000)}|{int((total - 1.6) * 1000)},volume=0.6[f{n}]"); n += 1
    # A voz acaba antes da assinatura. Mantenha o sinal de controle até o fim
    # do fade para o compressor não cortar a música no último pacote da voz.
    # Reservamos 0,2 dB para os picos introduzidos pela codificação AAC.
    flt = (f"[1:a]aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur={total},atrim=0:{total},asplit=2[v][sc];"
           f"[2:a]atrim=0:{total},afade=t=out:st={total - 2.2}:d=2.2,volume=0.32,aformat=sample_fmts=fltp:channel_layouts=stereo[m];"
           f"[m][sc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=350[md];" + ";".join(fx) + ";"
           "[v][md]" + "".join(f"[f{k}]" for k in range(3, n))
           + f"amix=inputs={2 + n - 3}:normalize=0:duration=first,loudnorm=I=-14:TP=-1.7:LRA=11[a]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", flt, "-map", "0:v", "-map", "[a]", "-t", f"{total}",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", destino or f"final_{rede}.mp4"], cwd=str(P), check=True)


# ---------- render por rede com retomada ----------
REDES = ("ig", "tt")
MANIFESTO = "manifesto_render.json"


def sha256_arquivo(arq, bloco=1 << 20):
    h = hashlib.sha256()
    with open(arq, "rb") as f:
        for b in iter(lambda: f.read(bloco), b""): h.update(b)
    return h.hexdigest()


def _somar(h, rotulo, arqs, base):
    """Soma nome relativo + sha256 de cada arquivo existente, em ordem estavel."""
    for a in sorted({Path(x) for x in arqs}, key=lambda x: str(x).lower()):
        if not a.is_file(): continue
        try: nome = a.relative_to(base).as_posix()
        except ValueError: nome = a.name
        h.update(f"{rotulo}:{nome}:{sha256_arquivo(a)}\n".encode())


def hash_insumos_video(pasta, rede):
    """Tudo que muda o video mudo de uma rede: motor, efeitos, render_redes, fontes, ativos (b-roll, fotos), roteiro, voz e palavras."""
    P = Path(pasta); h = hashlib.sha256(f"video|{rede}\n".encode())
    codigo = [AQUI / "motor.py", AQUI / "render_redes.py", *AQUI.glob("efeitos*.py")]
    _somar(h, "codigo", codigo, AQUI)
    _somar(h, "fontes", (AQUI / "fontes").glob("*"), AQUI)
    _somar(h, "texturas", [BIB / "texturas" / f"{nome}.mp4" for nome in ("smoke", "dust")], BIB)
    _somar(h, "marca", [BIB.parent.parent / "public" / "marca-dagua" / "avatar.png"], BIB.parent.parent)
    _somar(h, "ativos", [*(P / "broll").glob("*"), *(P / "fotos").rglob("*")], P)
    if (P / "roteiro.json").is_file():  # campos internos (_duracao etc.) sao gravados depois do render: nao contam
        rot = json.loads((P / "roteiro.json").read_text(encoding="utf8"))
        h.update(("roteiro:" + json.dumps({k: v for k, v in rot.items() if not k.startswith("_")}, ensure_ascii=False, sort_keys=True) + "\n").encode())
    _somar(h, "texto", [P / f"voz_{rede}.mp3", P / f"palavras_{rede}.json"], P)
    return h.hexdigest()


def hash_insumos_mix(pasta, rede, video_sha, cenas, total):
    """Tudo que muda o final mixado: video mudo, voz, trilha, efeitos sonoros e o proprio codigo da mixagem."""
    import inspect
    P = Path(pasta); h = hashlib.sha256(f"mix|{rede}|{video_sha}\n".encode())
    h.update(hashlib.sha256(inspect.getsource(mixar).encode()).hexdigest().encode())
    efeitos = [(c.get("efeito"), c["t0"]) for c in cenas if c.get("efeito")]
    h.update(json.dumps([total, efeitos]).encode())
    _somar(h, "voz", [P / f"voz_{rede}.mp3"], P)
    _somar(h, "trilhas", [BIB / "trilhas" / "documental-escuro.mp3", *(BIB / "efeitos").glob("*.mp3")], BIB)
    return h.hexdigest()


def _ler_manifesto(arquivo):
    try:
        dados = json.loads(arquivo.read_text(encoding="utf8"))
    except (FileNotFoundError, ValueError):
        return {}
    if not isinstance(dados, dict):
        return {}
    return {r: dados[r] for r in REDES if isinstance(dados.get(r), dict)}


def _salvar_manifesto(pasta, man):
    arquivo = pasta / MANIFESTO
    tmp = arquivo.with_suffix(".tmp")
    tmp.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf8")
    os.replace(tmp, arquivo)


def _confere(arquivo, sha):
    return (bool(sha) and arquivo.is_file() and not arquivo.is_symlink()
            and arquivo.stat().st_size > 0 and sha256_arquivo(arquivo) == sha)


def _falha_render(erro, modo=""):
    return {"ok": False, "caminho": "", "sha256": "", "erro": erro, "modo": modo}


def _gerar_pendentes(pasta, man, pendentes, modo, gerar):
    if gerar is None:
        from render_redes import gerar
    log(pasta, f"render: gerando {list(pendentes)} (modo {modo})")
    insumos = {"pasta": str(pasta), "sha256": pendentes}
    try:
        out = gerar(insumos, list(pendentes), str(pasta), modo=modo) or {}
    except Exception as exc:
        out = {r: _falha_render(f"gerar: {exc}"[-400:]) for r in pendentes}

    falhas = {}
    for r, hash_entrada in pendentes.items():
        item = out.get(r) or _falha_render("sem retorno para a rede")
        esperado = pasta / f"video_{r}.mp4"
        caminho = Path(item.get("caminho") or "")
        if (item.get("ok") and caminho.resolve() == esperado.resolve()
                and _confere(esperado, item.get("sha256"))):
            man[r] = {"insumos": hash_entrada, "video_sha": item["sha256"], "modo": item.get("modo") or modo,
                      "backend": item.get("backend", ""), "avisos": item.get("avisos", [])}
            for aviso in man[r]["avisos"]:
                log(pasta, f"render {r}: {aviso}")
        else:
            man.pop(r, None)
            erro = item.get("erro") or "video invalido (caminho ou sha256 nao conferem)"
            falhas[r] = _falha_render(erro, item.get("modo") or "")
        _salvar_manifesto(pasta, man)
    return falhas


def _finalizar_rede(pasta, rede, man, cenas, total, mix):
    entrada = man[rede]
    modo = entrada.get("modo", "")
    final = pasta / f"final_{rede}.mp4"
    parcial = pasta / f"final_{rede}.parcial.mp4"
    try:
        h_mix = hash_insumos_mix(pasta, rede, entrada["video_sha"], cenas, total)
        if entrada.get("mix") != h_mix or not _confere(final, entrada.get("final_sha")):
            parcial.unlink(missing_ok=True)
            mix(pasta, rede, cenas, total, destino=parcial.name)
            if not parcial.is_file() or parcial.stat().st_size == 0:
                raise RuntimeError("mixagem nao gerou arquivo")
            sha = sha256_arquivo(parcial)
            os.replace(parcial, final)
            entrada.update(mix=h_mix, final_sha=sha)
            _salvar_manifesto(pasta, man)
        return {"ok": True, "caminho": str(final), "sha256": entrada["final_sha"], "erro": "", "modo": modo}
    except Exception as exc:
        parcial.unlink(missing_ok=True)
        entrada.pop("mix", None)
        entrada.pop("final_sha", None)
        _salvar_manifesto(pasta, man)
        return _falha_render(f"mixagem: {exc}"[-400:], modo)


def renderizar_redes(pasta, cenas_total, modo=None, gerar=None, mix=None):
    """Retoma vídeo mudo e mixagem de cada rede a partir de arquivos validados."""
    pasta = Path(pasta)
    modo = modo or env("MINIDOC_RENDER_MODO", "auto")
    if not cenas_total or any(r not in REDES for r in cenas_total):
        raise ValueError("Rede inválida")
    man = _ler_manifesto(pasta / MANIFESTO)
    pendentes = {}
    for r in cenas_total:
        entrada = man.get(r, {})
        sha = hash_insumos_video(pasta, r)
        if entrada.get("insumos") != sha or not _confere(pasta / f"video_{r}.mp4", entrada.get("video_sha")):
            pendentes[r] = sha

    res = _gerar_pendentes(pasta, man, pendentes, modo, gerar) if pendentes else {}
    for r, (cenas, total) in cenas_total.items():
        if r not in res:
            res[r] = _finalizar_rede(pasta, r, man, cenas, total, mix or mixar)
    log(pasta, "render: " + ", ".join(f"{r} {'ok' if x['ok'] else 'FALHOU'} ({x['modo'] or '-'})" for r, x in res.items()))
    return res


def qa_tecnico(arq, total):
    graves = []
    d = duracao(arq)
    if abs(d - total) > 0.5: graves.append(f"duracao {d:.1f}s (esperado {total:.1f}s)")
    if Path(arq).stat().st_size < 3_000_000: graves.append("arquivo pequeno demais")
    o = subprocess.run(["ffmpeg", "-nostats", "-i", str(arq), "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", o)
    if m and not -15.5 <= float(m[-1]) <= -12.5: graves.append(f"volume {m[-1]} LUFS (alvo -14)")
    return graves


def saldo_do_video(pasta):
    arq = BIB / "orcamento.json"; o = json.loads(arq.read_text(encoding="utf8")) if arq.exists() else {"limite_creditos": 0, "gasto": 0}
    return min(TETO_VIDEO - custo_da_pasta(pasta), o["limite_creditos"] - o["gasto"])


def corrigir(r, rev, pauta, pasta):
    """O agy avalia os eliminatorios contra os fatos (procedente ou falso positivo) e reescreve so o necessario.
    Sem saldo para regravar a narracao, a correcao mexe so em cenas, buscas e textos de tela."""
    sem_voz = saldo_do_video(pasta) < len(r["narracao"]) + 300
    prompt = (AQUI / "roteirista" / "corretor.md").read_text(encoding="utf8") + \
        ("\n\nORÇAMENTO: não há créditos para regravar a voz. NÃO mude a narração nem as âncoras; corrija só cenas, buscas, textos de tela e etiquetas." if sem_voz else "") + \
        "\n\nROTEIRO ATUAL:\n" + json.dumps(r, ensure_ascii=False) + \
        "\n\nREVISÃO INDEPENDENTE:\n" + json.dumps({k: rev[k] for k in ("nota_final", "eliminatorios", "problemas")}, ensure_ascii=False) + \
        "\n\nPAUTA:\n" + json.dumps(pauta, ensure_ascii=False)
    out = agy_json(prompt, AQUI / "roteirista" / "corretor.schema.json", cwd=pasta, minutos=15)
    novo = out["roteiro"]
    if sem_voz and novo["narracao"] != r["narracao"]:
        log(pasta, "correcao mudou a narracao sem saldo: mantendo a narracao anterior")
        novo["narracao"] = r["narracao"]
    erros = validar_roteiro(novo)
    if erros: raise RuntimeError("correcao invalida: " + "; ".join(erros))
    return novo, out


class Estado:
    """Progresso persistente por producao: cada etapa concluida fica marcada; depois de queda ou reinicio do PC
    a producao continua de onde parou (e as vozes ja pagas vem do cache)."""
    def __init__(s, pasta): s.arq = Path(pasta) / "progresso.json"; s.d = json.loads(s.arq.read_text(encoding="utf8")) if s.arq.exists() else {"feito": {}}
    def feito(s, k): return k in s.d["feito"]
    def marcar(s, k, v=True): s.d["feito"][k] = v; s.salvar()
    def __getitem__(s, k): return s.d.get(k)
    def __setitem__(s, k, v): s.d[k] = v; s.salvar()
    def salvar(s):
        tmp = s.arq.with_suffix(".tmp"); tmp.write_text(json.dumps(s.d, ensure_ascii=False, indent=1), encoding="utf8"); os.replace(tmp, s.arq)


def conferir_fatos(r, pasta):
    """Confere cada afirmacao na pagina da fonte. Nao localizado = nova conferencia pelo agy (nao e erro).
    Devolve (fatos_verificados, afirmacoes_bloqueadas)."""
    import verificador
    ver = verificador.verificar(r["fatos"])
    pend = verificador.bloqueadas(ver)
    if pend:
        log(pasta, f"{len(pend)} afirmacao(oes) sem trecho localizado, reconferindo")
        prompt = (AQUI / "roteirista" / "reconferir.md").read_text(encoding="utf8") + "\n\n" + json.dumps([{k: p[k] for k in ("afirmacao", "fonte_url", "trecho")} for p in pend], ensure_ascii=False)
        try:
            novos = agy_json(prompt, AQUI / "roteirista" / "reconferir.schema.json", cwd=pasta, minutos=12)["fatos"]
        except Exception as e:
            novos = []; log(pasta, f"reconferencia falhou: {e}")
        ok = [n for n in novos if n["situacao"] == "ok"]
        contra = [{**n, "resultado": "contradito"} for n in novos if n["situacao"] == "contradito"]
        ver = [v for v in ver if v["resultado"] == "comprovado"] + verificador.verificar(ok) + contra + \
              [{**p, "resultado": "nao_localizado"} for p in pend if p["afirmacao"] not in {n["afirmacao"] for n in novos if n["situacao"] in ("ok", "contradito")}]
    (Path(pasta) / "fatos-verificados.json").write_text(json.dumps(ver, ensure_ascii=False, indent=1), encoding="utf8")
    return ver, verificador.bloqueadas(ver)


def checar_interpretacao(r, pasta):
    """Achar o trecho nao basta: o agy confere metrica, periodo, escopo e composicao do dado na fonte primaria.
    Devolve as afirmacoes com veredito diferente de ok (viram correcao do roteiro, ou bloqueio da previa)."""
    prompt = (AQUI / "roteirista" / "interpretacao.md").read_text(encoding="utf8") + "\n\n" + \
        json.dumps([{k: f[k] for k in ("afirmacao", "fonte_url", "trecho")} for f in r["fatos"]], ensure_ascii=False)
    itens = agy_json(prompt, AQUI / "roteirista" / "interpretacao.schema.json", cwd=pasta, minutos=12)["itens"]
    (Path(pasta) / "interpretacao.json").write_text(json.dumps(itens, ensure_ascii=False, indent=1), encoding="utf8")
    return [i for i in itens if i["veredito"] != "ok"]


def cobertura(r, pasta):
    """Antes de pagar a voz: quantas cenas de b-roll tem imagem relacionada (pexels ou biblioteca)."""
    idx = indice(); semimg = []
    for i, c in enumerate(r["cenas"]):
        if c["tipo"] != "broll": continue
        ok = False
        ok = buscar_video(c["busca"], set()) is not None
        if not ok:
            q = set(c["busca"].lower().split())
            ok = any(it["tipo"] == "broll" and len(q & set(it["tags"].split())) >= max(1, len(q) // 2) for it in idx["itens"])
        if not ok: semimg.append(i)
    total = sum(1 for c in r["cenas"] if c["tipo"] == "broll")
    return semimg, total


def registrar_aprendizado(pasta, pauta, r, rev, custo, estado):
    """Uma linha por video. Metrica que ainda nao existe fica null (desconhecida), nunca zero."""
    arq = SAIDA / "aprendizado.json"
    lst = json.loads(arq.read_text(encoding="utf8")) if arq.exists() else []
    lst = [x for x in lst if x["id"] != Path(pasta).name]
    lst.append({"id": Path(pasta).name, "tema": pauta.get("tema"), "formato": "minidoc", "titulo": pauta["titulo"],
                "gancho": " ".join(r["narracao"].split()[:14]), "duracao_s": r.get("_duracao"), "nota_revisor": rev.get("nota_final"),
                "criterios": {k: v["nota"] for k, v in (rev.get("criterios") or {}).items()}, "custo_creditos": custo, "estado": estado,
                "publicado_em": None, "visualizacoes": None, "retencao_media_s": None, "compartilhamentos": None, "comentarios": None,
                "cliques": None, "entradas_grupo": None})
    arq.write_text(json.dumps(lst, ensure_ascii=False, indent=1), encoding="utf8")


def custo_da_pasta(pasta):
    arq = BIB / "orcamento.json"
    if not arq.exists(): return 0
    o = json.loads(arq.read_text(encoding="utf8"))
    return sum(l["creditos"] for l in o["lancamentos"] if l.get("producao") == Path(pasta).name)


PRODUCAO_ATUAL = {"nome": None}
_gastar_orig = gastar
TETO_VIDEO = 1365  # creditos por video, somando correcoes (o limite do ciclo fica em orcamento.json)


def gastar(creditos, motivo):  # noqa: F811  (marca o lancamento com a producao, para o custo real por video)
    if PRODUCAO_ATUAL["nome"] and custo_da_pasta(SAIDA / PRODUCAO_ATUAL["nome"]) + creditos > TETO_VIDEO:
        raise SemSaldo(f"teto do video: {custo_da_pasta(SAIDA / PRODUCAO_ATUAL['nome'])}+{creditos} passa de {TETO_VIDEO} creditos")
    _gastar_orig(creditos, motivo)
    arq = BIB / "orcamento.json"; o = json.loads(arq.read_text(encoding="utf8"))
    o["lancamentos"][-1]["producao"] = PRODUCAO_ATUAL["nome"]; arq.write_text(json.dumps(o, ensure_ascii=False, indent=1), encoding="utf8")


def produzir(pauta, pasta, pulso=lambda etapa: None, falha_teste=None):
    import motor
    P = Path(pasta); P.mkdir(parents=True, exist_ok=True); PRODUCAO_ATUAL["nome"] = P.name
    E = Estado(P)
    (P / "pauta.json").write_text(json.dumps(pauta, ensure_ascii=False, indent=1), encoding="utf8")

    def etapa(nome):
        pulso(nome); log(P, f"etapa {nome}")
        if falha_teste and falha_teste == nome and not E.feito("falha_teste_usada"):
            E.marcar("falha_teste_usada"); raise RuntimeError(f"falha de teste injetada antes de {nome}")

    if not E.feito("roteiro"):
        etapa("roteiro")
        r = escrever_roteiro(pauta, P)
        r.update(grupo=pauta["grupo"], cta_titulo=pauta.get("cta_titulo", f"{pauta.get('produto_curto', '')} sem pagar a mais").strip())
        E["roteiro"] = r; E.marcar("roteiro")
    r = E["roteiro"]
    if not E.feito("fotos"):
        etapa("fotos"); fotos(pauta, P); E.marcar("fotos")

    rodada = E["rodada"] or 0
    while True:
        k = f"r{rodada}:"
        (P / "roteiro.json").write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf8")
        if not E.feito(k + "fatos"):
            etapa(k + "fatos")
            ver, bloq = conferir_fatos(r, P)
            if not bloq:
                for i in checar_interpretacao(r, P):
                    bloq.append({"afirmacao": i["afirmacao"], "resultado": f"{i['veredito']}: {i['motivo'][:200]} | sugestão: {i['sugestao']}"})
                if not bloq: E.marcar(k + "interpretacao")
            if bloq:
                E["tentativas_fatos"] = (E["tentativas_fatos"] or 0) + 1
                if E["tentativas_fatos"] > 2: raise RuntimeError(f"afirmacoes sem sustentacao: {[b['afirmacao'] for b in bloq]}")
                corr = "Estas afirmações não foram sustentadas pelas fontes (" + "; ".join(f"{b['afirmacao']!r}: {b['resultado']}" for b in bloq) + \
                       "). Tire-as da narração, troque por fato com trecho literal da fonte, ou use a sugestão do checador."
                novo = escrever_roteiro(pauta, P, correcao=corr + "\n" + json.dumps(r, ensure_ascii=False))
                novo.update(grupo=r["grupo"], cta_titulo=r["cta_titulo"]); r = novo; E["roteiro"] = r; continue
            E.marcar(k + "fatos")
        if not E.feito(k + "storyboard"):
            etapa(k + "storyboard")
            semimg, total = cobertura(r, P)
            if total and len(semimg) > total / 2:
                log(P, f"storyboard: {len(semimg)} de {total} cenas sem imagem, pedindo buscas novas antes de gravar a voz")
                prompt = (AQUI / "roteirista" / "buscas.md").read_text(encoding="utf8") + "\n" + json.dumps(
                    [{"indice": i, "fala": r["cenas"][i]["ancora"], "busca_atual": r["cenas"][i]["busca"]} for i in semimg], ensure_ascii=False)
                try:
                    for nv in agy_json(prompt, AQUI / "roteirista" / "buscas.schema.json", cwd=P, minutos=8)["cenas"]:
                        if 0 <= nv["indice"] < len(r["cenas"]) and r["cenas"][nv["indice"]]["tipo"] == "broll": r["cenas"][nv["indice"]]["busca"] = nv["busca"]
                except Exception as e:
                    log(P, f"buscas novas falharam: {e}")
                semimg2, _ = cobertura(r, P); log(P, f"storyboard: {len(semimg2)} de {total} ainda sem imagem (viram texto ou produto)")
                E["roteiro"] = r
            E.marcar(k + "storyboard")
        if not E.feito(k + "voz"): etapa(k + "voz"); vozes(r, pauta, P); E.marcar(k + "voz")
        if not E.feito(k + "broll"):
            etapa(k + "broll")
            trocas = broll(r, P, motor.Producao(P, "ig").cenas)
            n_prod = sum(1 for c in r["cenas"] if c["tipo"] == "foto")
            for i in trocas:  # sem imagem relacionada: no maximo 2 cenas de produto; o resto vira manchete (nunca imagem sem relacao)
                c = r["cenas"][i]
                if n_prod < 2: c.update(tipo="foto", foto="produto"); n_prod += 1
                else: c.update(tipo="manchete", texto_tela=c.get("texto_tela") or c.get("etiqueta") or " ".join(c["ancora"].split()[:5]))
            E["roteiro"] = r; (P / "roteiro.json").write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf8"); E.marcar(k + "broll")
        etapa(k + "render")  # sempre passa: o manifesto decide o que falta (video mudo e final de cada rede)
        prs = {rede: motor.Producao(P, rede) for rede in REDES}
        res = renderizar_redes(P, {rede: (pr.cenas, pr.total) for rede, pr in prs.items()})
        E[k + "render"] = res
        falhas = {rede: x["erro"] for rede, x in res.items() if not x["ok"]}
        if falhas: raise RuntimeError(f"render por rede falhou (exitos guardados no manifesto): {falhas}")
        r["_duracao"] = prs["ig"].total
        graves = [f"{rede}: {g}" for rede in REDES for g in qa_tecnico(P / f"final_{rede}.mp4", prs[rede].total)]
        versao = {rede: x["sha256"] for rede, x in res.items()}
        if E.d["feito"].get(k + "revisao") != versao or not (P / f"revisao_{rodada}.json").is_file():
            etapa(k + "revisao")
            fatos = "\n".join(f"- {f['afirmacao']} (fonte: {f['fonte_url']})" for f in r["fatos"])
            rev = revisor.revisar(P / "final_ig.mp4", fatos, r["narracao"])
            if rev.get("decisao") in ("falhou", "revisao_invalida"):
                log(P, f"revisao {rev.get('decisao')}, repetindo uma vez"); rev = revisor.revisar(P / "final_ig.mp4", fatos, r["narracao"])
            if rev.get("decisao") in ("falhou", "revisao_invalida"): raise RuntimeError(f"revisor indisponivel: {rev.get('erro')}")
            (P / f"revisao_{rodada}.json").write_text(json.dumps(rev, ensure_ascii=False, indent=1), encoding="utf8"); E.marcar(k + "revisao", versao)
        rev = json.loads((P / f"revisao_{rodada}.json").read_text(encoding="utf8"))
        log(P, f"rodada {rodada}: nota {rev.get('nota_final')} decisao {rev.get('decisao')} qa {graves}")
        aprovado = rev.get("decisao") in ("publicar", "publicar_referencia") and not graves
        if not aprovado and rev.get("decisao") == "conferir_eliminatorios" and rev["nota_final"] >= NOTA_MINIMA and not graves:
            _, out = corrigir(r, rev, pauta, P)
            if not any(e["procedente"] for e in out["avaliacao_eliminatorios"]):
                aprovado = True; log(P, "eliminatorios avaliados como falsos positivos (ver correcao)")
                (P / f"correcao_{rodada}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf8")
        if aprovado or rodada >= MAX_CORRECOES: break
        etapa(k + "correcao")
        novo, out = corrigir(r, rev, pauta, P)
        (P / f"correcao_{rodada}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf8")
        novo.update(grupo=r["grupo"], cta_titulo=r["cta_titulo"]); r = novo; rodada += 1; E["rodada"] = rodada; E["roteiro"] = r

    if aprovado and not any(x.endswith("interpretacao") for x in E.d["feito"]):
        etapa("interpretacao_final")
        problemas = checar_interpretacao(r, P)
        if problemas:
            aprovado = False; log(P, f"previa bloqueada pela interpretacao dos fatos: {[p['afirmacao'][:60] for p in problemas]}")
    estado = "previa_aprovada" if aprovado else "reprovado"
    if aprovado:  # fila de previas: nada e publicado daqui
        prev = REPO / "dados" / "noticias" / "previas"; prev.mkdir(parents=True, exist_ok=True)
        for rede in ("ig", "tt"): shutil.copy(P / f"final_{rede}.mp4", prev / f"{P.name}-{rede}.mp4")
        (prev / f"{P.name}.json").write_text(json.dumps({"id": P.name, "titulo": pauta["titulo"], "legenda": r["legenda_post"], "nota": rev["nota_final"],
                                                          "fatos": json.loads((P / "fatos-verificados.json").read_text(encoding="utf8")),
                                                          "estado": "previa", "publicado": False}, ensure_ascii=False, indent=1), encoding="utf8")
    custo = custo_da_pasta(P)
    registrar_aprendizado(P, pauta, r, rev, custo, estado)
    (P / "resultado.json").write_text(json.dumps({"estado": estado, "nota": rev.get("nota_final"), "rodadas": rodada + 1, "custo_creditos": custo,
                                                  "titulo": pauta["titulo"], "em": dt.datetime.now().isoformat(timespec="seconds")}, ensure_ascii=False, indent=1), encoding="utf8")
    log(P, f"fim: {estado} (nota {rev.get('nota_final')}, {custo} creditos)")
    return estado
