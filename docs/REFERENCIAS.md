# Referências: EconoMister, La Promotion e Fraguas84

Levantamento feito em 04/12/2026 a partir dos perfis públicos no X e das prévias públicas dos canais do Telegram. Horários em Brasília.

## Números

| Perfil | Onde | Seguidores | Posts por dia | Visualizações por post | Horários de pico |
|---|---|---|---|---|---|
| EconoMister | X (@EconoMisterPRO) | 139,6 mil | ~9 | ~55 mil | 19h a 23h |
| EconoMister | Telegram (t.me/EconoMister) | 48,2 mil | 5 a 14 (Black Friday: até 82) | ~7 mil | 15h e 23h a 0h |
| La Promotion | X (@lapromotion_) | 62,2 mil | ~15 | ~13 mil | 12h e 15h |
| La Promotion | Telegram (t.me/LaPromotion) | 182 mil | 90 a 117 | ~4,5 mil | 9h, 13h, 15h e 21h |
| Fraguas84 | Telegram | link do grupo de promoções pendente | | | |

## Lojas mais usadas (links no Telegram)

| Perfil | 1º | 2º | 3º | Outras |
|---|---|---|---|---|
| EconoMister | Mercado Livre | Amazon | Shopee / Magalu | Kabum, Terabyte, Netshoes |
| La Promotion | Shopee (mais da metade) | Mercado Livre | Amazon | Magalu, AliExpress |

## Mesma pessoa?

| Indício | Detalhe |
|---|---|
| Mesmas ofertas, com 1 a 3 minutos de diferença | SSD Kingston (20h24 nos dois), Gillette Venus, Trident, cupom Zé Delivery, Nike Air Max, TV LG 55", cupom ML de R$ 1.000 |
| Bio quase idêntica | "Siga o melhor perfil ... dessa rede" nos dois |
| Mesmo assunto, mesmo dia | Cupom de R$ 5.000 da TV Samsung cancelada, postado nos dois com 1 minuto de diferença |

A evidência é forte, mas não prova: os dois podem estar copiando a mesma fonte.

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
| Fraguas84 | Falta o link do grupo. Se for grupo privado ou sem prévia pública, não dá para ler pelo bot (só pelo Espelho do WhatsApp, se ele tiver grupo lá) |

O bot lê cada canal no máximo uma vez por minuto, troca o link pela sua tag e remonta a mensagem com o seu modelo. Ou seja: o texto deles não é copiado, e você posta até cerca de 1 minuto depois deles. Para ter timing próprio, as fontes Promobit e Pechinchou e o monitor de preço continuam ligados.
