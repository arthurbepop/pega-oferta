"""Teste real do fim da trilha. Usa somente sinais sintéticos e arquivos temporários."""

import hashlib
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from statistics import pstdev
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import produzir


def ffmpeg(*args):
    return subprocess.check_output(["ffmpeg", "-v", "error", "-nostdin", *args], timeout=30)


@unittest.skipUnless(shutil.which("ffmpeg"), "requer FFmpeg")
class Mixagem(unittest.TestCase):
    def test_trilha_continua_em_fade_apos_a_voz_e_mixagem_e_repetivel(self):
        raiz = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(produzir, "BIB", raiz))
        (raiz / "trilhas").mkdir()
        (raiz / "efeitos").mkdir()
        # Assinatura silenciosa para medir apenas a trilha depois da última palavra.
        ffmpeg("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=1.6", raiz / "efeitos/assinatura.mp3")
        ffmpeg("-f", "lavfi", "-i", "sine=f=440:d=5", raiz / "trilhas/documental-escuro.mp3")
        for rede, duracao in (("ig", 3.12), ("tt", 3.27)):
            with self.subTest(rede=rede):
                ffmpeg("-f", "lavfi", "-i", "color=s=64x64:r=30:d=4", raiz / f"video_{rede}.mp4")
                ffmpeg("-f", "lavfi", "-i", f"sine=f=880:d={duracao}", raiz / f"voz_{rede}.mp3")
                arq = raiz / f"final_{rede}.mp4"
                produzir.mixar(raiz, rede, [], 4.0)
                digest = hashlib.sha256(arq.read_bytes()).digest()
                audio = ffmpeg("-i", arq, "-vn", "-ar", "48000", "-ac", "1", "-f", "f32le", "-")
                amostras = [v for (v,) in struct.iter_unpack("<f", audio)]
                self.assertAlmostEqual(len(amostras) / 48000, 4.0, delta=0.025)
                meio = pstdev(amostras[168000:172800])  # 3,5 a 3,6 s
                fim = pstdev(amostras[187200:192000])
                self.assertGreater(meio, 0.001, "trilha cortada junto com a voz")
                self.assertLess(fim, meio, "faltou o fade final")
                produzir.mixar(raiz, rede, [], 4.0)
                self.assertEqual(hashlib.sha256(arq.read_bytes()).digest(), digest)
