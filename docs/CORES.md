# Guia de cores do pega-oferta

Base: princípios de contenção de cor (Isaac, "Color for Designers", dez/2026) e WCAG 2.2. Vale para o painel, a vitrine, a bio e as artes das redes.

## 1. Base

| Regra | Como aplicar |
|---|---|
| Paleta discreta | Cores fortes cansam quando ocupam a tela inteira. A maior parte da paleta fica apagada, e a cor forte entra só no que precisa de atenção, como o botão principal. |
| Teste em escala de cinza | Deixe a tela em preto e branco. Se ainda dá para saber o que é importante, a hierarquia está no contraste. Se tudo vira o mesmo cinza, a tela depende demais de cor. |

## 2. Montando a paleta

| Regra | Como aplicar |
|---|---|
| Toda cor tem função | Cada cor precisa de um motivo claro para existir. Cor sem função sai. |
| Uma cor de marca | Uma única cor identifica o produto. O resto é branco, cinzas e quase-preto. |
| 60-30-10 | Cerca de 60% dominante (geralmente neutro), 30% secundário e 10% destaque. Use como ponto de partida quando a tela parecer sem graça ou carregada. |
| Escala de 10 tons | Cada cor vira uma escala 50, 100, 200 até 900, do mais claro ao mais escuro. Fundos e estados de hover saem da escala, nunca de um tom inventado na hora. |
| Gerar a escala | Coloque um quadro preto embaixo de um quadro com a cor principal e baixe a opacidade do de cima em passos de 20% (80, 60, 40...). Depois pegue cada tom com o conta-gotas. |

## 3. Cor na interface

| Regra | Como aplicar |
|---|---|
| Nome pela função | Tokens com nome de papel (`texto-secundario`, `erro`), não de cor (`cinza-500`, `vermelho`). Isso facilita modo escuro, rebrand e handoff. |
| Vermelho e verde reservados | Vermelho só para erro e verde só para sucesso. Nunca como decoração. |
| Uma cor para o que é clicável | A cor que indica clique não aparece em títulos ou ícones decorativos. |
| Todos os estados | Botões e campos têm padrão, hover, pressionado, foco e desabilitado, geralmente um tom acima ou abaixo na escala. |
| Modo escuro não é inverter | Cinza escuro em vez de preto puro, superfícies um pouco mais claras para dar profundidade e cores fortes menos saturadas. |

## 4. Contraste e acessibilidade

| Regra | Como aplicar |
|---|---|
| Contraste mínimo | Texto de corpo com pelo menos 4.5:1. Cinza claro sobre branco parece limpo, mas fica ilegível em condições reais. |
| Cor não é a única pista | Erro leva ícone ou mensagem além da cor. Em gráficos, rotule os dados direto em vez de depender só da legenda colorida. |

## 5. Detalhes finos

| Regra | Como aplicar |
|---|---|
| Luminosidade varia por matiz | Amarelo parece mais claro e azul mais escuro no mesmo valor numérico. Ao montar a escala, confie no olho. |
| Cinzas tingidos | Os neutros levam um pouco do matiz da marca: marca quente pede cinza quente, e paleta fria pede cinza frio. |
| Julgar no contexto | Um cinza parece mais claro sobre preto do que sobre branco, e o laranja muda ao lado de azul ou de amarelo. Avalie sempre na tela real. |
| Sombras tingidas | A sombra pega a cor do ambiente: sobre fundo azul, uma sombra levemente azulada parece mais natural que preto a 25%. |

## Checklist antes de entregar uma tela

- [ ] Só uma cor de marca e o resto em neutros?
- [ ] A cor forte aparece apenas na ação principal e nos destaques?
- [ ] Todos os valores vêm dos tokens da escala, com nomes por função?
- [ ] A cor de clique não aparece em nada decorativo?
- [ ] Todos os estados (hover, pressionado, foco, desabilitado) estão desenhados?
- [ ] A tela passa no teste em escala de cinza?
- [ ] Texto de corpo tem contraste de pelo menos 4.5:1?
- [ ] Erro e sucesso têm ícone ou texto além da cor?
- [ ] O modo escuro usa cinza escuro, e não preto puro?

## Para agentes de IA
Ao criar ou alterar interface, siga este guia e use somente os tokens definidos aqui. Se precisar de uma cor nova, proponha o token, o papel e o motivo em vez de usar um hex direto.

## Paleta oficial (azul, dez/2026)

| Papel | Valor | Onde |
|---|---|---|
| Marca | Escala `--marca-50` a `--marca-900`, com 500 = #1a55da (azul do mascote pilinha) | Tudo |
| Marca na interface | `--fogo` = marca-500 (contraste 6.3:1 no branco); hover em marca-600 | Item ativo do menu, foco, destaques (10%) |
| Ação principal | `--acao` grafite frio #161a23 | Botões principais. O azul não vira decoração |
| Neutros frios | #f6f7fa, #eceef3, #d5d9e2, #656c7d, #4f5666, #161a23, #0f1115 | Fundo (60%) e texto/superfícies (30%) |
| Sombras | rgba(22, 26, 35, ...) | Sombra levemente azulada, não preto puro |
| Estados | ok #15803d, alerta #a16207, erro #be123c, sempre com ícone ou texto | Painel |
| Paleta de expressão | azul #1a55da (dominante), laranja #f06526 e amarelo #f9c716 (destaques), contorno #161a23 | Só stickers, artes das redes e mascotes |

Os mesmos valores estão em `src/lib/marca.ts`, para as artes geradas como imagem, onde variável CSS não funciona.

## Por que esta paleta segue o artigo

| Regra do artigo | Como foi aplicada |
|---|---|
| Uma cor de marca | Só o azul identifica o dois pila. Laranja e amarelo ficam como destaque nas peças de expressão |
| Escala de 10 tons | Gerada a partir do #1a55da, misturando com branco (50 a 400) e com o quase-preto frio (600 a 900) |
| Cinzas tingidos | Paleta fria pede cinza frio: os neutros levam um pouco do azul (antes eram quentes, pensados para o laranja) |
| Uma cor para o clicável | O azul marca o item ativo, o foco e os links. Títulos e ícones decorativos ficam em neutro |
| Vermelho e verde reservados | Só para erro e sucesso |
| Modo escuro não é inverter | Fundo #0f1115 (cinza escuro), superfícies um pouco mais claras, azul da marca em tom 400 no escuro |
| Contraste | Texto de corpo #4f5666 tem 7.3:1 no branco; texto apagado #656c7d tem 5.3:1 |

## Exceções (mantêm cores próprias)

| Item | Motivo |
|---|---|
| Logos de lojas e redes (Amazon, Shopee, Instagram, WhatsApp, Telegram) | São marcas de terceiros |
| Prévia de mensagem do WhatsApp | Imita a interface real do app |
| Mascotes da tela de acesso e stickers | Usam a paleta de expressão |

## Histórico

| Data | Mudança |
|---|---|
| 09/12/2026 | Auditoria: as 11 cores do menu viraram neutras, o laranja duplicado do foco e da info saiu, e o alerta ganhou âmbar próprio |
| 09/12/2026 | Marca testada em laranja e trocada para azul a pedido do Arthur. Neutros passaram de quentes para frios |
