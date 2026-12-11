/**
 * Fork: arte do "achado absurdo" (1080x1350, 4:5), no visual do manual da marca dois pila:
 * papel quadriculado, cards brancos com borda de 2px tinta e sombra dura, etiqueta amarela torta,
 * preco em mono e o convite do grupo no rodape. Quem encaminhar a oferta leva o grupo junto.
 */
import fs from "node:fs";
import path from "node:path";
// React no escopo para rodar fora do Next (testes e previa com tsx)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from "react";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { baixarFotoAlta } from "./marca-dagua";
import { conviteLegivel } from "./achado-criterio";

const C = {
  papel: "#f8f6f0",
  branco: "#ffffff",
  tinta: "#111827",
  cinza: "#4b5563",
  grade: "rgba(17,24,39,0.06)",
  azul: "#1a56db",
  laranja: "#ff5a1f",
  amarelo: "#faca15",
};

const LOJAS: Record<string, string> = {
  amazon: "amazon",
  mercadolivre: "mercado livre",
  shopee: "shopee",
  aliexpress: "aliexpress",
  magalu: "magalu",
  kabum: "kabum",
  acer: "acer",
};

export interface DadosArteAchado {
  titulo: string;
  loja: string;
  preco: number;
  preco_antigo: number | null;
  imagem_url: string;
}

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
      { name: "Sticker", data: ler("archivo-latin-900-italic.woff"), weight: 900, style: "italic" },
    ];
  }
  return fontes;
}

let avatar: string | null | undefined;
function avatarDaMarca(): string {
  if (avatar === undefined) {
    try {
      avatar = `data:image/png;base64,${fs.readFileSync(path.join(process.cwd(), "public", "marca-dagua", "avatar.png")).toString("base64")}`;
    } catch {
      avatar = null;
    }
  }
  return avatar || "";
}

const cacheSticker = new Map<string, string>();
/** Sticker do manual da marca (public/marca/stickers/<nome>.png) como data URL; "" se faltar. */
export function stickerDaMarca(nome: string): string {
  if (!cacheSticker.has(nome)) {
    try {
      const png = fs.readFileSync(path.join(process.cwd(), "public", "marca", "stickers", `${nome}.png`));
      cacheSticker.set(nome, `data:image/png;base64,${png.toString("base64")}`);
    } catch {
      cacheSticker.set(nome, "");
    }
  }
  return cacheSticker.get(nome) || "";
}

