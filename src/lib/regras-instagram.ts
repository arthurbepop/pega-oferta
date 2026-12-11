/**
 * Fork: regras do Instagram (limite por dia, nota minima, story junto), salvas em `configuracoes`.
 * A regra em si fica em lib/instagram-criterio (pura, testada).
 */
import { getDb } from "./db";
import { INSTAGRAM_PADRAO, validarRegrasInstagram, type RegrasInstagram } from "./instagram-criterio";

const CHAVE = "instagram_feed";

export function lerRegrasInstagram(): RegrasInstagram {
  const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
  if (!row) return { ...INSTAGRAM_PADRAO };
  try {
    return validarRegrasInstagram(JSON.parse(row.valor));
  } catch {
    return { ...INSTAGRAM_PADRAO };
  }
}

export function salvarRegrasInstagram(bruto: unknown): RegrasInstagram {
  const regras = validarRegrasInstagram({ ...lerRegrasInstagram(), ...((bruto && typeof bruto === "object" ? bruto : {}) as object) });
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(regras));
  return regras;
}
