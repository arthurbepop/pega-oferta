/**
 * Cores da marca em hex, para lugares onde variavel CSS nao funciona
 * (artes geradas como imagem, SVG exportado). Espelha docs/CORES.md e globals.css.
 */
export const MARCA = {
  50: "#fef3ee", 100: "#fde6dc", 200: "#faceba", 300: "#f7af8e", 400: "#f48d5e",
  500: "#f06526", 600: "#cd5823", 700: "#af4d21", 800: "#8d411e", 900: "#6a341b",
} as const;

/** Neutros quentes, tingidos pela marca. */
export const NEUTRO = {
  fundo: "#f7f5f0", rebaixo: "#efeae2", linha: "#d9d4cc", tinta3: "#857e75",
  tinta2: "#57524b", tinta: "#181614", escuro: "#121110",
} as const;

/** Paleta de expressao (stickers e artes das redes): marca + destaque amarelo + azul do mascote. */
export const EXPRESSAO = { laranja: MARCA[500], amarelo: "#f9c716", azul: "#1a55da", contorno: NEUTRO.tinta } as const;
