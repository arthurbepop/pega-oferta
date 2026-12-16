/**
 * Fork: gancho = a primeira linha da mensagem, ligada ao produto ("ja tomou a tua hoje?" na
 * creatina, "seu setup agradece" no monitor). Ideia tirada de grupos como Clube do Rei,
 * Motoca na Promo e Heroi do Perfume: o gancho fala do USO do produto, e o preco vem embaixo.
 *
 * Tudo num arquivo so (sem import em tempo de execucao), como os outros modulos puros do fork.
 * A escolha e estavel pelo titulo (a previa mostra o mesmo gancho que vai ser enviado).
 * Modulo puro, testado em tests/ganchos.test.mjs.
 */
export interface CategoriaGancho {
  id: string;
  /** Palavras do titulo, na convencao de lib/nichos ("!" no fim = palavra inteira). */
  palavras: string[];
  /** Se tiver, o titulo tambem precisa ter uma destas (evita "black" de mochila virar perfume). */
  exige?: string[];
  frases: string[];
  /** Fork: o "botao" antes do link, no estilo da enjoei ("start" em games, "borrifar" em perfume). */
  botoes?: string[];
}

// =============== tech e games ===============
export const GANCHOS_TECH: CategoriaGancho[] = [
  {
    id: "jogo",
    palavras: ["jogo!", "midia fisica", "midia digital", "game of the year", "edicao deluxe", "edicao standard"],
    /** Fork: "jogo de panelas" e "controle remoto" nao sao videogame. */
    exige: ["ps4!", "ps5!", "playstation", "xbox", "switch!", "nintendo", "pc!", "steam", "midia fisica", "midia digital", "game", "games!", "edicao", "dualsense", "dualshock", "joystick", "gamepad", "gamer"],
    frases: [
      "fãs de save novo, uni-vos 🎮",
      "o backlog que se prepare 📚",
      "fim de semana, você tem planos? agora tem 🎮",
      "zerar é um estilo de vida 🏆",
      "a lista de desejos diminuiu um pouquinho 🎯",
      "só mais uma partida, juro 🕹️",
      "pra jogar até o galo cantar 🐓",
      "o sofá já tá reservado 🛋️",
      "platina à vista 🏆",
      "aquele que tava no carrinho desde o lançamento 👀",
      "chama o duo 🎧",
      "mídia física pra estante ficar bonita 💿",
      "quest nova desbloqueada ⚔️",
      "tela de título te esperando 🎮",
    ],
    botoes: ["start", "dar o play", "zerar", "apertar start", "jogar agora"],
  },
  {
    id: "controle",
    palavras: ["controle", "joystick", "gamepad", "dualsense", "dualshock"],
    /** Fork: "jogo de panelas" e "controle remoto" nao sao videogame. */
    exige: ["ps4!", "ps5!", "playstation", "xbox", "switch!", "nintendo", "pc!", "steam", "midia fisica", "midia digital", "game", "games!", "edicao", "dualsense", "dualshock", "joystick", "gamepad", "gamer"],
    frases: [
      "o analógico puxando pra esquerda? acabou 🎮",
      "player 2 entrou no jogo 🕹️",
      "o drift do analógico pediu demissão 👋",
      "coop de sofá, do jeito antigo 🛋️",
      "a culpa da derrota não vai ser do controle 😅",
      "controle reserva, porque descarrega sempre na hora errada 🔋",
      "pegada nova, desculpa a menos 🎮",
      "chama alguém pro sofá 🛋️",
      "botões novinhos em folha ✨",
      "pra emprestar sem medo 🤝",
    ],
    botoes: ["pegar o controle", "player 2", "segurar firme", "jogar junto"],
  },
  {
    id: "vr",
    palavras: ["oculos vr", "realidade virtual", "meta quest", "quest 3", "oculus", "playstation vr", "psvr"],
    frases: [
      "afasta os móveis 🥽",
      "outro mundo, mesma sala 🌌",
      "academia disfarçada de jogo 🏃",
      "a família vai gritar na primeira vez 😱",
      "cuidado com a tv na hora do golpe 📺",
      "imersão nível não sei mais onde estou 🥽",
      "o futuro chegou e cabe na cabeça 🤯",
      "realidade virtual, preço real 💸",
    ],
    botoes: ["entrar no jogo", "teleportar", "colocar o óculos"],
  },
  {
    id: "ps5",
    palavras: ["playstation", "ps5!", "ps4!", "ps portal"],
    frases: [
      "a sala vai virar arcade 🎮",
      "exclusivo bom não espera 🕹️",
      "tela de carregamento virou lenda 💨",
      "o console que tava na cartinha do papai noel 🎅",
      "a estante ganhou um protagonista ✨",
      "liga, deita no sofá e some 🛋️",
      "o duo vai querer jogar na tua casa 🏠",
      "geração nova, gráfico novo 🌟",
      "o ps4 já pode descansar 😴",
      "presente de natal adiantado 🎁",
    ],
    botoes: ["start", "ligar o console", "apertar o botão ps", "jogar agora"],
  },
  {
    id: "xbox",
    palavras: ["xbox", "game pass"],
    frases: [
      "biblioteca infinita, sofá limitado 🎮",
      "game pass e pizza, combinação perfeita 🍕",
      "jogo novo todo mês sem pagar de novo 💚",
      "a maratona de fim de semana começa aqui 🛋️",
      "silencioso, rápido e verdinho 💚",
      "o console que faz tudo e não reclama ✨",
      "duo no online, pipoca no sofá 🍿",
      "pra testar jogo sem medo de errar 🎯",
    ],
    botoes: ["start", "entrar no game pass", "ligar o xbox", "jogar agora"],
  },
  {
    id: "nintendo",
    palavras: ["nintendo", "switch!", "switch 2", "joy-con", "joycon"],
    frases: [
      "joga na tv, termina no ônibus 🚌",
      "o console que a família inteira disputa 👨‍👩‍👧",
      "mario e a galera te esperando 🍄",
      "multiplayer de sofá, do jeito raiz 🛋️",
      "nostalgia com gráfico novo ✨",
      "o melhor companheiro de viagem 🧳",
      "a fila do banco ficou mais curta 🏦",
      "pra jogar deitado antes de dormir 🛏️",
    ],
    botoes: ["start", "pular no cano", "jogar agora", "desencaixar o joy-con"],
  },
  {
    id: "gift-card",
    palavras: ["gift card", "cartao presente", "psn card", "cartao psn", "credito psn", "credito xbox", "eshop", "steam wallet", "cartao steam"],
    frases: [
      "saldo novo pra lista de desejos 💳",
      "presente que nunca erra o número 🎁",
      "aquele jogo da promoção agora cabe 🎮",
      "crédito pra quem não tem cartão 💸",
      "presente de última hora que parece planejado 😎",
      "desconto em cima de desconto 🤑",
    ],
    botoes: ["resgatar", "carregar a carteira", "presentear"],
  },
  {
    id: "acessorio-notebook",
    palavras: ["suporte para notebook", "suporte notebook", "base para notebook", "base refrigerada", "cooler para notebook", "capa para notebook", "case para notebook", "maleta para notebook", "hub usb", "dock station"],
    frases: [
      "o pescoço agradece 🙆",
      "notebook na altura certa, postura em dia 📐",
      "mais portas, menos adaptador pendurado 🔌",
      "notebook fresquinho mesmo no verão 🧊",
      "home office com cara de escritório 🏢",
      "um cabo e o setup tá montado 🔗",
    ],
    botoes: ["ajeitar a mesa", "conectar tudo", "montar o home office"],
  },
  {
    id: "notebook",
    palavras: ["notebook", "macbook", "chromebook", "ultrabook", "laptop"],
    frases: [
      "o escritório agora é onde você estiver 💻",
      "faculdade, freela e série no mesmo lugar 🎓",
      "o companheiro do tcc 📚",
      "bateria pra aguentar o dia na rua 🔋",
      "leve na mochila, firme no trabalho 🎒",
      "home office com upgrade 🏠",
      "do sofá pra reunião sem levantar 🛋️",
      "abre, liga e trabalha ⚡",
      "o notebook velho pode se aposentar 👴",
      "pra programar sem travar 👨‍💻",
      "tela boa pra maratonar também 🍿",
      "pra levar na viagem sem medo ✈️",
      "freela de dia, série de noite 🌙",
      "o notebook que aguenta o semestre inteiro 📆",
      "bateria pra reunião e pra aula 🔋",
      "pra estudar no café sem tomada ☕",
      "leve o suficiente pra não deixar em casa 🪶",
    ],
    botoes: ["abrir a tampa", "trabalhar de qualquer lugar", "ligar o notebook"],
  },
  {
    id: "pc",
    palavras: ["pc gamer", "computador gamer", "computador!", "desktop", "mini pc", "gabinete", "pc completo", "kit upgrade"],
    frases: [
      "setup novo, vida nova 🖥️",
      "o pc dos sonhos ficou mais perto ✨",
      "rgb opcional, desempenho obrigatório 🌈",
      "o console vai ficar com ciúme 😏",
      "do trabalho pra jogatina no mesmo clique 🎮",
      "pequeno por fora, forte por dentro 💪",
      "liga e já sai rodando 🚀",
      "a base perfeita pra ir melhorando 🏗️",
    ],
    botoes: ["montar o setup", "ligar a máquina", "entrar no pc gamer"],
  },
  {
    id: "placa-video",
    palavras: ["placa de video", "rtx", "gtx", "geforce", "radeon", "rx 6", "rx 7", "rx 9", "arc a7", "arc b5"],
    frases: [
      "adeus, 30 fps 👋",
      "hora de rodar no ultra 🎮",
      "ray tracing ligado sem medo 🌈",
      "o gargalo do setup pediu as contas 💼",
      "os lançamentos pesados que venham 💪",
      "chega de jogar no mínimo 📉",
      "frame rate alto, desculpa baixa 🎯",
      "a placa velha pode ir pro olx 📦",
      "1440p sem suar 🧊",
      "o upgrade que você sente no primeiro jogo ⚡",
      "seu pc vai parecer outro 🖥️",
      "gpu dos sonhos, preço de terra firme 🌍",
      "tchau, stutter 👋",
      "renderiza enquanto o café ainda tá quente ☕",
      "editar vídeo e jogar no mesmo dia 🎬",
      "o monitor de 144hz finalmente faz sentido 🖥️",
      "quatro k não é mais sonho ✨",
      "esse upgrade se paga em horas de jogo ⏱️",
      "o pc vai rodar o que o duo roda 🎮",
    ],
    botoes: ["rodar no ultra", "ligar o ray tracing", "subir o fps", "montar o setup"],
  },
  {
    id: "processador",
    palavras: ["processador", "ryzen", "core i3", "core i5", "core i7", "core i9", "core ultra", "intel core"],
    // TV e celular tambem citam "processador" no titulo (ex.: "Smart TV ... Com Processador Hg"):
    // so vale como processador de pc quando aparece marca ou linha de CPU.
    exige: ["ryzen", "core i3", "core i5", "core i7", "core i9", "core ultra", "intel core", "pentium", "celeron", "xeon", "amd", "lga", "am4", "am5"],
    frases: [
      "cérebro novo pro pc 🧠",
      "chega de gargalo na cpu 🚧",
      "cinquenta abas do chrome? pode vir 🗂️",
      "multitarefa sem drama 🎭",
      "o fps mínimo agradece 📈",
      "compila antes de você piscar 👀",
      "pra jogar e fazer live no mesmo pc 🎥",
      "núcleos de sobra pra tudo 💪",
      "a base que segura o setup por anos 🏗️",
    ],
    botoes: ["trocar o processador", "turbinar o pc", "ligar a máquina"],
  },
  {
    id: "memoria-ram",
    palavras: ["memoria ram", "memoria ddr", "ddr4", "ddr5", "memoria fury", "memoria kingston", "memoria corsair", "memoria xpg"],
    frases: [
      "mais ram, menos travada 🧠",
      "o pc respira de novo 😮‍💨",
      "discord, jogo e chrome abertos? sem crise 🗂️",
      "dual channel ativado ⚡",
      "cinco minutos pra instalar, anos de uso 🔧",
      "8gb em 2026? a gente precisa conversar 🫠",
      "o upgrade mais barato que mais aparece 💸",
      "chega de fechar programa pra abrir outro 🙅",
    ],
    botoes: ["encaixar o pente", "turbinar o pc", "dobrar a ram"],
  },
  {
    id: "ssd",
    palavras: ["ssd!", "nvme", "ssd m 2", "ssd sata", "ssd kingston", "ssd wd", "ssd sandisk"],
    frases: [
      "tela de carregamento virou piscada ⚡",
      "o hd antigo pode se aposentar 👴",
      "windows abrindo em segundos ⏱️",
      "chega de desinstalar jogo por falta de espaço 🗑️",
      "o notebook velho com alma nova ✨",
      "o upgrade que mais se sente no pc 💨",
      "1tb pra deixar tudo instalado 💾",
      "quem prova ssd não volta pro hd 🚀",
      "seu pc acorda antes de você ☀️",
      "o boot mais rápido da sua vida 🏎️",
      "a biblioteca inteira no rápido 📚",
      "instalar jogo não é mais uma espera ⌛",
    ],
    botoes: ["acelerar o pc", "instalar tudo", "ganhar espaço"],
  },
  {
    id: "hd",
    palavras: ["hd externo", "hd interno", "disco rigido", "hdd!", "hd portatil", "seagate", "wd elements"],
    frases: [
      "backup é amor próprio 💾",
      "aquelas fotos merecem uma cópia 📸",
      "terabytes pra guardar uma vida inteira 🗄️",
      "o pc lotado respira aliviado 😮‍💨",
      "filme, série e foto, tudo num lugar só 🎬",
      "o backup que você vive adiando 📅",
      "melhor prevenir do que chorar depois 😭",
    ],
    botoes: ["fazer backup", "guardar tudo", "liberar espaço"],
  },
  {
    id: "pendrive",
    palavras: ["pendrive", "pen drive", "cartao de memoria", "micro sd", "microsd", "cartao sd"],
    frases: [
      "espaço extra no bolso 🔑",
      "o celular lotado pede socorro 📱",
      "sempre falta um na hora, agora não 😎",
      "pequeno no tamanho, grande no espaço 🐜",
      "pendrive de boot pra salvar o dia 🦸",
      "pra câmera não parar no meio da viagem 📸",
    ],
    botoes: ["espetar", "ganhar espaço", "levar no bolso"],
  },
  {
    id: "monitor",
    palavras: ["monitor"],
    frases: [
      "seu setup agradece 🖥️",
      "mais hertz, menos desculpa 🎯",
      "o segundo monitor que muda a rotina 🖥️🖥️",
      "imagem lisa do jeito que tem que ser 🧈",
      "60hz? a gente precisa conversar 🫠",
      "produtividade em dobro 📈",
      "cores bonitas pra editar e jogar 🎨",
      "tela grande, mesa bonita ✨",
      "mira mais precisa, rank subindo 📈",
      "ultrawide é caminho sem volta 🛣️",
      "o monitor velho vira o secundário 🔁",
      "home office com outra cara 🏠",
      "pra trabalhar com duas telas como gente grande 💼",
      "o tempo de resposta baixo que o rank pedia 📈",
      "ips com cor de verdade 🎨",
      "tela grande, planilha feliz 📊",
      "pra ver cada detalhe 🔍",
    ],
    botoes: ["ver liso", "subir os hertz", "montar o setup", "ligar a tela"],
  },
  {
    id: "tv-box",
    palavras: ["fire tv stick", "tv stick", "chromecast", "roku", "mi stick", "tv box", "apple tv"],
    frases: [
      "a tv velha virou smart 📺",
      "todos os streamings num controle só 🎛️",
      "plugou, tá pronto 🔌",
      "a tv do quarto entrou em 2026 🛏️",
      "maratona em qualquer tv 🍿",
      "controle por voz pra quem tem preguiça 🗣️",
    ],
    botoes: ["plugar na tv", "dar o play", "maratonar"],
  },
  {
    id: "tv",
    palavras: ["smart tv", "tv led", "tv qled", "tv oled", "tv neo qled", "tv mini led", "televisao", "tv 4k", "tv 32", "tv 43", "tv 50", "tv 55", "tv 65", "tv 75"],
    frases: [
      "cinema na sala 📺",
      "o jogo de domingo merece tela grande ⚽",
      "a tv velha pode ir pro quarto 🛏️",
      "4k pra ver até o suor do jogador 💦",
      "pipoca e sofá esperando 🍿",
      "a família inteira no sofá 👨‍👩‍👧",
      "o ps5 vai brilhar nessa tela 🎮",
      "a parede da sala pediu 🖼️",
      "filme de sexta resolvido 🎬",
      "aquela tv que você só via na casa dos outros 👀",
      "a copa vai ser outra nesse tamanho 🏆",
      "série com cara de cinema 🎞️",
      "o console pede uma dessa 🎮",
      "a sala ganhou protagonista ✨",
      "tela grande, dia melhor 🌞",
      "cor bonita, preto de verdade 🖤",
    ],
    botoes: ["ligar a tv", "fazer a pipoca", "maratonar", "dar o play"],
  },
  {
    id: "projetor",
    palavras: ["projetor"],
    frases: [
      "cinema na parede do quarto 🎬",
      "cem polegadas sem gastar uma fortuna 🤯",
      "filme no teto, deitado na cama 🛏️",
      "a parede branca finalmente tem função 🧱",
      "o jogo no churrasco vai ser outro ⚽",
      "sessão de cinema sem fila 🍿",
    ],
    botoes: ["apagar a luz", "projetar", "fazer a pipoca"],
  },
  {
    id: "soundbar",
    palavras: ["soundbar", "home theater", "barra de som"],
    frases: [
      "o diálogo do filme agora dá pra entender 🗣️",
      "grave que você sente no sofá 🔊",
      "tv fina, som fino? não mais 📺",
      "explosão de filme com respeito 💥",
      "o vizinho vai saber que você comprou 😅",
      "cinema completo na sala 🎬",
    ],
    botoes: ["aumentar o volume", "ligar o som", "sentir o grave"],
  },
  {
    id: "caixa-som",
    palavras: ["caixa de som", "caixa bluetooth", "jbl flip", "jbl charge", "jbl go", "jbl boombox", "partybox", "speaker", "boombox"],
    frases: [
      "o churrasco ganhou trilha sonora 🔊",
      "o dj da galera tá equipado 🎧",
      "praia, piscina e churrasco 🏖️",
      "aguenta respingo, aguenta festa 💦",
      "bateria pra festa inteira 🔋",
      "o vizinho vai conhecer teu gosto musical 😅",
      "pequena no tamanho, enorme no som 🐜",
      "som no banho permitido 🚿",
      "a playlist merece volume 🎶",
      "o acampamento ganhou trilha sonora 🏕️",
      "som alto, rolê bom 🔊",
    ],
    botoes: ["soltar o som", "aumentar o volume", "começar a festa"],
  },
  {
    id: "fone-tws",
    palavras: ["fone bluetooth", "fone sem fio", "earbuds", "tws", "airpods", "galaxy buds", "redmi buds", "fone intra", "fone de ouvido bluetooth", "jbl tune", "jbl wave", "jbl vibe"],
    frases: [
      "o ônibus no mudo 🎧",
      "chega de fone com um lado mudo 👂",
      "playlist no ouvido o dia inteiro 🎶",
      "cancelamento de ruído vicia 🤫",
      "sem fio enrolado no bolso 🧵",
      "pra academia, metrô e home office 🏃",
      "o barulho da obra do vizinho que se cuide 🔨",
      "cabe no bolso da calça 👖",
      "fone reserva, porque um sempre some 🕵️",
      "a playlist da academia merece 🏋️",
      "podcast no ônibus sem ouvir o motorista 🚌",
      "pareou, tocou 🎶",
      "a reunião no fone, o mundo no mudo 🤫",
      "o grave na medida certa 🔉",
      "o fone que você esquece que tá usando 🪶",
    ],
    botoes: ["dar o play", "botar no ouvido", "ouvir agora"],
  },
  {
    id: "headset",
    palavras: ["headset", "headphone", "fone gamer", "fone de ouvido", "fone over", "fone on-ear", "hyperx cloud"],
    frases: [
      "ouve o passo antes de te verem 👣",
      "a call da galera com áudio limpo 🎙️",
      "microfone chiando no discord? acabou 🚫",
      "pra jogar de madrugada sem acordar ninguém 🌙",
      "conforto pra jogatina longa 🛋️",
      "o duo vai te ouvir direitinho 🗣️",
      "som posicional muda o jogo 🎯",
      "o headset velho pode se aposentar 👴",
      "conforto que você esquece que tá usando 🪶",
      "grave na medida, voz clara 🗣️",
      "pra quem joga competitivo de verdade 🏆",
    ],
    botoes: ["colocar o headset", "entrar na call", "dar o play"],
  },
  {
    id: "mousepad",
    palavras: ["mousepad", "mouse pad", "deskpad", "desk pad"],
    frases: [
      "a mesa ganhou cara de setup ✨",
      "o mouse desliza que é uma beleza 🧈",
      "teclado e mouse no mesmo tapete 🖱️",
      "a foto do setup ficou outra 📸",
      "barato e muda a mesa inteira 💸",
      "protege a mesa, melhora a mira 🎯",
    ],
    botoes: ["estender na mesa", "montar o setup", "deslizar"],
  },
  {
    id: "mouse",
    palavras: ["mouse!", "mouse gamer", "mouse sem fio", "logitech g", "razer deathadder", "razer viper"],
    frases: [
      "mira afiada 🎯",
      "o clique duplo fantasma foi exorcizado 👻",
      "headshot começa aqui 💥",
      "sem fio e sem atraso ⚡",
      "leve na mão, rápido na tela 🪶",
      "planilha de dia, ranqueada de noite 📊",
      "o upgrade mais barato do setup 💸",
      "bateria que dura semanas 🔋",
      "flick shot no ponto 🎯",
      "o rank sobe junto 📈",
      "pegada confortável o dia inteiro 🖐️",
    ],
    botoes: ["clicar", "mirar", "apontar"],
  },
  {
    id: "teclado",
    palavras: ["teclado"],
    frases: [
      "barulhinho bom de tecla ⌨️",
      "clac clac terapêutico 😌",
      "digitar ficou gostoso ✍️",
      "o de membrana pode se aposentar 👴",
      "rgb no setup, por que não 🌈",
      "compacto e cabe na mesa 📐",
      "o trabalho rende mais com teclado bom 📈",
      "sobra mesa pro mouse voar 🖱️",
      "o setup bonito começa pelo teclado ✨",
      "switch bom muda tudo 🔀",
      "digitar o tcc ficou menos sofrido 📝",
    ],
    botoes: ["digitar", "clac clac", "testar as teclas"],
  },
  {
    id: "cadeira",
    palavras: ["cadeira gamer", "cadeira de escritorio", "cadeira ergonomica", "cadeira presidente", "cadeira giratoria"],
    frases: [
      "sua coluna agradece 🪑",
      "chega de dor nas costas no fim do dia 🙆",
      "home office com postura de gente 🧍",
      "a cadeira de cozinha pode voltar pra cozinha 🍽️",
      "o trono do setup 👑",
      "jogatina longa sem sofrer 🎮",
      "ergonomia não é luxo, é sobrevivência 🦴",
      "o trono que seu home office merecia 👑",
      "apoio de braço que faz diferença 💪",
      "reunião longa sem dor 🙏",
    ],
    botoes: ["sentar direito", "sentar no trono", "ajeitar a postura"],
  },
  {
    id: "stream",
    palavras: ["webcam", "microfone", "ring light", "placa de captura", "stream deck", "braco articulado", "mic condensador"],
    frases: [
      "pronto pra live 🎙️",
      "a reunião com imagem decente 📹",
      "voz de rádio no discord 📻",
      "o canal começa aqui 🎬",
      "iluminação boa muda tudo 💡",
      "podcast em casa, por que não 🎧",
      "chega de webcam embaçada 🌫️",
    ],
    botoes: ["entrar ao vivo", "gravar", "ligar a câmera"],
  },
  {
    id: "roteador",
    palavras: ["roteador", "repetidor", "wifi mesh", "sistema mesh", "wifi 6", "wi-fi 6", "access point", "tp-link deco"],
    frases: [
      "adeus, zona morta do wi-fi 📶",
      "o sinal chegou no quarto 🛏️",
      "ping baixo, partida feliz 🎮",
      "a call do trabalho sem cair 💼",
      "o roteador da operadora pode descansar 😴",
      "wi-fi até no quintal 🌳",
      "todo mundo conectado sem briga 🤝",
    ],
    botoes: ["conectar", "espalhar o sinal", "subir o wi-fi"],
  },
  {
    id: "smartwatch",
    palavras: ["smartwatch", "apple watch", "galaxy watch", "amazfit", "mi band", "smart band", "relogio inteligente", "watch fit", "huawei watch", "redmi watch", "xiaomi band"],
    frases: [
      "notificação no pulso ⌚",
      "conta passo, sono e até o estresse 😅",
      "o celular pode ficar no bolso 📱",
      "meta de passos batida 🚶",
      "bateria que dura dias 🔋",
      "pagamento por aproximação no pulso 💳",
      "à prova d'água pra nadar junto 🏊",
      "o treino medido de verdade 📊",
      "sono monitorado, rotina melhor 😴",
      "o pulso ficou smart 🧠",
    ],
    botoes: ["ver no pulso", "bater a meta", "colocar no pulso"],
  },
  {
    id: "iphone",
    palavras: ["iphone"],
    frases: [
      "a maçã ficou mais perto 🍎",
      "o iphone que tava na lista 📝",
      "câmera boa pra foto de tudo 📸",
      "o grupo da família vai receber foto em hd 👨‍👩‍👧",
      "atualização por anos 🔄",
      "o celular velho vira reserva 🔁",
      "presente que todo mundo quer 🎁",
    ],
    botoes: ["morder a maçã", "trocar de celular", "tirar a foto"],
  },
  {
    id: "celular",
    palavras: ["smartphone", "celular", "galaxy s2", "galaxy s1", "galaxy a", "galaxy z", "moto g", "motorola edge", "motorola razr", "redmi note", "redmi 1", "poco x", "poco f", "poco m", "xiaomi 1"],
    frases: [
      "hora de aposentar o celular velho 📱",
      "câmera boa, foto bonita 📸",
      "bateria que aguenta o dia inteiro 🔋",
      "celular travando? não mais 🐢",
      "armazenamento de sobra pras fotos 🗂️",
      "tela grande pra série no ônibus 🚌",
      "carrega rápido, dura muito ⚡",
      "foto noturna que impressiona 🌙",
      "o grupo da família vai receber foto em hd 👨‍👩‍👧",
      "celular bom não precisa custar um rim 🫁",
      "o reserva perfeito 🔁",
      "pra quem vive no celular 📲",
      "aquele celular que tava no carrinho faz tempo 🛒",
      "espaço pra foto não acabar nunca mais 🖼️",
      "tela bonita, cor viva 🌈",
      "jogo rodando sem esquentar 🎮",
      "a câmera que faz o almoço parecer de restaurante 🍝",
      "bateria pra chegar em casa com sobra 🏠",
      "o celular novo da mãe tá aqui 👩",
      "zap, insta e banco sem travar 💬",
    ],
    botoes: ["trocar de celular", "tirar a foto", "desbloquear"],
  },
  {
    id: "tablet",
    palavras: ["tablet", "ipad", "galaxy tab", "redmi pad", "xiaomi pad"],
    frases: [
      "tela grande pra tudo 📲",
      "estudo, série e desenho no mesmo lugar ✏️",
      "maratona na cama com conforto 🛏️",
      "a criançada vai amar 🧒",
      "faculdade sem carregar peso 🎓",
      "receita na cozinha, série no sofá 🍳",
    ],
    botoes: ["deslizar a tela", "abrir o app", "estudar"],
  },
  {
    id: "kindle",
    palavras: ["kindle", "e-reader", "leitor digital", "kobo"],
    frases: [
      "a biblioteca inteira no bolso 📚",
      "ler antes de dormir ficou melhor 🌙",
      "tela que não cansa a vista 👀",
      "bateria que dura semanas 🔋",
      "a meta de leitura do ano agradece 🎯",
      "ler no ônibus sem dor no braço 🚌",
      "à prova d'água pra ler na praia 🏖️",
    ],
    botoes: ["virar a página", "começar o livro", "ler agora"],
  },
  {
    id: "cabo",
    palavras: ["cabo usb", "cabo tipo c", "cabo usb-c", "cabo lightning", "cabo hdmi", "cabo displayport", "cabo de rede"],
    frases: [
      "o cabo que sempre some, agora tem reserva 🕵️",
      "chega de cabo com mau contato 🔌",
      "cabo reserva que salva na hora certa ⚡",
      "sem precisar dobrar o cabo pra carregar 😅",
    ],
    botoes: ["plugar", "conectar", "garantir o reserva"],
  },
  {
    id: "carregador",
    palavras: ["carregador", "power bank", "powerbank", "bateria portatil", "bateria externa", "fonte usb", "carregador por inducao", "carregador sem fio"],
    frases: [
      "nunca mais 1% de bateria 🔋",
      "carga pra viagem inteira ✈️",
      "fim da briga pela tomada 🔌",
      "salvou o dia antes de acontecer 🦸",
      "o celular cheio em minutos ⚡",
    ],
    botoes: ["carregar", "plugar", "encher a bateria"],
  },
  {
    id: "capinha",
    palavras: ["capinha", "capa para celular", "capa para iphone", "capa para galaxy", "pelicula", "case para"],
    frases: [
      "celular protegido, coração tranquilo 💙",
      "a queda que não vira prejuízo 🛡️",
      "protege a tela antes do susto 😱",
      "mais barato que trocar a tela 💸",
      "pra quem derruba o celular toda semana 🫣",
    ],
    botoes: ["proteger", "vestir o celular", "encapar"],
  },
  {
    id: "camera",
    palavras: ["camera digital", "camera fotografica", "camera de acao", "gopro", "instax", "camera mirrorless", "camera canon", "camera sony", "camera de seguranca", "camera wifi", "camera ip"],
    frases: [
      "foto que o celular não faz 📸",
      "a viagem vai render memória boa 🗺️",
      "aventura gravada do jeito certo 🏄",
      "o hobby novo começa aqui 🎞️",
      "casa vigiada, cabeça tranquila 🏠",
      "quem tá no portão? agora você sabe 🚪",
    ],
    botoes: ["tirar a foto", "gravar", "registrar"],
  },
  {
    id: "impressora",
    palavras: ["impressora", "multifuncional", "tanque de tinta", "ecotank"],
    frases: [
      "chega de correr pra gráfica 🖨️",
      "tanque de tinta que dura uma eternidade ♾️",
      "trabalho da escola sem drama 📄",
      "imprime direto do celular 📱",
      "o boleto impresso na hora 🧾",
    ],
    botoes: ["imprimir", "apertar o botão", "tirar a cópia"],
  },
  {
    id: "casa-inteligente",
    palavras: ["echo dot", "echo show", "echo pop", "alexa", "google nest", "nest mini", "lampada inteligente", "tomada inteligente", "smart plug", "fita led"],
    frases: [
      "a casa obedece sua voz 🏠",
      "alexa, apaga a luz 💡",
      "preguiça com tecnologia 🛋️",
      "liga a luz sem levantar do sofá 🔆",
      "despertador que toca sua playlist ⏰",
      "a casa do futuro custa menos do que parece 🤖",
    ],
    botoes: ["chamar a alexa", "ligar a luz", "automatizar"],
  },
];

