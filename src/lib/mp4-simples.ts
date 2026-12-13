/**
 * MP4 minimo (puro, sem dependencias): uma faixa de video H.264, quadros em ordem, taxa fixa.
 * O moov vai na frente (faststart) e nao ha edit list, como o Instagram pede para Reels.
 * Os quadros vem do VideoEncoder do Chrome (formato "avc": tamanho + NAL, e o avcC na descricao).
 */

export interface QuadroH264 {
  dados: Uint8Array;
  chave: boolean;
}

function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}
function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n & 0xffff);
  return b;
}
function caixa(tipo: string, ...partes: Buffer[]): Buffer {
  const corpo = Buffer.concat(partes);
  return Buffer.concat([u32(8 + corpo.length), Buffer.from(tipo, "latin1"), corpo]);
}
function caixaCheia(tipo: string, versao: number, flags: number, ...partes: Buffer[]): Buffer {
  return caixa(tipo, u32(((versao & 0xff) << 24) | (flags & 0xffffff)), ...partes);
}
const MATRIZ = Buffer.concat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32));

export function montarMp4(opts: { avcC: Uint8Array; quadros: QuadroH264[]; largura: number; altura: number; fps: number }): Buffer {
  const { avcC, quadros, largura, altura, fps } = opts;
  if (!quadros.length) throw new Error("Vídeo sem quadros.");
  if (!quadros[0].chave) throw new Error("O primeiro quadro do vídeo precisa ser quadro-chave.");
  const n = quadros.length;
  const duracaoMs = Math.round((n * 1000) / fps);

  const ftyp = caixa("ftyp", Buffer.from("isom", "latin1"), u32(512), Buffer.from("isomiso2avc1mp41", "latin1"));
  const mvhd = caixaCheia(
    "mvhd", 0, 0,
    u32(0), u32(0), u32(1000), u32(duracaoMs),
    u32(0x00010000), u16(0x0100), Buffer.alloc(10), MATRIZ, Buffer.alloc(24), u32(2)
  );
  const tkhd = caixaCheia(
    "tkhd", 0, 3,
    u32(0), u32(0), u32(1), u32(0), u32(duracaoMs), Buffer.alloc(8),
    u16(0), u16(0), u16(0), u16(0), MATRIZ, u32(largura << 16), u32(altura << 16)
  );
  const mdhd = caixaCheia("mdhd", 0, 0, u32(0), u32(0), u32(fps), u32(n), u16(0x55c4), u16(0));
  const hdlr = caixaCheia("hdlr", 0, 0, u32(0), Buffer.from("vide", "latin1"), Buffer.alloc(12), Buffer.from("VideoHandler\0", "latin1"));
  const vmhd = caixaCheia("vmhd", 0, 1, Buffer.alloc(8));
  const dinf = caixa("dinf", caixaCheia("dref", 0, 0, u32(1), caixaCheia("url ", 0, 1)));
  const avc1 = caixa(
    "avc1",
    Buffer.alloc(6), u16(1), u16(0), u16(0), Buffer.alloc(12),
    u16(largura), u16(altura), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
    Buffer.alloc(32), u16(0x0018), u16(0xffff),
    caixa("avcC", Buffer.from(avcC))
  );
  const stsd = caixaCheia("stsd", 0, 0, u32(1), avc1);
  const stts = caixaCheia("stts", 0, 0, u32(1), u32(n), u32(1));
  const chaves = quadros.flatMap((q, i) => (q.chave ? [i + 1] : []));
  const stss = caixaCheia("stss", 0, 0, u32(chaves.length), ...chaves.map(u32));
  const stsz = caixaCheia("stsz", 0, 0, u32(0), u32(n), ...quadros.map((q) => u32(q.dados.length)));
  const stsc = caixaCheia("stsc", 0, 0, u32(1), u32(1), u32(n), u32(1));

  // O stco aponta para onde os quadros comecam: depois do ftyp, do moov e do cabecalho do mdat.
  const montarMoov = (deslocamento: number) => {
    const stco = caixaCheia("stco", 0, 0, u32(1), u32(deslocamento));
    const stbl = caixa("stbl", stsd, stts, stss, stsz, stsc, stco);
    const minf = caixa("minf", vmhd, dinf, stbl);
    const mdia = caixa("mdia", mdhd, hdlr, minf);
    return caixa("moov", mvhd, caixa("trak", tkhd, mdia));
  };
  const tamanhoMoov = montarMoov(0).length;
  const moov = montarMoov(ftyp.length + tamanhoMoov + 8);
  const dados = Buffer.concat(quadros.map((q) => Buffer.from(q.dados.buffer, q.dados.byteOffset, q.dados.byteLength)));
  return Buffer.concat([ftyp, moov, u32(8 + dados.length), Buffer.from("mdat", "latin1"), dados]);
}

/** Lista as caixas de primeiro nivel (para conferir a estrutura). */
export function caixasDoTopo(mp4: Buffer): string[] {
  const tipos: string[] = [];
  for (let i = 0; i + 8 <= mp4.length; ) {
    const tamanho = mp4.readUInt32BE(i);
    if (tamanho < 8) break;
    tipos.push(mp4.toString("latin1", i + 4, i + 8));
    i += tamanho;
  }
  return tipos;
}
