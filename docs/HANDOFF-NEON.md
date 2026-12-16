# Handoff do pega-oferta / dois pila para o Neon

Escrito em 16/12/2026. O Claude fica sem limite até 20/12, e talvez você siga por mais tempo. Este arquivo é o ponto de partida: leia inteiro antes de mexer no código.

## 1. O que é o projeto

O pega-oferta é um fork pessoal do bot open-source do Matheus Mongarde (`github.com/arthurbepop/pega-oferta`). Ele roda a marca **dois pila**: garimpa ofertas, troca o link pela tag de afiliado, filtra e dispara nos canais.

- Uso exclusivamente pessoal. Não é para vender nem distribuir.
- O repositório é público por enquanto; vira privado quando o projeto chamar atenção.
- Vale conferir de tempos em tempos se o projeto original do Matheus teve atualização útil.
- Objetivo do Arthur: terminar de desenvolver, deixar rodando sozinho e partir para o próximo projeto. Ele não quer rotina fixa nem ficar no celular o dia todo.

## 2. Como roda

| Item | Detalhe |
|---|---|
| Máquina | PC Windows 11 do Arthur (`C:\Users\Arthur\Projects\pega-oferta`). O notebook Linux não é usado |
| Stack | Next.js 15 + Node 22+ com `node:sqlite` |
| Banco | `dados/pega-oferta.db` (SQLite), com migrações em `src/lib/migrations.ts` |
| Subida | `scripts/tudo.mjs` (`npm run producao`) |
| Deploy | `scripts/deploy-auto.mjs`: quando a `main` fica 15 min parada, o PC puxa e reinicia sozinho. Ou seja, um push na `main` vai para produção |
| Backups | Diário às 03h em `dados/backups/diario-AAAA-MM-DD_.../`, além de `backup-nuvem.mjs` |
| Situação dos jobs | Arquivos JSON em `dados/backups/` (ex.: `monitor-precos.json`, `ia-ganchos.json`, `landing-eventos.json`) |
| Testes | `npm test` (node:test em `tests/`) e `npm run typecheck` |
| Windows Update | Sem permissão para reiniciar o PC sozinho |

Fluxo de trabalho combinado: você é o desenvolvedor. Faça merge direto na `main`, sem PR. O Arthur não abre PowerShell nem roda comandos: reinícios e testes ficam com você.

## 3. Canais e contas

| Canal | Endereço | Observação |
|---|---|---|
| Telegram principal | t.me/doispila, "dois pila \| promoções tech e hardware" | Tech, acessórios, fitness/suplementos, energéticos |
| WhatsApp | Grupo de ofertas + grupo de perfumes, no número do eSIM "Dois Pila" (WhatsApp Business @doispila.ofertas) | Nunca o número pessoal. Links: bit.ly/doispila-whats e bit.ly/doispila-perfumes |
| X | @doispilaofertas (X Premium) | 30 posts/dia, link da oferta na resposta, via Buffer |
| Instagram | @doispilaofertas | Feed só com "bomba" de preço conferido; o resto vai para story. Reels diário |
| TikTok | @doispilaofertas | Porta de entrada da marca. 3 vídeos/dia (12h, 18h, 20h) via Buffer |
| Threads | Desligado | Apagava posts e não dava engajamento |
| Landing | doispila.me (GitHub Pages em `arthurbepop.github.io`) | Contador de visitas e cliques em `/l/evento` |

Afiliados: Mercado Livre, Amazon Associados, Shopee, Awin (Acer aprovada; KaBuM e AliExpress pedidos). App de desenvolvedor do ML "dois pila" está **em revisão** há dias (ver seção 7).

## 4. Regras de negócio (decisões do Arthur)

### Envio

- Janela das 07h à meia-noite. Cupom pode sair à meia-noite.
- Limites por canal: WhatsApp 80/dia, Telegram 60/dia, X 30/dia. Grupo de perfumes espaçado em 30 min.
- Ofertas do **La Promotion** e do **EconoMister** são sempre copiadas, sem barreira de verificação de preço. BUGs (erros de preço) deles saem na hora.
- Prefere deixar passar uma oferta cara de vez em quando a perder uma oferta boa. Oferta sem preço "de" não é descartada; sem desconto conhecido, sai só o valor.
- Desconto acima de 60% sem nenhuma conferência fica travado.
- Acessório só sai se for de marca conhecida ou BUG. Hardware (monitor, iPhone, placa de vídeo) tem mais peso.
- Oferta só sai enquanto o preço ainda está bom: nada de post com preço vencido.
- Perfume é muito importante na marca. Sabão, amaciante e limpeza não contam como perfume.

### Texto e marca

- Tom da enjoei: tudo em minúsculas, falando direto com a pessoa, com toque de humor ("entra no grupo, de graça:", "digita aí no navegador, a gente espera"). Nada robótico.
- Nada que remeta a ineficiência, como "fonte não informou".
- No X, sem negrito em caracteres especiais; linha em branco antes das infos; emoji da primeira linha nunca sozinho embaixo.
- A primeira linha (gancho) é escrita pelo Gemini (`src/lib/gancho-ia.ts`, modelo gemini-3.5-flash-lite), com banco de 836 frases por categoria. O comentário pessoal embaixo da oferta foi removido.
- Cor da marca: azul do mascote Pilinha. Laranja e amarelo só como destaque. Logo "dois pila" em minúsculas com etiqueta azul com "2". Frase: "cada pila conferido".
- Não usar o ditado "mais falso que moeda de 2" nem moeda com o número 2.
- Sem cidade nem endereço do Arthur na landing.