// =============== perfumes por marca, linha e perfil ===============
export const GANCHOS_PERFUME: CategoriaGancho[] = [
  // ---------- linhas famosas (trocadilho com o nome) ----------
  {
    id: "natura-hoje",
    palavras: ["natura hoje", "colonia hoje", "perfume hoje"],
    frases: [
      "seu cheiro de hoje 🌿",
      "hoje é dia de cheirar bem ✨",
      "hoje sim, cheiroso 🧴",
      "o cheiro de hoje e de amanhã também 📅",
    ],
    botoes: ["borrifar", "ficar cheiroso"],
  },
  {
    id: "kaiak",
    palavras: ["kaiak"],
    frases: [
      "kaiak não tem erro 🌊",
      "cheiro de banho tomado o dia inteiro 🚿",
      "o clássico que todo brasileiro já usou 🇧🇷",
      "fresquinho que nunca sai de moda 🌊",
      "cheiro de verão em frasco ☀️",
    ],
    botoes: ["borrifar", "ficar fresquinho"],
  },
  {
    id: "malbec",
    palavras: ["malbec"],
    frases: [
      "de homem marcante 🍷",
      "o amadeirado que todo mundo reconhece 🪵",
      "o presente pro pai que sempre acerta 🎁",
      "cheiro de quem chegou de terno 🤵",
      "clássico que o boticário acertou 🍷",
    ],
    botoes: ["borrifar", "ficar marcante"],
  },
  {
    id: "lily",
    palavras: ["lily!"],
    frases: [
      "kit de madame 💅",
      "o floral mais elegante do boticário 🌸",
      "o presente que faz a mãe chorar 🥹",
      "cheiro de mulher poderosa 👑",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "egeo",
    palavras: ["egeo"],
    frases: [
      "docinho na medida 🍬",
      "cheiro de rolê bom 🎉",
      "todo mundo pergunta qual é 👀",
      "divertido e viciante 🍭",
    ],
    botoes: ["borrifar", "ficar cheirosa"],
  },
  {
    id: "quasar",
    palavras: ["quasar"],
    frases: [
      "fresquinho pro dia a dia 💧",
      "pra quem não curte perfume pesado 🪶",
      "cheiro de academia sem cara de academia 🏃",
      "o clássico do boticário pro calor ☀️",
    ],
    botoes: ["borrifar", "ficar fresquinho"],
  },
  {
    id: "zaad",
    palavras: ["zaad"],
    frases: [
      "presentear o sogro 🎁",
      "o boticário mais elegante da prateleira 🤵",
      "cheiro de homem bem resolvido 😎",
      "sofisticado sem precisar importar ✈️",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "luna",
    palavras: ["luna!", "natura luna"],
    frases: [
      "feminino que deixa rastro 🌙",
      "o floral que a natura acertou em cheio 🌸",
      "presente pra ela sem erro 🎁",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "essencial",
    palavras: ["essencial!", "natura essencial"],
    frases: [
      "o clássico da natura 🌿",
      "elegante pro trabalho e pra noite ✨",
      "presente que agrada de primeira 🎁",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "la-vie-est-belle",
    palavras: ["la vie est belle"],
    frases: [
      "a vida é bela e cheirosa 🌸",
      "o doce mais famoso do mundo 🍬",
      "aquele que toda mulher conhece 💖",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "good-girl",
    palavras: ["good girl"],
    frases: [
      "boa menina, cheiro de má 😈",
      "o sapatinho mais desejado da prateleira 👠",
      "o frasco já é presente 🎁",
    ],
    botoes: ["borrifar", "calçar o salto"],
  },
  {
    id: "212",
    palavras: ["212 vip", "212 men", "212 sexy", "212 heroes", "212!"],
    frases: [
      "212, o perfume da balada 🪩",
      "nunca saiu de moda e nem vai 🕺",
      "todo mundo reconhece no ar 👃",
    ],
    botoes: ["borrifar", "ir pra balada"],
  },
  {
    id: "invictus",
    palavras: ["invictus"],
    frases: [
      "cheiro de campeão 🏆",
      "o troféu mais cheiroso da estante 🏆",
      "fresco, doce e vitorioso 🥇",
    ],
    botoes: ["borrifar", "levantar a taça"],
  },
  {
    id: "one-million",
    palavras: ["1 million", "one million", "1million"],
    frases: [
      "cheiro de milionário, preço de gente normal 💰",
      "a barra de ouro mais cheirosa 🪙",
      "doce, marcante e famoso ✨",
    ],
    botoes: ["borrifar", "ficar rico de cheiro"],
  },
  {
    id: "phantom",
    palavras: ["phantom!"],
    frases: [
      "o robô mais cheiroso que existe 🤖",
      "o frasco que vira assunto 💬",
      "moderno e marcante ⚡",
    ],
    botoes: ["borrifar", "ativar o robô"],
  },
  {
    id: "sauvage",
    palavras: ["sauvage"],
    frases: [
      "o mais elogiado da firma 🐺",
      "sauvage dispensa apresentação 😎",
      "cheiro de quem tem presença 🌵",
    ],
    botoes: ["borrifar", "ficar selvagem"],
  },
  {
    id: "bleu-chanel",
    palavras: ["bleu de chanel"],
    frases: [
      "o azul mais elegante da perfumaria 💙",
      "clássico absoluto 🎩",
      "cheiro de terno bem cortado 🤵",
    ],
    botoes: ["borrifar", "ficar elegante"],
  },
  {
    id: "jpg",
    palavras: ["jean paul gaultier", "le male", "ultra male", "scandal!"],
    frases: [
      "o marinheiro mais famoso da perfumaria ⚓",
      "doce que fica na roupa até amanhã 🍯",
      "projeção pra ninguém esquecer 📡",
      "o frasco é icônico 🗿",
    ],
    botoes: ["borrifar", "zarpar"],
  },
  {
    id: "azzaro",
    palavras: ["azzaro", "the most wanted"],
    frases: [
      "o mais procurado, literalmente 🔍",
      "clássico que todo homem devia ter 🎩",
      "azzaro não envelhece ⏳",
    ],
    botoes: ["borrifar", "ser procurado"],
  },
  {
    id: "carolina-herrera",
    palavras: ["carolina herrera", "bad boy", "ch men"],
    frases: [
      "o raio mais cheiroso da estante ⚡",
      "luxo com cara de presente 🎁",
      "o perfume que ela pede de aniversário 🎂",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "banderas",
    palavras: ["banderas", "antonio banderas", "blue seduction", "the icon", "the golden secret", "king of seduction"],
    frases: [
      "brabíssimo esse banderas 🔥",
      "o importado que cabe no bolso 💸",
      "banderas nunca decepciona 🙌",
      "o primeiro importado de muita gente 🥇",
      "cheiro de importado sem preço de importado 🤑",
    ],
    botoes: ["borrifar", "ficar cheiroso"],
  },
  {
    id: "calvin-klein",
    palavras: ["calvin klein", "ck one", "ck be", "eternity"],
    frases: [
      "o clássico dos anos 90 que nunca saiu de moda 📼",
      "limpinho e unissex 🧼",
      "cheiro de roupa cara 👕",
    ],
    botoes: ["borrifar", "ficar limpinho"],
  },
  {
    id: "hugo-boss",
    palavras: ["hugo boss", "boss bottled", "hugo man"],
    frases: [
      "cheiro de reunião importante 💼",
      "o perfume do chefe 👔",
      "clássico do homem que se cuida 🎩",
    ],
    botoes: ["borrifar", "virar o chefe"],
  },
  {
    id: "lancome",
    palavras: ["lancome", "idole", "tresor"],
    frases: [
      "luxo francês no frasco 🇫🇷",
      "dura do café da manhã ao jantar ☕",
      "presente de quem tem bom gosto 🎁",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "versace",
    palavras: ["versace", "eros!", "dylan blue", "bright crystal"],
    frases: [
      "cheiro de deus grego 🏛️",
      "marcante do início ao fim 🔥",
      "a noite pede versace 🌙",
    ],
    botoes: ["borrifar", "subir no olimpo"],
  },
  {
    id: "dior",
    palavras: ["dior", "j'adore", "jadore", "miss dior"],
    frases: [
      "grife que dispensa apresentação ✨",
      "o luxo que você merece 💎",
      "presente que vira lembrança pra sempre 🎁",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "boticario",
    palavras: ["boticario", "o boticario"],
    frases: [
      "presentão cheiroso 🎁",
      "nacional com cara de importado ✈️",
      "o queridinho das lojas de shopping 🛍️",
      "clássico nacional que fixa 🧴",
      "cheiro de presente bem dado 🎀",
      "preço bom no boticário é raro 🏷️",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "natura",
    palavras: ["natura!"],
    frases: [
      "cheiro bom e brasileiro 🇧🇷",
      "presente que toda mãe ama 💐",
      "clássico nacional que não erra 🌿",
      "a vó também vai elogiar 👵",
      "o nacional que não decepciona 🇧🇷",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "eudora",
    palavras: ["eudora", "siage"],
    frases: [
      "cheiroso sem gastar muito 💸",
      "aquele cheiro que surpreende 😮",
      "presente bonito e acessível 🎁",
    ],
    botoes: ["borrifar", "presentear"],
  },
  {
    id: "jequiti",
    palavras: ["jequiti"],
    frases: [
      "cheiroso e acessível 💸",
      "presente simples que agrada 🎁",
      "o nacional que surpreende 😮",
    ],
    botoes: ["borrifar", "presentear"],
  },
  // ---------- perfil do cheiro ----------
  {
    id: "perfume-intenso",
    palavras: ["intense", "intenso", "noir", "black!", "night!", "oud", "elixir", "absolu", "extrait"],
    frases: [
      "de homem marcante 🔥",
      "pra noite especial 🌙",
      "projeção que chega antes de você 📡",
      "o perfume do date 🍷",
      "fica na roupa até o dia seguinte 👕",
      "marcante sem pedir licença 😎",
      "noite fria pede esse ❄️",
      "a versão mais forte do clássico 💪",
    ],
    botoes: ["borrifar", "marcar presença"],
  },
  {
    id: "perfume-fresco",
    palavras: ["sport!", "fresh!", "aqua!", "acqua", "blue!", "citrus", "marine", "cool water"],
    frases: [
      "fresquinho pro calor 🧊",
      "cheiro de banho tomado 🚿",
      "o perfume do verão ☀️",
      "pós-academia perfeito 🏃",
      "limpo, leve e elegante 🫧",
      "pra usar no trabalho sem incomodar ninguém 💼",
      "o queridinho dos dias quentes 🌊",
    ],
    botoes: ["borrifar", "ficar fresquinho"],
  },
  {
    id: "perfume-frutado",
    palavras: ["frutado", "tropical", "fruity", "berry", "peach", "pera!", "maca!"],
    frases: [
      "tropical frutado 🍍",
      "doce e frutado na medida 🍑",
      "cheiro de verão no frasco ☀️",
      "frutado que não enjoa 🍓",
    ],
    botoes: ["borrifar", "ficar cheirosa"],
  },
  {
    id: "perfume-floral",
    palavras: ["floral", "rose!", "rosa!", "jasmin", "flower", "blossom", "bloom"],
    frases: [
      "delicado e marcante 🌸",
      "o jardim inteiro no frasco 🌷",
      "floral que deixa rastro 🌺",
      "presente pra ela que acerta em cheio 🎁",
    ],
    botoes: ["borrifar", "florescer"],
  },
  {
    id: "perfume-masculino",
    palavras: ["perfume masculino", "colonia masculina", "masculino edp", "masculino edt", "for men", "pour homme", "homme!"],
    frases: [
      "pra ele sair cheiroso 🧴",
      "presentear o sogro 🎁",
      "cheiro de homem bem resolvido 😎",
      "o perfume que faz virar o pescoço 👀",
      "o perfume da reunião e do happy hour 🍻",
      "elegante sem esforço 🤵",
    ],
    botoes: ["borrifar", "ficar cheiroso"],
  },
  {
    id: "perfume-feminino",
    palavras: ["perfume feminino", "colonia feminina", "feminino edp", "feminino edt", "pour femme", "femme!", "for her", "for women"],
    frases: [
      "presentão cheiroso 🎁",
      "kit de madame 💅",
      "pra ela arrasar ✨",
      "cheiro de mulher poderosa 👑",
      "feminino que deixa rastro 🌸",
      "pra perguntarem qual perfume ela usa 👀",
    ],
    botoes: ["borrifar", "ficar cheirosa"],
  },
];

/**
 * Ganchos de epoca: entram na sorte junto com os do produto, so no mes certo.
 * Chave = mes (1 a 12). Categoria "presente" = perfumes, kits, relogios e joias.
 */
export const GANCHOS_DE_EPOCA: Record<number, string[]> = {
  12: [
    "papai noel passou mais cedo 🎅",
    "amigo secreto resolvido 🤫",
    "presente de natal sem fila no shopping 🎄",
    "bom pra colocar embaixo da árvore 🎄",
    "pra ver o bom velhinho e brindar 2027 🥂",
    "natal chegando, presente garantido 🎁",
    "pra chegar cheiroso na ceia 🎄",
    "o presente que ninguém vai trocar depois 🎁",
    "amigo secreto de respeito, sem lembrancinha 🤫",
    "natal sem estourar o 13º 🎄",
    "pra se dar de presente também, você merece 😌",
    "o presente que faz sucesso na troca 🎁",
  ],
  5: ["dia das mães resolvido 💐", "o presente que faz a mãe chorar 🥹", "mãe merece o melhor 💖"],
  6: ["dia dos namorados resolvido ❤️", "presente pro mozão 💘", "date com cheiro novo 🍷"],
  8: ["dia dos pais resolvido 👔", "o presente que o pai vai usar todo dia 🎁", "pai cheiroso é pai feliz 😄"],
};

export const BOTOES_DE_EPOCA: Record<number, string[]> = {
  12: ["embrulhar", "presentear"],
  5: ["presentear a mãe", "embrulhar"],
  6: ["presentear o mozão", "embrulhar"],
  8: ["presentear o pai", "embrulhar"],
};

// =============== perfumes e acessorios ===============
export const GANCHOS_ESTILO: CategoriaGancho[] = [
  {
    id: "perfume-arabe",
    palavras: ["lattafa", "al wataniah", "armaf", "maison alhambra", "afnan", "asdaaf", "rasasi", "khamrah", "asad!", "yara!", "club de nuit", "perfume arabe", "sabah al ward", "al ward", "fakhar", "ameer al oudh", "hawas", "9pm!"],
    frases: [
      "cheiro de importado caro, preço de árabe 🐪",
      "o árabe que todo mundo tá usando 🔥",
      "projeção que chega antes de você 📡",
      "fixação que atravessa o expediente ⏳",
      "o elogio no elevador tá garantido 🛗",
      "doce, marcante e viciante 🍯",
      "aquele que te perguntam o nome 👀",
      "duas borrifadas e pronto ✌️",
      "o hype tem motivo 📈",
      "o queridinho do tiktok 📱",
      "o frasco já é bonito na estante ✨",
      "rastro que fica 👣",
      "cheiro de quem chegou de viagem pra dubai ✈️",
      "o árabe que faz sucesso no elevador 🛗",
      "fixa mais que fofoca de família 😂",
      "o dupe que ninguém percebe 🤫",
      "árabe que entrega mais do que custa 💸",
      "o queridinho dos perfumeiros 🤩",
      "barato, cheiroso e com fixação 🐪",
    ],
    botoes: ["borrifar", "deixar rastro", "ficar cheiroso"],
  },
  {
    id: "perfume-kit",
    palavras: ["kit perfume", "kit de perfume", "perfume + ", "travel size", "miniatura", "decant", "kit presente"],
    frases: [
      "presente resolvido 🎁",
      "amigo secreto resolvido 🤫",
      "o tamanho de viagem vem de bônus ✈️",
      "presente que parece mais caro do que foi 😏",
      "já vem pronto pra embrulhar 🎀",
      "pra levar na bolsa e retocar o dia todo 👜",
      "dia das mães, dos pais, natal: resolvido 📅",
    ],
    botoes: ["embrulhar", "presentear", "abrir o kit"],
  },
  {
    id: "body-splash",
    palavras: ["body splash", "body mist", "bruma perfumada", "colonia infantil"],
    frases: [
      "cheirinho leve pro dia a dia 🫧",
      "fresquinho depois do banho 🚿",
      "pra borrifar sem medo de exagerar 💦",
      "o cheiro do verão ☀️",
      "cabe na bolsa 👜",
      "leve, gostoso e sem enjoar 🌸",
    ],
    botoes: ["borrifar à vontade", "ficar cheirosa"],
  },
  {
    id: "perfume",
    palavras: ["perfume", "eau de parfum", "eau de toilette", "edp!", "edt!", "parfum!", "colonia", "fragrancia", "deo colonia"],
    frases: [
      "um tch aqui, outro tch ali 🧴",
      "cheiro de gente rica pagando pouco 💸",
      "presente resolvido 🎁",
      "aquele que você só cheirava no shopping 🛍️",
      "o elogio vem junto 💬",
      "chega de passar vontade na vitrine 🪟",
      "cheiroso do café da manhã até a janta ☕",
      "pra perguntarem qual perfume você usa 👀",
      "o perfume do date 🍷",
      "cheiro de quem chegou 🚪",
      "importado no precinho ✈️",
      "o frasco que dura meses 📅",
      "a borrifada que muda o dia ✨",
      "o melhor acessório é invisível 👻",
      "presente de última hora que parece planejado 😏",
      "fixação que aguenta o expediente ⏳",
      "aquele cheirinho de quem se arrumou 🪞",
      "presente que ninguém devolve 🎁",
      "o pescoço perfumado mais disputado do rolê 😏",
      "duas borrifadas e o dia muda 🌤️",
      "cheiro bom é o melhor cartão de visita 💼",
      "perfume bom é investimento, a gente sabe 📈",
      "a estante de perfumes ganhou reforço 🗄️",
      "pra deixar saudade quando sair 💨",
      "cheiro que fica na memória 🧠",
      "o abraço vai ficar cheiroso 🤗",
      "barato sem parecer barato 💸",
      "preço de nacional, cheiro de importado ✈️",
      "precinho raro nesse aqui 🏷️",
    ],
    botoes: ["borrifar", "ficar cheiroso", "um tch aqui"],
  },
  {
    id: "relogio",
    palavras: ["relogio"],
    frases: [
      "pra não se atrasar mais ⌚",
      "chega de desbloquear o celular só pra ver a hora 📱",
      "o \"já tô chegando\" vai ter que ser verdade 🏃",
      "o chefe vai estranhar você chegando no horário 😅",
      "ver a hora na reunião sem parecer que tá no celular 🤫",
      "à prova d'água: pode lavar a louça com ele 💧",
      "seu pulso tava pelado 😳",
      "presente pro pai que vive perguntando as horas 🎁",
      "o despertador ganhou um parceiro ⏰",
      "pontual e ainda bonito ⌚",
      "presente de formatura que dura pra sempre 🎓",
    ],
    botoes: ["ver as horas", "chegar no horário", "dar corda"],
  },
  {
    id: "oculos",
    palavras: ["oculos de sol", "oculos!", "ray-ban", "rayban", "oakley", "oculos polarizado"],
    frases: [
      "chega de apertar os olhos no sol ☀️",
      "polarizado na estrada é outra vida 🚗",
      "qualquer foto fica melhor com ele 📸",
      "dá pra fingir que não viu o ex na praia 😎",
      "olheira de segunda-feira, escondida 🕶️",
      "a praia sem testa franzida 🏖️",
    ],
    botoes: ["colocar o óculos", "fazer pose", "pegar sol"],
  },
  {
    id: "carteira",
    palavras: ["carteira", "porta cartao", "porta cartoes", "porta documentos"],
    frases: [
      "a carteira velha pode descansar 😴",
      "chega de carteira estufada 🥟",
      "fina pra caber no bolso da frente 👖",
      "chega de procurar o cartão na fila do caixa 💳",
      "rg, cnh e cartão no mesmo lugar 🪪",
      "presente que todo mundo usa 🎁",
    ],
    botoes: ["guardar os cartões", "trocar a carteira"],
  },
  {
    id: "mochila",
    palavras: ["mochila"],
    frases: [
      "cabe a vida inteira e o carregador 🎒",
      "notebook, marmita e guarda-chuva: cabe ☔",
      "as costas agradecem 🙆",
      "faculdade, trabalho e academia numa mochila só 🏃",
      "aguenta chuva e rotina 🌧️",
      "volta às aulas sem drama 📚",
      "achar o carregador sem tirar tudo de dentro 🔌",
      "pra viajar só com a bagagem de mão ✈️",
      "chuva? o notebook tá seguro 🌧️",
      "cabe a academia inteira 🏋️",
      "compartimento pra tudo, até pro que você esquece 🗂️",
    ],
    botoes: ["carregar tudo", "botar nas costas", "arrumar a mochila"],
  },
  {
    id: "bolsa",
    palavras: ["bolsa!", "bolsa feminina", "bolsa transversal", "bolsa de mao", "necessaire", "pochete", "shoulder bag", "clutch"],
    frases: [
      "cabe tudo e ainda fica bonita 👜",
      "achar a chave de primeira, finalmente 🔑",
      "cabe a garrafinha, o guarda-chuva e o lanche ☔",
      "mãos livres no show e na feira 🙌",
      "vai do trabalho pro bar sem trocar 🍻",
      "presente que acerta em cheio 🎁",
    ],
    botoes: ["pendurar no ombro", "guardar tudo"],
  },
  {
    id: "mala",
    palavras: ["mala de viagem", "mala de bordo", "mala!", "kit malas", "mala rigida"],
    frases: [
      "a próxima viagem agradece ✈️",
      "bagagem de mão sem taxa extra 🧳",
      "rodinha que não trava no aeroporto 🛞",
      "férias começam na mala 🏝️",
      "chega de mala quebrada na esteira 💔",
      "cabe a viagem inteira 🌎",
    ],
    botoes: ["fazer a mala", "embarcar", "viajar"],
  },
  {
    id: "bone",
    palavras: ["bone!", "bones!", "chapeu", "bucket hat", "touca", "gorro"],
    frases: [
      "dia de cabelo ruim, resolvido 🧢",
      "cabelo sujo? ninguém precisa saber 🤫",
      "sol na cabeça? não hoje ☀️",
      "combina com qualquer tênis 👟",
      "o sol da caminhada não pega no rosto 🚶",
    ],
    botoes: ["colocar o boné", "esconder o cabelo"],
  },
  {
    id: "joia",
    palavras: ["pulseira", "colar!", "anel!", "aneis", "brinco", "corrente", "prata 925", "banhado a ouro", "folheado", "pingente", "berloque"],
    frases: [
      "bling bling ✨",
      "pra ela perguntar se foi você que escolheu 💍",
      "presente que salva o aniversário de namoro 💝",
      "presente que vira memória 🎁",
      "combina com tudo, até com o pijama 😴",
      "prata que não escurece fácil 🌟",
      "pra usar todo dia sem tirar 🔁",
    ],
    botoes: ["bling bling", "brilhar", "presentear"],
  },
  {
    id: "cinto",
    palavras: ["cinto!", "cintos!", "cinto de couro"],
    frases: [
      "a calça larga agradece 👖",
      "chega de puxar a calça no caminho 🚶",
      "couro bom dura anos 🐂",
      "básico que todo armário precisa 🗄️",
    ],
    botoes: ["apertar o cinto", "segurar a calça"],
  },
  {
    id: "tenis",
    palavras: ["tenis!", "sneaker", "air max", "air force", "ultraboost", "chuteira"],
    frases: [
      "pé confortável, dia melhor 👟",
      "o tênis velho pode se aposentar 👴",
      "amortecimento que você sente no primeiro passo ☁️",
      "o pé agradece no fim do dia 🦶",
      "branco básico nunca falha 🤍",
      "pra bater a meta de passos com conforto 🚶",
      "academia e rolê no mesmo par 🏃",
      "chega de chegar em casa com dor no pé 🦶",
      "correr, andar e passear no mesmo par 🏃",
      "nuvem no pé ☁️",
    ],
    botoes: ["calçar", "dar o primeiro passo", "amarrar o cadarço"],
  },
];

// =============== fitness e gerais ===============
export const GANCHOS_FITNESS: CategoriaGancho[] = [
  {
    id: "creatina",
    palavras: ["creatina", "creatine"],
    frases: [
      "já tomou a tua hoje? 💪",
      "o shape agradece 🏋️",
      "o pote que não pode faltar 🥄",
      "três gramas por dia, sem desculpa 📏",
      "constância começa no pote ✅",
      "leg day agradece 🦵",
      "estoque cheio, cabeça tranquila 😌",
      "a academia sente quando falta 🏋️",
      "o suplemento mais estudado do mundo 📚",
      "monohidratada e sem frescura 💪",
      "pote do mês garantido 📅",
      "tava acabando a sua? 👀",
      "o pote que acompanha a rotina 🔁",
      "pra não falhar no mês 📆",
      "o suplemento mais simples que existe 🥄",
      "leg day sem desculpa 🦵",
      "estocou, treinou 💪",
    ],
    botoes: ["tomar a minha", "encher o pote", "bater a meta"],
  },
  {
    id: "whey",
    palavras: ["whey", "proteina em po", "protein!", "isolada", "concentrado", "hipercalorico", "albumina"],
    frases: [
      "proteína do pós-treino garantida 🥤",
      "o shake de toda manhã 🍌",
      "bater a meta de proteína ficou fácil 🎯",
      "o pote que some rápido 🫙",
      "o shape também é construído na cozinha 🍳",
      "café da manhã proteico em dois minutos ⏱️",
      "batido com banana fica perfeito 🍌",
      "a geladeira de quem treina tem esse 🧊",
      "pro pós-treino não passar em branco 🥛",
      "sabor bom faz diferença na dieta 😋",
      "pote cheio, meta batida 🎯",
    ],
    botoes: ["bater o shake", "tomar o pós-treino", "encher o pote"],
  },
  {
    id: "pre-treino",
    palavras: ["pre-treino", "pre treino", "pretreino", "pre workout"],
    frases: [
      "energia até no dia de preguiça ⚡",
      "o treino das seis da manhã agradece 🌅",
      "bateu o desânimo? toma e vai 💥",
      "o empurrão que faltava 🫸",
      "carga maior, desculpa menor 🏋️",
      "o pump que você queria 💪",
    ],
    botoes: ["tomar e treinar", "ir pra academia", "sentir o pump"],
  },
  {
    id: "energetico",
    palavras: ["energetico", "monster energy", "monster ultra", "monster mango", "red bull", "tnt energy", "baly!"],
    frases: [
      "segunda-feira, a gente se vê ⚡",
      "combustível pra noite de jogatina 🎮",
      "a madrugada de estudo agradece 📚",
      "o fardo que some da geladeira 🧊",
      "plantão, prova ou ranqueada: resolvido 🏥",
      "pra virar a noite no game 🌙",
      "a lata que salva o dia 🥫",
      "geladinho é outra coisa ❄️",
      "o melhor amigo do home office às três da tarde ☕",
      "energia pro rolê inteiro 🎉",
      "o turno da noite agradece 🌃",
      "energético na geladeira, paz no coração 🧊",
      "a prova é amanhã, a lata é hoje 📝",
      "energia pra ranqueada até o amanhecer 🌅",
      "pra encarar a reunião das oito 💼",
    ],
    botoes: ["abrir a lata", "gelar o fardo", "virar a noite"],
  },
  {
    id: "termogenico",
    palavras: ["termogenico", "cafeina", "thermo"],
    frases: [
      "disposição pro treino da manhã 🌅",
      "o gás que faltava ⛽",
      "pra começar o dia ligado 🔌",
      "energia antes do cardio 🏃",
      "o café da academia ☕",
    ],
    botoes: ["tomar e treinar", "ligar o modo treino"],
  },
  {
    id: "vitaminas",
    palavras: ["colageno", "multivitaminico", "vitamina", "omega 3", "omega-3", "magnesio", "zinco", "melatonina"],
    frases: [
      "rotina de cuidado em dia ✅",
      "o potinho que não pode faltar 💊",
      "se cuidar ficou mais barato 💸",
      "um por dia e pronto ☝️",
      "estoque do mês garantido 📅",
      "o hábito que vale manter 🔁",
    ],
    botoes: ["tomar a de hoje", "encher o estoque"],
  },
  {
    id: "lanche-fit",
    palavras: ["barra de proteina", "barrinha", "pasta de amendoim", "pasta de castanha", "snack proteico", "wafer proteico"],
    frases: [
      "lanche da tarde sem culpa 🍫",
      "a fome das três da tarde resolvida ⏰",
      "pasta de amendoim de colher, a gente sabe 🥜",
      "doce que cabe na dieta 🍬",
      "pós-treino na correria 🏃",
      "a caixa some em uma semana 📦",
    ],
    botoes: ["beliscar", "pegar a colher", "abrir o pote"],
  },
  {
    id: "equipamento-treino",
    palavras: ["halter", "anilha", "kettlebell", "elastico de treino", "faixa elastica", "corda de pular", "colchonete", "tapete de yoga", "barra fixa", "banco de supino", "caneleira", "hand grip", "luva de academia"],
    frases: [
      "academia em casa 🏋️",
      "sem desculpa pra não treinar 🙅",
      "o quarto virou academia 🛏️",
      "chuva lá fora, treino aqui dentro 🌧️",
      "a mensalidade da academia que se cuide 💸",
      "o home gym começa aqui 🏠",
      "pequeno, guarda fácil, treina muito 💪",
    ],
    botoes: ["começar o treino", "montar o home gym", "treinar agora"],
  },
  {
    id: "garrafa",
    palavras: ["squeeze", "garrafa termica", "coqueteleira", "stanley", "garrafa de agua", "copo termico", "garrafinha"],
    frases: [
      "hidratação em dia 💧",
      "gelado o dia inteiro 🧊",
      "a meta de água ficou fácil 🎯",
      "café quente até o fim do expediente ☕",
      "o copo que todo mundo quer 😍",
      "o tererê agradece 🧉",
      "beba água, sério 💦",
      "chega de garrafinha de plástico ♻️",
    ],
    botoes: ["encher a garrafa", "beber água", "gelar"],
  },
  {
    id: "bike",
    palavras: ["bicicleta", "bike!", "patinete", "capacete de ciclismo", "bicicleta ergometrica", "bike spinning"],
    frases: [
      "pedal no fim de semana 🚴",
      "o trânsito que se cuide 🚗",
      "cardio com paisagem 🌄",
      "a orla te espera 🌊",
      "treino sem sair de casa 🏠",
      "liberdade sobre duas rodas 🚲",
    ],
    botoes: ["pedalar", "subir na bike", "dar a primeira pedalada"],
  },
];

/** Ganchos gerais: quando o titulo nao bate em nenhuma categoria. */
export const GANCHOS_GERAIS: string[] = [
  "baixou de verdade 👀",
  "achado do dia 🔎",
  "aquele que tava no carrinho 🛒",
  "piscou, perdeu ⚡",
  "tá valendo ✅",
  "o corre do dia 🏃",
  "quem viu, levou 🏃",
  "esse vale cada pila 💸",
  "bah, essa tá boa 🧉",
  "dois pila bem gastos 🪙",
  "eita, que preço 😮",
  "esse vai voar ✈️",
  "olho nesse 👁️",
  "corre que esse some rápido 💨",
  "pega antes que acabe ⏳",
  "preço bom não dura 🕐",
  "a lista de desejos agradece 📝",
  "olha o que apareceu 👀",
  "não é todo dia que aparece assim 📅",
  "se tava esperando, é agora ⏰",
  "achadinho conferido ✔️",
  "pode ir sem medo 😎",
  "tá baratinho 🤏",
  "esse tá bom demais 🤌",
  "manda pra quem tava querendo 📲",
  "marca o amigo que precisa 👥",
  "tava mais caro ontem 📉",
  "promo fresquinha 🥬",
  "acabou de aparecer 🆕",
  "tá aí a boa 🙌",
  "preço de verdade, não de mentira 🤥",
  "dizem que tá com desconto e tudo 🤭",
  "a boa do momento ⭐",
  "segura essa 🫴",
  "olha só que coisa boa 😍",
  "o carrinho não vai ficar vazio hoje 🛒",
  "achou, comprou 🛍️",
  "boa demais pra passar batido 🚫",
  "tá no precinho 🏷️",
  "essa promo tá on 🟢",
];

/** Fork: botoes quando o titulo nao bate em nenhuma categoria. */
export const BOTOES_GERAIS: string[] = ["pegar o meu", "garantir", "aproveitar", "ver a oferta", "ir lá"];

// =============== selo de loja oficial ===============
/** Fork: "Loja Oficial Natura no ML" na fonte vira "✅ loja oficial natura". */
export function seloLojaOficial(texto: string | null | undefined): string {
  const m = (texto || "").match(/loja\s+oficial\s*([^\n]{0,40})/i);
  if (!m) return "";
  const nome = m[1]
    .replace(/[*_~`]/g, "")
    .replace(/\s+(no|na|do|da)\s+(ml|meli|mercado\s+livre|amazon|shopee)\b.*$/i, "")
    .replace(/^(no|na)\s+(ml|meli|mercado\s+livre|amazon|shopee)\b.*$/i, "")
    .replace(/[^\p{L}\p{N}\s&'.-]/gu, "")
    .trim()
    .toLowerCase();
  return nome ? `✅ loja oficial ${nome}` : "✅ loja oficial";
}

// =============== escolha do gancho ===============
/** Palavras que confirmam que a oferta e de perfume (marca e perfil so valem com uma delas). */
const PALAVRAS_PERFUME = [
  "perfume", "colonia", "edp!", "edt!", "parfum", "eau de", "fragrancia", "kit", "body splash",
  "deo colonia", "30ml", "50ml", "60ml", "75ml", "80ml", "90ml", "100ml", "120ml", "200ml", "100 ml", "50 ml",
];

const ehPerfil = (c: CategoriaGancho) => c.id.startsWith("perfume-");
const comExige = (c: CategoriaGancho): CategoriaGancho => ({ ...c, exige: c.exige ?? PALAVRAS_PERFUME });
const arabe = GANCHOS_ESTILO.find((c) => c.id === "perfume-arabe");

/** Ordem importa: o mais especifico primeiro. */
const CARREGAR = new Set(["mochila", "mala", "bolsa", "carteira"]);

/** Fork: casa e cozinha, para panela nao cair em game e cafeteira nao cair no gancho geral. */
export const GANCHOS_CASA: CategoriaGancho[] = [
  {
    id: "panelas",
    palavras: ["panela", "frigideira", "cacarola", "wok!", "assadeira", "jogo de panelas"],
    frases: [
      "o ovo que não gruda mais 🍳",
      "chega de raspar o fundo da panela 🧽",
      "a panela da vó pode se aposentar 👵",
      "almoço de domingo garantido 🍝",
      "a frigideira que o miojo merecia 🍜",
      "a cozinha nova sem reformar nada 🏠",
    ],
    botoes: ["ir pro fogão", "fritar um ovo", "cozinhar"],
  },
  {
    id: "air-fryer",
    palavras: ["air fryer", "airfryer", "fritadeira eletrica", "fritadeira sem oleo"],
    frases: [
      "batata frita sem cheiro de óleo na casa 🍟",
      "a janta pronta em 15 minutos ⏱️",
      "o pão de queijo de ontem volta à vida 🧀",
      "quem tem air fryer não volta atrás 🍗",
    ],
    botoes: ["ligar a air fryer", "fritar sem óleo"],
  },
  {
    id: "cafe",
    palavras: ["cafeteira", "maquina de cafe", "nespresso", "dolce gusto", "moedor de cafe", "tres coracoes"],
    frases: [
      "café de cafeteria sem sair de casa ☕",
      "segunda-feira começa melhor assim ☕",
      "o home office pediu essa ☕",
      "o café da manhã agradece 🥐",
    ],
    botoes: ["passar um café", "tomar um café"],
  },
  {
    id: "eletro-cozinha",
    palavras: ["liquidificador", "mixer", "batedeira", "processador de alimentos", "sanduicheira", "grill!"],
    frases: [
      "vitamina de banana em 30 segundos 🍌",
      "o bolo da tia vai sair igualzinho 🎂",
      "misto quente de padaria em casa 🥪",
      "a cozinha ganhou uma ajudante 👩‍🍳",
    ],
    botoes: ["bater tudo", "cozinhar"],
  },
  // Fork: cama e banho separados por produto (antes a frase da toalha saia em lencol)
  {
    id: "toalha",
    palavras: ["toalha", "roupao"],
    frases: [
      "toalha que seca de verdade 🛁",
      "sair do banho ficou melhor 🚿",
      "toalha felpuda é outro nível ☁️",
    ],
    botoes: ["se secar", "tomar banho"],
  },
  {
    id: "travesseiro",
    palavras: ["travesseiro"],
    frases: [
      "o pescoço agradece de manhã 🛏️",
      "travesseiro bom é meio caminho do sono 😴",
    ],
    botoes: ["ir dormir", "deitar"],
  },
  {
    id: "edredom",
    palavras: ["edredom", "cobertor", "manta!", "colcha", "cobre leito"],
    frases: [
      "o frio que se cuide, o edredom chegou 🥶",
      "cama quentinha garantida 🧸",
    ],
    botoes: ["se cobrir", "ir dormir"],
  },
  {
    id: "cama",
    palavras: ["jogo de cama", "jogo lencol", "lencol", "fronha"],
    frases: [
      "lençol novo, sono melhor 😴",
      "cama feita de hotel 🛏️",
      "deitar em lençol novo não tem preço 💤",
    ],
    botoes: ["ir dormir", "deitar"],
  },
  {
    id: "limpeza",
    palavras: ["aspirador", "robo aspirador", "mop!", "vassoura eletrica", "lavadora de alta pressao"],
    frases: [
      "a faxina de sábado ficou menor 🧹",
      "o robô limpa, você descansa 🤖",
      "o pelo do cachorro perdeu a guerra 🐶",
      "calçada limpa em 10 minutos 💦",
    ],
    botoes: ["limpar a casa", "dar um tapa na casa"],
  },
];

/**
 * Fork: perfumes que a comunidade compara com um importado famoso. O gancho vira
 * "vibe <referencia> <emoji da vibe>", como os grupos de perfume fazem.
 * palavras: todas precisam estar no titulo (normalizado).
 */
export const VIBES_PERFUME: Array<{ palavras: string[]; vibe: string; emoji: string; sem?: string[] }> = [
  // Fork (dez/2026): referencias que o @xetdaspromocoes usa no X ("inspirado no god of fire")
  { palavras: ["opulent dubai"], vibe: "vibe god of fire", emoji: "🔥" },
  { palavras: ["qaed al fursan", "unlimited"], vibe: "vibe coco vanille, da mancera", emoji: "🥥" },
  { palavras: ["al wesal"], vibe: "vibe ultra male", emoji: "🌙", sem: ["gold"] },
  { palavras: ["pacific aura"], vibe: "vibe pacific chill, da louis vuitton", emoji: "🌊" },
  { palavras: ["lab 8", "effervescent"], vibe: "vibe sospiro vibrato", emoji: "🫧" },
  { palavras: ["kismet angel"], vibe: "vibe angels' share", emoji: "🥃" },
  { palavras: ["alhambra", "salvo"], vibe: "vibe sauvage", emoji: "🦁" },
  { palavras: ["jean lowe", "ombre"], vibe: "vibe ombre nomade", emoji: "🖤" },
  { palavras: ["liquid brun"], vibe: "vibe althair", emoji: "🍦" },
  { palavras: ["toscano leather"], vibe: "vibe tuscan leather", emoji: "🧥" },
  { palavras: ["9am", "dive"], vibe: "vibe bleu de chanel + y edp", emoji: "🌊" },
  { palavras: ["9pm"], vibe: "vibe ultra male", emoji: "🌙" },
  { palavras: ["club de nuit", "untold"], vibe: "vibe baccarat rouge 540", emoji: "✨" },
  { palavras: ["baroque rouge"], vibe: "vibe baccarat rouge 540", emoji: "✨" },
  { palavras: ["club de nuit", "sillage"], vibe: "vibe silver mountain water", emoji: "❄️" },
  { palavras: ["club de nuit", "intense"], vibe: "vibe aventus", emoji: "🍍" },
  { palavras: ["supremacy", "not only intense"], vibe: "vibe aventus absolu", emoji: "🍍" },
  { palavras: ["khamrah"], vibe: "vibe angels' share", emoji: "🥃" },
  { palavras: ["lattafa", "asad"], vibe: "vibe sauvage elixir", emoji: "🦁" },
  { palavras: ["oud for glory"], vibe: "vibe oud for greatness", emoji: "🖤" },
  { palavras: ["amber oud", "gold"], vibe: "vibe erba pura", emoji: "🍬" },
  { palavras: ["mandarin sky"], vibe: "vibe scandal pour homme", emoji: "🍊" },
  { palavras: ["reyna"], vibe: "vibe oriana, da parfums de marly", emoji: "🍒" },
  { palavras: ["tag her"], vibe: "vibe light blue", emoji: "🍋" },
  { palavras: ["sonaty blue"], vibe: "vibe symphony + blue talisman", emoji: "💎" },
  { palavras: ["fakhar"], vibe: "vibe y edp", emoji: "⚡" },
];

/**
 * Fork: o cheiro de perfumes conhecidos, em poucas palavras, com o emoji da familia.
 * Mais especifico primeiro (212 vip rose antes de 212 vip men).
 */
export const PERFIS_PERFUME: Array<{ palavras: string[]; perfil: string; emoji: string }> = [
  { palavras: ["homem", "identidad"], perfil: "a identidade dele num frasco", emoji: "🖤" },
  { palavras: ["homem", "nos"], perfil: "especiado e amadeirado, bem masculino", emoji: "🪵" },
  { palavras: ["212", "nyc"], perfil: "o 212 em spray pro dia todo", emoji: "💚" },
  { palavras: ["calandre"], perfil: "o clássico metálico da rabanne", emoji: "✨" },
  { palavras: ["liz"], perfil: "elegância de mulher bem resolvida", emoji: "💛" },
  { palavras: ["linda", "felicidade"], perfil: "feminino, doce e alegre", emoji: "🌷" },
  { palavras: ["naya"], perfil: "árabe com cara de nicho", emoji: "💎" },
  { palavras: ["alhambra", "no 2"], perfil: "perfumaço que surpreende pelo preço", emoji: "💥" },
  { palavras: ["we are tribe"], perfil: "cítrico fresquinho pros dias quentes", emoji: "☀️" },
  { palavras: ["essencial", "atrai"], perfil: "o nome não é à toa: atrai mesmo", emoji: "🧲" },
  { palavras: ["essencial", "intenso"], perfil: "o essencial, só que mais intenso", emoji: "🔥" },
  { palavras: ["golden secret"], perfil: "o segredo dourado do banderas", emoji: "🔑" },
  { palavras: ["glamour", "secrets black"], perfil: "o glamour na versão noite", emoji: "🌙" },
  { palavras: ["glamour"], perfil: "doce floral pra arrasar", emoji: "💋" },
  { palavras: ["boticario", "clash"], perfil: "o nacional que virou febre", emoji: "🇧🇷" },
  { palavras: ["lilac"], perfil: "floral delicado de lilás", emoji: "💐" },
  { palavras: ["club de nuit", "elite"], perfil: "o árabe que todo mundo quer provar", emoji: "🤩" },
  { palavras: ["ameerat al arab"], perfil: "a lattafa caprichou nesse", emoji: "👑" },
  { palavras: ["nautica", "voyage"], perfil: "aquático fresco com maçã verde", emoji: "🌊" },
  { palavras: ["acqua di gio"], perfil: "aquático cítrico de verão", emoji: "🌊" },
  { palavras: ["invictus"], perfil: "aquático fresco com um toque doce", emoji: "🌊" },
  { palavras: ["kaiak"], perfil: "aquático fresco de banho tomado", emoji: "🚿" },
  { palavras: ["sauvage"], perfil: "cítrico apimentado que todo mundo elogia", emoji: "🌶️" },
  { palavras: ["bleu de chanel"], perfil: "cítrico amadeirado e elegante", emoji: "🌲" },
  { palavras: ["zaad"], perfil: "amadeirado aromático e elegante", emoji: "🌲" },
  { palavras: ["malbec"], perfil: "amadeirado com notas de vinho", emoji: "🍷" },
  { palavras: ["quasar"], perfil: "cítrico fresco pro dia a dia", emoji: "💧" },
  { palavras: ["ck one"], perfil: "cítrico fresco e unissex", emoji: "🍋" },
  { palavras: ["light blue"], perfil: "cítrico de limão siciliano pro calor", emoji: "🍋" },
  { palavras: ["212", "vip", "rose"], perfil: "frutado espumante de festa", emoji: "🥂" },
  { palavras: ["212", "vip"], perfil: "refrescante de balada com menta", emoji: "🍸" },
  { palavras: ["one million"], perfil: "doce especiado com canela", emoji: "🍂" },
  { palavras: ["phantom"], perfil: "lavanda fresca com baunilha", emoji: "💜" },
  { palavras: ["ultra male"], perfil: "pera e baunilha, bem doce", emoji: "🍐" },
  { palavras: ["le male"], perfil: "lavanda e baunilha, o clássico doce", emoji: "⚓" },
  { palavras: ["eros"], perfil: "menta, maçã verde e baunilha", emoji: "🏛️" },
  { palavras: ["bad boy"], perfil: "especiado com cacau e pimenta", emoji: "⚡" },
  { palavras: ["la vie est belle"], perfil: "doce de praliné com íris", emoji: "🍬" },
  { palavras: ["good girl"], perfil: "floral doce com cacau e tonka", emoji: "🍫" },
  { palavras: ["scandal"], perfil: "mel com flor de laranjeira", emoji: "🍯" },
  { palavras: ["olympea"], perfil: "baunilha salgadinha e viciante", emoji: "🧂" },
  { palavras: ["lily"], perfil: "floral de lírio, cremoso e elegante", emoji: "🌸" },
  { palavras: ["egeo", "dolce"], perfil: "doce de caramelo e chocolate", emoji: "🍫" },
  { palavras: ["yara"], perfil: "doce cremoso, frutado e atalcado", emoji: "🍦" },
  { palavras: ["9pm"], perfil: "baunilha com maçã e canela pra noite", emoji: "🌙" },
  { palavras: ["khamrah"], perfil: "licoroso de tâmara, canela e baunilha", emoji: "🥃" },
  { palavras: ["lattafa", "asad"], perfil: "apimentado com tabaco e baunilha", emoji: "🔥" },
  { palavras: ["club de nuit", "intense"], perfil: "abacaxi defumado, marcante", emoji: "🍍" },
];

export const CATEGORIAS_GANCHO: CategoriaGancho[] = [
  // "Mochila para notebook" e mochila, nao notebook
  ...GANCHOS_ESTILO.filter((c) => CARREGAR.has(c.id)),
  ...GANCHOS_CASA,
  ...GANCHOS_TECH,
  ...GANCHOS_PERFUME.filter((c) => !ehPerfil(c)).map(comExige),
  ...(arabe ? [comExige(arabe)] : []),
  ...GANCHOS_PERFUME.filter(ehPerfil).map(comExige),
  ...GANCHOS_ESTILO.filter((c) => c.id !== "perfume-arabe" && !CARREGAR.has(c.id)),
  ...GANCHOS_FITNESS,
];

/**
 * Fork: produto do momento (console, gta vi, iphone novo...). No @xetdaspromocoes sao os posts
 * que estouram, sempre com "corre". So vale de R$ 300 para cima (acessorio barato nao e hype).
 */
const HYPE = ["ps5!", "playstation 5", "switch 2", "gta vi", "gta 6", "xbox series", "steam deck", "dualsense", "airpods pro", "iphone 16", "iphone 17", "galaxy s25", "galaxy s26", "rtx 5060", "rtx 5070", "rtx 5080", "rtx 5090", "rog ally", "legion go"];
export const GANCHOS_CORRE = [
  "corre que esse some rápido 🏃",
  "corre antes do estoque acabar 🏃‍♂️",
  "preço de hype caindo, corre 📉",
  "esse não dura até amanhã ⏳",
  "corre que tá todo mundo de olho 👀",
];

/** Fork: piadas internas da comunidade, de vez em quando (1 em 12 ofertas). */
export const GANCHOS_COMUNIDADE = [
  "o terror da galera aqui do dois pila 😈",
  "separado a dedo pra galera do dois pila 🤏",
  "aprovado pela diretoria do dois pila ✅",
  "a galera do dois pila vai limpar o estoque 🧹",
  "esse aqui é a cara do grupo 💚",
];

/** Fork: valores redondos para o "por menos de R$ 200". */
const TETOS = [20, 30, 50, 80, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 10000];

/** "R$ 200", "R$ 1.500", "3 mil": o valor redondo logo acima do preco (ate 12% acima). Vazio se nao tiver. */
export function tetoDoPreco(preco: number): string {
  if (!(preco > 0)) return "";
  const teto = TETOS.find((t) => t > preco && preco >= t * 0.88);
  if (!teto) return "";
  if (teto >= 2000 && teto % 1000 === 0) return `${teto / 1000} mil`;
  return `R$ ${teto.toLocaleString("pt-BR")}`;
}

function ganchosDoTeto(teto: string): string[] {
  return [`por menos de ${teto} 👀`, `menos de ${teto}, sério 🤯`, `abaixo de ${teto} 📉`];
}

/** Categorias de presente: no mes certo, os ganchos de epoca entram na sorte. */
const PRESENTE = /^(perfume|body-splash|relogio|joia|carteira|bolsa|smartwatch)|^(natura|boticario|kaiak|malbec|lily|egeo|quasar|zaad|luna|essencial|la-vie|good-girl|212|invictus|one-million|phantom|sauvage|bleu|jpg|azzaro|carolina|banderas|calvin|hugo|lancome|versace|dior|eudora|jequiti)/;

function normalizar(texto: string): string {
  return ` ${texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+\-']+/g, " ")} `;
}

function teste(p: string): RegExp {
  const inteira = p.endsWith("!");
  const termo = normalizar(inteira ? p.slice(0, -1) : p).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(inteira ? ` ${termo} ` : ` ${termo}`);
}

const TESTES_HYPE = HYPE.map((p) => teste(p));

const PADROES = CATEGORIAS_GANCHO.map((c) => ({
  categoria: c,
  testes: c.palavras.map(teste),
  exige: c.exige?.map(teste) ?? null,
}));

/** Categoria do gancho pelo titulo (null = nenhuma bateu, usa os gerais). */
export function categoriaDoGancho(titulo: string): CategoriaGancho | null {
  const t = normalizar(titulo || "");
  for (const p of PADROES) {
    if (!p.testes.some((re) => re.test(t))) continue;
    if (p.exige && !p.exige.some((re) => re.test(t))) continue;
    return p.categoria;
  }
  return null;
}

function hash(texto: string): number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/**
 * Primeira opcao da lista, a partir de `inicio`, que nao esta em `evitar` (usada ha pouco).
 * Se todas foram usadas, fica com a de `inicio`.
 */
function semRepetir(lista: string[], inicio: number, evitar?: Set<string>): string {
  if (!evitar?.size) return lista[inicio % lista.length];
  for (let i = 0; i < lista.length; i++) {
    const g = lista[(inicio + i) % lista.length];
    if (!evitar.has(g)) return g;
  }
  return lista[inicio % lista.length];
}

/**
 * Fork: gancho e botao da oferta, juntos (o botao combina com o gancho escolhido).
 * `evitar`: ganchos usados ha pouco (lib/ganchos-recentes); o sorteio pula para o proximo da lista.
 */
export function escolherGanchoEBotao(
  titulo: string,
  data: Date = new Date(),
  evitar?: Set<string>,
  opcoes: { preco?: number } = {}
): { gancho: string; botao: string } {
  const categoria = categoriaDoGancho(titulo);
  const h = hash(normalizar(titulo));
  const mes = data.getMonth() + 1;
  const t = normalizar(titulo);
  const tem = (palavras: string[]) => palavras.every((p) => t.includes(` ${normalizar(p).trim()}`));
  const preco = opcoes.preco ?? 0;
  const botaoDaCategoria = (salto: number) => {
    const botoes = categoria?.botoes?.length ? categoria.botoes : BOTOES_GERAIS;
    return botoes[(h >>> salto) % botoes.length];
  };

  // 1. Perfume com referencia famosa: "inspirado no aventus" e o gancho que mais vende (sempre)
  const perfil = PERFIS_PERFUME.find((p) => tem(p.palavras));
  const vibe = VIBES_PERFUME.find((v) => tem(v.palavras) && !(v.sem ?? []).some((x) => tem([x])));
  const botoesP = categoria?.botoes?.length ? categoria.botoes : ["borrifar"];
  if (vibe) {
    const ref = vibe.vibe.replace(/^vibe\s+/, "");
    const opcoesVibe = ref.includes("+")
      ? [`${vibe.vibe} ${vibe.emoji}`]
      : [`inspirado no ${ref} ${vibe.emoji}`, `dupe do ${ref} ${vibe.emoji}`];
    if (perfil) opcoesVibe.push(`${perfil.perfil} ${perfil.emoji}`);
    return { gancho: semRepetir(opcoesVibe, h >>> 4, evitar), botao: botoesP[(h >>> 3) % botoesP.length] };
  }

  // 2. Datas de presente (natal, maes, pais, namorados): 1 em cada 6 ofertas de presente.
  // Era 1 em 4: no grupo so de perfume, 1/4 dos posts caia numa lista curta e repetia
  const epoca = GANCHOS_DE_EPOCA[mes];
  if (categoria && epoca?.length && PRESENTE.test(categoria.id) && h % 6 === 0) {
    const botoes = BOTOES_DE_EPOCA[mes] ?? BOTOES_GERAIS;
    return { gancho: semRepetir(epoca, h >>> 2, evitar), botao: botoes[(h >>> 5) % botoes.length] };
  }

  // 3. Produto do momento: metade das vezes sai com "corre"
  if (preco >= 300 && TESTES_HYPE.some((re) => re.test(t)) && h % 2 === 0) {
    return { gancho: semRepetir(GANCHOS_CORRE, h >>> 1, evitar), botao: botaoDaCategoria(3) };
  }

  // 4. Preco logo abaixo de um valor redondo: "por menos de R$ 200" (1 em 4)
  const teto = tetoDoPreco(preco);
  if (teto && h % 4 === 1) {
    return { gancho: semRepetir(ganchosDoTeto(teto), h >>> 2, evitar), botao: botaoDaCategoria(3) };
  }

  // 5. Piada interna da comunidade (1 em 12)
  if ((h >>> 7) % 12 === 5) {
    return { gancho: semRepetir(GANCHOS_COMUNIDADE, h >>> 4, evitar), botao: botaoDaCategoria(3) };
  }

  // 6. Perfume conhecido: o cheiro dele
  if (perfil) {
    return { gancho: `${perfil.perfil} ${perfil.emoji}`, botao: botoesP[(h >>> 3) % botoesP.length] };
  }

  const ganchos = categoria ? categoria.frases : GANCHOS_GERAIS;
  return { gancho: semRepetir(ganchos, h, evitar), botao: botaoDaCategoria(3) };
}

/** O gancho da oferta. Mesmo titulo, mesmo gancho (no mesmo mes). */
export function escolherGancho(titulo: string, data: Date = new Date(), opcoes: { preco?: number } = {}): string {
  return escolherGanchoEBotao(titulo, data, undefined, opcoes).gancho;
}

/** O botao antes do link ("start", "borrifar", "tomar a minha"). */
export function escolherBotao(titulo: string, data: Date = new Date()): string {
  return escolherGanchoEBotao(titulo, data).botao;
}

/** Total de ganchos do banco (para o painel e para os testes). */
export function totalDeGanchos(): number {
  const epoca = Object.values(GANCHOS_DE_EPOCA).reduce((s, l) => s + l.length, 0);
  return CATEGORIAS_GANCHO.reduce((s, c) => s + c.frases.length, 0) + GANCHOS_GERAIS.length + epoca + GANCHOS_CORRE.length + GANCHOS_COMUNIDADE.length;
}

/**
 * Fork: a referencia do perfume (vibe/dupe e perfil olfativo) que o gancho usa, em texto simples,
 * para o comentario da IA conversar com o gancho. Mesma regra do escolherGanchoEBotao.
 */
export function referenciaDoPerfume(titulo: string): { vibe: string; perfil: string } {
  const t = normalizar(titulo);
  const tem = (palavras: string[]) => palavras.every((p) => t.includes(` ${normalizar(p).trim()}`));
  const vibe = VIBES_PERFUME.find((v) => tem(v.palavras) && !(v.sem ?? []).some((x) => tem([x])));
  const perfil = PERFIS_PERFUME.find((p) => tem(p.palavras));
  return { vibe: vibe ? vibe.vibe.replace(/^vibe\s+/, "") : "", perfil: perfil?.perfil || "" };
}
