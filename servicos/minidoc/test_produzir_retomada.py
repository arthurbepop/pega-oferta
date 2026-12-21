"""Retomada por rede do produtor (render_redes.gerar + mixagem), isolada: sem ffmpeg, GPU, API ou creditos.

uso: python -m unittest servicos/minidoc/test_produzir_retomada.py
"""

import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import produzir as Pd


def sha(b):
    return hashlib.sha256(b).hexdigest()


class GerarFalso:
    """Cumpre o contrato de render_redes.gerar; falhar={rede: motivo} simula falha parcial."""

    def __init__(s, falhar=None, sha_errado=(), explode=False):
        s.chamadas = []
        s.falhar = falhar or {}
        s.sha_errado = set(sha_errado)
        s.explode = explode

    def __call__(s, insumos, redes, saida, modo="auto"):
        s.chamadas.append({"redes": list(redes), "insumos": insumos, "modo": modo})
        if s.explode:
            raise RuntimeError("gpu sumiu")
        out = {}
        for r in redes:
            if r in s.falhar:
                out[r] = {"ok": False, "caminho": "", "sha256": "", "erro": s.falhar[r], "modo": "gpu"}
                continue
            dados = f"video-{r}-{insumos['sha256'][r]}".encode()
            arq = Path(saida) / f"video_{r}.mp4"
            arq.write_bytes(dados)
            out[r] = {
                "ok": True,
                "caminho": str(arq),
                "sha256": "0" * 64 if r in s.sha_errado else sha(dados),
                "erro": "",
                "modo": "gpu",
            }
        return out


class MixFalso:
    def __init__(s, falhar=()):
        s.chamadas = []
        s.falhar = set(falhar)

    def __call__(s, pasta, rede, cenas, total, destino=None):
        s.chamadas.append(rede)
        if rede in s.falhar:
            raise RuntimeError("ffmpeg caiu")
        v = (Path(pasta) / f"video_{rede}.mp4").read_bytes()
        (Path(pasta) / destino).write_bytes(b"final|" + v + (Path(pasta) / f"voz_{rede}.mp3").read_bytes())


