/**
 * MP4 minimo (puro, sem dependencias): uma faixa de video H.264, quadros em ordem, taxa fixa.
 * O moov vai na frente (faststart) e nao ha edit list, como o Instagram pede para Reels.
 * Os quadros vem do VideoEncoder do Chrome (formato "avc": tamanho + NAL, e o avcC na descricao);
 * o audio, opcional, e AAC do AudioEncoder.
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

/** Audio AAC-LC: quadros de 1024 amostras e o AudioSpecificConfig (descricao do AudioEncoder). */
export interface AudioAac {
  asc: Uint8Array;
  quadros: Uint8Array[];
  taxa: number;
  canais: number;
}

/** Descritor MPEG-4 (tag + tamanho em 4 bytes). */
function descritor(tag: number, ...partes: Buffer[]): Buffer {
  const corpo = Buffer.concat(partes);
  const n = corpo.length;
  const tam = Buffer.from([0x80 | ((n >> 21) & 0x7f), 0x80 | ((n >> 14) & 0x7f), 0x80 | ((n >> 7) & 0x7f), n & 0x7f]);
  return Buffer.concat([Buffer.from([tag]), tam, corpo]);
}

export function montarMp4(opts: { avcC: Uint8Array; quadros: QuadroH264[]; largura: number; altura: number; fps: number; audio?: AudioAac | null }): Buffer {
  const { avcC, quadros, largura, altura, fps, audio } = opts;
  if (!quadros.length) throw new Error("Vídeo sem quadros.");
  if (!quadros[0].chave) throw new Error("O primeiro quadro do vídeo precisa ser quadro-chave.");
  const n = quadros.length;
  const duracaoMs = Math.round((n * 1000) / fps);
  const temAudio = Boolean(audio && audio.quadros.length && audio.asc.length);
  const nA = temAudio ? audio!.quadros.length : 0;
  const duracaoAudioMs = temAudio ? Math.round((nA * 1024 * 1000) / audio!.taxa) : 0;

  const ftyp = caixa("ftyp", Buffer.from("isom", "latin1"), u32(512), Buffer.from("isomiso2avc1mp41", "latin1"));
  const mvhd = caixaCheia(
    "mvhd", 0, 0,
    u32(0), u32(0), u32(1000), u32(Math.max(duracaoMs, duracaoAudioMs)),
    u32(0x00010000), u16(0x0100), Buffer.alloc(10), MATRIZ, Buffer.alloc(24), u32(temAudio ? 3 : 2)
  );

  const dadosVideo = Buffer.concat(quadros.map((q) => Buffer.from(q.dados.buffer, q.dados.byteOffset, q.dados.byteLength)));
  const dadosAudio = temAudio ? Buffer.concat(audio!.quadros.map((q) => Buffer.from(q.buffer, q.byteOffset, q.byteLength))) : Buffer.alloc(0);

  const trakVideo = (deslocamento: number) => {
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
    const chaves = quadros.flatMap((q, i) => (q.chave ? [i + 1] : []));
    const stbl = caixa(
      "stbl",
      caixaCheia("stsd", 0, 0, u32(1), avc1),
      caixaCheia("stts", 0, 0, u32(1), u32(n), u32(1)),
      caixaCheia("stss", 0, 0, u32(chaves.length), ...chaves.map(u32)),
      caixaCheia("stsz", 0, 0, u32(0), u32(n), ...quadros.map((q) => u32(q.dados.length))),
      caixaCheia("stsc", 0, 0, u32(1), u32(1), u32(n), u32(1)),
      caixaCheia("stco", 0, 0, u32(1), u32(deslocamento))
    );
    return caixa("trak", tkhd, caixa("mdia", mdhd, hdlr, caixa("minf", vmhd, dinf, stbl)));
  };

  const trakAudio = (deslocamento: number) => {
    const a = audio!;
    const tkhd = caixaCheia(
      "tkhd", 0, 3,
      u32(0), u32(0), u32(2), u32(0), u32(duracaoAudioMs), Buffer.alloc(8),
      u16(0), u16(1), u16(0x0100), u16(0), MATRIZ, u32(0), u32(0)
    );
    const mdhd = caixaCheia("mdhd", 0, 0, u32(0), u32(0), u32(a.taxa), u32(nA * 1024), u16(0x55c4), u16(0));
    const hdlr = caixaCheia("hdlr", 0, 0, u32(0), Buffer.from("soun", "latin1"), Buffer.alloc(12), Buffer.from("SoundHandler\0", "latin1"));
    const smhd = caixaCheia("smhd", 0, 0, u16(0), u16(0));
    const dinf = caixa("dinf", caixaCheia("dref", 0, 0, u32(1), caixaCheia("url ", 0, 1)));
    const maior = Math.max(...a.quadros.map((q) => q.length));
    const bitrate = Math.round((dadosAudio.length * 8) / Math.max(0.001, (nA * 1024) / a.taxa));
    const esds = caixaCheia(
      "esds", 0, 0,
      descritor(
        0x03,
        u16(2), Buffer.from([0]),
        descritor(
          0x04,
          Buffer.from([0x40, 0x15]), Buffer.from([(maior >> 16) & 0xff, (maior >> 8) & 0xff, maior & 0xff]), u32(bitrate), u32(bitrate),
          descritor(0x05, Buffer.from(a.asc))
        ),
        descritor(0x06, Buffer.from([0x02]))
      )
    );
    const mp4a = caixa(
      "mp4a",
      Buffer.alloc(6), u16(1), Buffer.alloc(8), u16(a.canais), u16(16), u16(0), u16(0), u32(a.taxa << 16),
      esds
    );
    const stbl = caixa(
      "stbl",
      caixaCheia("stsd", 0, 0, u32(1), mp4a),
      caixaCheia("stts", 0, 0, u32(1), u32(nA), u32(1024)),
      caixaCheia("stsz", 0, 0, u32(0), u32(nA), ...a.quadros.map((q) => u32(q.length))),
      caixaCheia("stsc", 0, 0, u32(1), u32(1), u32(nA), u32(1)),
      caixaCheia("stco", 0, 0, u32(1), u32(deslocamento))
    );
    return caixa("trak", tkhd, caixa("mdia", mdhd, hdlr, caixa("minf", smhd, dinf, stbl)));
  };

  // Os stco apontam para onde comecam os dados: depois do ftyp, do moov e do cabecalho do mdat.
  const montarMoov = (inicio: number) =>
    caixa("moov", mvhd, trakVideo(inicio), ...(temAudio ? [trakAudio(inicio + dadosVideo.length)] : []));
  const tamanhoMoov = montarMoov(0).length;
  const moov = montarMoov(ftyp.length + tamanhoMoov + 8);
  return Buffer.concat([ftyp, moov, u32(8 + dadosVideo.length + dadosAudio.length), Buffer.from("mdat", "latin1"), dadosVideo, dadosAudio]);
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
