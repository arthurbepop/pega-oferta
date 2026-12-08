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
  corre_x_ligado: boolean;
  corre_x_horario: string;
}

type PreviaCorreX = { post: string; respostas: string[]; imagem_url: string } | { motivo: string };

interface ConfigAchado {
  ligado: boolean;
  desconto_min: number;
  preco_min: number;
  max_dia: number;
  links: Record<string, string>;
}

interface ConfigOperacaoX {
  ligado: boolean;
  horarios: string[];
  quantidade: number;
  nome_chat: string;
  vinculado: boolean;
}

interface ConfigCupons {
  ligado: boolean;
  aviso_ligado: boolean;
  max_dia: number;
  destinos: string[];
}

interface CupomVisto {
  loja: string;
  resumo: string;
  codigo: string;
  status: string;
  fonte: string;
  libera_em: string | null;
  criado_em: string;
  detalhe: string;
}

const STATUS_CUPOM: Record<string, string> = {
  postado: "postado",
  agendado: "agendado",
  aviso: "visto",
  ignorado: "não postado",
};
const LOJA_CUPOM: Record<string, string> = { mercadolivre: "mercado livre", amazon: "amazon", shopee: "shopee", aliexpress: "aliexpress" };
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

interface Destino {
  jid: string;
  nome: string;
  link_convite: string;
  manual: string;
  corre: { texto: string | null; motivo: string };
  convite: { texto: string | null; motivo: string };
  convite_arte: string;
}

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const campo = "rounded-[10px] border border-linha bg-transparent px-2.5 py-1.5 text-sm text-tinta";

