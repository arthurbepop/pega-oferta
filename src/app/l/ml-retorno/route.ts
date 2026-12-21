import { concluirAutorizacaoML } from "@/lib/ml-api";

export const dynamic = "force-dynamic";

/** Retorno do login do Mercado Livre: troca o code pelo token do usuario e mostra o resultado. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const code = u.searchParams.get("code") || "";
  const state = u.searchParams.get("state") || "";
  const r = code ? await concluirAutorizacaoML(code, state) : { ok: false, motivo: u.searchParams.get("error_description") || "sem código" };
  const msg = r.ok ? "pronto: o dois pila está autorizado no mercado livre. pode fechar esta página." : `não deu certo: ${r.motivo}`;
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>dois pila · mercado livre</title><body style="font-family:system-ui;background:#111;color:#fff;display:grid;place-items:center;min-height:90vh;padding:24px;text-align:center"><p style="font-size:20px;max-width:28em">${msg.replace(/[<>&]/g, "")}</p></body>`;
  return new Response(html, { status: r.ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
