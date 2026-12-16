# Handoff: histórico de preço normal (revisita sem API)

Escrito em 16/12/2026 para o Neon (Gemini, Antigravity). Vale até o limite do Claude voltar (20/12) e além, se for preciso.

## Objetivo

Fazer o bot formar histórico de **preço normal** de cada produto, revisitando a página pública da loja uma vez por dia. Hoje ele só grava o preço no dia em que a oferta aparece, então não consegue dizer se um desconto é real.

Isso resolve duas coisas:

1. A dor atual do bot: preço "de" inflado (ex.: iPhone 13 "de R$ 5.499").
2. A base de um produto futuro: um Actor na Apify que responde "esse desconto é real?" para agentes de IA. Esse produto só existe com 30 a 60 dias de histórico, então quanto antes a coleta começar, melhor.

## Situação medida em 16/12/2026 (backup diário das 03h)

| Métrica | Valor |
|---|---|
| Leituras em `precos_obs` | 4.394, todas do tipo `oferta` |
| Leituras `pagina` ou `mercado` | 0 |
| Produtos (chaves) | 2.585 |
| Produtos com leitura em 3+ dias diferentes | 73 |
| Produtos com leitura em 5+ dias diferentes | 0 |
| `mercado_snap` | 120 linhas, 53 com status `ok` |

Chaves por loja: `mlp` 916, `amz` 717, `mlu` 383, `tit` 244, `mli` 183, `kbm` 66, `shp` 64, `ali` 12.

## Por que está parado

`src/lib/monitor-precos.ts` já faz a revisita diária (prioridade 2 de `proximasChaves`: produtos postados nos últimos 14 dias, uma vez a cada `REVISAR_POSTADOS_H` = 24h). Mas ele só sabe ler preço pela **API do Mercado Livre**, e a API responde 403.

`dados/backups/monitor-precos.json` em 16/12 12:13:

```json
{ "status_api_ml": 403, "app_ml_cadastrado": false, "notas": ["API do ML pede app configurado (HTTP 403)"] }
```

O app "dois pila" no DevCenter do ML está **em revisão** há dias, sem prazo, e o suporte de desenvolvedores só atende integradores certificados (DPP). Não dá para contar com a API. Amazon, KaBuM, Shopee e AliExpress nunca foram revisitados por nenhum caminho.

## O que construir

Uma leitura de preço pela **página pública** do produto, usada pelo monitor quando a API do ML não está disponível e sempre para as outras lojas.

### Peças que já existem (reaproveitar)

| Arquivo | Para que serve |
|---|---|
| `src/lib/monitor-precos.ts` | Loop de 1 min (`tickMonitorPrecos`, ligado em `src/instrumentation-node.ts`), fila `proximasChaves`, `registrarObs`, `gravarSituacao` |
| `src/lib/produto-chave.ts` | Chave estável por produto (`amz:ASIN`, `mlp:`, `mli:`, `kbm:`, `shp:`, `ali:`, `tit:`) a partir do link. Módulo puro, testado em `tests/historico-robusto.test.mjs` |
| `src/lib/referencia-preco.ts` | `TipoObs` (`oferta`, `pagina`, `mercado`) e `avaliarPreco`, que já usa leituras `pagina` para formar o preço normal |
| `src/lib/mercado-google.ts` | Fallback por busca no Google via API Gemini, com cota (`usarCota`). Não usar para a revisita diária: é pago |
| `src/lib/rede-segura.ts` | Fetch com proteções. Usar para as requisições novas |
| `src/lib/navegador-local.ts` | Navegador local, se alguma loja exigir renderização |

### Passos

1. Criar `src/lib/preco-pagina.ts` com `lerPrecoDaPagina(chave): Promise<{ preco: number; esgotado?: boolean } | null>`.
   - Montar a URL a partir da chave (o `chaveDaUrl` faz o inverso).
   - Ordem de extração: JSON-LD (`"@type": "Product"`, `offers.price`), depois meta tags (`product:price:amount`, `og:price:amount`), por último seletor específico da loja.
   - Começar por Amazon (`amz`) e KaBuM (`kbm`), que somam mais chaves e têm JSON-LD. Depois Mercado Livre por página (`mlp`, `mli`), Shopee e AliExpress.
   - Retornar `null` em qualquer dúvida. Leitura errada no histórico é pior que nenhuma leitura.
2. Em `monitor-precos.ts`, na revisita diária: se `mlFuncionando()` for falso ou a chave não for do ML, chamar `lerPrecoDaPagina` e gravar com `registrarObs(chave, preco, "pagina", "pagina:<loja>")`.
3. Ritmo: no máximo `POR_VOLTA` (3) leituras de página por volta de 1 min, com pausa aleatória de alguns segundos entre lojas iguais. Isso dá até ~4.300 leituras/dia, o suficiente para os produtos dos últimos 14 dias.
4. Registrar no `monitor-precos.json` quantas leituras de página deram certo e quantas falharam, por loja.
5. Testes em `tests/` com HTML salvo de exemplo de cada loja (fixture), cobrindo extração e o `null` em página sem preço.

## Como saber que funcionou

Rodar no banco (ou no backup do dia seguinte):

```sql
SELECT tipo, COUNT(*) FROM precos_obs GROUP BY tipo;
SELECT COUNT(*) FROM (SELECT chave FROM precos_obs GROUP BY chave HAVING COUNT(DISTINCT substr(criado_em,1,10)) >= 3);
```

Sinal de sucesso: leituras `pagina` aparecendo todo dia, e o número de produtos com 3+ dias subindo de 73 para centenas em uma semana.

## Limites

- Não mexer na verificação de preço do La Promotion e do EconoMister: essas ofertas continuam passando sem barreira.
- Não usar a API Gemini (créditos pré-pagos de R$ 30) na revisita diária.
- Não colocar chaves nem senhas no código ou nos commits.
- O Arthur não quer rodar comandos nem abrir PowerShell: reinícios e testes ficam com você.
- Não entrar em loop de refatoração. Entregar a leitura da Amazon e da KaBuM funcionando primeiro, depois as outras lojas.
- Merge direto na `main`, sem PR.

## Contexto do negócio (para decisões de julgamento)

- O bot é o "dois pila": ofertas de tech, acessórios e perfumes no Telegram (@doispila), WhatsApp, X, Instagram e TikTok.
- Critério do Arthur: prefere deixar passar uma oferta cara de vez em quando a perder uma oferta boa.
- O estudo do Actor para agentes está em https://claude.ai/artifact/9a8uKpmyT6eZnExYeW3Sqn
