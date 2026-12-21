"""Texturas e acabamento em OpenCL com operações float32 sem contração."""

import numpy as np
import pyopencl as cl

PROGRAMA = """
#pragma OPENCL FP_CONTRACT OFF
kernel void acabamento(global const uchar *in, global const float *mul,
                       global const float *grain, global uchar *out) {
    const int k = get_global_id(0);
    out[k] = convert_uchar_sat_rtz(convert_float(in[k])*mul[k/3]+grain[k/3]);
}
kernel void mistura(global const uchar *in, global const uchar *tex,
                    float scale, float t0, float t1, float t2, global uchar *out) {
    const int k = get_global_id(0);
    const float tint = (k%3==0) ? t0 : ((k%3==1) ? t1 : t2);
    const float light = convert_float(tex[k])*scale*tint;
    out[k] = convert_uchar_sat_rtz(255.f-(255.f-in[k])*(255.f-light)/255.f);
}
"""


class EfeitosGPU:
    def __init__(self, motor):
        gpu = next(
            (
                d
                for p in cl.get_platforms()
                for d in p.get_devices()
                if d.type & cl.device_type.GPU
                and d.single_fp_config & cl.device_fp_config.CORRECTLY_ROUNDED_DIVIDE_SQRT
            ),
            None,
        )
        if gpu is None:
            raise RuntimeError("Nenhuma GPU com divisão precisa disponível")
        self.nome = gpu.name
        ctx = cl.Context([gpu])
        self.q = cl.CommandQueue(ctx)
        programa = cl.Program(ctx, PROGRAMA).build(options=["-cl-fp32-correctly-rounded-divide-sqrt"])
        self.final, self.mistura = programa.acabamento, programa.mistura
        self.formato = (motor.H, motor.W, 3)
        self.tamanho = int(np.prod(self.formato))
        flags = cl.mem_flags
        self.inp = cl.Buffer(ctx, flags.READ_ONLY, self.tamanho)
        self.tex = cl.Buffer(ctx, flags.READ_ONLY, self.tamanho)
        self.out = cl.Buffer(ctx, flags.WRITE_ONLY, self.tamanho)

        def subir(arr):
            if arr.shape != (*self.formato[:2], 1) or arr.dtype != np.float32:
                raise ValueError("Mapa inválido")
            return cl.Buffer(ctx, flags.READ_ONLY | flags.COPY_HOST_PTR, hostbuf=np.ascontiguousarray(arr))

        self.mul = subir(motor.MUL)
        self.grao = [subir(g) for g in motor.GRAIN]

    def enviar(self, destino, arr):
        if arr.shape != self.formato or arr.dtype != np.uint8:
            raise ValueError("Entrada BGR inválida")
        cl.enqueue_copy(self.q, destino, np.ascontiguousarray(arr), is_blocking=True)

    def conferir(self, originais):
        # Aritmética diferente no driver pode alterar pixels perto de um inteiro.
        rng = np.random.default_rng(2026)
        img = rng.integers(0, 256, self.formato, dtype=np.uint8)
        tex = rng.integers(0, 256, self.formato, dtype=np.uint8)
        mistura = (img, tex, 0.45, (0.55, 0.35, 0.95))
        if not np.array_equal(self.screen(*mistura), originais["screen"](*mistura)) or not np.array_equal(
            self.finish(img, 1), originais["finish"](img, 1)
        ):
            raise RuntimeError("GPU divergiu do motor NumPy")

    def baixar(self):
        dst = np.empty(self.formato, np.uint8)
        cl.enqueue_copy(self.q, dst, self.out, is_blocking=True)
        return dst

    def finish(self, img, f):
        self.enviar(self.inp, img)
        self.final(self.q, (self.tamanho,), None, self.inp, self.mul, self.grao[f % len(self.grao)], self.out)
        return self.baixar()

    def screen(self, dst, ov, amt, tint=(1, 1, 1)):
        self.enviar(self.inp, dst)
        self.enviar(self.tex, ov)
        self.mistura(
            self.q,
            (self.tamanho,),
            None,
            self.inp,
            self.tex,
            np.float32(amt),
            *map(np.float32, tint),
            self.out,
        )
        return self.baixar()
