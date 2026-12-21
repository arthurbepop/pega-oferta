"use client";

import { useEffect, useState } from "react";

const TESTE = "https://www.mercadolivre.com.br/afnan-9am-dive-edp-100-ml-e/p/MLB23565778";

/** Fork: tela simples para colar o App ID e o Secret do app do Mercado Livre. */
export default function ConfigML() {
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [temSecret, setTemSecret] = useState(false);
  const [estado, setEstado] = useState("");
  const [foto, setFoto] = useState("");
  const [autorizado, setAutorizado] = useState(false);
  const [retorno, setRetorno] = useState("");

  useEffect(() => {
    fetch("/api/config/mercadolivre").then((r) => r.json()).then((d) => {
      setId(d.client_id || "");
      setTemSecret(Boolean(d.tem_secret));
      setAutorizado(Boolean(d.usuario_autorizado));
      setRetorno(d.retorno || "");
    });
  }, []);

  async function salvar() {
    setEstado("Salvando e testando...");
    setFoto("");
    const r = await fetch("/api/config/mercadolivre", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: id, client_secret: secret, testar: TESTE }),
    });
    const d = await r.json();
    setTemSecret(Boolean(d.tem_secret));
    setSecret("");
    if (d.foto_teste) {
      setFoto(d.foto_teste);
      setEstado("Funcionou: a foto oficial do produto de teste veio pela API.");
    } else {
      setEstado("Salvo, mas o teste não trouxe foto. Confira o App ID e o Secret.");
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 p-6">
      <h1 className="text-2xl font-bold">App do Mercado Livre</h1>
      <p className="text-sm opacity-80">
        O Mercado Livre bloqueia o robô na página do produto. Com um app seu, a foto oficial vem pela API.
        Crie em developers.mercadolivre.com.br → Minhas aplicações → Criar aplicação, e cole aqui o App ID e a Chave secreta.
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">App ID (client_id)</span>
        <input className="w-full rounded-lg border bg-transparent p-2" value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Chave secreta (client_secret)</span>
        <input
          className="w-full rounded-lg border bg-transparent p-2"
          type="password"
          placeholder={temSecret ? "já salva (deixe vazio para manter)" : ""}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </label>
      <button className="rounded-lg border px-4 py-2 font-semibold" onClick={salvar} disabled={!id}>
        Salvar e testar
      </button>
      {estado && <p className="text-sm">{estado}</p>}
      <div className="space-y-2 rounded-lg border p-4">
        <h2 className="font-semibold">Autorizar com a sua conta {autorizado ? "✅" : ""}</h2>
        <p className="text-sm opacity-80">
          Preço e anúncios só saem pela API com a sua autorização (uma vez). No app do Mercado Livre, o endereço de retorno
          precisa ser exatamente: <code className="break-all">{retorno}</code>
        </p>
        <button
          className="rounded-lg border px-4 py-2 font-semibold"
          onClick={async () => {
            const d = await (await fetch("/api/config/mercadolivre?autorizar=1")).json();
            if (d.link) window.location.href = d.link;
          }}
        >
          {autorizado ? "Autorizar de novo" : "Entrar no Mercado Livre e autorizar"}
        </button>
      </div>
      {foto && <img src={foto} alt="" className="h-48 rounded-lg bg-white object-contain p-2" />}
    </div>
  );
}
