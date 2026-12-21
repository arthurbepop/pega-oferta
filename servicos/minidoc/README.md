# minidoc: linha de produção autônoma do dois pila

roda no PC (python 3.12 + ffmpeg + Antigravity CLI `agy`). a bíblia está em `docs/audiovisual/`.

| arquivo | papel |
|---|---|
| produzir.py | orquestra: pauta, roteiro, voz, b-roll, fotos, render, mixagem, qa técnico, revisão, correção |
| motor.py | renderizador (roteiro.json + palavras + ativos → mp4 1080x1920) |
| render_redes.py | três blocos paralelos, reaproveitamento de quadros e validação com ffprobe |
| efeitos.py e efeitos_gpu.py | aceleração opcional com Numba e OpenCL |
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

## Render por rede

O produtor chama `render_redes.gerar(insumos, redes, saida, modo)` só para as redes pendentes. Os blocos mantêm os cortes de cada rede. Quando os planos coincidem, o motor calcula uma vez os quadros comuns até a primeira diferença de legenda ou o início do CTA. Se a sequência de cenas de jornal mudar entre os blocos, o motor isola os processos para preservar a textura aleatória.

Cada rede tem seu próprio FFmpeg com libx264, preset veryfast, CRF 22, 1080×1920, 30 fps e yuv420p. O ffprobe confere o formato e o número de quadros antes da substituição do vídeo mudo. A mixagem copia o vídeo e acrescenta o áudio de cada rede.

O arquivo `manifesto_render.json` guarda os hashes dos insumos e dos MP4 por rede. Uma falha no TikTok preserva o Instagram já concluído. Se apenas o final com áudio sumir, o produtor refaz a mixagem. Um manifesto ilegível força nova geração. O QA técnico continua nas duas versões.

### Aceleração opcional no PC

Parta do Python 3.12 que já roda o motor com NumPy, Pillow, OpenCV, FFmpeg e ffprobe. Na raiz do projeto, crie um ambiente local só para os processos de render.

```powershell
py -3.12 -m venv --system-site-packages servicos/minidoc/.venv
servicos/minidoc/.venv/Scripts/python.exe -m pip install --only-binary=:all: -r servicos/minidoc/requirements-render.txt
py -3.12 -B -m unittest discover -s servicos/minidoc
```

No Linux use `python3.12` e `servicos/minidoc/.venv/bin/python`. Sem esse ambiente, os blocos usam o interpretador do produtor.

`MINIDOC_RENDER_MODO` aceita `auto` (padrão), `gpu` (preferir GPU) e `cpu` (ignorar OpenCL). Nos dois primeiros, a GPU processa texturas e acabamento depois de comparar pixels com o NumPy. O restante usa CPU. Sem OpenCL compatível, o render usa Numba. Se o Numba não carregar, o motor usa NumPy. Em caso de falha do processo, o bloco é repetido com o motor original. O manifesto registra o modo efetivo, o backend e os avisos. Trocar de modo preserva os resultados já validados.
