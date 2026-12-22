# linha de produção autônoma (estado em 20/12/2026)

roda no PC sem o claude e sem o OpenBot aberto. o vigia (tarefa agendada do windows, a cada 5 min e no boot) chama `scripts/minidoc-supervisor.mjs`, que inicia `servicos/minidoc/worker.py` quando há trabalho na fila.

| etapa | executor | entrega |
|---|---|---|
| 1 pauta | `agy` (busca na web) | pauta.json: fato, 2+ fontes com data, fotos oficiais, pautas descartadas |
| 2 roteiro e storyboard | `agy` + STORYTELLING e DIRECAO-DE-ARTE | roteiro.json: narração, cenas com âncora na fala, fatos com trecho literal |
| 3 verificação factual | `verificador.py` (trecho literal na fonte) + reconferência + checagem de interpretação do `agy` (métrica, período, escopo, fonte primária) | fatos-verificados.json, interpretacao.json |
| 4 voz | ElevenLabs, com cache por texto e teto de créditos | voz por rede + palavras com tempo |
| 5 imagens | conferência do storyboard antes de pagar a voz; pixabay (chave grátis) ou biblioteca; sem imagem relacionada, a cena vira texto ou produto | broll/ |
| 6 render e mixagem | render_redes.py + motor.py (3 blocos, efeitos opcionais em GPU) + ffmpeg libx264 | final_ig.mp4, final_tt.mp4 |
| 7 qa técnico | programa | duração, volume, tamanho |
| 8 revisão criativa | `agy` assistindo e ouvindo o mp4 | revisao_N.json (não julga fato) |
| 9 correção | `agy` decide e reescreve só o necessário, até 2 rodadas | correcao_N.json |
| 10 prévia | programa | dados/noticias/previas/ (nada é publicado daqui) |
| 11 aprendizado | programa (agora) e growth-intelligence (métricas reais) | dados/minidoc/aprendizado.json |

greenscreen de meme ainda não entra nesta linha: o motor.py não compõe recorte. ver MEMES.md.

## resiliência
- o [render por rede](../../servicos/minidoc/README.md#render-por-rede) confere os hashes em `manifesto_render.json` para retomar vídeo e mixagem separadamente. Cada rede conserva seu CTA e sua faixa de áudio.
- progresso por etapa (progresso.json): queda, travamento ou reinício do PC retomam de onde parou; voz já paga vem do cache.
- um executor por vez (pulso a cada 30 s); trabalho "rodando" sem executor vivo é retomado, nunca duplicado.
- 3 tentativas com espera de 10 e 30 min; depois, estado "falhou" e alerta no Telegram operacional.
- orçamento esgotado: estado "parado_orcamento" e alerta; nada é gasto além do limite.
- prioridade baixa no windows: o bot de ofertas não disputa cpu com o render.
- nada disso depende do OpenBot: se o app fechar ou a fila dele travar, a linha segue.
