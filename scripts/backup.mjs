/**
 * Backup consistente do pega-oferta (SQLite via VACUUM INTO + sessoes WhatsApp + segredos locais).
 * Seguro para rodar com o bot ligado (nao copia -wal/-shm a quente).
 * Uso:
 *   node scripts/backup.mjs
 *   node scripts/backup.mjs --testar-restauracao
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const raiz = process.cwd();
const dadosDir = process.env.PEGA_DADOS_DIR?.trim() || path.join(raiz, "dados");
const waDir = path.join(raiz, "servicos", "whatsapp");
const testarRestauracao = process.argv.includes("--testar-restauracao");

function carimboAgora() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function copiarSeExiste(origem, destino, lista, rotulo) {
  if (!fs.existsSync(origem)) return false;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const stat = fs.statSync(origem);
  if (stat.isDirectory()) {
    fs.cpSync(origem, destino, { recursive: true, force: true });
    let arquivos = 0;
    const contar = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) contar(p);
        else arquivos++;
      }
    };
    contar(destino);
    lista.push({ item: rotulo, tipo: "diretorio", arquivos });
  } else {
    fs.copyFileSync(origem, destino);
    lista.push({ item: rotulo, tipo: "arquivo", bytes: stat.size });
  }
  return true;
}

function inspecionarBanco(arquivoDb) {
  const db = new DatabaseSync(arquivoDb, { readOnly: true });
  try {
    const ic = db.prepare("PRAGMA integrity_check;").all();
    const ok = ic.length === 1 && ic[0].integrity_check === "ok";
    const tabelas = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    const contagens = {};
    for (const t of tabelas) {
      contagens[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
    }
    return { ok, integridade: ic.map((r) => r.integrity_check), tabelas: tabelas.length, contagens };
  } finally {
    db.close();
  }
}

const destinoArgIdx = process.argv.indexOf("--destino");
const destino =
  destinoArgIdx >= 0 && process.argv[destinoArgIdx + 1]
    ? path.resolve(process.argv[destinoArgIdx + 1])
    : path.join(dadosDir, "backups", carimboAgora());

fs.mkdirSync(destino, { recursive: true });

const dbOrigem = path.join(dadosDir, "pega-oferta.db");
if (!fs.existsSync(dbOrigem)) {
  console.error(`[backup] Banco nao encontrado em ${dbOrigem}`);
  process.exit(1);
}

const dbDestino = path.join(destino, "dados", "pega-oferta.db");
fs.mkdirSync(path.dirname(dbDestino), { recursive: true });

// 1. SQLite consistente via VACUUM INTO (nao bloqueia leitores e consolida o WAL)
const db = new DatabaseSync(dbOrigem);
try {
  db.exec("PRAGMA busy_timeout = 10000;");
  const escaped = dbDestino.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);
} finally {
  db.close();
}

const infoBackup = inspecionarBanco(dbDestino);
if (!infoBackup.ok) {
  console.error("[backup] FALHA na verificacao de integridade do banco copiado:", infoBackup.integridade);
  process.exit(1);
}

const itens = [
  {
    item: "dados/pega-oferta.db",
    tipo: "sqlite",
    bytes: fs.statSync(dbDestino).size,
    tabelas: infoBackup.tabelas,
    integridade: "ok",
  },
];

// 2. Segredo interno, .env e configuracoes/sessoes do WhatsApp
copiarSeExiste(path.join(dadosDir, "segredo-interno"), path.join(destino, "dados", "segredo-interno"), itens, "dados/segredo-interno");
copiarSeExiste(path.join(raiz, ".env"), path.join(destino, ".env"), itens, ".env");
copiarSeExiste(path.join(waDir, ".espelho.json"), path.join(destino, "servicos", "whatsapp", ".espelho.json"), itens, "servicos/whatsapp/.espelho.json");
copiarSeExiste(path.join(waDir, ".instancias.json"), path.join(destino, "servicos", "whatsapp", ".instancias.json"), itens, "servicos/whatsapp/.instancias.json");

if (fs.existsSync(waDir)) {
  for (const ent of fs.readdirSync(waDir, { withFileTypes: true })) {
    if (ent.isDirectory() && (ent.name === ".sessao" || ent.name.startsWith(".sessao-"))) {
      copiarSeExiste(
        path.join(waDir, ent.name),
        path.join(destino, "servicos", "whatsapp", ent.name),
        itens,
        `servicos/whatsapp/${ent.name}`
      );
    }
  }
}

const manifesto = {
  criado_em: new Date().toISOString(),
  origem_dados: dadosDir,
  banco: infoBackup,
  itens,
};
fs.writeFileSync(path.join(destino, "manifesto.json"), JSON.stringify(manifesto, null, 2), "utf8");

console.log(`[backup] Backup concluido em: ${destino}`);
console.log(`[backup] SQLite: ${infoBackup.tabelas} tabelas, integridade=${infoBackup.ok ? "OK" : "ERRO"}, tamanho=${fs.statSync(dbDestino).size} bytes`);
console.log(`[backup] Itens salvos: ${itens.map((i) => i.item).join(", ")}`);

// 3. Teste opcional de restauracao em pasta temporaria (comprova que o backup abre integro)
if (testarRestauracao) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pega-oferta-restore-"));
  try {
    fs.cpSync(destino, tmpDir, { recursive: true });
    const restauradoDb = path.join(tmpDir, "dados", "pega-oferta.db");
    const infoRestaurado = inspecionarBanco(restauradoDb);
    const totalBackup = Object.values(infoBackup.contagens).reduce((a, b) => a + b, 0);
    const totalRestaurado = Object.values(infoRestaurado.contagens).reduce((a, b) => a + b, 0);
    if (!infoRestaurado.ok || infoRestaurado.tabelas !== infoBackup.tabelas || totalRestaurado !== totalBackup) {
      console.error("[backup] FALHA no teste de restauracao!");
      process.exit(1);
    }
    const segredoOk = !fs.existsSync(path.join(dadosDir, "segredo-interno")) || fs.existsSync(path.join(tmpDir, "dados", "segredo-interno"));
    const sessaoOk = !fs.existsSync(path.join(waDir, ".sessao")) || fs.existsSync(path.join(tmpDir, "servicos", "whatsapp", ".sessao", "creds.json"));
    if (!segredoOk || !sessaoOk) {
      console.error("[backup] FALHA no teste de restauracao: arquivos auxiliares ausentes.");
      process.exit(1);
    }
    console.log(`[backup] Teste de restauracao OK (pasta temporaria verificada e removida): ${infoRestaurado.tabelas} tabelas, ${totalRestaurado} registros integros.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
