# Handoff de marketing do dois pila (para o Neon e o time de marketing)

Escrito pelo Claude em 17/12/2026, 19h. O Claude volta no domingo, 20/12, e retoma de onde o time parar.
Complementa o `docs/HANDOFF-NEON.md` (técnico, de 16/12). Onde os dois discordarem sobre marketing, vale este.

## 0. Como usar este arquivo

| Quem | O que fazer |
|---|---|
| Neon | Ler inteiro. Você é o coordenador do time de marketing e continua sendo o desenvolvedor do bot |
| Agentes especialistas (agentes.chat) | Ler as seções 1, 2, 3, 4 e a sua ficha na seção 7 |
| Todos | Antes de parar, atualizar `docs/STATUS-MARKETING.md` (seção 10). É dele que o Claude parte no domingo |

## 1. Objetivo

- **Viralizar e ganhar público por tráfego orgânico de desconhecidos.** O Arthur não divulga para conhecidos e não quer parecer "mendigo de like". Nunca sugerir isso.
- **TikTok é a porta de entrada.** Instagram vem junto. Meta futura: virar afiliado do TikTok Shop (conferir os requisitos quando chegar perto).
- Todo conteúdo leva para o **grupo do WhatsApp** (principal) e o Telegram, via **doispila.me**. Nunca anunciar o link de afiliado direto (a Shopee proíbe).
- O Arthur **não grava vídeo** e não quer ficar no celular. Tudo precisa sair pronto e automático. Ele só clica em painéis de terceiros quando guiado uma etapa por vez.

## 2. Marca

| Item | Regra |
|---|---|
| Nome | "dois pila", sempre em minúsculas |
| Frase | "cada pila conferido" (a promessa é: desconto conferido de verdade) |
| Tom | Estilo enjoei: minúsculas, falando direto com a pessoa, humor leve. Ex.: "entra no grupo, de graça:", "digita aí no navegador, a gente espera". Nada robótico nem instrução seca |
| Cor | Azul do mascote. Laranja e amarelo só como destaque |
| Mascote | Pilinha (etiqueta de preço azul). Vilão: Preção. Assets em `marca/` |
| Logo | "dois pila" em minúsculas com etiqueta azul com "2" |
| Proibido | Travessão (—). "mais falso que moeda de 2". Moeda com o número 2. Qualquer coisa que pareça ineficiência ("fonte não informou"). Cidade ou dados pessoais do Arthur |
| Gosto visual do Arthur | Apple, enjoei, estética japonesa, vitoriana e gótica. Valoriza escolhas fora do comum. Rejeita o genérico com "cara de IA" |
| Qualidade | Vídeo e arte só em nível profissional de designer/editor. Nada simples |

## 3. Canais e números reais (17/12/2026)

| Canal | Endereço | Situação |
|---|---|---|
| TikTok | @doispilaofertas | 3 vídeos/dia (12h, 18h, 20h) via Buffer. 58 a 85 views por vídeo, **tempo médio assistido de 1,7 a 3,3 s** em vídeos de ~20 s. 0 compartilhamentos, 0 comentários |
| Instagram | @doispilaofertas | Reels diário às 20h. Reels: 1 a 137 views. Feed de imagens: 48 posts somaram 74 views. Feed agora só com "bomba" de preço conferido; o resto vai pro story |
| X | @doispilaofertas (Premium) | 30 posts/dia, link na resposta. **É o canal que mais gera clique**: 154 cliques em links curtos nos últimos 5 dias (pode incluir robôs de pré-visualização). Buffer não traz métrica do X; leitura manual em `docs/metricas-x.md` |
| WhatsApp | grupo ofertas (bit.ly/doispila-whats) e grupo perfumes (bit.ly/doispila-perfumes) | ~80 envios/dia. Número de membros ainda não é medido automaticamente |
| Telegram | t.me/doispila, "dois pila \| promoções tech e hardware" | ~60 envios/dia |
| Landing | doispila.me | 8 visitas em 30 dias, 1 clique para o grupo (`dados/backups/landing-eventos.json`) |
| Threads, Pinterest | desligados | Threads apagava posts; Pinterest descartado |

