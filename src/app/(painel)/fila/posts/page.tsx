"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { botao, botaoForte } from "@/components/redes/comum";

interface Config {
  corre_ligado: boolean;
  corre_horarios: string[];
  corre_minimo: number;
  convite_ligado: boolean;
  convite_dia: number;
  convite_hora: string;
  convites_manuais: Record<string, string>;
}

interface Destino {
  jid: string;
  nome: string;
  link_convite: string;
  manual: string;
  corre: { texto: string | null; motivo: string };
  convite: { texto: string | null; motivo: string };
}

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const campo = "rounded-[10px] border border-linha bg-transparent px-2.5 py-1.5 text-sm text-tinta";

/** Fork: corre do dia e convite semanal nos grupos. */
export default function PostsEspeciais() {
  const [config, setConfig] = useState<Config | null>(null);
  const [destinos, setDestinos] = useState<Destino[]>([]);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const aplicar = (d: { config: Config; destinos: Destino[]; erro?: string }) => {
    if (d.config) setConfig(d.config);
    if (d.destinos) setDestinos(d.destinos);
  };

  useEffect(() => {
    fetch("/api/posts-especiais").then((r) => r.json()).then(aplicar).catch(() => setAviso("Não deu para carregar."));
  }, []);

  async function enviar(corpo: object, sucesso: string) {
    setOcupado(true);
    setAviso("");
    try {
      const r = await fetch("/api/posts-especiais", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const d = await r.json();
      if (!r.ok) setAviso(d.erro || "Falhou.");
      else {
        aplicar(d);
        setAviso(sucesso);
      }
    } finally {
      setOcupado(false);
    }
  }

  if (!config) return <p className="text-sm text-tinta-3">{aviso || "Carregando..."}</p>;
  const mudar = (parcial: Partial<Config>) => setConfig({ ...config, ...parcial });

  return (
    <div className="space-y-5">
      <PageHeader
        subtitulo="Posts que fazem o grupo crescer: o resumo das melhores do dia e um convite por semana para compartilhar o grupo. Saem sozinhos nos grupos do WhatsApp e no Telegram ligados na esteira."
        acoes={
          <button type="button" className={botaoForte} disabled={ocupado} onClick={() => enviar({ config }, "Salvo.")}>
            Salvar
          </button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={config.corre_ligado} onChange={(e) => mudar({ corre_ligado: e.target.checked })} />
            🏃 corre do dia
          </label>
          <p className="text-sm text-tinta-2">As 3 melhores ofertas que o grupo recebeu no dia, com o link de convite no fim.</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
            horários
            {[0, 1].map((i) => (
              <input
                key={i}
                type="time"
                className={campo}
                value={config.corre_horarios[i] || ""}
                onChange={(e) => {
                  const h = [...config.corre_horarios];
                  h[i] = e.target.value;
                  mudar({ corre_horarios: h.filter(Boolean) });
                }}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-tinta-2">
            só sai se o grupo recebeu pelo menos
            <input type="number" min={2} max={5} className={`${campo} w-16`} value={config.corre_minimo} onChange={(e) => mudar({ corre_minimo: Number(e.target.value) })} />
            ofertas no dia
          </label>
        </section>

        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={config.convite_ligado} onChange={(e) => mudar({ convite_ligado: e.target.checked })} />
            📣 convite semanal
          </label>
          <p className="text-sm text-tinta-2">Pede para o pessoal mandar o grupo para quem ia gostar. O texto varia toda semana.</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
            toda
            <select className={campo} value={config.convite_dia} onChange={(e) => mudar({ convite_dia: Number(e.target.value) })}>
              {DIAS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
            às
            <input type="time" className={campo} value={config.convite_hora} onChange={(e) => mudar({ convite_hora: e.target.value })} />
          </div>
        </section>
      </div>

      {aviso && <p className="text-sm font-semibold text-tinta">{aviso}</p>}

      {destinos.map((d) => (
        <section key={d.jid} className="caixa space-y-3 p-4">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-tinta">{d.nome || d.jid}</span>
            <span className="text-xs text-tinta-3">{d.link_convite ? `convite: ${d.link_convite}` : "sem link de convite"}</span>
          </header>
          <label className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
            link de convite manual (opcional)
            <input
              className={`${campo} min-w-[260px] flex-1`}
              placeholder="https://chat.whatsapp.com/... ou https://t.me/..."
              value={config.convites_manuais[d.jid] || ""}
              onChange={(e) => mudar({ convites_manuais: { ...config.convites_manuais, [d.jid]: e.target.value } })}
            />
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            {(["corre", "convite"] as const).map((tipo) => {
              const p = d[tipo];
              return (
                <div key={tipo} className="space-y-2">
                  <p className="text-xs font-semibold text-tinta-3">{tipo === "corre" ? "corre do dia (prévia de agora)" : "convite (prévia)"}</p>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-[12px] bg-black/5 p-3 font-sans text-[13px] leading-relaxed text-tinta">
                    {p.texto || `não sai agora: ${p.motivo}`}
                  </pre>
                  <button
                    type="button"
                    className={botao}
                    disabled={ocupado || !p.texto}
                    onClick={() => enviar({ enviar: { tipo, jid: d.jid } }, `Postado em ${d.nome}.`)}
                  >
                    postar agora
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