/** Fork: corre do dia e convite semanal nos grupos. */
export default function PostsEspeciais() {
  const [config, setConfig] = useState<Config | null>(null);
  const [destinos, setDestinos] = useState<Destino[]>([]);
  const [achado, setAchado] = useState<ConfigAchado | null>(null);
  const [cupons, setCupons] = useState<ConfigCupons | null>(null);
  const [operacao, setOperacao] = useState<ConfigOperacaoX | null>(null);
  const [correX, setCorreX] = useState<PreviaCorreX | null>(null);
  const [cuponsAuto, setCuponsAuto] = useState<string[]>([]);
  const [cuponsVistos, setCuponsVistos] = useState<CupomVisto[]>([]);
  const [previa, setPrevia] = useState<{ jid: string; url: string } | null>(null);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const aplicar = (d: {
    config: Config;
    destinos: Destino[];
    achado?: ConfigAchado;
    cupons?: { config: ConfigCupons; destinos_auto: string[]; recentes: CupomVisto[] };
    operacao?: ConfigOperacaoX;
    corre_x?: PreviaCorreX;
    erro?: string;
  }) => {
    if (d.config) setConfig(d.config);
    if (d.corre_x) setCorreX(d.corre_x);
    if (d.operacao) setOperacao(d.operacao);
    if (d.cupons) {
      setCupons(d.cupons.config);
      setCuponsAuto(d.cupons.destinos_auto);
      setCuponsVistos(d.cupons.recentes);
    }
    if (d.achado) setAchado(d.achado);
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
  const mudarAchado = (parcial: Partial<ConfigAchado>) => achado && setAchado({ ...achado, ...parcial });
  const mudarCupons = (parcial: Partial<ConfigCupons>) => cupons && setCupons({ ...cupons, ...parcial });
  const mudarOperacao = (parcial: Partial<ConfigOperacaoX>) => operacao && setOperacao({ ...operacao, ...parcial });
  const destinosCupom = cupons?.destinos.length ? cupons.destinos : cuponsAuto;

  return (
    <div className="space-y-5">
      <PageHeader
        subtitulo="Posts que fazem o grupo crescer: o resumo das melhores do dia, um convite por semana, a arte de achado absurdo e os cupons automáticos. Saem sozinhos nos grupos do WhatsApp e no Telegram ligados na esteira."
        acoes={
          <button type="button" className={botaoForte} disabled={ocupado} onClick={() => enviar({ config, achado, cupons, operacao: operacao ? { ligado: operacao.ligado, horarios: operacao.horarios, quantidade: operacao.quantidade } : undefined }, "Salvo.")}>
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
          <button type="button" className={botao} disabled={ocupado} onClick={() => enviar({ previa_corre: true }, "Prévia mandada no seu Telegram.")}>
            Mandar prévia (arte + texto) no meu Telegram
          </button>
        </section>

        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={config.corre_x_ligado} onChange={(e) => mudar({ corre_x_ligado: e.target.checked })} />
            🏃 corre do dia no X
          </label>
          <p className="text-sm text-tinta-2">1 por dia: post sem link com as 5 melhores que saíram no X, e o link de cada uma nas respostas logo embaixo.</p>
          <label className="flex items-center gap-2 text-sm text-tinta-2">
            horário
            <input type="time" className={campo} value={config.corre_x_horario} onChange={(e) => mudar({ corre_x_horario: e.target.value })} />
          </label>
          {correX && "motivo" in correX && <p className="text-sm text-tinta-3">Agora não sairia: {correX.motivo}.</p>}
          {correX && "post" in correX && (
            <div className="space-y-2">
              <pre className="whitespace-pre-wrap rounded-[10px] border border-linha p-3 text-xs text-tinta">{correX.post}</pre>
              <p className="text-xs text-tinta-3">+ {correX.respostas.length} respostas com os links</p>
              <button type="button" className={botao} disabled={ocupado} onClick={() => enviar({ enviar_corre_x: true }, "Corre do dia publicado no X.")}>
                Postar agora no X
              </button>
            </div>
          )}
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

      {achado && (
        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={achado.ligado} onChange={(e) => mudarAchado({ ligado: e.target.checked })} />
            🚨 achado absurdo
          </label>
          <p className="text-sm text-tinta-2">
            Oferta com desconto real muito alto sai com uma arte para compartilhar no lugar da foto, com o link do grupo, e a legenda pede para encaminhar.
            Quem encaminha leva a oferta e o convite junto.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
            desconto real de pelo menos
            <input type="number" min={40} max={90} className={`${campo} w-16`} value={achado.desconto_min} onChange={(e) => mudarAchado({ desconto_min: Number(e.target.value) })} />
            %, preço a partir de R$
            <input type="number" min={0} className={`${campo} w-20`} value={achado.preco_min} onChange={(e) => mudarAchado({ preco_min: Number(e.target.value) })} />
            , no máximo
            <input type="number" min={1} max={10} className={`${campo} w-16`} value={achado.max_dia} onChange={(e) => mudarAchado({ max_dia: Number(e.target.value) })} />
            por grupo por dia
          </div>
        </section>
      )}

      {operacao && (
        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={operacao.ligado} onChange={(e) => mudarOperacao({ ligado: e.target.checked })} />
            🎯 operação respostas no X
          </label>
          <p className="text-sm text-tinta-2">
            Nos horários abaixo, o bot te manda no Telegram (conversa privada com ele) as melhores ofertas do dia, buscas prontas no X de quem está pedindo
            indicação e duas respostas para copiar. Você responde à mão: resposta automática em post dos outros é contra as regras do X.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
            horários
            {[0, 1, 2].map((i) => (
              <input
                key={i}
                type="time"
                className={campo}
                value={operacao.horarios[i] || ""}
                onChange={(e) => {
                  const h = [...operacao.horarios];
                  h[i] = e.target.value;
                  mudarOperacao({ horarios: h.filter(Boolean) });
                }}
              />
            ))}
            · ofertas por kit
            <input type="number" min={2} max={6} className={`${campo} w-16`} value={operacao.quantidade} onChange={(e) => mudarOperacao({ quantidade: Number(e.target.value) })} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-tinta-2">
              {operacao.vinculado ? `✅ Telegram vinculado${operacao.nome_chat ? ` (${operacao.nome_chat})` : ""}` : "Telegram ainda não vinculado: mande /start para o bot do dois pila (ele se vincula sozinho em até 1 minuto)"}
            </span>
            <button type="button" className={botao} disabled={ocupado} onClick={() => enviar({ vincular: true }, "Telegram vinculado.")}>
              vincular Telegram
            </button>
            <button type="button" className={botao} disabled={ocupado || !operacao.vinculado} onClick={() => enviar({ relatorio: true }, "Resumo do dia enviado no Telegram.")}>
              Mandar o resumo do dia agora
            </button>
            <button type="button" className={botao} disabled={ocupado || !operacao.vinculado} onClick={() => enviar({ mandar_kit: true }, "Kit enviado no Telegram.")}>
              mandar kit agora
            </button>
          </div>
        </section>
      )}

      {cupons && (
        <section className="caixa space-y-3 p-4">
          <label className="flex items-center gap-2 font-semibold text-tinta">
            <input type="checkbox" checked={cupons.ligado} onChange={(e) => mudarCupons({ ligado: e.target.checked })} />
            🎟️ cupons automáticos
          </label>
          <p className="text-sm text-tinta-2">
            Quando uma fonte posta cupom geral (sem produto) do Mercado Livre, Amazon, Shopee ou AliExpress, o bot posta com o seu link de afiliado da página de cupons
            da loja. Cupom de meia-noite pode sair entre 23h30 e 1h, mesmo fora do horário de envio.
          </p>
          <label className="flex items-center gap-2 text-sm text-tinta-2">
            <input type="checkbox" checked={cupons.aviso_ligado} onChange={(e) => mudarCupons({ aviso_ligado: e.target.checked })} />
            postar aviso antecipado (&quot;às 17h: cupom de 40% no mercado livre&quot;) e o cupom na hora
          </label>
          <label className="flex items-center gap-2 text-sm text-tinta-2">
            no máximo
            <input type="number" min={1} max={30} className={`${campo} w-16`} value={cupons.max_dia} onChange={(e) => mudarCupons({ max_dia: Number(e.target.value) })} />
            posts de cupom por grupo por dia
          </label>
          <div className="flex flex-wrap items-center gap-3 text-sm text-tinta-2">
            vai para:
            {destinos.map((d) => (
              <label key={d.jid} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={destinosCupom.includes(d.jid)}
                  onChange={(e) => {
                    const base = new Set(destinosCupom);
                    if (e.target.checked) base.add(d.jid);
                    else base.delete(d.jid);
                    mudarCupons({ destinos: Array.from(base) });
                  }}
                />
                {d.nome || d.jid}
              </label>
            ))}
          </div>
          {cuponsVistos.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px] text-tinta-2">
                <thead>
                  <tr className="text-xs text-tinta-3">
                    <th className="py-1 pr-3 font-semibold">quando</th>
                    <th className="py-1 pr-3 font-semibold">cupom</th>
                    <th className="py-1 pr-3 font-semibold">código</th>
                    <th className="py-1 pr-3 font-semibold">fonte</th>
                    <th className="py-1 font-semibold">situação</th>
                  </tr>
                </thead>
                <tbody>
                  {cuponsVistos.map((c, i) => (
                    <tr key={i} className="border-t border-linha">
                      <td className="py-1.5 pr-3">{hora(c.criado_em)}</td>
                      <td className="py-1.5 pr-3 text-tinta">
                        {LOJA_CUPOM[c.loja] || c.loja}: {c.resumo}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">{c.codigo || "na página"}</td>
                      <td className="py-1.5 pr-3">{c.fonte}</td>
                      <td className="py-1.5">
                        {STATUS_CUPOM[c.status] || c.status}
                        {c.status === "agendado" && c.libera_em ? ` para ${hora(c.libera_em)}` : ""}
                        {c.status === "ignorado" && c.detalhe ? ` (${c.detalhe})` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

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
          {achado && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-tinta-2">
              link na arte do achado
              <input
                className={`${campo} w-[240px]`}
                placeholder={d.convite_arte}
                value={achado.links[d.jid] || ""}
                onChange={(e) => mudarAchado({ links: { ...achado.links, [d.jid]: e.target.value } })}
              />
              <button
                type="button"
                className={botao}
                onClick={() =>
                  setPrevia(
                    previa?.jid === d.jid
                      ? null
                      : { jid: d.jid, url: `/api/achado/previa?jid=${encodeURIComponent(d.jid)}&nome=${encodeURIComponent(d.nome)}&t=${Date.now()}` }
                  )
                }
              >
                {previa?.jid === d.jid ? "fechar prévia" : "ver arte do achado"}
              </button>
            </div>
          )}
          {previa?.jid === d.jid && (
            <img src={previa.url} alt="Prévia da arte do achado absurdo" className="w-full max-w-[360px] rounded-[12px] ring-1 ring-linha" />
          )}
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
