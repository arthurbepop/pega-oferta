"use client";

import { useState } from "react";
import { SeloRede, botao, botaoForte, type Acao, type Destino, type Estado } from "./comum";

/**
 * Fork: Threads e Instagram so recebem oferta depois do post de apresentacao. Aqui o dono le e
 * ajusta o texto, ve a arte e publica, ou pula se ja apresentou o perfil por conta.
 */
export function Apresentacoes({ estado, acao, ocupado }: { estado: Estado; acao: Acao; ocupado: string }) {
  const pendentes = estado.destinos.filter((d) => d.apresentacao === "pendente");
  if (!pendentes.length || !estado.apresentacao_textos) return null;
  return (
    <div className="caixa space-y-5 border-[var(--sec-redes-fg)]/40 p-5">
      <div>
        <h3 className="text-sm font-semibold text-tinta">Antes das ofertas: post de apresentação</h3>
        <p className="mt-1 text-xs text-tinta-3">
          Como o fixado do X, o primeiro post de cada rede apresenta o dois pila. Até ele sair, o automático não manda oferta para estes canais.
        </p>
      </div>
      {pendentes.map((d) => (
        <CartaoApresentacao key={d.canal_id} destino={d} textos={estado.apresentacao_textos!} acao={acao} ocupado={ocupado} />
      ))}
    </div>
  );
}

function CartaoApresentacao({
  destino,
  textos,
  acao,
  ocupado,
}: {
  destino: Destino;
  textos: NonNullable<Estado["apresentacao_textos"]>;
  acao: Acao;
  ocupado: string;
}) {
  const ehThreads = destino.rede === "threads";
  const [post, setPost] = useState(textos.threads.post);
  const [resposta, setResposta] = useState(textos.threads.resposta);
  const [legenda, setLegenda] = useState(textos.instagram.legenda);
  const [confirmando, setConfirmando] = useState(false);
  const limite = ehThreads ? 500 : 2200;

  return (
    <div className="rounded-xl border border-linha p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-tinta">
        <SeloRede rede={destino.rede} tamanho={24} /> {destino.nome}
      </div>
      <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/buffer/apresentacao?rede=${ehThreads ? "threads" : "instagram"}`}
          alt="Arte do post de apresentação"
          className="w-full rounded-lg border border-linha"
        />
        <div className="space-y-3">
          {ehThreads ? (
            <>
              <CampoTexto rotulo="Post" valor={post} mudar={setPost} limite={limite} linhas={9} />
              <CampoTexto rotulo="Resposta com o link do grupo" valor={resposta} mudar={setResposta} limite={limite} linhas={3} />
            </>
          ) : (
            <CampoTexto rotulo="Legenda" valor={legenda} mudar={setLegenda} limite={limite} linhas={11} />
          )}
          <div className="flex flex-wrap gap-2">
            {confirmando ? (
              <>
                <button
                  type="button"
                  className={botaoForte}
                  disabled={!!ocupado}
                  onClick={async () => {
                    const corpo = ehThreads ? { canal_id: destino.canal_id, post, resposta } : { canal_id: destino.canal_id, legenda };
                    await acao("publicar_apresentacao", corpo, "Apresentação publicada. As ofertas já podem sair nesse canal.");
                    setConfirmando(false);
                  }}
                >
                  {ocupado === "publicar_apresentacao" ? "Publicando..." : "Confirmar: publicar agora"}
                </button>
                <button type="button" className={botao} onClick={() => setConfirmando(false)}>
                  Voltar
                </button>
              </>
            ) : (
              <button type="button" className={botaoForte} onClick={() => setConfirmando(true)}>
                Publicar apresentação
              </button>
            )}
            <button
              type="button"
              className={botao}
              disabled={!!ocupado}
              onClick={() => acao("pular_apresentacao", { canal_id: destino.canal_id }, "Apresentação pulada. As ofertas já podem sair nesse canal.")}
            >
              Já apresentei, pular
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CampoTexto({ rotulo, valor, mudar, limite, linhas }: { rotulo: string; valor: string; mudar: (v: string) => void; limite: number; linhas: number }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-xs font-semibold text-tinta-2">
        {rotulo}
        <span className={`num font-normal ${valor.length > limite ? "text-erro" : "text-tinta-3"}`}>{`${valor.length}/${limite}`}</span>
      </span>
      <textarea value={valor} onChange={(e) => mudar(e.target.value)} rows={linhas} className="campo w-full text-sm leading-relaxed" />
    </label>
  );
}
