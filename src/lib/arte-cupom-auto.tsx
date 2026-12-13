/**
 * Fork: arte dos cupons automaticos (1080x1080), no visual do manual do dois pila:
 * sticker "cupom!", o desconto grande em mono, teto e minimo, e o codigo numa caixa tracejada
 * (ou "ativa direto na pagina"). O link vai na legenda.
 */
import fs from "node:fs";
import path from "node:path";
// React no escopo para rodar fora do Next (testes e previa com tsx)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from "react";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { stickerDaMarca } from "./arte-achado";
import { nomeDaLoja, type CupomGeral } from "./cupom-geral";

const C = {
  papel: "#f8f6f0",
  branco: "#ffffff",
  tinta: "#111827",
  cinza: "#374151",
  grade: "rgba(17,24,39,0.06)",
  azul: "#1a56db",
  laranja: "#ff5a1f",
  amarelo: "#faca15",
};

let fontes: Array<{ name: string; data: Buffer; weight: 500 | 800 | 900; style: "normal" | "italic" }> | null = null;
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

function reais(v: number): string {
  return `R$ ${Number.isInteger(v) ? v : v.toFixed(2).replace(".", ",")}`;
}

export async function gerarArteCupom(c: CupomGeral): Promise<Buffer> {
  const cupom = stickerDaMarca("cupom");
  const logo = avatar();
  const valor = c.percentual ? `${c.percentual}%` : reais(c.valor_off || 0).replace("R$ ", "R$");
  const detalhes = [
    c.teto && c.percentual ? `até ${reais(c.teto)} de desconto` : "",
    c.minimo ? `acima de ${reais(c.minimo)}` : c.sem_minimo ? "sem valor mínimo" : "",
    c.categoria ? `em ${c.categoria}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const borda = `3px solid ${C.tinta}`;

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
        padding: "56px 64px 0",
        fontFamily: "Display",
        color: C.tinta,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 90 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {logo ? <img src={logo} width={76} height={76} style={{ borderRadius: 38, border: borda }} alt="" /> : null}
          <div style={{ marginLeft: 18, fontSize: 48, fontWeight: 800, letterSpacing: -2.2 }}>dois pila</div>
        </div>
        <div
          style={{
            display: "flex",
            fontFamily: "Mono",
            fontWeight: 800,
            fontSize: 34,
            background: C.branco,
            border: borda,
            borderRadius: 999,
            padding: "10px 26px",
            boxShadow: `0 4px 0 ${C.tinta}`,
          }}
        >
          {nomeDaLoja(c.loja)}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexGrow: 1, justifyContent: "center" }}>
        {cupom ? <img src={cupom} width={360} height={243} style={{ marginBottom: 6 }} alt="" /> : null}
        <div style={{ display: "flex", alignItems: "flex-end", fontFamily: "Mono", fontWeight: 800, lineHeight: 1 }}>
          <div style={{ fontSize: 200, letterSpacing: -10 }}>{valor}</div>
          <div style={{ fontSize: 76, marginLeft: 18, marginBottom: 24 }}>off</div>
        </div>
        {detalhes ? <div style={{ fontSize: 40, fontWeight: 500, color: C.cinza, marginTop: 14 }}>{detalhes}</div> : null}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: 34,
            background: C.branco,
            border: `4px dashed ${C.tinta}`,
            borderRadius: 22,
            padding: "18px 56px",
          }}
        >
          <div style={{ fontSize: 28, fontWeight: 500, color: C.cinza }}>{c.codigo ? "código" : "sem código"}</div>
          {c.codigo ? (
            <div style={{ fontFamily: "Mono", fontWeight: 800, fontSize: c.codigo.length > 12 ? 56 : 72, letterSpacing: 2 }}>{c.codigo}</div>
          ) : (
            <div style={{ fontWeight: 800, fontSize: 60, letterSpacing: -1.5 }}>ativa direto na página</div>
          )}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "0 -64px",
          height: 120,
          padding: "0 64px",
          background: C.azul,
          color: C.branco,
        }}
      >
        <div style={{ fontSize: 40, fontWeight: 800 }}>o link tá na mensagem</div>
        <div style={{ fontSize: 30, fontWeight: 500, opacity: 0.9 }}>cada pila conferido</div>
      </div>
    </div>
  );

  const png = Buffer.from(await new ImageResponse(arte, { width: 1080, height: 1080, fonts: fontesDaMarca() }).arrayBuffer());
  return sharp(png).flatten({ background: C.papel }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
