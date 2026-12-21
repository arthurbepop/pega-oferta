# minidoc: linha de produção autônoma do dois pila

roda no PC (python 3.12 + ffmpeg + Antigravity CLI `agy`). a bíblia está em `docs/audiovisual/`.

| arquivo | papel |
|---|---|
| produzir.py | orquestra: pauta, roteiro, voz, b-roll, fotos, render, mixagem, qa técnico, revisão, correção |
| motor.py | renderizador (roteiro.json + palavras + ativos → mp4 1080x1920) |
| revisor.py | revisor independente: o `agy` assiste e ouve o mp4 inteiro e devolve notas e problemas com segundos |
| roteirista/ | prompts e esquemas do `agy`: descobrir pauta, roteiro/storyboard, corretor |
| revisor/ | prompt e esquema da revisão |
| fontes/ | instrument serif, inter, jetbrains mono (OFL) |

ativos e custos: `dados/biblioteca-audiovisual/` (indice.json com origem, licença, custo e usos; orcamento.json com o limite de créditos aprovado pelo arthur). produções: `dados/minidoc/<data>-<pauta>/`.

```
py -3.12 servicos/minidoc/produzir.py descobrir
py -3.12 servicos/minidoc/produzir.py pauta caminho/pauta.json
```

travas: orçamento de créditos conferido antes de cada geração, cache de voz por texto (correção não paga a mesma fala duas vezes), no máximo 2 correções, pauta repetida bloqueada, nada é publicado daqui.
