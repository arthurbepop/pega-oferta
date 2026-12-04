# Subir o pega-oferta no fim de semana

Checklist para colocar os 3 canais no ar (Tech, Perfumes, Acessórios) usando o notebook Linux como servidor.

## 1. Antes de sábado (contas, dá para fazer pelo celular)

| # | O que | Onde | Observação |
|---|---|---|---|
| 1 | Afiliado Mercado Livre | mercadolivre.com.br/afiliados | Cobre os 3 nichos. Anote a etiqueta (tag) do painel |
| 2 | Afiliado Shopee | App Shopee → Eu → Programa de Afiliados | Anote o ID de afiliado. Aprovação pode levar alguns dias |
| 3 | Amazon Associados | associados.amazon.com.br | Pede um site ou perfil. Pode informar o link do canal do Telegram. A conta precisa de 3 vendas em 180 dias para ser confirmada |
| 4 | Bot do Telegram | Conversar com @BotFather → `/newbot` | Guarde o token. Nunca poste esse token em lugar nenhum |
| 5 | 3 canais públicos no Telegram | Telegram → Novo canal | Sugestão: `@..._tech`, `@..._perfumes`, `@..._acessorios`. Adicione o bot como **administrador** de cada canal |
| 6 | (Opcional) Chip só para o WhatsApp | Qualquer operadora | Nunca use o seu número pessoal: WhatsApp por QR (Baileys) pode ser banido |

## 2. Preparar o notebook (sábado)

| # | Passo | Comando / onde |
|---|---|---|
| 1 | Não suspender ao fechar a tampa | Configurações do sistema → Gerenciamento de energia → "Ao fechar a tampa: não fazer nada" |
| 2 | Instalar o Node 22 | `curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh \| bash`, reabrir o terminal e `nvm install 22` |
| 3 | Baixar o fork | `git clone https://github.com/arthurbepop/pega-oferta && cd pega-oferta` |
| 4 | Instalar e subir | `./instalar.sh` (instala tudo e abre `http://localhost:3000/instalar`) |
| 5 | Conferir os testes | `npm test` (todos devem passar) |
| 6 | (Opcional) Comentário com IA | Pegar uma chave grátis em aistudio.google.com/apikey, copiar `.env.example` para `.env` e colar em `GEMINI_API_KEY` |

## 3. Configurar no painel

| # | Tela | O que fazer |
|---|---|---|
| 1 | Instalação guiada (`/instalar`) | Criar a conta e seguir os passos. WhatsApp pode pular por enquanto |
| 2 | Contas de Afiliado | Colar as tags do ML, Shopee e Amazon. **Tag vazia = link sai sem a sua comissão** |
| 3 | Conexões → Telegram (Bot API) | Colar o token do bot e criar uma conexão por canal (`@seu_canal`) |
| 4 | Grupos / canais | Para cada canal, escolher os nichos (tabela abaixo) e deixar no modo **manual** no primeiro dia |
| 5 | Fontes | Desligar as fontes de nichos que você não usa (casa, pet, mercado...) para o coletor focar no que importa |
| 6 | Esteira & Fila | Manter o **modo teste** ligado até conferir as primeiras mensagens |
| 7 | Contas de Afiliado → Modelo de mensagem | Escolher o modelo **Com comentário** (ou incluir `{{comentario}}` no seu). A linha só aparece nas ofertas que se destacam |
| 8 | Fontes | Conferir que **Telegram · EconoMister** e **Telegram · La Promotion** estão ligadas. Colar o link do grupo do Fraguas quando tiver |

### Nichos de cada canal

| Canal | Nichos para marcar | Filtros sugeridos |
|---|---|---|
| Tech | `Tech & Informática` (ou só os subnichos: Placas de vídeo, Notebooks, TVs, Monitores, Periféricos) | Desconto mínimo 15%, lojas Amazon + ML (KaBuM! depois da etapa 5) |
| Perfumes | `Perfumes` | Lojas Amazon + ML (Shopee e AliExpress já são barradas pelo fork) |
| Acessórios | `Acessórios` | Desconto mínimo 20%, todas as lojas |

## 3b. Dois Pila: a mesma oferta no Telegram, WhatsApp e X ao mesmo tempo

