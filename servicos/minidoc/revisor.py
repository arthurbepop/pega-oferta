"""Revisor audiovisual independente do minidoc (dois pila).

Manda o MP4 inteiro (imagem e audio) para o Antigravity CLI (agy, assinatura Google, sem custo por uso)
e devolve notas por criterio, eliminatorios e problemas com segundos. A nota final e a decisao sao
calculadas aqui (o revisor nao faz a media). Uma revisao por vez: duas juntas estouram o tempo.

uso: python revisor.py video.mp4 fatos.txt [narracao.txt] [--modelo X]
saida: video.mp4.revisao.json ao lado do video
"""
import difflib, json, os, re, shutil, subprocess, sys, time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
PESOS = {"gancho": 20, "storytelling": 15, "direcao_arte": 15, "ritmo_montagem": 15, "narracao_sincronia": 10,
         "musica_efeitos": 10, "legibilidade": 5, "identidade": 5, "compartilhamento": 5}
LIMITE_MIN = 25


def agy():
    c = Path(os.environ.get("USERPROFILE", str(Path.home()))) / ".gemini" / "bin" / "agy.exe"
    return str(c) if c.exists() else (shutil.which("agy") or shutil.which("agy.exe") or "agy")


def normaliza(t):
    return re.sub(r"[^a-z0-9à-ú ]", " ", re.sub(r"\[[^\]]*\]", " ", t.lower())).split()


def ouviu(prova, narracao):
    """Prova de escuta: a fala de 0 a 5 s transcrita pelo revisor tem que bater com o comeco da narracao."""
    if not narracao:
        return True, None
    alvo = normaliza(narracao)[:14]
    dito = normaliza(prova.get("fala_0_a_5s", ""))[:14]
    r = difflib.SequenceMatcher(None, alvo, dito).ratio()
    return r >= 0.55, round(r, 2)


def decidir(saida, ouvido):
    nota = round(sum(saida["criterios"][c]["nota"] * p for c, p in PESOS.items()) / 100, 2)
    if not ouvido:
        dec = "revisao_invalida"
    elif saida["eliminatorios"]:
        dec = "conferir_eliminatorios"  # o motor confere contra fatos e foto oficial antes de bloquear
    elif nota >= 9:
        dec = "publicar_referencia"
    elif nota >= 8:
        dec = "publicar"
    elif nota >= 7:
        dec = "corrigir"
    else:
        dec = "refazer"
    return nota, dec


def revisar(video, fatos="", narracao="", modelo=None):
    video = Path(video).resolve()
    prompt = (AQUI / "revisor" / "prompt.md").read_text(encoding="utf8")
    prompt += "\n\nFatos da pauta (conferidos):\n" + fatos + "\n\nVídeo para revisar: @" + video.name
    cmd = [agy(), "--print-timeout", f"{LIMITE_MIN}m", "--output-format", "json",
           "--json-schema", str(AQUI / "revisor" / "schema.json"), "-p", prompt]
    if modelo:
        cmd[1:1] = ["--model", modelo]
    t0 = time.time()
    p = subprocess.run(cmd, cwd=str(video.parent), capture_output=True, text=True, encoding="utf8",
                       timeout=LIMITE_MIN * 60 + 120)
    bruto = p.stdout[p.stdout.find("{"):] if "{" in p.stdout else ""
    try:
        d = json.loads(bruto)
    except json.JSONDecodeError:
        return {"decisao": "falhou", "erro": (p.stderr or p.stdout)[-800:], "segundos": round(time.time() - t0)}
    if d.get("status") == "ERROR" or not (d.get("structured_output") or d.get("response")):
        return {"decisao": "falhou", "erro": d.get("error"), "segundos": round(time.time() - t0)}
    s = d.get("structured_output") or json.loads(d["response"])
    ok, sim = ouviu(s["prova_de_escuta"], narracao)
    nota, dec = decidir(s, ok)
    return {**s, "nota_final": nota, "decisao": dec, "prova_ok": ok, "prova_similaridade": sim,
            "_meta": {"revisor": "antigravity-cli", "modelo": modelo or "padrao", "segundos": round(time.time() - t0),
                      "uso": d.get("usage"), "conversa": d.get("conversation_id")}}


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    mod = sys.argv[sys.argv.index("--modelo") + 1] if "--modelo" in sys.argv else None
    if mod in a:
        a.remove(mod)
    fat = Path(a[1]).read_text(encoding="utf8") if len(a) > 1 else ""
    nar = Path(a[2]).read_text(encoding="utf8") if len(a) > 2 else ""
    r = revisar(a[0], fat, nar, mod)
    Path(a[0] + ".revisao.json").write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf8")
    print(json.dumps({k: r.get(k) for k in ("nota_final", "decisao", "prova_ok", "prova_similaridade", "erro")}, ensure_ascii=False))