### Reels e TikTok

- Duração padrão de uns 20 s, com tempo para a narração sem acelerar a voz, e voz sincronizada com o vídeo.
- Qualidade profissional, nível de designer e editor. Nada simples.
- Narração pela ElevenLabs (vozes Celina e Paulo em A/B por dia). O Arthur acha que voz feminina retém mais.
- Som: Earshot, Openverse e Real SFX.
- Modelos em rodízio: raio-x do preço, top 3, show da nota, "caro ou barato?", "setup com ofertas de hoje", achado do dia. Há uma crítica automática antes de postar (`src/lib/reel-critica.ts`).
- Selo de conteúdo de IA no TikTok desligado por decisão do Arthur; religar quando as views começarem a chegar.
- No TikTok, a narração e a legenda chamam para doispila.me.

## 5. O que já foi feito (resumo por área)

| Área | Entregue | Onde olhar |
|---|---|---|
| Estabilização | Revisão de segurança com várias vulnerabilidades corrigidas (Fase 3 completa), backups diários, deploy automático, scripts sem janela piscando no Windows | `scripts/`, commits de 13/12 |
| Preço | Histórico robusto por produto (`produto-chave.ts`), nota v2, monitor de preços, preço de mercado pelo Google com Gemini (3+ fontes, mediana, cota diária), correção do "de" inflado | `monitor-precos.ts`, `referencia-preco.ts`, `mercado-google.ts`, `historico-preco.ts` |
| Ganchos | Primeira linha pelo Gemini com trava anti-invenção, cache por oferta e regras de coerência | `gancho-ia.ts`, `ganchos.ts` |
| Reels | Motion graphics feitos pelo Chrome (H.264 + AAC, sem ffmpeg), vários modelos, narração ElevenLabs, trilhas CC0, crítica automática, séries numeradas | `reel-*.ts`, `arte-*.tsx` |
| Redes | Buffer para X, Instagram e TikTok; chamada diária para o grupo do WhatsApp às 18h; feed do Instagram só com bomba conferida | `buffer.ts`, `regras-redes*.ts`, `instagram-criterio.ts` |
| Marca | Pilinha em várias poses e emoções, vilão Preção, figurinhas, recortes das folhas do Gemini | `marca/`, `scripts/recortar-folha.py` |
| Landing | doispila.me com contador de visitas e cliques por canal | `landing-eventos.ts`, `scripts/atualizar-ofertas-landing.mjs` |

O histórico completo está no `git log` da `main`.

## 6. Situação dos dados em 16/12/2026

Medido no backup diário das 03h:

| Métrica | Valor |
|---|---|
| `precos_obs` | 4.394 leituras, todas do tipo `oferta` (nenhuma `pagina` ou `mercado`) |
| Produtos | 2.585 chaves |
| Produtos com leitura em 3+ dias | 73 |
| Produtos com leitura em 5+ dias | 0 |
| `historico_precos` (tabela antiga) | 3.177 registros, 2.758 produtos, 89% com um registro só |

## 7. Pendências, em ordem de prioridade

### 7.1 Revisita de preço pela página (tarefa nova, a mais importante)

Detalhada em `docs/HANDOFF-NEON-historico-precos.md`. Resumo: o monitor de preços já tem a revisita diária, mas só lê pela API do ML, que responde 403 porque o app não foi aprovado. Criar a leitura pela página pública (JSON-LD, meta tags, seletor da loja), começando por Amazon e KaBuM. Isso resolve a maior dor de cabeça do Arthur (referência de preço inflada) e é a base de um produto futuro: um Actor na Apify que responde "esse desconto é real?" para agentes de IA (estudo em https://claude.ai/artifact/9a8uKpmyT6eZnExYeW3Sqn).

### 7.2 App do Mercado Livre

- Está na aba "Em revisão" do DevCenter, com nota de segurança 30 e nada clicável.
- A nota é uma recomendação genérica para apps que lidam com dados de vendedores; o bot só lê preço público.
- O suporte de desenvolvedores do ML só atende integradores certificados (DPP), então não há chamado a abrir.
- Quando for aprovado, o Arthur cola o Client ID e o Secret no painel. O código já usa o app quando ele existe (`ml-api.ts`).

### 7.3 Crescimento (objetivo do Arthur agora)

- Viralizar e ganhar público por tráfego orgânico de desconhecidos. Ele não quer divulgar para conhecidos.
- TikTok é a vitrine principal. Meta futura: TikTok Shop como afiliado.
- Quer mais pautas de vídeo, copiando o mecanismo de formatos que viralizam.
- Quer aprender tráfego pago e aplicar depois.
- Operação de respostas no X: quer o mais automatizada possível, porque acha maçante postar à mão. O Claude Duet foi descartado por exigir aprovação a cada post.

### 7.4 Contas

- KaBuM e AliExpress na Awin: adesão pedida, aguardando.
- bit.ly/doispila reservado para a landing.

## 8. Limites

- Não mexer na passagem livre do La Promotion e do EconoMister.
- Créditos pré-pagos da API Gemini (R$ 30, recarga automática desligada): usar só onde já é usado (ganchos e preço de mercado com cota). Não usar em tarefas de volume, como a revisita diária.
- Nenhuma chave, token ou senha no código, nos commits ou nos logs.
- Não usar o número pessoal do Arthur em nada.
- Não entrar em loop de teste e refatoração. Entregar a parte que funciona primeiro e seguir em frente.
- Mudanças de comportamento visível nos canais (texto, frequência, critério de filtro) seguem as regras da seção 4. Em caso de dúvida real sobre gosto do Arthur, pergunte antes.
