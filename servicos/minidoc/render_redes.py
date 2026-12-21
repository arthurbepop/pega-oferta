"""Renderiza o trecho comum uma vez, com um fluxo libx264 independente por rede."""

import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from itertools import zip_longest
from pathlib import Path
from tempfile import TemporaryDirectory

import motor

AQUI = Path(__file__).resolve().parent
PARTES = 3
LIMITE_ENCODER = 60


def bloco(n, k):
    tamanho = n // PARTES + 1  # mantém os cortes e os keyframes do motor original
    return range(k * tamanho, min(n, (k + 1) * tamanho))


def prefixo(ig, tt):
    if (
        ig.r != tt.r
        or ig.cta_ini != tt.cta_ini
        or ig.cenas[:-1] != tt.cenas[:-1]
        or ig.destaque != tt.destaque
        or ig.P != tt.P
    ):
        return 0
    limite = ig.cta_ini
    for a, b in zip_longest(ig.grupos, tt.grupos):
        if a != b:
            # A legenda começa 80 ms antes da primeira palavra do grupo.
            limite = min([limite] + [g[0][0][1] - 0.08 for g in (a, b) if g])
            break
    return max(0, int(limite * motor.FPS))


def fontes(pr, intervalo):
    # O jornal usa um gerador aleatório por processo, na ordem de aparição.
    return [
        c
        for c in pr.cenas
        if c["tipo"] == "fonte"
        and c["t1"] > intervalo.start / motor.FPS
        and c["t0"] <= (intervalo.stop - 1) / motor.FPS
    ]


def quadros(pr, intervalos, limite):
    inicio = min(b.start for b in intervalos.values())
    fim = max(b.stop for b in intervalos.values())
    for f in range(inicio, fim):
        comum = None
        for rede, intervalo in intervalos.items():
            if f not in intervalo:
                continue
            if comum is None or f >= limite:
                comum = pr[rede].quadro(f)
            yield rede, comum


def configurar(modo):
    """Só chamado no processo do bloco. NumPy continua disponível sem os extras."""
    if modo == "numpy":
        return "numpy", ""
    originais = {k: getattr(motor, k) for k in ("paste", "finish", "fnt", "screen", "fundo_texto", "frasco")}
    try:
        import efeitos

        efeitos.configurar(motor)
    except Exception as exc:  # noqa: BLE001 - importação e inicialização opcionais do JIT
        for k, fn in originais.items():
            setattr(motor, k, fn)
        return "numpy", f"Numba indisponível: {exc}"[:300]
    if modo == "cpu":
        return "numba", ""
    try:
        from efeitos_gpu import EfeitosGPU

        gpu = EfeitosGPU(motor)
        gpu.conferir(originais)
        motor.screen, motor.finish = gpu.screen, gpu.finish
        return "opencl", ""
    except Exception as exc:  # noqa: BLE001 - erros dependem do driver OpenCL
        return "numba", f"OpenCL indisponível: {exc}"[:300]


class Fluxo:
    """Um FFmpeg bloqueado não pode interromper o vídeo da outra rede."""

    def __init__(self, arquivo):
        self.processo = motor.codificador(str(arquivo))
        self.escrevendo = None
        self.erro = ""
        self.fim = threading.Event()
        self.vigia = threading.Thread(target=self._vigiar, daemon=True)
        self.vigia.start()

    def _vigiar(self):
        while not self.fim.wait(1):
            inicio = self.escrevendo
            if inicio is not None and time.monotonic() - inicio > LIMITE_ENCODER:
                self.erro = "FFmpeg bloqueado na escrita"
                self.processo.kill()
                return

    def enviar(self, img):
        if self.erro:
            return
        self.escrevendo = time.monotonic()
        try:
            self.processo.stdin.write(img)
        except OSError as exc:
            self.erro = self.erro or f"FFmpeg: {exc}"
        finally:
            self.escrevendo = None

    def fechar(self):
        self.escrevendo = time.monotonic()
        try:
            self.processo.stdin.close()
        except OSError as exc:
            self.erro = self.erro or f"FFmpeg: {exc}"
        finally:
            self.fim.set()
            self.vigia.join()
        try:
            codigo = self.processo.wait(timeout=LIMITE_ENCODER)
            if codigo:
                self.erro = self.erro or f"FFmpeg saiu com código {codigo}"
        except subprocess.TimeoutExpired:
            self.processo.kill()
            self.processo.wait()
            self.erro = "FFmpeg não finalizou"


