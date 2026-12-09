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

## Paleta oficial

| Papel | Valor | Onde |
|---|---|---|
| Marca | Escala `--marca-50` a `--marca-900`, com 500 = #f06526 (laranja do logo e dos stickers) | Tudo |
| Marca na interface | `--fogo` = marca-700 (#af4d21, contraste 5.4:1 no branco) | Painel, vitrine, bio |
| Neutros quentes | #f7f5f0, #efeae2, #d9d4cc, #857e75, #57524b, #181614, #121110 | Tudo |
| Estados | ok #15803d, alerta #a16207, erro #be123c, sempre com ícone ou texto | Painel |
| Paleta de expressão | laranja #f06526, amarelo #f9c716 (destaque de preço), azul #1a55da (mascote pilinha), contorno #181614 | Só stickers, artes das redes e mascotes |

Os mesmos valores estão em `src/lib/marca.ts`, para as artes geradas como imagem, onde variável CSS não funciona.

## Exceções (mantêm cores próprias)

| Item | Motivo |
|---|---|
| Logos de lojas e redes (Amazon, Shopee, Instagram, WhatsApp, Telegram) | São marcas de terceiros |
| Prévia de mensagem do WhatsApp | Imita a interface real do app |
| Mascotes da tela de acesso e stickers | Usam a paleta de expressão, que é intencional; o resto da interface fica contido |

## Tokens atuais (src/app/globals.css)

| Papel | Token | Situação |
|---|---|---|
| Fundo (60%) | `--fundo` #f7f5f0, `--rebaixo` | Segue o guia |
| Superfície e texto (30%) | `--superficie`, `--tinta`, `--tinta-2`, `--tinta-3` | Segue o guia |
| Marca (10%) | `--fogo` #b45309 (terracota) | Segue o guia |
| Ação principal | `--acao` #1c1917 (grafite) | Segue o guia |
| Estados | `--ok`, `--alerta`, `--erro` | Segue o guia |

## O que já segue o guia

| Ponto | Detalhe |
|---|---|
| Nomes por função | `--acao`, `--erro`, `--superficie`, `--tinta-2` |
| Cinzas e sombras tingidos | Neutros quentes (#f7f5f0, #efeae2) e sombras em rgba(24, 22, 20), combinando com o terracota |
| Modo escuro | Existe e usa quase-preto quente (#121110), não preto puro |

## Pontos a corrigir

| Ponto | Por que vai contra o guia | Proposta |
|---|---|---|
| 11 cores por seção do menu (`--sec-*-bg/fg`: azul, rosa, roxo, ciano, índigo...) | Onze matizes competem com a marca e não comunicam estado | Trocar todas por neutros (`--rebaixo` e `--tinta-2`), deixando só a seção ativa em `--fogo-suave` com texto `--fogo` |
| `--info` e `--foco` em laranja #ea580c | É um segundo laranja, próximo da marca, que confunde marca com estado | Foco em `--fogo`, e info em neutro ou azul fosco único |
| `--alerta` igual a `--fogo` (#b45309) | Alerta e marca ficam indistinguíveis | Alerta em âmbar próprio (#a16207) com ícone |
| Hex avulsos em componentes (verde do WhatsApp, azul do Telegram etc.) | Fora da escala | Manter só nos logos das plataformas e passar o resto para tokens |
| Ícones e títulos decorativos usando cores de estado (verde, rosa) por seção | Vermelho e verde ficam reservados para erro e sucesso | Ícones das seções em `--tinta-2` |
| Falta a escala 50 a 900 da marca | Os tons `--fogo-2`, `--fogo-forte` e `--fogo-suave` foram escolhidos soltos | Gerar a escala do terracota e mapear os tokens nela |

Nenhuma dessas mudanças foi aplicada no CSS ainda. Elas dependem da aprovação do Arthur.