Comissão: tabela `vendas` está vazia (nenhuma venda sincronizada ainda).

## 4. Diagnóstico (o que os números dizem)

1. **O problema número 1 é o primeiro segundo do vídeo.** O TikTok entrega cada vídeo para uns 60 a 85 desconhecidos (o teste inicial) e quase todos saem em 2 a 3 s. Sem retenção, o algoritmo não amplia. Nenhum ajuste de horário, hashtag ou volume resolve isso antes.
2. Os vídeos abrem com o produto e o preço, no formato de catálogo. Quem não estava procurando aquele produto não tem motivo para ficar. Falta uma tensão no primeiro quadro (pergunta, contradição, algo estranho na tela, número absurdo).
3. Muitos vídeos seguidos de perfume. Variar nicho e formato.
4. Zero comentários e compartilhamentos: não existe nada no vídeo pedindo ação ou provocando opinião.
5. O X traz cliques, mas quase nada vira membro de grupo. O funil está furado na passagem para o grupo.
6. Amostra ainda pequena. Não fazer teste A/B fino agora; mudar o formato com força e olhar a retenção.

## 5. A máquina de conteúdo que já existe

| Peça | Como funciona | Onde |
|---|---|---|
| Motor de Reels | Motion graphics renderizado no Chrome (H.264 + AAC), ~20 s, 9:16 | `src/lib/reel-video.ts`, `reel-roteiro.ts`, `arte-*.tsx` |
| Modelos | adivinha o preço, top 3, raio-x do preço (precisa de histórico), show da nota, caro ou barato?, setup com ofertas de hoje | `reel-roteiro.ts`, `modeloDoReel()` em `posts-especiais.ts` |
| Grade | TikTok 12h (bomba/raio-x/caro ou barato), 18h (top 3/show da nota/setup), 20h (o do dia, também no Instagram). Cada horário só tenta até 1h depois; bot fora do ar = vídeo perdido | `posts-especiais.ts` (`tiktok_extras`, `reels_hora`) |
| Séries | Numeradas com selo no vídeo ("adivinha o preço #3") | `reel-serie.ts` |
| Narração | ElevenLabs (plano Starter). Celina oficial, Paulo em A/B por dia. Voz feminina é a preferência. Voz sincronizada, sem acelerar | `reel-narracao.ts` |
| Som | Earshot, Openverse e Real SFX (aprovados pelo Arthur) | `assets/reel/` |
| Crítica automática | Antes de postar: som, duração, quadro vazio, gancho vazio. Reprovado cai pro "adivinha" | `reel-critica.ts` |
| Filtro | Reels sem BUG nem preço absurdo, sem oferta maquiada ou acima do mercado | `instagram-criterio.ts`, `mercado-google.ts` |
| Legenda TikTok | Busca na 1ª linha (SEO), pergunta no fim, hashtags da categoria, chamada "digita aí doispila.me". Selo de IA desligado por decisão do Arthur (religar quando as views chegarem) | `reel-texto.ts`, `reel-serie.ts` |
| Publicação | Buffer grátis: 3 canais (TikTok `6b2031f7b77058c040c0931c`, Instagram `6b1b66145ead0a865d8de72d`, X `6b17245d5ead0a865d4c3000`), máx. 10 posts agendados, reserva mensal em `buffer-cota.ts`. Timeout do Buffer não gera repost (evita duplicado) | `buffer.ts` |
| Outros posts | Corre do dia (12:30 e 20:30), chamada pro grupo (18h), convite semanal, cupons, achado absurdo, repost quando o preço cai | `posts-especiais.ts` |
| Medição | Cliques em links curtos (tabelas `cliques` + `links_curtos`), contador da landing por origem (`?o=meta` para anúncio), métricas por post pelo Buffer (TikTok e Instagram) | `landing-eventos.ts` |

