import fs from "node:fs/promises";
import path from "node:path";

const RE_ID_INSTANCIA = /^[a-zA-Z0-9_-]{1,40}$/;

/** Valida ID de instancia WhatsApp sem permitir path traversal, espacos ou colisao de diretorio. */
export function validarIdInstancia(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const limpo = raw.trim();
  if (!limpo || !RE_ID_INSTANCIA.test(limpo)) return null;
  return limpo;
}

/** Grava JSON de forma atomica (escreve em .tmp no mesmo diretorio e faz rename). */
export async function escreverJsonAtomico(caminho: string, dados: unknown): Promise<void> {
  const dir = path.dirname(caminho);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${caminho}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(dados, null, 2), "utf8");
    await fs.rename(tmp, caminho);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

export interface OpcoesFilaFifo<T> {
  maxItens: number;
  concorrencia: number;
  processar: (item: T) => Promise<void>;
  chave?: (item: T) => string;
}

/**
 * Fila FIFO limitada com concorrencia controlada para impedir tempestades de requisicoes
 * (ex.: sync de historico no reconnect do Baileys).
 */
export function criarFilaFifo<T>(opcoes: OpcoesFilaFifo<T>) {
  const maxItens = Math.max(1, opcoes.maxItens);
  const concorrencia = Math.max(1, opcoes.concorrencia);
  const pendentes: T[] = [];
  const chavesNaFila = new Set<string>();
  let ativos = 0;
  let esperas: Array<() => void> = [];

  const notificarSeVazia = () => {
    if (ativos === 0 && pendentes.length === 0 && esperas.length > 0) {
      const lista = esperas;
      esperas = [];
      for (const fn of lista) fn();
    }
  };

  const drenar = () => {
    while (ativos < concorrencia && pendentes.length > 0) {
      const item = pendentes.shift()!;
      const chave = opcoes.chave ? opcoes.chave(item) : "";
      if (chave) chavesNaFila.delete(chave);
      ativos++;
      Promise.resolve()
        .then(() => opcoes.processar(item))
        .catch(() => {})
        .finally(() => {
          ativos--;
          drenar();
          notificarSeVazia();
        });
    }
  };

  return {
    enfileirar(item: T): boolean {
      const chave = opcoes.chave ? opcoes.chave(item) : "";
      if (chave && chavesNaFila.has(chave)) return false;
      // Quando a fila atinge o teto, descarta o item mais antigo para priorizar ofertas recentes
      while (pendentes.length >= maxItens) {
        const descartado = pendentes.shift();
        if (descartado && opcoes.chave) chavesNaFila.delete(opcoes.chave(descartado));
      }
      pendentes.push(item);
      if (chave) chavesNaFila.add(chave);
      drenar();
      return true;
    },
    tamanho(): number {
      return pendentes.length + ativos;
    },
    aguardarVazia(): Promise<void> {
      if (ativos === 0 && pendentes.length === 0) return Promise.resolve();
      return new Promise((resolve) => {
        esperas.push(resolve);
      });
    },
  };
}
