/**
 * Fork: arte do corre do dia (1080x1080), no visual do manual do dois pila: papel quadriculado,
 * "corre do dia" grande, as 4 melhores do dia num grid 2x2 (foto, nome, preco e desconto)
 * e a faixa azul embaixo. Vai no X (no lugar da foto unica) e junto do texto no WhatsApp/Telegram.
 */
import fs from "node:fs";
import path from "node:path";
// React no escopo para rodar fora do Next (testes e previa com tsx)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from "react";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { stickerDaMarca } from "./arte-achado";
import { baixarFotoAlta } from "./marca-dagua";

const C = {
  papel: "#f6f7fa",
  branco: "#ffffff",
  tinta: "#161a23",
  cinza: "#4f5666",
  grade: "rgba(17,24,39,0.06)",
  azul: "#1a55da",
  laranja: "#f06526",
  amarelo: "#f9c716",
};

/** Area da foto em cada card (o card tem 464 x 356). */
const FOTO_L = 420;
const FOTO_A = 206;

export interface ItemArteCorre {
  titulo: string;
  preco: number;
  desconto_pct: number | null;
  imagem_url?: string;
  /** Foto ja baixada (testes e previa). */
  foto?: Buffer;
}

let fontes: Array<{ name: string; data: Buffer; weight: 500 | 800; style: "normal" }> | null = null;
function fontesDaMarca() {
  if (!fontes) {
    const pasta = path.join(process.cwd(), "assets", "fontes");
    const ler = (f: string) => fs.readFileSync(path.join(pasta, f));
    fontes = [
      { name: "Display", data: ler("inter-tight-latin-800-normal.woff"), weight: 800, style: "normal" },
      { name: "Display", data: ler("inter-tight-latin-500-normal.woff"), weight: 500, style: "normal" },
      { name: "Mono", data: ler("jetbrains-mono-latin-800-normal.woff"), weight: 800, style: "normal" },
      { name: "Mono", data: ler("jetbrains-mono-latin-500-normal.woff"), weight: 500, style: "normal" },
    ];
  }
  return fontes;
}

function avatar(): string {
  try {
    return `data:image/png;base64,${fs.readFileSync(path.join(process.cwd(), "public", "marca-dagua", "avatar.png")).toString("base64")}`;
  } catch {
    return "";
  }
}

/** "R$ 1.609", "R$ 73", "R$ 12,90" */
function reais(v: number): string {
  const semCentavos = v >= 100 || Number.isInteger(v);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: semCentavos ? 0 : 2,
    maximumFractionDigits: semCentavos ? 0 : 2,
  })
    .format(v)
    .replace(/ /g, " ");
}

/** Nome enxuto: tira "Perfume", "Smartphone"... do comeco quando sobra nome depois, e corta numa palavra. */
function nomeCurto(titulo: string, max = 44): string {
  let t = titulo.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  // So tira palavras que nao fazem falta (sem "monitor": sobrava "Gamer Samsung Odyssey...")
  const generico = /^(smartphone|celular|perfume)\s+/i;
  if (generico.test(t) && t.replace(generico, "").length > 12) t = t.replace(generico, "");
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const espaco = corte.lastIndexOf(" ");
  return `${(espaco > max * 0.5 ? corte.slice(0, espaco) : corte).replace(/[\s,.;:+-]+$/, "")}…`;
}

