/**
 * Fork: memoria dos ganchos usados nas ultimas horas, para o sorteio nao repetir a mesma frase
 * ("papai noel passou mais cedo" 3 vezes na mesma manha). Fica so na memoria do processo:
 * ao reiniciar o bot ela zera, o que nao faz mal.
 */
const JANELA_MS = 8 * 3600_000;
const MAXIMO = 60;
const usados: Array<{ gancho: string; em: number }> = [];

function limpar(agora: number) {
  while (usados.length && (agora - usados[0].em > JANELA_MS || usados.length > MAXIMO)) usados.shift();
}

/** Ganchos usados nas ultimas 8 horas (ate 60). */
export function ganchosRecentes(agora = Date.now()): Set<string> {
  limpar(agora);
  return new Set(usados.map((u) => u.gancho));
}

export function registrarGancho(gancho: string, agora = Date.now()) {
  if (!gancho) return;
  usados.push({ gancho, em: agora });
  limpar(agora);
}
