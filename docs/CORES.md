# Guia de cores do pega-oferta

Base: princípios de contenção de cor (Isaac, "Color for Designers", dez/2026) e WCAG 2.2. Vale para o painel, a vitrine, a bio e as artes das redes.

## Princípios

| Regra | Como aplicar |
|---|---|
| Toda cor tem função | Antes de usar uma cor, diga o que ela comunica: marca, ação, estado (ok, alerta, erro) ou destaque. Cor sem função sai. |
| Uma cor de marca | Uma única cor identifica o produto. O resto da interface usa neutros. |
| 60-30-10 | Cerca de 60% neutro dominante (fundo), 30% secundário (superfícies, texto) e 10% destaque (marca e ação principal). |
| Paleta discreta, destaque raro | A cor forte fica para o que pede atenção, como o botão principal. Se tudo é colorido, nada se destaca. |
| Escala de 10 tons | Cada cor usada vira uma escala de 50 a 900, do tom mais claro (quase fundo) ao mais escuro (quase preto). Use só tons da escala, nunca um hex avulso escolhido no olho. |
| Teste em escala de cinza | Deixe a tela em preto e branco. Se ainda dá para saber o que é importante, a hierarquia está no contraste. Se tudo vira o mesmo cinza, a tela depende demais de cor. |
| Contraste mínimo | Texto normal 4.5:1, texto grande e ícones 3:1 (WCAG AA). |
| Cor não é a única pista | Estado de erro ou sucesso também leva ícone ou texto, por acessibilidade. |

## Checklist antes de entregar uma tela

- [ ] Existe só uma cor de marca na tela?
- [ ] A cor forte aparece apenas na ação principal e nos destaques?
- [ ] Todos os valores vêm dos tokens da escala?
- [ ] A tela passa no teste em escala de cinza?
- [ ] Texto e ícones passam no contraste mínimo?
- [ ] Estados (ok, alerta, erro) têm ícone ou texto além da cor?

## Para agentes de IA
Ao criar ou alterar interface, siga este guia e use somente os tokens definidos aqui. Se precisar de uma cor nova, proponha o token e o motivo em vez de usar um hex direto.

## Tokens atuais (src/app/globals.css)

| Papel | Token | Situação |
|---|---|---|
| Fundo (60%) | `--fundo` #f7f5f0, `--rebaixo` | Segue o guia |
| Superfície e texto (30%) | `--superficie`, `--tinta`, `--tinta-2`, `--tinta-3` | Segue o guia |
| Marca (10%) | `--fogo` #b45309 (terracota) | Segue o guia |
| Ação principal | `--acao` #1c1917 (grafite) | Segue o guia |
| Estados | `--ok`, `--alerta`, `--erro` | Segue o guia |

## Pontos a corrigir

| Ponto | Por que vai contra o guia | Proposta |
|---|---|---|
| 11 cores por seção do menu (`--sec-*-bg/fg`: azul, rosa, roxo, ciano, índigo...) | Onze matizes competem com a marca e não comunicam estado | Trocar todas por neutros (`--rebaixo` e `--tinta-2`), deixando só a seção ativa em `--fogo-suave` com texto `--fogo` |
| `--info` e `--foco` em laranja #ea580c | É um segundo laranja, próximo da marca, que confunde marca com estado | Foco em `--fogo`, e info em neutro ou azul fosco único |
| `--alerta` igual a `--fogo` (#b45309) | Alerta e marca ficam indistinguíveis | Alerta em âmbar próprio (#a16207) com ícone |
| Hex avulsos em componentes (verde do WhatsApp, azul do Telegram etc.) | Fora da escala | Manter só nos logos das plataformas e passar o resto para tokens |
| Falta a escala 50 a 900 da marca | Os tons `--fogo-2`, `--fogo-forte` e `--fogo-suave` foram escolhidos soltos | Gerar a escala do terracota e mapear os tokens nela |

Nenhuma dessas mudanças foi aplicada no CSS ainda. Elas dependem da aprovação do Arthur.
