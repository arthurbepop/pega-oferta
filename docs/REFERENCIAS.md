# Referências: EconoMister, La Promotion e Fraguas84

Levantamento feito em 04/12/2026 a partir dos perfis públicos no X e das prévias públicas dos canais do Telegram. Horários em Brasília.

## Números

| Perfil | Onde | Seguidores | Posts por dia | Visualizações por post | Horários de pico |
|---|---|---|---|---|---|
| EconoMister | X (@EconoMisterPRO) | 139,6 mil | ~9 | ~55 mil | 19h a 23h |
| EconoMister | Telegram (t.me/EconoMister) | 48,2 mil | 5 a 14 (Black Friday: até 82) | ~7 mil | 15h e 23h a 0h |
| La Promotion | X (@lapromotion_) | 62,2 mil | ~15 | ~13 mil | 12h e 15h |
| La Promotion | Telegram (t.me/LaPromotion) | 182 mil | 90 a 117 | ~4,5 mil | 9h, 13h, 15h e 21h |
| Fraguas84 | Telegram (t.me/Fraguas84Oficial) | 179 mil | ~66 (dia cheio) | ~3,9 mil | 9h (o maior pico de todos) e 23h |

## Lojas mais usadas (links no Telegram)

| Perfil | 1º | 2º | 3º | Outras |
|---|---|---|---|---|
| EconoMister | Mercado Livre | Amazon | Shopee / Magalu | Kabum, Terabyte, Netshoes |
| La Promotion | Shopee (mais da metade) | Mercado Livre | Amazon | Magalu, AliExpress |
| Fraguas84 | AliExpress | Mercado Livre | Shopee | Amazon |

## Mesma pessoa?

| Indício | Detalhe |
|---|---|
| Mesmas ofertas, com 1 a 3 minutos de diferença | SSD Kingston (20h24 nos dois), Gillette Venus, Trident, cupom Zé Delivery, Nike Air Max, TV LG 55", cupom ML de R$ 1.000 |
| Bio quase idêntica | "Siga o melhor perfil ... dessa rede" nos dois |
| Mesmo assunto, mesmo dia | Cupom de R$ 5.000 da TV Samsung cancelada, postado nos dois com 1 minuto de diferença |

A evidência é forte, mas não prova: os dois podem estar copiando a mesma fonte.

## Fraguas84: o que se vê

| Ponto | Detalhe |
|---|---|
| Foco | Hardware e periféricos: periféricos, SSD, monitor, memória, processador, fonte e gabinete, notebook, console |
| Formato | Emoji diferente a cada post, título, "R$ X no PIX com cupom: CODIGO", "Link do produto" e "(anuncio)". Quase todo post tem foto |
| Preço | Mostra só o preço final no Pix, sem "de R$": o destaque é o valor que a pessoa paga |
| Horário | Rajada às 9h (38 posts numa hora) e outra perto das 23h |

## Os três postam as mesmas ofertas

Na manhã de 04/12, Fraguas84 e La Promotion postaram as mesmas ofertas com poucos minutos de diferença (teclado Akko, Galaxy A57 com Watch8, fonte Montech, cadeira Mônaco), quase todas com o mesmo cupom do Mercado Livre (PROMOTECHCASA). Ou seja: boa parte do conteúdo vem das campanhas que as próprias lojas mandam para os afiliados, e todo mundo posta igual. O que diferencia um canal é a curadoria (o que **não** postar), o comentário e o timing.

## O que funciona neles

