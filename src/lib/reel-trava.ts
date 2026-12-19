/** Trava das amostras de Reels: enquanto elas rodam, o agendador espera para gerar o Reels do horario. */
let amostrasRodando = false;
export function marcarAmostrasRodando(v: boolean): void {
  amostrasRodando = v;
}
export function gerandoAmostrasReels(): boolean {
  return amostrasRodando;
}
