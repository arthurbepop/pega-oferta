import type { DatabaseSync } from "node:sqlite";
import { inicioDoDiaNoFusoISO } from "./fuso";

// Janela exclusiva desta campanha, inclusive para processos que atravessam a virada.
const inicio = Date.parse("2026-12-22T00:00:00-03:00");
const fim = Date.parse("2027-01-01T00:00:00-03:00");
export function natalAtivo(agora = Date.now()) {
  return agora >= inicio && agora < fim;
}

export function ehPanetone(titulo: string) {
  return /\b(?:mini[ -]?)?(?:panett?on|chocott?on)[ei]s?\b/i.test(titulo) &&
    !/\b(?:f[oô]rmas?|ess[eê]ncia|aroma|embalage(?:m|ns)|molde|curso|receita|sacos?|caixas?\s+para|caneca|perfume|vela|carmed|labial|hidratante|sabor (?:panett?one|chocott?one))\b/i.test(titulo);
}

export function precoKgNatal(titulo: string, preco: number, agora = Date.now()): number | null {
  if (!natalAtivo(agora) || !ehPanetone(titulo) || !Number.isFinite(preco) || preco <= 0) return null;
  const pesos = [...titulo.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramas?)\b/gi)];
  if (pesos.length !== 1 || /[+\/]/.test(titulo)) return null;
  const [peso] = pesos;
  const antes = titulo.slice(0, peso.index);
  const multi = antes.match(/\b(\d{1,3})\s*[x×]\s*$/i);
  if (!multi && /\b(?:kit|combo|pack|cesta|caixa|unidades?|unid|und|un|leve|pague)\b|\d\s*[x×]|[x×]\s*\d|\d+\s*panett?ones/i.test(titulo)) return null;
  const kg = peso[2].toLowerCase() === "kg";
  const valor = !kg && /^\d+\.\d{3}$/.test(peso[1]) ? peso[1].replace(".", "") : peso[1];
  const gramas = Number(valor.replace(",", ".")) * (kg ? 1000 : 1);
  const total = Math.round(gramas) * Number(multi?.[1] ?? 1);
  if (gramas < 10 || gramas > 50000 || total <= 0) return null;
  return Math.round(Math.round(preco * 100) * 1000 / total) / 100;
}

export function ofertaNatal(o: { titulo: string; nichos?: string | null }) {
  return o.nichos?.split(",").includes("panetones") || (natalAtivo() && ehPanetone(o.titulo));
}

export function motivoNatal(nome: string, enviados: number, agora = Date.now()) {
  if (!natalAtivo(agora)) return "Campanha de Natal encerrada";
  if (nome.trim().toLowerCase() !== "dois pila · ofertas") return "Fora do nicho do grupo";
  return enviados >= 3 ? "Limite de 3 panetones por dia" : null;
}

export function travaNatal(db: DatabaseSync, jid: string, nome: string) {
  const desde = inicioDoDiaNoFusoISO(new Date(), "America/Sao_Paulo");
  const recentes = db.prepare(
    "SELECT DISTINCT o.id, o.titulo FROM envios e JOIN ofertas o ON o.id=e.oferta_id WHERE e.destino=? AND e.criado_em>=? AND e.status IN ('enviado','simulado','incerto')"
  ).all(jid, desde);
  return motivoNatal(nome, recentes.filter(o => ehPanetone(String(o.titulo))).length);
}
