/**
 * Fork: memoria dos ganchos usados nas ultimas horas, para o sorteio nao repetir a mesma frase
 * ("papai noel passou mais cedo" 3 vezes na mesma manha). Fica so na memoria do processo:
 * ao reiniciar o bot ela zera, o que nao faz mal.
 *
 * Cada uso guarda a "chave" da oferta (o titulo). A mesma oferta indo para varios grupos
 * nao conta como repeticao: ela mantem o mesmo gancho em todos.
 */
const JANELA_MS = 8 * 3600_000;
const MAXIMO = 80;
const usados: Array<{ gancho: string; chave: string; em: number }> = [];

function limpar(agora: number) {
  while (usados.length && (agora - usados[0].em > JANELA_MS || usados.length > MAXIMO)) usados.shift();
}

/** Ganchos usados nas ultimas 8 horas por OUTRAS ofertas (chave diferente). */
export function ganchosRecentes(chave = "", agora = Date.now()): Set<string> {
  limpar(agora);
  const daOferta = new Set(usados.filter((u) => u.chave === chave).map((u) => u.gancho));
  // O gancho que esta oferta ja usou fica liberado para ela mesma
  return new Set(usados.filter((u) => u.chave !== chave && !daOferta.has(u.gancho)).map((u) => u.gancho));
}

export function registrarGancho(gancho: string, chave = "", agora = Date.now()) {
  if (!gancho) return;
  if (usados.some((u) => u.chave === chave && u.gancho === gancho)) return;
  usados.push({ gancho, chave, em: agora });
  limpar(agora);
}