class Retomada(unittest.TestCase):
    def setUp(s):
        raiz = Path(s.enterContext(tempfile.TemporaryDirectory(prefix="minidoc-prod-")))
        s.P = raiz / "producao"
        s.P.mkdir()
        s.enterContext(patch.object(Pd, "BIB", raiz / "dados" / "biblioteca"))
        s.enterContext(patch.object(Pd, "log"))
        (s.P / "roteiro.json").write_text(json.dumps({"narracao": "x"}), encoding="utf8")
        for r in Pd.REDES:
            (s.P / f"voz_{r}.mp3").write_bytes(f"voz-{r}".encode())
            (s.P / f"palavras_{r}.json").write_text("[]", encoding="utf8")
        s.ct = {r: ([], 30.0) for r in Pd.REDES}

    def rodar(s, gerar, mix):
        return Pd.renderizar_redes(s.P, s.ct, modo="auto", gerar=gerar, mix=mix)

    def test_primeira_vez_gera_as_duas_juntas(s):
        g, m = GerarFalso(), MixFalso()
        res = s.rodar(g, m)
        s.assertEqual(g.chamadas[0]["redes"], ["ig", "tt"])
        s.assertEqual(set(g.chamadas[0]["insumos"]["sha256"]), {"ig", "tt"})
        s.assertEqual(g.chamadas[0]["insumos"]["pasta"], str(s.P))
        for r in Pd.REDES:
            s.assertTrue(res[r]["ok"])
            s.assertEqual(res[r]["sha256"], Pd.sha256_arquivo(s.P / f"final_{r}.mp4"))
            s.assertFalse((s.P / f"final_{r}.parcial.mp4").exists())
        s.assertEqual(res["ig"]["modo"], "gpu")

    def test_mudanca_na_duracao_da_mixagem_invalida_so_o_audio(s):
        s.rodar(GerarFalso(), MixFalso())
        s.ct["tt"] = ([], 31.0)
        g, m = GerarFalso(), MixFalso()
        s.rodar(g, m)
        s.assertFalse(g.chamadas)
        s.assertEqual(m.chamadas, ["tt"])

    def test_video_vazio_com_hash_correto_e_recusado(s):
        def vazio(insumos, redes, saida, modo):
            arq = s.P / "video_ig.mp4"
            arq.write_bytes(b"")
            return {"ig": {"ok": True, "caminho": str(arq), "sha256": sha(b"")}}

        res = s.rodar(vazio, MixFalso())
        s.assertFalse(res["ig"]["ok"])

    def test_retomada_sem_mudanca_nao_refaz_nada(s):
        s.rodar(GerarFalso(), MixFalso())
        g, m = GerarFalso(), MixFalso()
        res = s.rodar(g, m)
        s.assertEqual(g.chamadas, [])
        s.assertEqual(m.chamadas, [])
        s.assertTrue(all(x["ok"] for x in res.values()))

    def test_falha_parcial_guarda_o_exito_e_retoma_so_a_pendente(s):
        res = s.rodar(GerarFalso(falhar={"tt": "encoder tt caiu"}), MixFalso())
        s.assertTrue(res["ig"]["ok"])
        s.assertFalse(res["tt"]["ok"])
        s.assertIn("encoder tt caiu", res["tt"]["erro"])
        s.assertTrue((s.P / "final_ig.mp4").exists())
        s.assertFalse((s.P / "final_tt.mp4").exists())
        g, m = GerarFalso(), MixFalso()
        res = s.rodar(g, m)
        s.assertEqual(g.chamadas[0]["redes"], ["tt"])
        s.assertEqual(m.chamadas, ["tt"])
        s.assertTrue(all(x["ok"] for x in res.values()))

    def test_insumo_de_uma_rede_muda_so_ela_refaz(s):
        s.rodar(GerarFalso(), MixFalso())
        (s.P / "voz_tt.mp3").write_bytes(b"voz-tt-nova")
        g, m = GerarFalso(), MixFalso()
        s.rodar(g, m)
        s.assertEqual(g.chamadas[0]["redes"], ["tt"])
        s.assertEqual(m.chamadas, ["tt"])

    def test_campo_interno_do_roteiro_nao_forca_render(s):
        s.rodar(GerarFalso(), MixFalso())
        (s.P / "roteiro.json").write_text(json.dumps({"narracao": "x", "_duracao": 61.2}), encoding="utf8")
        g = GerarFalso()
        s.rodar(g, MixFalso())
        s.assertEqual(g.chamadas, [])

    def test_roteiro_mudou_refaz_as_duas(s):
        s.rodar(GerarFalso(), MixFalso())
        (s.P / "roteiro.json").write_text(json.dumps({"narracao": "y"}), encoding="utf8")
        g = GerarFalso()
        s.rodar(g, MixFalso())
        s.assertEqual(g.chamadas[0]["redes"], ["ig", "tt"])

    def test_video_adulterado_no_disco_e_refeito(s):
        s.rodar(GerarFalso(), MixFalso())
        (s.P / "video_ig.mp4").write_bytes(b"corrompido")
        g, m = GerarFalso(), MixFalso()
        s.rodar(g, m)
        s.assertEqual(g.chamadas[0]["redes"], ["ig"])
        s.assertEqual(m.chamadas, ["ig"])

    def test_final_apagado_so_remixa(s):
        s.rodar(GerarFalso(), MixFalso())
        (s.P / "final_tt.mp4").unlink()
        g, m = GerarFalso(), MixFalso()
        s.rodar(g, m)
        s.assertEqual(g.chamadas, [])
        s.assertEqual(m.chamadas, ["tt"])

    def test_sha_que_nao_confere_e_falha(s):
        res = s.rodar(GerarFalso(sha_errado={"ig"}), MixFalso())
        s.assertFalse(res["ig"]["ok"])
        s.assertTrue(res["tt"]["ok"])
        s.assertNotIn("ig", json.loads((s.P / Pd.MANIFESTO).read_text(encoding="utf8")))

    def test_gerar_explode_nao_derruba_e_nada_e_marcado(s):
        res = s.rodar(GerarFalso(explode=True), MixFalso())
        s.assertTrue(all(not x["ok"] and "gpu sumiu" in x["erro"] for x in res.values()))
        s.assertEqual(json.loads((s.P / Pd.MANIFESTO).read_text(encoding="utf8")), {})

    def test_mixagem_falha_sem_final_nem_parcial_e_retoma(s):
        res = s.rodar(GerarFalso(), MixFalso(falhar={"ig"}))
        s.assertFalse(res["ig"]["ok"])
        s.assertTrue(res["tt"]["ok"])
        s.assertFalse((s.P / "final_ig.mp4").exists())
        s.assertFalse((s.P / "final_ig.parcial.mp4").exists())
        g, m = GerarFalso(), MixFalso()
        res = s.rodar(g, m)
        s.assertEqual(g.chamadas, [])
        s.assertEqual(m.chamadas, ["ig"])
        s.assertTrue(res["ig"]["ok"])

    def test_caminho_fora_da_pasta_e_recusado(s):
        def gerar(insumos, redes, saida, modo="auto"):
            fora = s.P.parent / "video_ig.mp4"
            fora.write_bytes(b"v")
            return {
                r: {"ok": True, "caminho": str(fora), "sha256": sha(b"v"), "erro": "", "modo": "cpu"}
                for r in redes
            }

        res = s.rodar(gerar, MixFalso())
        s.assertFalse(res["ig"]["ok"])
        s.assertFalse(res["tt"]["ok"])

    def test_textura_e_avatar_invalidam_o_render(s):
        s.rodar(GerarFalso(), MixFalso())
        for arq in [Pd.BIB / "texturas" / "dust.mp4", s.P.parent / "public" / "marca-dagua" / "avatar.png"]:
            arq.parent.mkdir(parents=True, exist_ok=True)
            arq.write_bytes(b"novo")
            gerar = GerarFalso()
            s.rodar(gerar, MixFalso())
            s.assertEqual(gerar.chamadas[0]["redes"], ["ig", "tt"])

    def test_trilha_mudou_so_remixa(s):
        s.rodar(GerarFalso(), MixFalso())
        (Pd.BIB / "trilhas").mkdir(parents=True)
        (Pd.BIB / "trilhas" / "documental-escuro.mp3").write_bytes(b"novo")
        g, m = GerarFalso(), MixFalso()
        s.rodar(g, m)
        s.assertFalse(g.chamadas)
        s.assertEqual(m.chamadas, ["ig", "tt"])

    def test_manifesto_corrompido_nunca_reutiliza_arquivos_sem_prova(s):
        s.rodar(GerarFalso(), MixFalso())
        for invalido in ['{"ig":', "[]", '{"ig": 2}']:
            (s.P / Pd.MANIFESTO).write_text(invalido, encoding="utf8")
            gerar = GerarFalso()
            s.rodar(gerar, MixFalso())
            s.assertEqual(gerar.chamadas[0]["redes"], ["ig", "tt"])


if __name__ == "__main__":
    unittest.main()