## 6. O que já foi decidido ou descartado

| Assunto | Decisão |
|---|---|
| Google Ads | Não (landing de ponte é reprovada) |
| Meta Ads | Depois: só quando soubermos quanto rende um membro. Teste previsto: impulsionar o melhor Reels, R$ 10 a 15/dia por 7 dias, levando pra doispila.me?o=meta. O Arthur cria a conta e põe o cartão |
| Higgsfield Virality Predictor | Caro (US$ 19/mês). Descartado |
| Claude Duet na operação do X | Descartado: pede aprovação a cada post |
| Canal do WhatsApp | Não criar; o grupo é o principal |
| Diretórios de grupos | gruposwhats.app, linkdegrupo.com.br, tgstat.com cadastrados; GruposZap (R$ 9,79) em espera |
| Trial Reels do Instagram | Boa ideia para formato novo, mas exige o celular do Arthur |
| Wan 2.2 (vídeo IA) | Ideia em aberto: animar foto de produto para B-roll (Kaggle grátis ou fal/Replicate centavos por clipe). Não decidido |
| Operação de respostas no X | Kit às 12h e 19h no privado do Telegram; o Arthur acha maçante postar à mão e quer o máximo de automação |

## 7. Time de marketing no agentes.chat (proposta)

O agentes.chat funciona como um Slack com agentes: canais, threads, tarefas, wiki e Drive. Sugestão de canais: `#marketing` (coordenação), `#pautas`, `#reels`, `#metricas`, `#x-respostas`. Este arquivo vai na wiki.

| Agente | Missão | Entrega | Cadência |
|---|---|---|---|
| **Neon (coordenador e dev)** | Transformar o que o time decide em código no bot e manter a máquina rodando | Commits na `main`, `STATUS-MARKETING.md` atualizado | Contínua |
| **Estrategista de crescimento** | Decidir o próximo experimento pelo diagnóstico, não por palpite | 1 hipótese por semana com métrica de sucesso | Semanal |
| **Analista de métricas** | Ler Buffer (TikTok/Instagram), `cliques`, `landing-eventos.json` e montar o placar por modelo de vídeo: views, tempo médio assistido, % que chega ao fim, compartilhamentos | Placar em `#metricas` | Diário curto, semanal completo |
| **Roteirista de vídeo curto** | Ganchos dos 2 primeiros segundos e roteiros novos, copiando o *mecanismo* de vídeos que viralizam (não o conteúdo) | 5 ganchos novos por modelo + 1 formato novo por semana | Diário |
| **Diretor de arte e motion** | Primeiro quadro que prende, ritmo, legenda grande, contraste no celular | Especificação visual que o Neon implementa no motor | Por formato |
| **Pesquisador de tendências** | Achar formatos, sons e temas que estão subindo em achadinhos/tech/perfume no TikTok BR | 3 referências comentadas por dia, com o porquê | Diário |
| **Social e comunidade** | Respostas no X para quem pede indicação, respostas a comentários, CTA de comentário | Rascunhos prontos; publicar só o que for automático e aprovado | Diário |
| **Tráfego pago (dormente)** | Só acorda quando houver valor por membro | Plano do teste no Meta | Depois |

Regras do time: cada agente entrega coisa concreta, não relatório de esforço. Sem revisões intermediárias entre agentes por ritual: quem implementa é o Neon, e ele decide quando algo está pronto. O Arthur só é chamado para o que está na seção 9.

## 8. Backlog priorizado

