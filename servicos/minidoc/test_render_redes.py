"""Testes locais do render, sem biblioteca, placa ou serviços externos."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_redes as rr


def producao():
    return SimpleNamespace(
        P="amostra",
        r={},
        destaque=set(),
        cta_ini=5,
        cenas=[{"tipo": "broll", "t0": 0, "t1": 5}, {"tipo": "cta"}],
        grupos=[([["texto", 1, 2]], 3)],
        nf=210,
    )


class Quadros(unittest.TestCase):
    def test_legenda_que_antecipa_o_cta_interrompe_o_reuso(self):
        ig, tt = producao(), producao()
        self.assertEqual(rr.prefixo(ig, tt), 150)
        ig.grupos.append(([["agora", 4.8, 5], ["bio", 5, 5.2]], 6))
        tt.grupos.append(([["agora", 4.8, 5], ["site", 5, 5.2]], 6))
        self.assertEqual(rr.prefixo(ig, tt), int((4.8 - 0.08) * 30))

    def test_blocos_nao_deslocam_os_frames_da_outra_rede(self):
        intervalos = {"ig": range(2, 6), "tt": range(3, 7)}
        produzir = {r: Mock(side_effect=lambda f, nome=r: (nome, f)) for r in intervalos}
        pr = {r: SimpleNamespace(quadro=fn) for r, fn in produzir.items()}
        saidas = {r: [] for r in intervalos}
        for r, img in rr.quadros(pr, intervalos, 5):
            saidas[r].append(img)
        self.assertEqual(saidas["ig"], [("ig", i) for i in range(2, 6)])
        self.assertEqual(saidas["tt"], [("ig", 3), ("ig", 4), ("tt", 5), ("tt", 6)])
        self.assertEqual(produzir["tt"].call_count, 2)

    def test_incompatibilidade_ou_jornal_em_apenas_um_bloco_exige_isolamento(self):
        ig, tt = producao(), producao()
        tt.cta_ini += 0.1
        self.assertEqual(rr.prefixo(ig, tt), 0)
        ig.cenas[0].update(tipo="fonte", t1=1.5)
        self.assertNotEqual(rr.fontes(ig, range(30, 60)), rr.fontes(ig, range(46, 60)))

    def test_limites_do_motor_original(self):
        self.assertEqual([rr.bloco(2806, k).start for k in range(3)], [0, 936, 1872])
        self.assertEqual([rr.bloco(2828, k).start for k in range(3)], [0, 943, 1886])
        for n in range(1, 20):
            self.assertEqual([i for k in range(3) for i in rr.bloco(n, k)], list(range(n)))


class Aceleracao(unittest.TestCase):
    def test_falha_persistente_isola_redes_e_termina(self):
        with patch.object(rr, "executar", side_effect=RuntimeError("não iniciou")) as executar:
            resultado = rr.processar(".", ["ig", "tt"], ".", 2, "auto")
        self.assertEqual(executar.call_count, 4)
        self.assertEqual([resultado[r]["erro"] for r in ("ig", "tt")], ["não iniciou"] * 2)

    def test_sem_numba_mantem_motor_original(self):
        original = rr.motor.paste
        with patch.dict(sys.modules, {"efeitos": None}):
            backend, aviso = rr.configurar("auto")
        self.assertEqual(backend, "numpy")
        self.assertTrue(aviso)
        self.assertIs(rr.motor.paste, original)

    def test_sem_opencl_mantem_cpu(self):
        with patch.dict(sys.modules, {"efeitos": Mock(), "efeitos_gpu": None}):
            backend, aviso = rr.configurar("gpu")
        self.assertEqual(backend, "numba")
        self.assertTrue(aviso)

    def test_divergencia_de_pixels_desabilita_a_gpu(self):
        gpu = Mock()
        gpu.EfeitosGPU.return_value.conferir.side_effect = RuntimeError("pixels diferentes")
        originais = rr.motor.screen, rr.motor.finish
        with patch.dict(sys.modules, {"efeitos": Mock(), "efeitos_gpu": gpu}):
            backend, aviso = rr.configurar("auto")
        self.assertEqual(backend, "numba")
        self.assertIn("pixels diferentes", aviso)
        self.assertEqual((rr.motor.screen, rr.motor.finish), originais)

    def test_numba_parcial_restaura_o_motor(self):
        original = rr.motor.paste

        def falhar(motor):
            motor.paste = Mock()
            raise OSError("DLL ausente")

        efeitos = Mock()
        efeitos.configurar.side_effect = falhar
        with patch.dict(sys.modules, {"efeitos": efeitos}):
            backend, aviso = rr.configurar("auto")
        self.assertEqual(backend, "numpy")
        self.assertIn("DLL ausente", aviso)
        self.assertIs(rr.motor.paste, original)

    def test_cpu_explicita_nao_inicializa_gpu(self):
        gpu = Mock()
        with patch.dict(sys.modules, {"efeitos": Mock(), "efeitos_gpu": gpu}):
            self.assertEqual(rr.configurar("cpu"), ("numba", ""))
        gpu.EfeitosGPU.assert_not_called()

    def test_contrato_recusa_rede_modo_ou_hash_invalidos(self):
        for redes, modo, sha in (
            (["ig", "ig"], "cpu", "a" * 64),
            (["../tt"], "cpu", "a" * 64),
            (["tt"], "nvenc", "a" * 64),
            (["ig"], "auto", "x"),
        ):
            with self.assertRaises(ValueError):
                rr.gerar({"pasta": ".", "sha256": {redes[0]: sha}}, redes, ".", modo)

    def test_falha_tardia_refaz_o_bloco_em_numpy(self):
        with patch.object(
            rr, "executar", side_effect=[RuntimeError("driver"), {"tt": {"erro": ""}}]
        ) as executar:
            resultado = rr.processar(".", ["tt"], ".", 1, "auto")
        self.assertIn("driver", resultado["tt"]["aviso"])
        self.assertEqual(executar.call_args.args[-2:], (1, "numpy"))

    def test_processos_isolados_se_quadro_nao_pode_ser_compartilhado(self):
        with patch.object(rr, "executar", side_effect=[None, {"ig": {}}, {"tt": {}}]) as executar:
            resultado = rr.processar(".", ["ig", "tt"], ".", 0, "auto")
        self.assertEqual([c.args[1] for c in executar.call_args_list], [["ig", "tt"], ["ig"], ["tt"]])
        self.assertEqual(set(resultado), {"ig", "tt"})


class Codificacao(unittest.TestCase):
    def test_pipe_quebrado_nao_aborta_a_outra_rede(self):
        ig, tt = Mock(), Mock()
        ig.wait.return_value = tt.wait.return_value = 0
        tt.stdin.write.side_effect = BrokenPipeError("encerrado")
        p = producao()
        p.quadro = Mock(return_value=b"bgr")
        with (
            patch.object(rr.motor, "codificador", side_effect=[ig, tt]),
            patch.object(rr.motor, "Producao", return_value=p),
            patch.object(rr, "configurar", return_value=("numpy", "")),
        ):
            resultado = rr.parte(".", ["ig", "tt"], Path("."), 0, "cpu")
        self.assertFalse(resultado["ig"]["erro"])
        self.assertIn("encerrado", resultado["tt"]["erro"])
        self.assertEqual(ig.stdin.write.call_count, len(rr.bloco(p.nf, 0)))
        self.assertEqual(tt.stdin.write.call_count, 1)
        for processo in (ig, tt):
            processo.stdin.close.assert_called_once()

    def test_encerra_encoder_que_nao_finaliza(self):
        processo = Mock()
        processo.wait.side_effect = [subprocess.TimeoutExpired("ffmpeg", 60), -1]
        with patch.object(rr.motor, "codificador", return_value=processo):
            fluxo = rr.Fluxo("teste")
            fluxo.fechar()
        processo.kill.assert_called_once()
        self.assertTrue(fluxo.erro)

    def test_arquivo_invalido_nao_substitui_video_anterior(self):
        with tempfile.TemporaryDirectory() as temp:
            pasta = Path(temp)
            video = pasta / "video_tt.mp4"
            video.write_bytes(b"anterior")

            def ffmpeg(*args, cwd, **kwargs):
                (cwd / video.name).write_bytes(b"incompleto")

            with (
                patch.object(rr, "processar", return_value={"tt": {"nf": 90, "erro": ""}}),
                patch.object(rr.subprocess, "run", side_effect=ffmpeg),
                patch.object(rr, "conferir", side_effect=RuntimeError("incompleto")),
            ):
                res = rr.gerar({"pasta": temp, "sha256": {"tt": "a" * 64}}, ["tt"], temp)
            self.assertFalse(res["tt"]["ok"])
            self.assertEqual(video.read_bytes(), b"anterior")
            self.assertEqual(list(pasta.iterdir()), [video])