/** Foto do produto em PNG, recortada para caber no card sem distorcer (fundo branco). */
async function fotoPronta(url: string, pronta?: Buffer): Promise<string> {
  const bytes = pronta || (await baixarFotoAlta(url));
  if (!bytes) return "";
  try {
    const png = await sharp(bytes, { limitInputPixels: 40_000_000 })
      .resize(840, 620, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return "";
  }
}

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

/** Titulo em minusculas (voz da marca), cortado em ~70 caracteres numa palavra inteira. */
function tituloDaArte(t: string): string {
  const limpo = t.replace(/\s+/g, " ").trim().toLowerCase();
  if (limpo.length <= 70) return limpo;
  const corte = limpo.slice(0, 70);
  return `${corte.slice(0, Math.max(40, corte.lastIndexOf(" "))).replace(/[\s,.;:-]+$/, "")}…`;
}

/** Variacao da arte: com ou sem o sticker "achadão" e o texto do rodape. */
export interface EstiloArteAchado {
  /** false = sem o sticker "achadão" no topo (oferta boa, mas nao absurda). */
  sticker?: boolean;
  /** Rodape no lugar do convite com link (ex.: no Instagram, "link na bio"). */
  rodape?: { linha: string; destaque: string };
}

/** Gera a arte em JPEG. `convite`: link do grupo (ex.: bit.ly/doispila-whats). `desconto`: o desconto que vale. */
export async function gerarArteAchado(
  oferta: DadosArteAchado,
  convite: string,
  desconto: number,
  fotoBaixada?: Buffer,
  estilo: EstiloArteAchado = {}
): Promise<Buffer> {
  const foto = await fotoPronta(oferta.imagem_url, fotoBaixada);
  // Sem a foto do produto a arte nao vende: quem chama manda a oferta normal
  if (!foto) throw new Error("sem foto do produto");
  const logo = avatarDaMarca();
  const comSticker = estilo.sticker !== false;
  const achadao = comSticker ? stickerDaMarca("achadao") : "";
  const antigo = oferta.preco_antigo && oferta.preco_antigo > oferta.preco ? oferta.preco_antigo : null;
  const loja = LOJAS[oferta.loja] || oferta.loja || "";
  const linkConvite = conviteLegivel(convite);
  const borda = `3px solid ${C.tinta}`;

  const arte = (
    <div
      style={{
        width: 1080,
        height: 1350,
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
      {/* topo: marca + etiqueta */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 110 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {logo ? <img src={logo} width={84} height={84} style={{ borderRadius: 42, border: borda }} alt="" /> : null}
          <div style={{ marginLeft: 20, fontSize: 52, fontWeight: 800, letterSpacing: -2.4 }}>dois pila</div>
        </div>
        {!comSticker ? null : achadao ? (
          <img src={achadao} width={300} height={217} style={{ marginTop: -24, marginRight: -18 }} alt="" />
        ) : (
          <div
            style={{
              display: "flex",
              fontFamily: "Sticker",
              fontStyle: "italic",
              fontWeight: 900,
              fontSize: 50,
              background: C.amarelo,
              color: C.tinta,
              padding: "14px 30px",
              border: `6px solid ${C.branco}`,
              borderRadius: 10,
              transform: "rotate(4deg)",
            }}
          >
            achadão!
          </div>
        )}
      </div>

      {/* card da foto */}
      <div
        style={{
          display: "flex",
          position: "relative",
          marginTop: 30,
          height: 660,
          background: C.branco,
          border: borda,
          borderRadius: 28,
          boxShadow: `0 8px 0 ${C.tinta}`,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {foto ? <img src={foto} width={840} height={620} style={{ objectFit: "contain" }} alt="" /> : null}
        {desconto > 0 ? (
          <div
            style={{
              display: "flex",
              position: "absolute",
              top: 26,
              left: 26,
              fontFamily: "Mono",
              fontWeight: 800,
              fontSize: 64,
              letterSpacing: -4,
              color: C.branco,
              background: C.laranja,
              border: borda,
              borderRadius: 999,
              padding: "8px 30px",
              boxShadow: `0 5px 0 ${C.tinta}`,
            }}
          >
            {`-${desconto}%`}
          </div>
        ) : null}
        {loja ? (
          <div
            style={{
              display: "flex",
              position: "absolute",
              bottom: 22,
              right: 26,
              fontFamily: "Mono",
              fontWeight: 500,
              fontSize: 30,
              color: C.tinta,
              background: C.branco,
              border: `2px solid ${C.tinta}`,
              borderRadius: 999,
              padding: "6px 20px",
            }}
          >
            {loja}
          </div>
        ) : null}
      </div>

      {/* titulo e preco */}
      <div style={{ display: "flex", flexDirection: "column", marginTop: 38, flexGrow: 1 }}>
        <div style={{ fontSize: 46, fontWeight: 800, letterSpacing: -0.6, lineHeight: 1.12, maxHeight: 106, overflow: "hidden" }}>
          {tituloDaArte(oferta.titulo)}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", marginTop: 22 }}>
          {antigo ? (
            <div style={{ fontFamily: "Mono", fontWeight: 500, fontSize: 40, color: C.cinza, textDecoration: "line-through", marginRight: 26, marginBottom: 16 }}>
              {reais(antigo)}
            </div>
          ) : null}
          <div style={{ display: "flex", alignItems: "flex-end", fontFamily: "Mono", fontWeight: 800, lineHeight: 1 }}>
            <div style={{ fontSize: 56, marginRight: 12, marginBottom: 10 }}>R$</div>
            <div style={{ fontSize: 112, letterSpacing: -5 }}>{reais(oferta.preco).replace(/^R\$\s*/, "")}</div>
          </div>
        </div>
      </div>

      {/* rodape: convite */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "0 -64px",
          height: 150,
          padding: "0 64px",
          background: C.azul,
          color: C.branco,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 30, fontWeight: 500, opacity: 0.9 }}>{estilo.rodape?.linha || "link no grupo, entra aqui:"}</div>
          <div style={{ fontFamily: "Mono", fontWeight: 800, fontSize: (estilo.rodape?.destaque || linkConvite).length > 28 ? 34 : 46, marginTop: 6 }}>
            {estilo.rodape?.destaque || linkConvite || "dois pila"}
          </div>
        </div>
        <div style={{ fontSize: 30, fontWeight: 500, textAlign: "right", opacity: 0.9, width: 260 }}>cada pila conferido</div>
      </div>
    </div>
  );

  const png = Buffer.from(await new ImageResponse(arte, { width: 1080, height: 1350, fonts: fontesDaMarca() }).arrayBuffer());
  return sharp(png).flatten({ background: C.papel }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}

/**
 * Fork: arte do post do feed do Instagram (mesmo visual, 4:5). O sticker "achadão" so aparece
 * quando o desconto e de achado (60% ou mais); o rodape manda para o link da bio.
 */
export function gerarArteFeedInstagram(oferta: DadosArteAchado, desconto: number, fotoBaixada?: Buffer): Promise<Buffer> {
  return gerarArteAchado(oferta, "", desconto, fotoBaixada, {
    sticker: desconto >= 60,
    rodape: { linha: "o link tá no grupo do whats", destaque: "link na bio" },
  });
}

/**
 * Fork: arte do post de apresentacao (1080x1350), no visual da marca: o que o dois pila faz em
 * tres cards e o rodape mandando para o grupo (Instagram: link na bio; Threads: link na resposta).
 */
export async function gerarArteApresentacao(rede: "instagram" | "threads" = "instagram"): Promise<Buffer> {
  const destaque = rede === "threads" ? "link na resposta" : "link na bio";
  const logo = avatarDaMarca();
  const etiqueta = stickerDaMarca("pilinha-etiqueta");
  const borda = `3px solid ${C.tinta}`;
  const passos: Array<[string, string]> = [
    ["01", "garimpa oferta o dia todo"],
    ["02", "confere o histórico de preço"],
    ["03", "posta só o que baixou de verdade"],
  ];

  const arte = (
    <div
      style={{
        width: 1080,
        height: 1350,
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 110 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {logo ? <img src={logo} width={84} height={84} style={{ borderRadius: 42, border: borda }} alt="" /> : null}
          <div style={{ marginLeft: 20, fontSize: 52, fontWeight: 800, letterSpacing: -2.4 }}>dois pila</div>
        </div>
        <div
          style={{
            display: "flex",
            fontFamily: "Sticker",
            fontStyle: "italic",
            fontWeight: 900,
            fontSize: 44,
            background: C.amarelo,
            padding: "12px 28px",
            border: `6px solid ${C.branco}`,
            borderRadius: 10,
            transform: "rotate(4deg)",
          }}
        >
          prazer!
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 56 }}>
        <div style={{ fontSize: 112, fontWeight: 800, letterSpacing: -5, lineHeight: 0.98 }}>chegou o</div>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ fontSize: 112, fontWeight: 800, letterSpacing: -5, lineHeight: 0.98, color: C.azul }}>dois pila</div>
          {etiqueta ? <img src={etiqueta} width={170} height={163} style={{ marginLeft: 18, marginTop: -10 }} alt="" /> : null}
        </div>
        <div style={{ fontSize: 40, fontWeight: 500, color: C.cinza, marginTop: 18 }}>oferta conferida, sem preço inflado</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 44, flexGrow: 1 }}>
        {passos.map(([n, texto]) => (
          <div
            key={n}
            style={{
              display: "flex",
              alignItems: "center",
              height: 124,
              marginBottom: 26,
              padding: "0 34px",
              background: C.branco,
              border: borda,
              borderRadius: 24,
              boxShadow: `0 7px 0 ${C.tinta}`,
            }}
          >
            <div
              style={{
                display: "flex",
                fontFamily: "Mono",
                fontWeight: 800,
                fontSize: 40,
                color: C.branco,
                background: C.laranja,
                border: borda,
                borderRadius: 999,
                padding: "4px 20px",
                marginRight: 30,
              }}
            >
              {n}
            </div>
            <div style={{ fontSize: 46, fontWeight: 800, letterSpacing: -1 }}>{texto}</div>
          </div>
        ))}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "0 -64px",
          height: 150,
          padding: "0 64px",
          background: C.azul,
          color: C.branco,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 30, fontWeight: 500, opacity: 0.9 }}>no grupo do whats sai tudo, antes</div>
          <div style={{ fontFamily: "Mono", fontWeight: 800, fontSize: 46, marginTop: 6 }}>{destaque}</div>
        </div>
        <div style={{ fontSize: 30, fontWeight: 500, textAlign: "right", opacity: 0.9, width: 260 }}>cada pila conferido</div>
      </div>
    </div>
  );

  const png = Buffer.from(await new ImageResponse(arte, { width: 1080, height: 1350, fonts: fontesDaMarca() }).arrayBuffer());
  return sharp(png).flatten({ background: C.papel }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
}
