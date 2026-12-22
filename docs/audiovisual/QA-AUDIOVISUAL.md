# qa audiovisual

## duas camadas

| camada | quem | o quê |
|---|---|---|
| técnica (automática) | motor do bot | duração esperada, áudio presente, -14 LUFS (±1), nenhum quadro vazio, transcrição do mix batendo com o roteiro (≥ 95%), arquivo íntegro |
| editorial (independente) | Antigravity CLI (`agy`, assinatura Google, sem custo por uso) | assiste e ouve o MP4 inteiro e devolve notas, eliminatórios e problemas com segundos exatos |

o revisor recebe só o MP4, o prompt fixo (`dados/noticias/revisao/prompt-revisao.md`), o esquema de resposta (`schema-revisao.json`) e os fatos conferidos da pauta. ele não vê o roteiro nem a opinião de quem produziu.

prova de escuta: toda revisão transcreve a fala de 0 a 5 s e a última frase. se não bater com o roteiro, a revisão é descartada (o revisor não ouviu de verdade).

## matriz

| critério | peso |
|---|---|
| gancho e primeiros segundos | 20% |
| storytelling e desenvolvimento | 15% |
| direção de arte | 15% |
| ritmo e montagem | 15% |
| narração e sincronização | 10% |
| música e efeitos | 10% |
| legibilidade | 5% |
| identidade da marca | 5% |
| potencial de compartilhamento | 5% |

a nota final é calculada pelo motor a partir das notas por critério (o revisor não dá a média).

## decisão

| nota | ação |
|---|---|
| 9,0 a 10 | publicar e guardar como referência |
| 8,0 a 8,9 | publicar dentro dos formatos autorizados |
| 7,0 a 7,9 | correção automática dos problemas apontados |
| abaixo de 7,0 | refazer as partes comprometidas |

eliminatórios bloqueiam em qualquer nota: erro factual, dessincronia grave, mídia de licença duvidosa, preço incorreto, produto errado, áudio quebrado.

## revisão criativa e verificação factual são separadas
o revisor audiovisual julga montagem, imagem, som, narrativa, sincronia e retenção. ele não decide fato: quando estranha uma afirmação, lista em "afirmacoes_a_conferir" e isso nunca bloqueia sozinho.
fato é com o verificador (`servicos/minidoc/verificador.py`), contra as fontes guardadas na produção. cada afirmação guarda: url, trecho literal que a sustenta, data da consulta, a frase usada no roteiro e o resultado.

| resultado | significa | ação |
|---|---|---|
| comprovado | o trecho está na página da fonte | segue |
| contradito | a fonte diz o contrário (com trecho) | bloqueia; o corretor tira ou corrige a frase |
| não localizado | o trecho não foi achado (página fora do ar, texto mudou, busca vazia) | não prova erro; nova conferência; sem sustentação, a frase sai do roteiro |

eliminatórios do revisor (dessincronia grave, licença duvidosa, produto errado, áudio quebrado, preço incorreto) são avaliados pelo corretor antes de bloquear: produto errado é comparado com a foto oficial.

## memes na revisão
confira: entendido em 1 s, sem borda verde ou halo, preço e legenda livres, gesto completo, som no tempo do gesto. exagero proposital não é defeito; parecer erro de geração é.
meme com direitos pendentes não é aprovado por agente nem pelo revisor: vai para a decisão do arthur com o estado escrito.

## custo e tempo do revisor
Antigravity CLI na assinatura: sem custo por uso. ~12 min e ~117 mil tokens por vídeo de 75 s (6 min num de 22 s). uma revisão por vez: rodando duas juntas, as duas estouram o tempo.

## limites
- no máximo 2 rodadas automáticas de correção por vídeo. reprovou na terceira avaliação: o diretor troca para outra pauta aprovada e o vídeo vai para REFERENCIAS.md como negativo.
- correção só regera o que o problema exige (uma cena, uma frase, a mixagem), reaproveitando o resto.
- nota alta do revisor não garante alcance. a calibração final vem dos números reais (RETENCAO.md).

## calibração
toda mudança no prompt do revisor roda de novo contra as referências (REFERENCIAS.md). o revisor só é válido se mantiver a ordem: rejeitado < aprovado.