/** Foto do produto pronta para o card (JPEG em data URL, fundo branco, sem distorcer). */
async function fotoDoCard(item: ItemArteCorre): Promise<string> {
  const bytes = item.foto || (item.imagem_url ? await baixarFotoAlta(item.imagem_url) : null);
  if (!bytes) return "";
  try {
    // Corta a borda branca da foto da loja antes de encaixar: o produto ocupa o card inteiro
    const aparada = await sharp(bytes, { limitInputPixels: 40_000_000 })
      .flatten({ background: "#ffffff" })
      .trim({ threshold: 18 })
      .toBuffer()
      .catch(() => bytes);
    const jpg = await sharp(aparada, { limitInputPixels: 40_000_000 })
      .resize(FOTO_L, FOTO_A, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch {
    return "";
  }
}

/** Data do dia no fuso de Sao Paulo ("08/12"). */
function hoje(): string {
  return new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
}

/** Card sem foto: a etiqueta do dois pila no lugar (a numeracao continua igual a do texto). */
function fotoReserva(): string {
  return stickerDaMarca("pilinha-etiqueta-dois") || avatar();
}

/**
 * Gera a arte com as 4 primeiras da lista, NA MESMA ORDEM do texto (a nº 2 da arte e a nº 2
 * da mensagem). Foto que nao baixa vira a etiqueta do dois pila. Null quando menos de 2 tem foto
 * (ai o post sai sem arte, como antes).
 */
export async function gerarArteCorre(itens: ItemArteCorre[]): Promise<Buffer | null> {
  const lista = itens.slice(0, 4);
  const fotos = await Promise.all(lista.map((item) => fotoDoCard(item)));
  if (fotos.filter(Boolean).length < 2) return null;
  const comFoto: Array<ItemArteCorre & { src: string }> = lista.map((item, i) => ({ ...item, src: fotos[i] || fotoReserva() }));

  const logo = avatar();
  const corre = stickerDaMarca("corre");
  const borda = `3px solid ${C.tinta}`;

  const card = (o: (typeof comFoto)[number], i: number) => (
    <div
      key={i}
      style={{
        width: 464,
        height: 356,
        display: "flex",
        flexDirection: "column",
        background: C.branco,
        border: borda,
        borderRadius: 24,
        boxShadow: `0 6px 0 ${C.tinta}`,
        padding: 12,
        margin: 12,
        position: "relative",
      }}
    >
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: FOTO_A, borderRadius: 14, overflow: "hidden" }}>
        <img src={o.src} width={FOTO_L} height={FOTO_A} style={{ objectFit: "contain" }} alt="" />
      </div>
      <div
        style={{
          position: "absolute",
          top: -14,
          left: -14,
          width: 56,
          height: 56,
          borderRadius: 28,
          background: C.amarelo,
          border: borda,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "Mono",
          fontWeight: 800,
          fontSize: 30,
        }}
      >
        {i + 1}
      </div>
      <div style={{ display: "flex", fontSize: 23, fontWeight: 500, color: C.cinza, lineHeight: 1.18, height: 56, marginTop: 8, overflow: "hidden" }}>
        {nomeCurto(o.titulo, 42)}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 6 }}>
        <div style={{ display: "flex", alignItems: "baseline", fontFamily: "Mono", fontWeight: 800 }}>
          <div style={{ display: "flex", fontSize: 28, marginRight: 6 }}>R$</div>
          <div style={{ display: "flex", fontSize: 48, letterSpacing: -2 }}>{reais(o.preco).replace("R$ ", "")}</div>
        </div>
        {o.desconto_pct ? (
          <div
            style={{
              display: "flex",
              fontFamily: "Mono",
              fontWeight: 800,
              fontSize: 28,
              color: C.branco,
              background: C.laranja,
              border: borda,
              borderRadius: 999,
              padding: "4px 16px",
            }}
          >
            -{o.desconto_pct}%
          </div>
        ) : null}
      </div>
    </div>
  );

  const arte = (
    <div
      style={{
        width: 1080,
        height: 1080,
        display: "flex",
        flexDirection: "column",
        backgroundColor: C.papel,
        backgroundImage: `linear-gradient(${C.grade} 2px, transparent 2px), linear-gradient(90deg, ${C.grade} 2px, transparent 2px)`,
        backgroundSize: "42px 42px",
        padding: "44px 52px 0",
        fontFamily: "Display",
        color: C.tinta,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 110, padding: "0 12px" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {logo ? <img src={logo} width={84} height={84} style={{ borderRadius: 42, border: borda }} alt="" /> : null}
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 20 }}>
            <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -3.5, lineHeight: 1 }}>corre do dia</div>
            <div style={{ fontSize: 28, fontWeight: 500, color: C.cinza, marginTop: 6 }}>as melhores que passaram hoje</div>
          </div>
        </div>
        {corre ? (
          <img src={corre} width={170} height={115} style={{ transform: "rotate(6deg)" }} alt="" />
        ) : (
          <div style={{ display: "flex", fontFamily: "Mono", fontWeight: 800, fontSize: 34 }}>{hoje()}</div>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignContent: "center", flexGrow: 1, marginTop: 8 }}>
        {comFoto.map(card)}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "0 -52px",
          height: 104,
          padding: "0 64px",
          background: C.azul,
          color: C.branco,
        }}
      >
        <div style={{ display: "flex", fontSize: 38, fontWeight: 800 }}>os links tão na mensagem</div>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 500, opacity: 0.9 }}>{`${hoje()} · cada pila conferido`}</div>
      </div>
    </div>
  );

  const png = Buffer.from(await new ImageResponse(arte, { width: 1080, height: 1080, fonts: fontesDaMarca() }).arrayBuffer());
  return sharp(png).flatten({ background: C.papel }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