| Padrão | Onde aparece | Como o fork aproveita |
|---|---|---|
| Os posts mais vistos são comentários e zoeira, não ofertas ("Passaro a mão no ps5", "Black friday tão brutal...") | X do EconoMister | Variável `{{comentario}}`: linha pessoal só nas ofertas que se destacam |
| "Bug" e preço absurdo viralizam (tênis a R$ 10: 158 mil visualizações) | X dos dois | Situação "achadinho" com comentário de zoeira |
| Canal de volume, com modelo fixo e foto em 100% dos posts | Telegram do La Promotion | Piloto automático com modelo de mensagem e foto |
| Canal curado, com menos posts e mais contexto ("Regional", "Vendido por Amazon", "Resgate o cupom do anúncio") | Telegram do EconoMister | Nota com desconto real e comissão escolhe as melhores primeiro |
| Post só de cupom, sem produto | Os dois | Tela de Cupons do pega-oferta |
| Comunidade ao redor (chat do canal, Discord com 14,9 mil membros, marketplace) | Os dois | Próximo passo: grupo de bate-papo ligado a cada canal |
| Volume explode em datas (Black Friday 5 a 10x) | Os dois | Calendário de campanhas (Shopee 12.12, etc.) |

## Como entram no bot

| Fonte | Situação |
|---|---|
| t.me/EconoMister | Já vem ligada no fork (Fontes gerais) |
| t.me/LaPromotion | Já vem ligada no fork (Fontes gerais) |
| t.me/Fraguas84Oficial | Já vem ligada no fork (Fontes gerais). O formato dele ("R$ X no PIX com cupom: CODIGO") é lido certinho pelo bot |

O bot lê cada canal no máximo uma vez por minuto, troca o link pela sua tag e remonta a mensagem com o seu modelo. Ou seja: o texto deles não é copiado, e você posta até cerca de 1 minuto depois deles. Para ter timing próprio, as fontes Promobit e Pechinchou e o monitor de preço continuam ligados.

# PromoGen (UaiSystems)

SaaS fechado, pago por crédito (1 crédito = 1 post enviado; de R$ 19,90 por 100 posts até R$ 399,90 por 10.000). Só o ProxyGen é aberto (github.com/uaisystems/proxygen). Levantado em 04/12/2026 em promogen.uaisystems.com.br.

## Comparação com o fork

| Recurso do PromoGen | No pega-oferta (fork) |
|---|---|
| Relê o preço na loja antes de cada post do piloto (esgotou ou saiu da regra: não posta) | ✅ Implementado no fork (`src/lib/conferir-preco.ts`) |
| Texto com IA usando a chave da pessoa (Gemini grátis), sem nunca deixar a IA escrever preço ou link | ✅ Implementado no fork para o `{{comentario}}` (`src/lib/comentario-ia.ts`) |
| Bloqueia link com a tag de outra pessoa | ✅ Já existia |
| Modo teste, horário, limite por dia e intervalo no WhatsApp | ✅ Já existia (padrão 08h às 23h, 80 por dia, 45 s) |
| Nunca publica duas vezes | ✅ Já existia |
| Monitor de preço com alvo | ✅ Já existia |
| Story pronto para o Instagram | ✅ Já existia (arte de story) |
| Extensão do navegador | ✅ Já existia (`extensao-chrome`) |
| Preço no Pix como campo separado | ✅ Implementado no fork: `{{preco_pix}}` e "no Pix" no bloco de preço |
| KaBuM! | ✅ Implementado no fork: link da KaBuM vira deep link da Awin (loja 17729) com o seu Publisher ID |
| Busca por palavra-chave na Shopee como fonte | ❌ Próximo passo (a API da Shopee já está integrada) |
| Radar de cupons que vencem em 48 h | ❌ Próximo passo |
| Equipe, várias lojas, 2FA | Não se aplica (roda no seu computador) |

## Configurar o que veio dele

| Variável no `.env` | O que faz |
|---|---|
| `GEMINI_API_KEY` | Liga o comentário escrito por IA. Chave grátis em aistudio.google.com/apikey |
| `GEMINI_MODEL` | Modelo (padrão `gemini-2.5-flash`) |
| `PEGA_CONFERIR_PRECO=0` | Desliga a conferência de preço antes do envio |
| `PEGA_CONFERIR_PRECO_ESTRITO=1` | Também não posta quando a loja não deixa ler o preço |
