"""Executor da fila do minidoc. Iniciado pelo supervisor (scripts/minidoc-supervisor.mjs, chamado pelo vigia a cada 5 min).

- um executor por vez (trava com pid + pulso); pulso a cada 30 s em dados/minidoc/executor.json
- fila em dados/minidoc/fila/<id>.json: pendente -> rodando -> concluido | reprovado | falhou | parado_orcamento
- retomada: a producao guarda o progresso por etapa (produzir.Estado); depois de queda ou reinicio continua de onde parou
- retentativas limitadas (3, com espera de 10 e 30 min); trabalho "rodando" sem executor vivo e retomado, nunca duplicado
- alerta so quando a recuperacao automatica falha (dados/minidoc/alertas.jsonl, o supervisor manda no Telegram)
- prioridade baixa no Windows: o bot de ofertas nunca disputa CPU com o render
"""
import ctypes, datetime as dt, json, os, shutil, sys, threading, time, traceback
from pathlib import Path

AQUI = Path(__file__).resolve().parent
REPO = AQUI.parent.parent
BASE = REPO / "dados" / "minidoc"; FILA = BASE / "fila"; EXEC = BASE / "executor.json"
ESPERAS_MIN = [10, 30]
MAX_TENTATIVAS = 4


def agora(): return dt.datetime.now().isoformat(timespec="seconds")


def gravar(arq, d):
    tmp = Path(str(arq) + ".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf8"); os.replace(tmp, arq)


def ler(arq):
    try: return json.loads(Path(arq).read_text(encoding="utf8"))
    except Exception: return None


def alertar(texto):
    with open(BASE / "alertas.jsonl", "a", encoding="utf8") as f: f.write(json.dumps({"em": agora(), "texto": texto, "enviado": False}, ensure_ascii=False) + "\n")


def preparar_ambiente():
    if os.name == "nt":
        try: ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)  # BELOW_NORMAL
        except Exception: pass
        if not shutil.which("ffmpeg"):
            for p in (Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages").glob("Gyan.FFmpeg*/*/bin"):
                os.environ["PATH"] = str(p) + os.pathsep + os.environ["PATH"]; break


class Pulso:
    def __init__(s): s.etapa = "iniciando"; s.trabalho = None; s.vivo = True; threading.Thread(target=s._loop, daemon=True).start()
    def _loop(s):
        while s.vivo: s.gravar(); time.sleep(30)
    def gravar(s): gravar(EXEC, {"pid": os.getpid(), "pulso": agora(), "trabalho": s.trabalho, "etapa": s.etapa})
    def __call__(s, etapa): s.etapa = etapa; s.gravar()


def proximo():
    js = []
    for arq in sorted(FILA.glob("*.json")):
        j = ler(arq)
        if not j: continue
        if j["estado"] == "rodando": js.append((0, arq, j))  # ficou pela metade (queda/reinicio): retoma primeiro
        elif j["estado"] == "pendente" and j.get("proxima_tentativa", "") <= agora(): js.append((1, arq, j))
    return min(js, key=lambda x: (x[0], x[2].get("criado", ""))) if js else None


def executar(arq, j, pulso):
    import produzir
    j.update(estado="rodando", iniciado=j.get("iniciado") or agora(), tentativas=j.get("tentativas", 0) + 1); gravar(arq, j)
    pulso.trabalho = j["id"]
    hist_arq = BASE / "historico.json"; hist = ler(hist_arq) or []
    if not j.get("pauta"):
        pasta_tmp = BASE / "descoberta" / j["id"]; pasta_tmp.mkdir(parents=True, exist_ok=True); pulso("descobrir")
        pauta = produzir.descobrir(hist, j.get("tema"), pasta_tmp); pauta["tema"] = j.get("tema")
        if pauta["titulo"] in hist: raise RuntimeError("pauta repetida")
        j["pauta"] = pauta; gravar(arq, j)
    if not j.get("pasta"):
        import re
        j["pasta"] = f"{dt.date.today():%Y-%m-%d}-{re.sub(r'[^a-z0-9]+', '-', j['pauta']['titulo'].lower())[:40].strip('-')}"
        hist.append(j["pauta"]["titulo"]); gravar(hist_arq, hist); gravar(arq, j)
    falha = j.pop("falha_teste", None) if j.get("tentativas", 1) == 1 else None
    estado = produzir.produzir(j["pauta"], BASE / j["pasta"], pulso=pulso, falha_teste=falha)
    j.update(estado="concluido" if estado == "previa_aprovada" else "reprovado", resultado=estado, terminado=agora()); gravar(arq, j)
    if estado != "previa_aprovada": alertar(f"minidoc reprovado depois de 2 correções: {j['pauta']['titulo']} (ver dados/minidoc/{j['pasta']})")


def main():
    BASE.mkdir(parents=True, exist_ok=True); FILA.mkdir(exist_ok=True); preparar_ambiente()
    ex = ler(EXEC)
    if ex and ex.get("pid") != os.getpid() and ex.get("fim") is None:
        idade = (dt.datetime.now() - dt.datetime.fromisoformat(ex["pulso"])).total_seconds()
        if idade < 180: print("outro executor ativo"); return
    pulso = Pulso()
    try:
        while True:
            nx = proximo()
            if not nx: break
            _, arq, j = nx
            try:
                executar(arq, j, pulso)
                break  # um trabalho por processo: o proximo ciclo do supervisor sobe codigo novo, se houver
            except Exception as e:
                import produzir
                j = ler(arq); j["ultimo_erro"] = f"{type(e).__name__}: {e}"[:500]
                with open(BASE / "executor.log", "a", encoding="utf8") as f: f.write(f"{agora()} {j['id']}\n{traceback.format_exc()}\n")
                if isinstance(e, produzir.SemSaldo):
                    j["estado"] = "parado_orcamento"; alertar(f"minidoc parado: orçamento de créditos esgotado ({e}). nada foi gasto além do limite.")
                elif j.get("tentativas", 1) >= MAX_TENTATIVAS:
                    j["estado"] = "falhou"; alertar(f"minidoc falhou {j['tentativas']}x e parou: {j.get('pauta', {}).get('titulo', j['id'])}. erro: {j['ultimo_erro'][:200]}")
                else:
                    espera = ESPERAS_MIN[min(len(ESPERAS_MIN) - 1, j.get("tentativas", 1) - 1)]
                    j["estado"] = "pendente"; j["proxima_tentativa"] = (dt.datetime.now() + dt.timedelta(minutes=espera)).isoformat(timespec="seconds")
                gravar(arq, j)
    finally:
        pulso.vivo = False; gravar(EXEC, {"pid": os.getpid(), "pulso": agora(), "fim": agora()})


if __name__ == "__main__":
    main()
