# Briefing de assets visuais do dois pila (para o Gemini / Nano Banana)

Regras de cor: `docs/CORES.md`. Este briefing serve para refazer o banner, o ícone e os stickers dentro do novo sistema.

## Paleta (use somente estas cores)

| Papel | Hex | Uso |
|---|---|---|
| Laranja da marca | #f06526 | Cor principal, presente em todas as peças |
| Laranja escuro | #af4d21 | Sombras e detalhes sobre o laranja |
| Amarelo destaque | #f9c716 | Só para preço, desconto e "só 2 pila" |
| Azul do mascote | #1a55da | Só o pilinha (etiqueta) e peças informativas (frete, menor preço) |
| Contorno e texto escuro | #181614 | Contornos, textos e fundo das peças escuras |
| Off-white quente | #f7f5f0 | Fundos claros, nunca branco frio |
| Branco | #ffffff | Texto sobre laranja, azul ou escuro |

## Regras

- Laranja sempre presente. Amarelo e azul nunca dominam a mesma peça juntos.
- Contorno grosso #181614 em tudo, como nos stickers atuais.
- Sombras levemente laranja ou marrom, nunca cinza frio ou preto puro.
- Texto em minúsculas, com contraste alto (branco sobre cor escura, #181614 sobre amarelo).
- Sem degradê neon, brilho, cromado ou cores fora da tabela.
- Fundo transparente nos stickers (PNG 1024x1024).

## Peças

| Peça | Formato | Conteúdo |
|---|---|---|
| Ícone | 1024x1024, fundo #f06526 | Mãozinha "dois" (v) em branco com contorno #181614 |
| Banner | 1500x500 (X) e 1200x630 (link) | Fundo #f7f5f0, logo "dois pila", pilinha azul, um selo amarelo de preço |
| Stickers (14) | 1024x1024, transparente | achadão, bug, corre, cupom, esgotou, frete grátis, mãozinha dois, menor preço, pilinha etiqueta (2), piscou subiu, só 2 pila, tá valendo, voltou |

## Prompt base

> Sticker vetorial estilo cartoon flat para um canal brasileiro de ofertas chamado "dois pila". Contorno grosso #181614, cores chapadas sem degradê, usando somente #f06526 (laranja), #af4d21, #f9c716 (amarelo, só destaque), #1a55da (azul, só mascote), #f7f5f0 e branco. Texto em minúsculas: "<TEXTO>". Fundo transparente, 1024x1024, centralizado, sombra leve marrom.

Depois de gerar, salve em `public/marca/stickers/` com os mesmos nomes e confira com o checklist do `docs/CORES.md`.