| # | Onde | O que fazer |
|---|---|---|
| 1 | Conexões → Telegram (Bot API) | Cadastrar o canal @doispila. Ele aparece sozinho como destino na tela de Grupos |
| 2 | Grupos → Adicionar → Canal do WhatsApp | Colar o link do canal (whatsapp.com/channel/...). Precisa ser admin no mesmo número conectado |
| 3 | Outras redes (Buffer) | Conectar o X no Buffer (grátis até 3 canais) e adicionar como destino |
| 4 | Grupos → Telegram · @doispila → Configurar | Nichos: Tech, Perfumes e Acessórios. Em **Postar junto em**, marcar o canal do WhatsApp e o X. Ligar o automático |
| 5 | Pronto | O Telegram escolhe a melhor oferta e os outros postam a mesma na mesma hora |

| Detalhe | Como funciona |
|---|---|
| X mais seletivo | O X só recebe ofertas com nota 60 ou mais e no máximo 8 por dia (regras das outras redes). As outras saem só no Telegram e no WhatsApp |
| Limite do dia | Cada oferta conta 1 envio por destino. Com 3 destinos, suba o limite diário (Operação) para uns 150 |
| Canal do WhatsApp | Experimental: o bot nunca postou num canal de verdade. Testar no modo teste e depois com uma oferta na mão |

## 4. Primeiro dia no ar (domingo)

| Momento | Ação |
|---|---|
| Manhã | Ver a fila de cada canal e mandar 3 a 5 ofertas na mão. Abrir cada link e confirmar que a tag está nele |
| Tarde | Se as mensagens estiverem boas, desligar o modo teste e passar os canais para **automático** |
| Noite | Divulgar os canais (perfis de clipes, amigos, grupos da faculdade) |
| Depois de 7 dias | Olhar **Rastreamento**: cliques e vendas por canal |

## O que o fork muda em relação ao original

A análise dos perfis de referência está em [REFERENCIAS.md](REFERENCIAS.md).


| Melhoria | Onde |
|---|---|
| Nota usa o desconto **real** (mediana de 90 dias do histórico de preços), não o "de R$ X" da loja | `src/lib/historico-preco.ts`, `src/lib/nota-oferta.ts` |
| Promoção maquiada (preço "de" inflado e preço normal) é barrada | `src/lib/confianca.ts` |
| Nota soma a **comissão estimada** (quanto você ganha por venda) | `src/lib/comissao.ts` |
| Grupos de WhatsApp/Telegram mandam a **melhor nota** primeiro (antes: a mais nova) | `src/lib/grupos.ts` |
| Subnichos de Tech, nicho Perfumes e nicho Acessórios | `src/lib/nichos.ts` |
| Perfume da Shopee/AliExpress não entra (risco de falsificação) | `src/lib/confianca.ts` |
| Comentário pessoal (técnico em hardware, parceiro em perfumes e acessórios, zoeira em achadinho) só nas ofertas que se destacam | `src/lib/frases.ts` |
| Canais do EconoMister e do La Promotion como fonte | `src/lib/nichos.ts` (Fontes gerais) |
| Confere preço e estoque na loja antes de cada envio automático (ideia do PromoGen) | `src/lib/conferir-preco.ts` |
| Comentário escrito por IA com chave grátis do Gemini, com trava contra preço inventado (ideia do PromoGen) | `src/lib/comentario-ia.ts` |

Sem histórico de preço suficiente (produto novo no banco), a nota fica neutra nesse quesito. O histórico enche sozinho com o coletor rodando, então a nota melhora com os dias.

## 5. Depois que os canais estiverem no ar: KaBuM!

| # | Passo | Onde |
|---|---|---|
| 1 | Criar a conta de parceiro na Awin, informando o link do canal de Tech | awin.com/br/getting-started → "Parceiro afiliado" → "Participe como parceiro" |
| 2 | Pedir para entrar no programa da KaBuM! | Dentro da Awin, procurar "KaBuM" |
| 3 | Colar o Publisher ID (número) | Painel → Contas de Afiliado → Awin |
| 4 | Marcar KaBuM! nas lojas do canal de Tech | Grupos / canais |

Até lá, ofertas da KaBuM! não são postadas: sem o seu ID, o bot barra o link para não sair sem a sua comissão.