def parte(pasta, redes, temp, k, modo):
    pr = {r: motor.Producao(pasta, r) for r in redes}
    blocos = {r: bloco(p.nf, k) for r, p in pr.items() if bloco(p.nf, k)}
    if not blocos:
        return {}
    limite = 0
    if len(blocos) == 2:
        limite = prefixo(pr["ig"], pr["tt"])
        if not limite or fontes(pr["ig"], blocos["ig"]) != fontes(pr["tt"], blocos["tt"]):
            return None  # repetir em processos isolados, sem compartilhar caches nem RNG
    backend, aviso = configurar(modo)
    fluxos, erros = {}, {}
    with ExitStack() as stack:
        for r in blocos:
            try:
                fluxos[r] = Fluxo(temp / f"{r}_{k}.mp4")
                stack.callback(fluxos[r].fechar)
            except OSError as exc:
                erros[r] = str(exc)
        if fluxos:
            ativos = {r: blocos[r] for r in fluxos}
            for r, img in quadros(pr, ativos, limite):
                fluxos[r].enviar(img)
                if all(f.erro for f in fluxos.values()):
                    break
    return {
        r: {
            "nf": pr[r].nf,
            "backend": backend,
            "aviso": aviso,
            "erro": erros[r] if r in erros else fluxos[r].erro,
        }
        for r in blocos
    }


def executar(pasta, redes, temp, k, modo):
    venv = AQUI / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    python = venv if modo != "numpy" and venv.is_file() else sys.executable
    env = dict(os.environ, NUMBA_NUM_THREADS="2")
    flags = 0
    if os.name == "nt":
        flags = (
            subprocess.CREATE_NO_WINDOW
            | subprocess.CREATE_NEW_PROCESS_GROUP
            | subprocess.BELOW_NORMAL_PRIORITY_CLASS
        )
    p = subprocess.run(
        [python, "-B", str(Path(__file__).resolve()), pasta, temp, str(k), modo, *redes],
        env=env,
        capture_output=True,
        creationflags=flags,
        timeout=1800,
        check=False,
    )
    if p.returncode:
        erro = p.stderr.decode("utf8", "replace")[-400:]
        raise RuntimeError(f"bloco {k} encerrou com código {p.returncode}: {erro}")
    return json.loads(p.stdout)


def processar(pasta, redes, temp, k, modo):
    # Falha de compilação tardia, driver ou ambiente virtual danificado: reiniciar
    # só o bloco afetado, sem reaproveitar buffers nem um codificador incompleto.
    try:
        res = executar(pasta, redes, temp, k, modo)
        if res is not None:
            return res
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as exc:
        if modo != "numpy":
            res = processar(pasta, redes, temp, k, "numpy")
            for item in res.values():
                item["aviso"] = f"Retomado em NumPy: {exc}"[-400:]
            return res
        if len(redes) == 1:
            return {redes[0]: {"erro": str(exc)[-400:]}}
    if len(redes) == 1:
        return {redes[0]: {"erro": "Resposta vazia do processo de render"}}
    isolados = {}
    for rede in redes:
        isolados.update(processar(pasta, [rede], temp, k, modo))
    return isolados


