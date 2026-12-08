/**
 * Fork: ajustes de configuracao que o dono decidiu e que rodam UMA vez ao subir o bot
 * (o painel pede login e as mudancas foram combinadas no chat). Cada ajuste tem uma chave;
 * depois de aplicado, nao roda de novo, e o que a pessoa mudar no painel depois vale.
 */
import { getDb, getConfigOperacao, salvarConfigOperacao } from "./db";
import { lerRegrasRedes, salvarRegrasRedes } from "./regras-redes";

const AJUSTES: Array<{ chave: string; aplicar: () => void }> = [
  {
    // 08/12/2026: janela 07h a meia-noite (combinado em 07/12) e X com 30 posts por dia
    chave: "ajuste_volume_2026_12_08",
    aplicar: () => {
      const cfg = getConfigOperacao();
      salvarConfigOperacao({ ...cfg, horario_inicio: "07:00", horario_fim: "00:00" });
      const regras = lerRegrasRedes();
      salvarRegrasRedes({ ...regras, limite_dia: 30, horario_inicio: "07:00", horario_fim: "00:00" });
    },
  },
];

export function aplicarAjustesUnicos(): string[] {
  const db = getDb();
  const feitos: string[] = [];
  for (const a of AJUSTES) {
    const ja = db.prepare("SELECT 1 FROM configuracoes WHERE chave = ?").get(a.chave);
    if (ja) continue;
    try {
      a.aplicar();
      db.prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?)").run(a.chave, new Date().toISOString());
      feitos.push(a.chave);
    } catch (e) {
      console.error(`[ajustes] ${a.chave} falhou:`, e);
    }
  }
  return feitos;
}