| # | Tarefa | Por quê | Quem |
|---|---|---|---|
| 1 | **Refazer os 2 primeiros segundos de todos os modelos.** Gancho visual e falado no quadro 0 (pergunta, contradição, número absurdo, "esse preço tá errado?"), sem logo nem introdução, texto grande no centro, movimento já no 1º quadro | Tempo médio de 2 s é o gargalo | Roteirista + Diretor de arte, Neon implementa |
| 2 | Medir **retenção por modelo** (tempo médio assistido / duração) e guardar por vídeo em `dados/backups/reels-placar.json`, lendo do Buffer | Sem isso o time não sabe o que ganhou | Analista + Neon |
| 3 | Variar nicho na grade: no máximo 1 vídeo de perfume por dia no TikTok; priorizar tech/hardware que gera reação | 5 dos últimos 8 vídeos eram perfume | Neon |
| 4 | Formatos novos com tensão: "acertou ou errou?" (preço antes de revelar), "o mais barato que achamos hoje", "desconto de mentira vs de verdade" (usa o raio-x e o preço de mercado), bastidores da verificação ("cada pila conferido") | A marca tem uma promessa única: desconto conferido | Roteirista + Neon |
| 5 | CTA de comentário no Instagram: "comenta QUERO que a gente manda o link no direct", com ManyChat grátis mandando link da oferta + convite do grupo. No TikTok segue "digita aí doispila.me" | Comentário puxa alcance e leva pro grupo | Social (passo a passo pro Arthur, uma etapa por vez) + Neon |
| 6 | Medir membros dos grupos todo dia (Baileys lê o tamanho do grupo; Telegram pela API do bot) e pôr no relatório das 23:50 | Hoje não sabemos se algo traz membro | Neon |
| 7 | Melhorar a passagem X → grupo: o X traz cliques, mas eles vão pra loja. Testar chamada pro grupo em parte das respostas | Funil furado | Estrategista + Neon |
| 8 | Operação de respostas no X mais automática (rascunho pronto e fila), sem violar regras do X | Pedido do Arthur | Social + Neon |
| 9 | Meta Ads quando o valor por membro fechar | Seção 6 | Tráfego pago |

## 9. Limites e aprovações

- Pedem o "sim" do Arthur antes: gastar dinheiro (anúncio, plano, crédito), criar conta nova, mudar bio/nome/foto dos perfis, publicar formato novo de conteúdo pela primeira vez, mexer em segurança das contas.
- Livre para o time: código no bot com merge direto na `main` (sem PR), ajuste de grade, ganchos e roteiros dentro das regras da seção 2.
- O Arthur não roda comandos nem abre PowerShell. Reinício e teste ficam com o Neon.
- Nunca: chave, token ou senha em código, commit, log ou chat; número pessoal do Arthur; pedir seguidor/like para conhecidos; tirar marca d'água de terceiros; mexer na passagem livre do La Promotion e do EconoMister.
- Créditos da API Gemini (R$ 30, sem recarga): só nos usos atuais (ganchos e preço de mercado). Nada de volume.
- ElevenLabs Starter tem cota mensal de caracteres: não gerar narração em massa para teste.
- Sem loop de teste e refatoração: entregar a parte que funciona e seguir.
- Modelo: o Arthur quer o Claude Opus 5.5 no esforço low quando for Claude. Neon segue no Gemini.

## 10. Estado do repositório e ponto de parada

- A `main` local do PC está **1 commit à frente** do GitHub (`596e1ac`, correção do vídeo duplicado no Buffer) e este handoff também foi commitado só localmente. Primeiro passo do Neon: fazer push da `main` (o Claude não tem credencial do GitHub aqui).
- Arquivos soltos na raiz (`HANDOFF-CARBON.md`, `HANDOFF-NEON.md`, um arquivo chamado `=`) são antigos; podem ir para `docs/arquivo/` ou ser apagados.
- Antes de parar (fim do limite ou sábado à noite), o Neon escreve `docs/STATUS-MARKETING.md` com: o que foi feito (commits), o que está pela metade, números do placar, decisões que o Arthur tomou e a próxima tarefa. O Claude começa por ele no domingo.