def conferir(arquivo, nf):
    campos = "codec_name,pix_fmt,width,height,nb_frames,r_frame_rate"
    p = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", f"stream={campos}", "-of", "json", str(arquivo)],
        capture_output=True,
        check=True,
        timeout=60,
    )
    esperado = {
        "codec_name": "h264",
        "pix_fmt": "yuv420p",
        "width": motor.W,
        "height": motor.H,
        "nb_frames": str(nf),
        "r_frame_rate": f"{motor.FPS}/1",
    }
    streams = json.loads(p.stdout)["streams"]
    if len(streams) != 1 or any(streams[0].get(k) != v for k, v in esperado.items()):
        raise RuntimeError(f"Formato ou contagem de quadros inválida (esperados {nf})")


def juntar(temp, rede, partes, destino):
    itens = [p[rede] for p in partes if rede in p]
    if not itens:
        raise RuntimeError("Nenhum quadro produzido")
    for item in itens:
        if item["erro"]:
            raise RuntimeError(item["erro"])
    nf = itens[0]["nf"]
    indices = [k for k in range(PARTES) if bloco(nf, k)]
    if indices != [k for k, p in enumerate(partes) if rede in p] or any(i["nf"] != nf for i in itens):
        raise RuntimeError("Blocos ausentes ou incompatíveis")
    lista = temp / f"lista_{rede}.txt"
    lista.write_text("".join(f"file '{rede}_{k}.mp4'\n" for k in indices), encoding="utf8")
    video = temp / f"video_{rede}.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-n", "-f", "concat", "-i", lista.name, "-c", "copy", video.name],
        cwd=temp,
        check=True,
        timeout=120,
    )
    conferir(video, nf)
    with video.open("rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    os.replace(video, destino)
    backends = sorted({i["backend"] for i in itens})
    modo = "gpu" if backends == ["opencl"] else "misto" if "opencl" in backends else "cpu"
    return {
        "ok": True,
        "caminho": str(destino),
        "sha256": sha,
        "erro": "",
        "modo": modo,
        "backend": "+".join(backends),
        "avisos": sorted({i["aviso"] for i in itens if i["aviso"]}),
    }


def gerar(insumos, redes, saida, modo="auto"):
    """Recebe pasta e hashes dos insumos do produtor. Entrega apenas vídeos mudos validados."""
    if (
        not isinstance(redes, (list, tuple))
        or not redes
        or any(r not in ("ig", "tt") for r in redes)
        or len(set(redes)) != len(redes)
        or modo not in ("auto", "cpu", "gpu")
    ):
        raise ValueError("Redes ou modo de render inválidos")
    if (
        not isinstance(insumos, dict)
        or not isinstance(insumos.get("pasta"), (str, Path))
        or not isinstance(insumos.get("sha256"), dict)
        or any(
            not isinstance(insumos["sha256"].get(r), str)
            or not re.fullmatch("[a-fA-F0-9]{64}", insumos["sha256"][r])
            for r in redes
        )
    ):
        raise ValueError("Pasta ou hashes de insumos inválidos")
    pasta, destino = Path(insumos["pasta"]).resolve(), Path(saida).resolve()
    if not pasta.is_dir():
        raise ValueError("Pasta de insumos ausente")
    destino.mkdir(parents=True, exist_ok=True)
    resultado = {}
    with TemporaryDirectory(dir=destino, prefix="render-") as t:
        temp = Path(t)
        with ThreadPoolExecutor(PARTES) as pool:
            partes = list(pool.map(lambda k: processar(pasta, redes, temp, k, modo), range(PARTES)))
        for r in redes:
            try:
                resultado[r] = juntar(temp, r, partes, destino / f"video_{r}.mp4")
            except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as exc:
                resultado[r] = {
                    "ok": False,
                    "caminho": "",
                    "sha256": "",
                    "erro": str(exc)[-400:],
                    "modo": modo,
                }
    return resultado


if __name__ == "__main__":
    origem, destino, indice, modo, *redes = sys.argv[1:]
    if (
        modo not in ("auto", "gpu", "cpu", "numpy")
        or int(indice) not in range(PARTES)
        or not redes
        or any(r not in ("ig", "tt") for r in redes)
    ):
        raise SystemExit("Argumentos de render inválidos")
    print(json.dumps(parte(Path(origem), redes, Path(destino), int(indice), modo)))
