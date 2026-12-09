/**
 * Cores da marca em hex, para lugares onde variavel CSS nao funciona
 * (artes geradas como imagem, SVG exportado). Espelha docs/CORES.md e globals.css.
 */
export const MARCA = {
  50: "#eff3fc", 100: "#dde6f9", 200: "#baccf4", 300: "#91aded", 400: "#5f88e5",
  500: "#1a55da", 600: "#194bbe", 700: "#1742a1", 800: "#163783", 900: "#142d64",
} as const;

/** Neutros frios, tingidos pelo azul da marca. */
export const NEUTRO = {
  fundo: "#f6f7fa", rebaixo: "#eceef3", linha: "#d5d9e2", tinta3: "#656c7d",
  tinta2: "#4f5666", tinta: "#161a23", escuro: "#0f1115",
} as const;

/** Paleta de expressao (stickers e artes das redes): azul da marca + laranja e amarelo de destaque. */
export const EXPRESSAO = { azul: MARCA[500], laranja: "#f06526", amarelo: "#f9c716", contorno: NEUTRO.tinta } as const;
