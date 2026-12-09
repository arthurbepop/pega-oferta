# Briefing de assets visuais do dois pila (para o Gemini / Nano Banana)

Regras de cor: `docs/CORES.md`. A marca é **azul**. Este briefing serve para refazer o ícone, os banners e os stickers.

## Paleta (use somente estas cores)

| Papel | Hex | Uso |
|---|---|---|
| Azul da marca | #1a55da | Cor principal, presente em todas as peças e dominante na maioria |
| Azul escuro | #1742a1 | Sombras e detalhes sobre o azul |
| Azul claro | #dde6f9 | Fundos suaves e brilhos |
| Laranja destaque | #f06526 | Só para urgência e ação: corre, piscou subiu, bug, carrinho |
| Amarelo destaque | #f9c716 | Só para preço, desconto e "só 2 pila" |
| Contorno e texto escuro | #161a23 | Contornos e textos sobre amarelo |
| Off-white frio | #f6f7fa | Fundos claros, nunca branco amarelado |
| Branco | #ffffff | Texto sobre azul, laranja ou escuro |

## Regras

- O azul aparece em todas as peças. Laranja e amarelo são destaques e nunca aparecem os dois juntos na mesma peça.
- Destaque ocupa cerca de 10% da peça, como um selo, uma seta ou um ícone. Na maioria das peças, o fundo do selo é azul.
- Contorno grosso #161a23 em tudo, como nos stickers atuais.
- Sombra deslocada em azul escuro #1742a1 (nunca cinza ou preto puro).
- Texto em minúsculas, branco sobre azul ou laranja, e #161a23 sobre amarelo.
- Sem degradê neon, brilho, cromado ou cores fora da tabela.
- Stickers com fundo transparente, em PNG 1024x1024.

## Peças

| Peça | Formato | Cor principal | Destaque |
|---|---|---|---|
| Ícone | 1024x1024 | Fundo #1a55da, mãozinha "dois" branca com contorno | Nenhum |
| Banner X | 1500x500, fundo #f6f7fa | Logo "dois pila" em azul, pilinha | Selo amarelo "só 2 pila" |
| Banner link | 1200x630, fundo #f6f7fa | Logo "dois pila" em azul, pilinha | Selo amarelo "só 2 pila" |
| achadão | sticker | Faixa azul | Lupa e brilhos amarelos |
| bug | sticker | Explosão azul | Borda laranja |
| corre | sticker | Explosão laranja | Linhas de velocidade azuis |
| cupom | sticker | Ingresso azul | Ponta amarela com % |
| esgotou | sticker | Placa #161a23 | Moldura azul |
| frete grátis | sticker | Pílula azul | Caminhão laranja |
| mãozinha dois | sticker | Círculo azul | Nenhum |
| menor preço | sticker | Etiqueta azul | Seta amarela para baixo |
| pilinha etiqueta | sticker | Pilinha azul fazendo joinha | Círculo azul claro atrás |
| pilinha etiqueta dois | sticker | Pilinha azul andando | Carrinho laranja |
| piscou subiu | sticker | Balão laranja | Seta azul para cima |
| só 2 pila | sticker | Estrela amarela | Texto #161a23 e borda azul |
| tá valendo | sticker | Selo azul | Joinha e brilhos amarelos |
| voltou | sticker | Pílula azul | Seta circular branca |

## Prompt base

> Sticker vetorial estilo cartoon flat para um canal brasileiro de ofertas chamado "dois pila". Contorno grosso #161a23, cores chapadas sem degradê. Cor principal azul #1a55da com sombra deslocada em #1742a1. Destaque: <DESTAQUE> (só esse elemento, cerca de 10% da peça). Use somente #1a55da, #1742a1, #dde6f9, <COR DO DESTAQUE>, #161a23, #f6f7fa e branco. Texto em minúsculas: "<TEXTO>". Fundo transparente, 1024x1024, centralizado.

Troque `<TEXTO>`, `<DESTAQUE>` e `<COR DO DESTAQUE>` pelos valores da tabela de peças. Depois de gerar, salve em `public/marca/stickers/` com os mesmos nomes e confira com o checklist do `docs/CORES.md`.
