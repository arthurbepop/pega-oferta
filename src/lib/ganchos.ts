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
}

// =============== tech e games ===============
export const GANCHOS_TECH: CategoriaGancho[] = [
  {
    id: "jogo",
    palavras: ["jogo!", "midia fisica", "midia digital", "game of the year", "edicao deluxe", "edicao standard"],
    frases: [
      "esse tava na minha lista faz tempo",
      "bom pra jogar no fim de semana",
      "vale a pena nesse preço",
      "pra quem tava esperando baixar",
      "dá pra pegar sem dó",
      "jogo bom, preço bom",
      "mídia física nesse valor é difícil",
      "se ainda não jogou, é a hora",
      "joguei e recomendo",
      "esse rende muitas horas",
      "bom pra jogar com os amigos",
      "pra quem curte o gênero, imperdível",
      "o tipo de jogo que você zera e quer de novo",
      "tava caro até ontem",
      "esse eu pegaria",
      "dá pra jogar o mês inteiro",
      "pra fila do backlog",
      "se tava em dúvida, nesse preço vale",
      "clássico que vale ter",
      "bom demais pra deixar passar",
    ],
  },
  {
    id: "controle",
    palavras: ["controle", "joystick", "gamepad", "dualsense", "dualshock"],
    frases: [
      "controle reserva sempre faz falta",
      "pra quem tá com o analógico puxando",
      "bom pra chamar alguém pra jogar junto",
      "o meu já tava pedindo arrego",
      "segundo controle pro coop",
      "pra não ficar sem quando o outro descarregar",
      "controle bom faz diferença na mão",
      "vale pegar antes de precisar",
      "pra jogar no sofá sem fio",
      "se o seu tá com drift, olha esse",
      "bom pra dar de presente pra quem joga",
      "original nesse preço vale",
      "pra jogar com a galera em casa",
    ],
  },
  {
    id: "vr",
    palavras: ["oculos vr", "realidade virtual", "meta quest", "quest 3", "oculus", "playstation vr", "psvr"],
    frases: [
      "realidade virtual mais barata do que eu esperava",
      "pra quem sempre quis testar",
      "bom pra jogar e fazer exercício",
      "vale a pena testar pelo menos uma vez",
      "diversão pra família inteira",
      "pra quem curte jogo de ritmo",
      "abre espaço na sala antes",
      "nesse preço dá pra arriscar",
      "bom presente pra quem gosta de tecnologia",
      "experiência diferente de tudo",
      "pra jogar em pé e suar",
      "o tipo de coisa que todo mundo quer testar",
    ],
  },
  {
    id: "ps5",
    palavras: ["playstation", "ps5!", "ps4!", "ps portal"],
    frases: [
      "console nesse preço é raro",
      "pra quem tava esperando baixar o ps",
      "bom momento pra pegar o seu",
      "tava caro faz tempo",
      "se ia comprar no natal, compra agora",
      "pra jogar os exclusivos",
      "bom pra quem ainda tá no ps4",
      "vale a pena nesse valor",
      "o console que todo mundo tá jogando",
      "preço difícil de ver de novo",
      "pra jogar no sofá de boa",
      "bom presente de fim de ano",
      "se tava juntando dinheiro, chegou a hora",
      "esse eu pegaria",
    ],
  },
  {
    id: "xbox",
    palavras: ["xbox", "game pass"],
    frases: [
      "com game pass vale muito a pena",
      "pra quem quer jogar muito gastando pouco",
      "console bom pra começar",
      "se tava em dúvida entre os consoles, olha esse",
      "bom pra quem joga de tudo",
      "o game pass sozinho já compensa",
      "tava caro até semana passada",
      "pra jogar online com a galera",
      "vale a pena nesse valor",
      "bom presente pra quem curte jogo",
      "liga rápido e é silencioso",
    ],
  },
  {
    id: "nintendo",
    palavras: ["nintendo", "switch!", "switch 2", "joy-con", "joycon"],
    frases: [
      "pra jogar na tv ou levar na mochila",
      "bom pra jogar com a família",
      "o switch não sai de moda",
      "pra jogar mario com a galera",
      "bom pra viagem",
      "nesse preço vale muito",
      "os jogos da nintendo envelhecem bem",
      "pra quem curte jogo de sofá",
      "bom presente pra criança e pra adulto",
      "pra jogar deitado antes de dormir",
      "vale a pena ter um",
      "tava esperando baixar? baixou",
    ],
  },
  {
    id: "gift-card",
    palavras: ["gift card", "cartao presente", "psn card", "cartao psn", "credito psn", "credito xbox", "eshop", "steam wallet", "cartao steam"],
    frases: [
      "saldo pra pegar aquele jogo da promoção",
      "bom presente pra quem joga",
      "crédito com desconto vale a pena",
      "pra quem não quer usar cartão",
      "presente de última hora que funciona",
      "dá pra juntar com a promoção da loja",
      "pra assinar o mês sem cartão",
      "desconto em cima de desconto",
      "o gamer da família vai gostar",
      "bom pra guardar pra próxima promoção",
    ],
  },
  {
    id: "placa-video",
    palavras: ["placa de video", "rtx", "gtx", "geforce", "radeon", "rx 6", "rx 7", "rx 9", "arc a7", "arc b5"],
    frases: [
      "pra jogar no ultra sem dor de cabeça",
      "bom momento pra trocar de placa",
      "placa nesse preço não aparece todo dia",
      "roda os lançamentos com folga",
      "pra quem tá jogando no mínimo",
      "o upgrade que mais muda o pc",
      "vale muito pelo desempenho",
      "se tava esperando baixar, é agora",
      "bom pra jogar e editar vídeo",
      "com essa dá pra jogar em 1440p tranquilo",
      "pra quem quer ray tracing de verdade",
      "a placa velha pode ir pro olx",
      "esse eu pegaria pro meu pc",
      "desempenho bom pelo preço",
      "pra montar o pc sem gastar demais",
    ],
  },
  {
    id: "processador",
    palavras: ["processador", "ryzen", "core i3", "core i5", "core i7", "core i9", "core ultra", "intel core"],
    frases: [
      "processador bom pro preço",
      "pra montar ou atualizar o pc",
      "roda jogo e programa pesado de boa",
      "bom pra quem faz live",
      "vale a pena pela quantidade de núcleos",
      "pra tirar o gargalo do pc",
      "se tava pensando em trocar, olha esse",
      "bom pra jogar e trabalhar",
      "esse dá conta por anos",
      "pra quem edita vídeo",
      "bom custo benefício",
    ],
  },
  {
    id: "memoria-ram",
    palavras: ["memoria ram", "memoria ddr", "ddr4", "ddr5", "memoria fury", "memoria kingston", "memoria corsair", "memoria xpg"],
    frases: [
      "mais ram faz diferença no dia a dia",
      "pra quem tá com 8gb e sofre",
      "upgrade barato que vale muito",
      "pra rodar jogo e discord junto",
      "instala em cinco minutos",
      "bom pra quem edita",
      "ddr5 tá ficando mais barata",
      "pra fazer dual channel",
      "dezesseis gigas já não bastam pra muita coisa",
      "vale pegar o kit completo",
      "se o pc tá lento, começa por aqui",
    ],
  },
  {
    id: "ssd",
    palavras: ["ssd!", "nvme", "ssd m 2", "ssd sata", "ssd kingston", "ssd wd", "ssd sandisk"],
    frases: [
      "o upgrade que mais se sente no pc",
      "ssd nesse preço vale estocar",
      "pra parar de desinstalar jogo",
      "bom pra notebook antigo",
      "windows abrindo em segundos",
      "1tb nesse valor tá bom",
      "pra quem ainda usa hd",
      "jogo carregando bem mais rápido",
      "vale a pena pelo desempenho",
      "bom pra deixar os jogos todos instalados",
      "se tá sem espaço, olha esse",
      "esse eu pegaria pro meu",
    ],
  },
  {
    id: "hd",
    palavras: ["hd externo", "hd interno", "disco rigido", "hdd!", "hd portatil", "seagate", "wd elements"],
    frases: [
      "bom pra fazer backup",
      "pra guardar as fotos antes que se percam",
      "espaço de sobra pelo preço",
      "bom pra quem tem muito arquivo",
      "pra liberar o pc",
      "vale ter um backup, sério",
      "bom pra filme e série",
      "pra levar os arquivos pra qualquer lugar",
      "se tá sem espaço, resolve",
    ],
  },
  {
    id: "pendrive",
    palavras: ["pendrive", "pen drive", "cartao de memoria", "micro sd", "microsd", "cartao sd"],
    frases: [
      "sempre bom ter um na mochila",
      "pra quando o celular lotar",
      "bom pra câmera e switch",
      "pra fazer pendrive de boot",
      "barato e útil",
      "vale pegar dois",
      "pra levar arquivo pro trabalho",
      "bom pra quem grava vídeo",
      "o tipo de coisa que sempre falta na hora",
    ],
  },
  {
    id: "acessorio-notebook",
    palavras: ["suporte para notebook", "suporte notebook", "base para notebook", "base refrigerada", "cooler para notebook", "capa para notebook", "case para notebook", "maleta para notebook", "hub usb", "dock station"],
    frases: [
      "ajuda muito no pescoço",
      "pra deixar o notebook na altura certa",
      "bom pra home office",
      "mais portas sem precisar de adaptador",
      "ajuda a não esquentar",
      "pra proteger o notebook na mochila",
      "organiza a mesa",
      "vale muito pra quem trabalha em casa",
      "barato e faz diferença",
      "pra usar o notebook com monitor",
    ],
  },
  {
    id: "notebook",
    palavras: ["notebook", "macbook", "chromebook", "ultrabook", "laptop"],
    frases: [
      "bom pra estudar e trabalhar",
      "pra faculdade é ótimo",
      "roda o dia a dia de boa",
      "pra quem trabalha de casa",
      "bateria boa pra levar na rua",
      "leve pra carregar na mochila",
      "se o seu tá lento, olha esse",
      "bom pra programar",
      "vale a pena pelo que entrega",
      "pra quem precisa de um notebook sem gastar muito",
      "bom pra freela e estudo",
      "esse dá conta por anos",
      "bom pra assistir e trabalhar",
      "nesse preço tá difícil achar melhor",
    ],
  },
  {
    id: "pc",
    palavras: ["pc gamer", "computador gamer", "computador!", "desktop", "mini pc", "gabinete", "pc completo", "kit upgrade"],
    frases: [
      "pc pronto pra jogar",
      "bom pra quem não quer montar",
      "roda os jogos atuais",
      "pra trabalhar e jogar",
      "vale a pena comparado a montar peça por peça",
      "bom pra começar no pc",
      "dá pra ir melhorando depois",
      "pra quem quer sair do console",
      "pequeno e forte",
      "pra estudar e jogar no mesmo lugar",
      "esse eu pegaria",
    ],
  },
  {
    id: "monitor",
    palavras: ["monitor"],
    frases: [
      "o segundo monitor muda o dia a dia",
      "pra quem joga, 144hz faz muita diferença",
      "bom pra home office",
      "imagem lisa nos jogos",
      "pra trabalhar com duas telas",
      "bom pra editar foto e vídeo",
      "se ainda tá no 60hz, olha esse",
      "tela grande na mesa faz diferença",
      "vale a pena pela taxa de atualização",
      "cores bonitas pelo preço",
      "bom pra jogo competitivo",
      "pra quem passa o dia no pc",
      "esse eu pegaria pro meu setup",
      "ultrawide é difícil voltar atrás",
      "ips nesse preço tá bom",
    ],
  },
  {
    id: "tv-box",
    palavras: ["fire tv stick", "tv stick", "chromecast", "roku", "mi stick", "tv box", "apple tv"],
    frases: [
      "deixa a tv antiga com todos os apps",
      "bom pra tv do quarto",
      "liga e já funciona",
      "pra levar na viagem",
      "controle por voz ajuda muito",
      "bom presente pra quem tem tv velha",
      "pra assistir streaming sem trocar de tv",
      "barato e resolve",
      "pra quem usa muito netflix e youtube",
    ],
  },
  {
    id: "tv",
    palavras: ["smart tv", "tv led", "tv qled", "tv oled", "tv neo qled", "tv mini led", "televisao", "tv 4k", "tv 32", "tv 43", "tv 50", "tv 55", "tv 65", "tv 75"],
    frases: [
      "bom pra ver jogo e filme",
      "tv grande nesse preço",
      "pra quem quer trocar a tv da sala",
      "4k pelo valor tá bom",
      "bom pra jogar no console",
      "imagem boa pelo preço",
      "pra montar o cantinho do filme",
      "a tv velha pode ir pro quarto",
      "vale a pena nesse valor",
      "boa pra copa e série",
      "pra quem tava esperando baixar",
      "tamanho bom pra sala",
      "bom presente pra casa",
      "esse eu pegaria pra sala",
    ],
  },
  {
    id: "projetor",
    palavras: ["projetor"],
    frases: [
      "tela gigante gastando pouco",
      "bom pra noite de filme",
      "pra ver jogo com os amigos",
      "a parede vira cinema",
      "pra quem não tem espaço pra tv grande",
      "bom pra levar em churrasco",
      "filme no teto, deitado",
      "vale testar nesse preço",
      "bom pra quarto",
      "diversão garantida com a galera",
    ],
  },
  {
    id: "soundbar",
    palavras: ["soundbar", "home theater", "barra de som"],
    frases: [
      "o som da tv melhora muito",
      "pra entender o diálogo sem aumentar o volume",
      "bom pra filme e jogo",
      "tv fina tem som fraco, isso resolve",
      "grave bom pelo preço",
      "vale muito pra quem assiste muito filme",
      "instala fácil",
      "pra ver futebol com som decente",
      "o tipo de compra que você não se arrepende",
    ],
  },
  {
    id: "caixa-som",
    palavras: ["caixa de som", "caixa bluetooth", "jbl flip", "jbl charge", "jbl go", "jbl boombox", "partybox", "speaker", "boombox"],
    frases: [
      "bom pra churrasco e piscina",
      "caixinha boa pra levar pra todo lado",
      "som alto pelo tamanho",
      "pra ouvir no banho",
      "aguenta respingo",
      "bateria dura bastante",
      "pra levar na praia",
      "bom pra quem é o dj da galera",
      "vale a pena nesse valor",
      "pra deixar no quarto",
      "bom presente",
      "som bom sem gastar muito",
    ],
  },
  {
    id: "fone-tws",
    palavras: ["fone bluetooth", "fone sem fio", "earbuds", "tws", "airpods", "galaxy buds", "redmi buds", "fone intra", "fone de ouvido bluetooth", "jbl tune", "jbl wave", "jbl vibe"],
    frases: [
      "fone sem fio bom pelo preço",
      "bom pra academia e ônibus",
      "pra quem perde fone com fio toda hora",
      "bateria dura bem",
      "pareia rápido com o celular",
      "bom pra ligação também",
      "o cancelamento de ruído ajuda muito",
      "cabe no bolso",
      "vale a pena nesse valor",
      "pra quem escuta música o dia todo",
      "se o seu tá com um lado mudo, olha esse",
      "bom presente",
      "fone reserva sempre ajuda",
    ],
  },
  {
    id: "headset",
    palavras: ["headset", "headphone", "fone gamer", "fone de ouvido", "fone over", "fone on-ear", "hyperx cloud"],
    frases: [
      "bom pra jogar e conversar no discord",
      "microfone limpo faz diferença",
      "pra jogar de madrugada sem acordar ninguém",
      "confortável pra usar horas",
      "som bom pra jogo competitivo",
      "bom pra reunião também",
      "vale a pena nesse valor",
      "pra quem joga online",
      "se o microfone do seu chia, olha esse",
      "ouvir passo no jogo faz diferença",
      "esse eu pegaria",
    ],
  },
  {
    id: "mousepad",
    palavras: ["mousepad", "mouse pad", "deskpad", "desk pad"],
    frases: [
      "deixa a mesa bem mais bonita",
      "o mouse desliza melhor",
      "grande cabe teclado e mouse",
      "barato e faz diferença",
      "bom pra quem joga",
      "protege a mesa",
      "pra montar o setup",
      "vale pegar o grande",
      "bom pro home office também",
    ],
  },
  {
    id: "mouse",
    palavras: ["mouse!", "mouse gamer", "mouse sem fio", "logitech g", "razer deathadder", "razer viper"],
    frases: [
      "mouse bom pelo preço",
      "leve e preciso",
      "bom pra jogar e trabalhar",
      "sem fio e sem atraso",
      "pra quem tá com o clique falhando",
      "confortável pra usar o dia todo",
      "vale a pena nesse valor",
      "bateria dura semanas",
      "bom pra fps",
      "o upgrade mais barato do setup",
      "esse eu pegaria",
    ],
  },
  {
    id: "teclado",
    palavras: ["teclado"],
    frases: [
      "teclado mecânico nesse preço vale",
      "bom pra digitar o dia todo",
      "bom pra jogar",
      "digitar fica bem mais gostoso",
      "compacto e cabe na mesa",
      "pra quem programa",
      "vale a pena testar um mecânico",
      "sem fio deixa a mesa limpa",
      "bom presente pra quem curte setup",
      "se o seu tá com tecla falhando, olha esse",
      "o barulhinho vicia",
    ],
  },
  {
    id: "cadeira",
    palavras: ["cadeira gamer", "cadeira de escritorio", "cadeira ergonomica", "cadeira presidente", "cadeira giratoria"],
    frases: [
      "a coluna sente a diferença",
      "pra quem passa o dia sentado",
      "bom pra home office",
      "confortável pra jogar horas",
      "regula altura e encosto",
      "vale muito pra quem trabalha em casa",
      "chega de cadeira de cozinha",
      "bom investimento pra postura",
      "pra montar o setup",
    ],
  },
  {
    id: "stream",
    palavras: ["webcam", "microfone", "ring light", "placa de captura", "stream deck", "braco articulado", "mic condensador"],
    frases: [
      "bom pra começar a fazer live",
      "pra reunião com imagem decente",
      "áudio limpo faz muita diferença",
      "pra gravar vídeo em casa",
      "bom pra quem faz podcast",
      "vale a pena pro home office",
      "iluminação melhora muito a imagem",
      "pra quem quer criar conteúdo",
      "bom custo benefício",
    ],
  },
  {
    id: "roteador",
    palavras: ["roteador", "repetidor", "wifi mesh", "sistema mesh", "wifi 6", "wi-fi 6", "access point", "tp-link deco"],
    frases: [
      "wi-fi chegando no quarto todo",
      "pra quem sofre com sinal fraco",
      "bom pra jogar online",
      "o da operadora costuma ser fraco",
      "pra casa grande, vale muito",
      "bom pra home office",
      "todo mundo conectado sem travar",
      "vale a pena nesse valor",
      "se a internet cai no quarto, olha esse",
    ],
  },
  {
    id: "smartwatch",
    palavras: ["smartwatch", "apple watch", "galaxy watch", "amazfit", "mi band", "smart band", "relogio inteligente", "watch fit", "huawei watch", "redmi watch", "xiaomi band"],
    frases: [
      "bom pra treinar",
      "conta passo, sono e batimento",
      "bateria dura dias",
      "pra ver notificação sem pegar o celular",
      "bom presente",
      "à prova d'água pra nadar",
      "vale a pena nesse valor",
      "pra quem quer acompanhar o treino",
      "bonito e útil",
      "esse eu usaria todo dia",
      "bom pra quem tá começando a se exercitar",
    ],
  },
  {
    id: "iphone",
    palavras: ["iphone"],
    frases: [
      "iphone nesse preço não aparece todo dia",
      "bom momento pra trocar",
      "pra quem tava esperando baixar",
      "câmera boa pra tudo",
      "recebe atualização por anos",
      "vale a pena nesse valor",
      "bom pra quem já usa apple",
      "se ia comprar no natal, compra agora",
      "bom presente",
      "tava caro até ontem",
      "esse dura muito",
    ],
  },
  {
    id: "celular",
    palavras: ["smartphone", "celular", "galaxy s2", "galaxy s1", "galaxy a", "galaxy z", "moto g", "motorola edge", "motorola razr", "redmi note", "redmi 1", "poco x", "poco f", "poco m", "xiaomi 1"],
    frases: [
      "celular bom pelo preço",
      "bateria boa pra aguentar o dia",
      "câmera boa pra essa faixa de preço",
      "bom pra quem tá com o celular travando",
      "armazenamento de sobra",
      "vale a pena nesse valor",
      "bom pra jogar",
      "carrega rápido",
      "tela bonita",
      "bom presente pra família",
      "se tava procurando um intermediário, olha esse",
      "esse dá conta por anos",
      "tava mais caro semana passada",
      "bom celular reserva",
      "pra quem não quer gastar com top de linha",
    ],
  },
  {
    id: "tablet",
    palavras: ["tablet", "ipad", "galaxy tab", "redmi pad", "xiaomi pad"],
    frases: [
      "bom pra estudar e assistir",
      "pra ler e anotar",
      "bom pra criança",
      "tela grande pra série",
      "leve pra levar na viagem",
      "bom pra faculdade",
      "vale a pena nesse valor",
      "pra quem desenha",
      "bom presente",
    ],
  },
  {
    id: "kindle",
    palavras: ["kindle", "e-reader", "leitor digital", "kobo"],
    frases: [
      "ler antes de dormir fica bem melhor",
      "não cansa a vista",
      "bateria dura semanas",
      "bom pra ler no ônibus",
      "pra quem quer ler mais e mexer menos no celular",
      "bom presente pra quem lê",
      "leve e cabe na mochila",
      "vale muito a pena",
      "à prova d'água pra ler na praia",
    ],
  },
  {
    id: "carregador",
    palavras: ["carregador", "power bank", "powerbank", "bateria portatil", "bateria externa", "cabo usb", "cabo tipo c", "cabo usb-c", "cabo lightning", "cabo hdmi", "fonte usb", "carregador por inducao", "carregador sem fio"],
    frases: [
      "sempre bom ter um sobrando",
      "carrega rápido",
      "cabo bom que não estraga fácil",
      "bom pra deixar no trabalho",
      "power bank salva em viagem",
      "pra quem vive com bateria baixa",
      "vale pegar dois",
      "bom pra levar na mochila",
      "o original faz diferença",
      "barato e útil",
    ],
  },
  {
    id: "capinha",
    palavras: ["capinha", "capa para celular", "capa para iphone", "capa para galaxy", "pelicula", "case para"],
    frases: [
      "protege antes do susto",
      "barato perto de trocar a tela",
      "bom pra celular novo",
      "película boa vale muito",
      "pra quem derruba o celular",
      "vale pegar junto com o celular",
      "deixa o celular com cara de novo",
    ],
  },
  {
    id: "camera",
    palavras: ["camera digital", "camera fotografica", "camera de acao", "gopro", "instax", "camera mirrorless", "camera canon", "camera sony", "camera de seguranca", "camera wifi", "camera ip"],
    frases: [
      "foto bem melhor que a do celular",
      "bom pra viagem",
      "pra quem quer começar na fotografia",
      "bom pra gravar vídeo",
      "vale a pena nesse valor",
      "pra filmar trilha e esporte",
      "bom pra segurança de casa",
      "vê pelo celular quem tá no portão",
      "bom presente",
    ],
  },
  {
    id: "impressora",
    palavras: ["impressora", "multifuncional", "tanque de tinta", "ecotank"],
    frases: [
      "chega de ir na gráfica",
      "tanque de tinta dura muito",
      "bom pra quem estuda em casa",
      "imprime pelo celular",
      "bom pra home office",
      "vale a pena pra quem imprime bastante",
      "economiza bastante no mês",
    ],
  },
  {
    id: "casa-inteligente",
    palavras: ["echo dot", "echo show", "echo pop", "alexa", "google nest", "nest mini", "lampada inteligente", "tomada inteligente", "smart plug", "fita led"],
    frases: [
      "alexa ajuda mais do que parece",
      "bom pra tocar música e lembrete",
      "liga a luz pela voz",
      "bom presente",
      "deixa a casa automática",
      "bom pra quem esquece as coisas",
      "vale a pena nesse valor",
      "lâmpada inteligente é bem útil",
      "pra começar a casa inteligente",
    ],
  },
];

// =============== perfumes por marca, linha e perfil ===============
export const GANCHOS_PERFUME: CategoriaGancho[] = [
  // ---------- linhas famosas (trocadilho com o nome) ----------
  {
    id: "natura-hoje",
    palavras: ["natura hoje", "colonia hoje", "perfume hoje"],
    frases: [
      "seu cheiro de hoje",
      "clássico da natura, preço bom",
      "bom pra usar todo dia",
    ],
  },
  {
    id: "kaiak",
    palavras: ["kaiak"],
    frases: [
      "kaiak não tem erro",
      "cheiro de banho tomado",
      "o clássico que todo mundo já usou",
      "fresquinho pro dia a dia",
      "bom pra usar no calor",
    ],
  },
  {
    id: "malbec",
    palavras: ["malbec"],
    frases: [
      "malbec é clássico",
      "amadeirado que todo mundo conhece",
      "bom presente pro pai",
      "marcante sem exagerar",
      "um dos melhores do boticário",
    ],
  },
  {
    id: "lily",
    palavras: ["lily!"],
    frases: [
      "lily é o mais elegante do boticário",
      "presente que mãe adora",
      "floral bonito e marcante",
      "kit bom pra presente",
    ],
  },
  {
    id: "egeo",
    palavras: ["egeo"],
    frases: [
      "egeo é docinho na medida",
      "bom pra usar no dia a dia",
      "o queridinho de muita gente",
      "todo mundo pergunta qual é",
    ],
  },
  {
    id: "quasar",
    palavras: ["quasar"],
    frases: [
      "quasar é fresco e barato",
      "bom pra usar todo dia",
      "pra quem não gosta de perfume pesado",
      "clássico do boticário pro calor",
    ],
  },
  {
    id: "zaad",
    palavras: ["zaad"],
    frases: [
      "presentear o sogro",
      "zaad é o mais elegante do boticário",
      "presente que não erra",
      "cheiro de homem bem resolvido",
    ],
  },
  {
    id: "luna",
    palavras: ["luna!", "natura luna"],
    frases: [
      "luna é dos melhores da natura",
      "feminino bonito e marcante",
      "presente pra ela sem erro",
    ],
  },
  {
    id: "essencial",
    palavras: ["essencial!", "natura essencial"],
    frases: [
      "essencial é clássico da natura",
      "elegante pra qualquer ocasião",
      "presente que agrada",
    ],
  },
  {
    id: "la-vie-est-belle",
    palavras: ["la vie est belle"],
    frases: [
      "o doce mais famoso que tem",
      "presente que faz sucesso",
      "aquele que toda mulher conhece",
    ],
  },
  {
    id: "good-girl",
    palavras: ["good girl"],
    frases: [
      "o frasco de sapato que todo mundo conhece",
      "presente bonito",
      "bom pra noite",
    ],
  },
  {
    id: "212",
    palavras: ["212 vip", "212 men", "212 sexy", "212 heroes", "212!"],
    frases: [
      "212 é clássico de balada",
      "nunca sai de moda",
      "bom pra sair à noite",
      "todo mundo reconhece no ar",
    ],
  },
  {
    id: "invictus",
    palavras: ["invictus"],
    frases: [
      "invictus é queridinho",
      "fresco e doce na medida",
      "bom pro dia a dia e pro rolê",
    ],
  },
  {
    id: "one-million",
    palavras: ["1 million", "one million", "1million"],
    frases: [
      "one million é clássico",
      "doce e marcante",
      "bom pra noite",
    ],
  },
  {
    id: "phantom",
    palavras: ["phantom!"],
    frases: [
      "phantom é moderno e cheiroso",
      "o frasco já chama atenção",
      "fresco com personalidade",
    ],
  },
  {
    id: "sauvage",
    palavras: ["sauvage"],
    frases: [
      "sauvage é dos mais elogiados",
      "clássico que todo mundo conhece",
      "vale cada borrifada",
    ],
  },
  {
    id: "bleu-chanel",
    palavras: ["bleu de chanel"],
    frases: [
      "bleu de chanel é clássico",
      "elegante pra qualquer ocasião",
      "presente que impressiona",
    ],
  },
  {
    id: "jpg",
    palavras: ["jean paul gaultier", "le male", "ultra male", "scandal!"],
    frases: [
      "jpg tem projeção forte",
      "doce que fica na roupa",
      "o frasco é icônico",
      "bom pra noite",
    ],
  },
  {
    id: "azzaro",
    palavras: ["azzaro", "the most wanted"],
    frases: [
      "azzaro é clássico",
      "bom pra usar todo dia",
      "presente que agrada",
      "the most wanted vale muito",
    ],
  },
  {
    id: "carolina-herrera",
    palavras: ["carolina herrera", "bad boy", "ch men"],
    frases: [
      "carolina herrera é presente certeiro",
      "frasco bonito e cheiro melhor ainda",
      "bom pra ocasião especial",
    ],
  },
  {
    id: "banderas",
    palavras: ["banderas", "antonio banderas", "blue seduction", "the icon", "the golden secret", "king of seduction"],
    frases: [
      "brabíssimo esse banderas",
      "banderas é o melhor custo benefício",
      "importado que cabe no bolso",
      "nunca decepciona",
      "bom primeiro importado",
    ],
  },
  {
    id: "calvin-klein",
    palavras: ["calvin klein", "ck one", "ck be", "eternity"],
    frases: [
      "calvin klein é limpinho e leve",
      "bom pra usar todo dia",
      "clássico que não envelhece",
    ],
  },
  {
    id: "hugo-boss",
    palavras: ["hugo boss", "boss bottled", "hugo man"],
    frases: [
      "hugo boss é elegante pro trabalho",
      "clássico masculino",
      "presente que agrada",
    ],
  },
  {
    id: "lancome",
    palavras: ["lancome", "idole", "tresor"],
    frases: [
      "lancôme é elegante",
      "bom pra ocasião especial",
      "presente que impressiona",
    ],
  },
  {
    id: "versace",
    palavras: ["versace", "eros!", "dylan blue", "bright crystal"],
    frases: [
      "versace é marcante",
      "bom pra noite",
      "o eros é dos mais elogiados",
    ],
  },
  {
    id: "dior",
    palavras: ["dior", "j'adore", "jadore", "miss dior"],
    frases: [
      "dior nesse preço é difícil",
      "presente que impressiona",
      "clássico que vale ter",
    ],
  },
  {
    id: "boticario",
    palavras: ["boticario", "o boticario"],
    frases: [
      "boticário que fixa bem",
      "presentão cheiroso",
      "bom presente sem gastar muito",
      "nacional que dura o dia",
      "clássico do shopping mais barato",
    ],
  },
  {
    id: "natura",
    palavras: ["natura!"],
    frases: [
      "natura que todo mundo gosta",
      "bom presente pra mãe",
      "cheiro bom e brasileiro",
      "clássico que não erra",
    ],
  },
  {
    id: "eudora",
    palavras: ["eudora", "siage"],
    frases: [
      "eudora cheirosa e barata",
      "bom presente",
      "surpreende pelo preço",
    ],
  },
  {
    id: "jequiti",
    palavras: ["jequiti"],
    frases: [
      "cheiroso e barato",
      "bom presente simples",
    ],
  },
  // ---------- perfil do cheiro ----------
  {
    id: "perfume-intenso",
    palavras: ["intense", "intenso", "noir", "black!", "night!", "oud", "elixir", "absolu", "extrait"],
    frases: [
      "de homem marcante",
      "bom pra noite",
      "projeção forte",
      "fica na roupa até o dia seguinte",
      "bom pra date",
      "pra quem gosta de perfume que aparece",
      "versão mais forte do clássico",
      "bom pro frio",
      "marcante sem exagerar",
      "pra ocasião especial",
    ],
  },
  {
    id: "perfume-fresco",
    palavras: ["sport!", "fresh!", "aqua!", "acqua", "blue!", "citrus", "marine", "cool water"],
    frases: [
      "fresquinho pro calor",
      "cheiro de banho tomado",
      "bom pra usar no trabalho",
      "leve pro dia a dia",
      "pra quem não gosta de perfume pesado",
      "bom pós academia",
      "limpinho e agradável",
      "agrada todo mundo",
      "bom pro verão",
      "pra usar sem medo de exagerar",
    ],
  },
  {
    id: "perfume-frutado",
    palavras: ["frutado", "tropical", "fruity", "berry", "peach", "pera!", "maca!"],
    frases: [
      "tropical frutado",
      "doce e frutado na medida",
      "cheiro de verão",
      "frutado que não enjoa",
      "bom pro dia a dia",
      "alegre e cheiroso",
    ],
  },
  {
    id: "perfume-floral",
    palavras: ["floral", "rose!", "rosa!", "jasmin", "flower", "blossom", "bloom"],
    frases: [
      "floral bonito e delicado",
      "presente pra ela que não erra",
      "marcante sem enjoar",
      "bom pro dia a dia",
      "romântico na medida",
      "fica bem em qualquer ocasião",
    ],
  },
  {
    id: "perfume-masculino",
    palavras: ["perfume masculino", "colonia masculina", "masculino edp", "masculino edt", "for men", "pour homme", "homme!"],
    frases: [
      "bom presente pro pai ou namorado",
      "masculino que recebe elogio",
      "bom pra usar todo dia",
      "presentear o sogro",
      "pra sair cheiroso",
      "clássico masculino",
      "bom pro trabalho e pro rolê",
      "esse eu usaria",
      "vale a pena nesse valor",
    ],
  },
  {
    id: "perfume-feminino",
    palavras: ["perfume feminino", "colonia feminina", "feminino edp", "feminino edt", "pour femme", "femme!", "for her", "for women"],
    frases: [
      "presentão cheiroso",
      "bom presente pra mãe ou namorada",
      "kit de madame",
      "feminino que deixa rastro",
      "bom pra usar todo dia",
      "ela vai gostar",
      "cheiro bonito e marcante",
      "vale a pena nesse valor",
      "presente que não erra",
    ],
  },
];

/**
 * Ganchos de epoca: entram na sorte junto com os do produto, so no mes certo.
 * Chave = mes (1 a 12). Categoria "presente" = perfumes, kits, relogios e joias.
 */
export const GANCHOS_DE_EPOCA: Record<number, string[]> = {
  12: ["amigo secreto resolvido", "presente de natal sem fila no shopping", "bom pra colocar embaixo da árvore", "presente de fim de ano", "natal chegando, olha esse"],
  5: ["bom pro dia das mães", "presente pra mãe sem erro", "mãe vai gostar"],
  6: ["bom pro dia dos namorados", "presente pro mozão", "presente pra quem você gosta"],
  8: ["bom pro dia dos pais", "presente pro pai sem erro", "o pai vai usar todo dia"],
};

// =============== perfumes e acessorios ===============
export const GANCHOS_ESTILO: CategoriaGancho[] = [
  {
    id: "perfume-arabe",
    palavras: ["lattafa", "al wataniah", "armaf", "maison alhambra", "afnan", "asdaaf", "rasasi", "khamrah", "asad!", "yara!", "club de nuit", "perfume arabe", "sabah al ward", "al ward", "fakhar", "ameer al oudh", "hawas", "9pm!"],
    frases: [
      "o árabe que todo mundo tá usando",
      "fixação muito boa",
      "projeção forte pelo preço",
      "cheiro de importado caro gastando bem menos",
      "bom pra noite",
      "doce e marcante",
      "aquele que perguntam o nome",
      "árabe bom fixa o dia todo",
      "vale a pena pelo preço",
      "duas borrifadas e tá bom",
      "o hype tem motivo",
      "bom presente",
      "pra quem gosta de perfume que aparece",
      "esse eu pegaria",
    ],
  },
  {
    id: "perfume-kit",
    palavras: ["kit perfume", "kit de perfume", "perfume + ", "travel size", "miniatura", "decant", "kit presente"],
    frases: [
      "presente resolvido",
      "kit pronto pra dar de presente",
      "vem com tamanho de viagem",
      "bom pra amigo secreto",
      "presente que parece mais caro",
      "pra levar na bolsa",
      "bom pra testar antes do frasco grande",
      "kit bom pelo preço",
      "já vem pronto pra embrulhar",
      "bom pra dia das mães e natal",
    ],
  },
  {
    id: "body-splash",
    palavras: ["body splash", "body mist", "bruma perfumada", "colonia infantil"],
    frases: [
      "cheirinho leve pro dia a dia",
      "bom pra depois do banho",
      "pra usar à vontade",
      "bom pro calor",
      "leve e não enjoa",
      "cabe na bolsa",
      "bom presente",
    ],
  },
  {
    id: "perfume",
    palavras: ["perfume", "eau de parfum", "eau de toilette", "edp!", "edt!", "parfum!", "colonia", "fragrancia", "deo colonia"],
    frases: [
      "presente que não erra",
      "perfume bom nesse preço",
      "bom pra usar todo dia",
      "fixação boa pelo preço",
      "aquele que você via no shopping",
      "importado mais barato",
      "bom pra ocasião especial",
      "vale a pena nesse valor",
      "todo mundo pergunta qual é",
      "clássico que vale ter",
      "bom presente pro natal",
      "pra sair cheiroso",
      "frasco grande dura meses",
      "esse eu pegaria",
      "cheiroso sem gastar muito",
      "bom pra trabalho e rolê",
      "tava mais caro semana passada",
      "recebe elogio",
      "vale cada borrifada",
    ],
  },
  {
    id: "relogio",
    palavras: ["relogio"],
    frases: [
      "relógio bonito pelo preço",
      "bom presente",
      "combina com tudo",
      "clássico que não sai de moda",
      "bom pro dia a dia",
      "à prova d'água pra usar sempre",
      "vale a pena nesse valor",
      "presente de formatura",
      "bom pra quem gosta de relógio",
      "discreto e bonito",
      "esse eu usaria",
    ],
  },
  {
    id: "oculos",
    palavras: ["oculos de sol", "oculos!", "ray-ban", "rayban", "oakley", "oculos polarizado"],
    frases: [
      "bom pro verão",
      "polarizado ajuda muito na estrada",
      "protege a vista",
      "combina com tudo",
      "bom pra praia",
      "clássico que vale ter",
      "bom presente",
    ],
  },
  {
    id: "carteira",
    palavras: ["carteira", "porta cartao", "porta cartoes", "porta documentos"],
    frases: [
      "carteira fina cabe no bolso",
      "bom presente",
      "couro bom dura anos",
      "organiza bem os cartões",
      "pra trocar a carteira velha",
      "simples e útil",
    ],
  },
  {
    id: "mochila",
    palavras: ["mochila"],
    frases: [
      "cabe notebook e mais um monte de coisa",
      "bom pra faculdade e trabalho",
      "confortável nas costas",
      "bom pra viagem",
      "organizada por dentro",
      "aguenta o dia a dia",
      "vale a pena nesse valor",
      "pra trocar a mochila velha",
      "bom pra levar pra academia",
      "resistente e bonita",
      "cabe a marmita e o carregador",
    ],
  },
  {
    id: "bolsa",
    palavras: ["bolsa!", "bolsa feminina", "bolsa transversal", "bolsa de mao", "necessaire", "pochete", "shoulder bag", "clutch"],
    frases: [
      "bolsa bonita pelo preço",
      "cabe tudo",
      "bom presente",
      "combina com tudo",
      "prática pro dia a dia",
      "bom pra viagem",
      "aquela que vira a preferida",
    ],
  },
  {
    id: "mala",
    palavras: ["mala de viagem", "mala de bordo", "mala!", "kit malas", "mala rigida"],
    frases: [
      "bom pra próxima viagem",
      "mala de bordo evita taxa",
      "rodinha boa faz diferença",
      "rígida aguenta despacho",
      "leve e resistente",
      "bom pras férias",
      "vale a pena nesse valor",
    ],
  },
  {
    id: "bone",
    palavras: ["bone!", "bones!", "chapeu", "bucket hat", "touca", "gorro"],
    frases: [
      "boné bom pelo preço",
      "bom pro sol",
      "combina com tudo",
      "bom presente",
      "pra dia de cabelo ruim",
    ],
  },
  {
    id: "joia",
    palavras: ["pulseira", "colar!", "anel!", "aneis", "brinco", "corrente", "prata 925", "banhado a ouro", "folheado", "pingente", "berloque"],
    frases: [
      "bom presente",
      "delicado e bonito",
      "prata boa pelo preço",
      "pra usar todo dia",
      "ela vai gostar",
      "presente de aniversário certeiro",
      "bonito sem exagero",
    ],
  },
  {
    id: "cinto",
    palavras: ["cinto!", "cintos!", "cinto de couro"],
    frases: [
      "básico que todo mundo precisa",
      "couro bom dura anos",
      "bom presente",
      "serve pro trabalho e pro fim de semana",
    ],
  },
  {
    id: "tenis",
    palavras: ["tenis!", "sneaker", "air max", "air force", "ultraboost", "chuteira"],
    frases: [
      "confortável pro dia a dia",
      "bom pra correr e caminhar",
      "combina com tudo",
      "vale a pena nesse valor",
      "bom pra academia",
      "pra trocar o tênis velho",
      "tava mais caro",
      "bom presente se souber o número",
      "esse eu usaria",
    ],
  },
];

// =============== fitness e gerais ===============
export const GANCHOS_FITNESS: CategoriaGancho[] = [
  {
    id: "creatina",
    palavras: ["creatina", "creatine"],
    frases: [
      "já tomou a tua hoje?",
      "creatina nesse preço vale estocar",
      "pra não ficar sem no meio do mês",
      "creatina pura, sem enrolação",
      "se toma todo dia, pega dois potes",
      "o básico que funciona",
      "pote do mês tá aqui",
      "a de sempre, mais barata",
      "esse eu pegaria",
      "pra quem treina, não pode faltar",
      "marca boa nesse valor",
      "vale aproveitar",
      "tava acabando a sua? olha esse",
    ],
  },
  {
    id: "whey",
    palavras: ["whey", "proteina em po", "protein!", "isolada", "concentrado", "hipercalorico", "albumina"],
    frases: [
      "whey nesse preço vale",
      "pro pós treino",
      "bom pra bater a proteína do dia",
      "sabor bom faz diferença",
      "pra quem treina sério",
      "o pote some rápido, aproveita",
      "vale a pena nesse valor",
      "bom pro café da manhã corrido",
      "marca boa pelo preço",
      "esse eu pegaria",
      "pra deixar no armário",
    ],
  },
  {
    id: "pre-treino",
    palavras: ["pre-treino", "pre treino", "pretreino", "pre workout"],
    frases: [
      "pra treinar com mais gás",
      "bom pro treino depois do trabalho",
      "ajuda nos dias de preguiça",
      "vale a pena testar",
      "pra quem treina cedo",
      "bom pra treino pesado",
      "pote rende bastante",
    ],
  },
  {
    id: "energetico",
    palavras: ["energetico", "monster energy", "monster ultra", "monster mango", "red bull", "tnt energy", "baly!"],
    frases: [
      "pra aguentar a segunda",
      "bom pra noite de jogo",
      "pra madrugada de estudo",
      "o fardo que some da geladeira",
      "bom pro plantão",
      "pra virar a noite",
      "vale pegar dois packs",
      "geladinho é outra coisa",
      "pra quem não vive sem",
      "bom pro home office",
      "esse eu pegaria",
      "tá barato por lata",
    ],
  },
  {
    id: "termogenico",
    palavras: ["termogenico", "cafeina", "thermo"],
    frases: [
      "pra treinar com mais disposição",
      "bom pro treino da manhã",
      "pra começar o dia ligado",
      "vale a pena nesse valor",
      "bom antes do cardio",
    ],
  },
  {
    id: "vitaminas",
    palavras: ["colageno", "multivitaminico", "vitamina", "omega 3", "omega-3", "magnesio", "zinco", "melatonina"],
    frases: [
      "pra manter a rotina em dia",
      "rende o mês todo",
      "vale estocar",
      "bom pra quem esquece de se cuidar",
      "um por dia e pronto",
      "bom pra deixar em casa",
    ],
  },
  {
    id: "lanche-fit",
    palavras: ["barra de proteina", "barrinha", "pasta de amendoim", "pasta de castanha", "snack proteico", "wafer proteico"],
    frases: [
      "lanche bom pra levar na mochila",
      "pasta de amendoim de colher, todo mundo faz",
      "bom pro lanche da tarde",
      "doce que cabe na dieta",
      "pós treino na correria",
      "vale estocar",
      "pra matar a vontade de doce",
    ],
  },
  {
    id: "equipamento-treino",
    palavras: ["halter", "anilha", "kettlebell", "elastico de treino", "faixa elastica", "corda de pular", "colchonete", "tapete de yoga", "barra fixa", "banco de supino", "caneleira", "hand grip", "luva de academia"],
    frases: [
      "bom pra treinar em casa",
      "sem desculpa pra não treinar",
      "pra quem não tem tempo de ir na academia",
      "ocupa pouco espaço",
      "bom pra começar o home gym",
      "vale a pena nesse valor",
      "bom pra alongar e aquecer",
      "dá pra treinar no quarto",
      "bom pra viagem",
    ],
  },
  {
    id: "garrafa",
    palavras: ["squeeze", "garrafa termica", "coqueteleira", "stanley", "garrafa de agua", "copo termico", "garrafinha"],
    frases: [
      "gelado o dia inteiro",
      "bom pra academia e trabalho",
      "ajuda a beber mais água",
      "café quente até o fim do dia",
      "bom pro tererê",
      "não vaza na mochila",
      "vale a pena nesse valor",
      "bom presente",
      "pra parar de comprar garrafinha",
    ],
  },
  {
    id: "bike",
    palavras: ["bicicleta", "bike!", "patinete", "capacete de ciclismo", "bicicleta ergometrica", "bike spinning"],
    frases: [
      "bom pra pedalar no fim de semana",
      "transporte e exercício juntos",
      "bom pra começar a pedalar",
      "vale a pena nesse valor",
      "pra treinar em casa",
      "bom pra fugir do trânsito",
      "pra pedalar com a galera",
    ],
  },
];

/** Ganchos gerais: quando o titulo nao bate em nenhuma categoria. */
export const GANCHOS_GERAIS: string[] = [
  "baixou de verdade",
  "esse vale a pena",
  "aquele que tava no carrinho",
  "achado do dia",
  "esse eu pegaria",
  "olha o que apareceu",
  "bom demais pra passar batido",
  "piscou, perdeu",
  "tá valendo",
  "o corre do dia",
  "pega antes que acabe",
  "chegou a hora de comprar",
  "promo boa de verdade",
  "não é todo dia que aparece assim",
  "se tava esperando, é agora",
  "dá uma olhada nesse",
  "olho nesse",
  "quem viu, levou",
  "tá baratinho",
  "dois pila bem gastos",
  "bah, essa tá boa",
  "esse vale cada pila",
  "difícil achar melhor",
  "olha esse",
  "acabou de aparecer",
  "pode ir sem medo",
  "eita, que preço",
  "esse vai voar",
  "tá bom demais",
  "não vai durar",
  "tá aí a boa",
  "manda pra quem tava querendo",
  "marca o amigo que precisa",
  "conferi e tá bom mesmo",
  "tava mais caro ontem",
  "nesse preço eu pegava",
  "vale o clique",
  "tá no precinho",
  "baratinho, hein",
  "olha que preço",
  "esse tá bom",
  "achadinho bom",
  "melhor preço que vi hoje",
  "preço de verdade, não de mentira",
  "se precisar, é agora",
  "barato e bom",
  "essa é das boas",
  "achei esse",
  "vale dar uma olhada",
  "não deixa pra depois",
  "aproveita enquanto tem",
  "tô de olho nesse",
  "esse aqui vale",
  "boa oportunidade",
  "preço que dá vontade",
  "vale a pena conferir",
  "essa promo tá boa",
  "pra quem tava precisando",
  "olha só esse",
];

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

export const CATEGORIAS_GANCHO: CategoriaGancho[] = [
  // "Mochila para notebook" e mochila, nao notebook
  ...GANCHOS_ESTILO.filter((c) => CARREGAR.has(c.id)),
  ...GANCHOS_TECH,
  ...GANCHOS_PERFUME.filter((c) => !ehPerfil(c)).map(comExige),
  ...(arabe ? [comExige(arabe)] : []),
  ...GANCHOS_PERFUME.filter(ehPerfil).map(comExige),
  ...GANCHOS_ESTILO.filter((c) => c.id !== "perfume-arabe" && !CARREGAR.has(c.id)),
  ...GANCHOS_FITNESS,
];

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

/** O gancho da oferta. Mesmo titulo, mesmo gancho (no mesmo mes). */
export function escolherGancho(titulo: string, data: Date = new Date()): string {
  const categoria = categoriaDoGancho(titulo);
  const h = hash(normalizar(titulo));
  // Datas de presente (natal, maes, pais, namorados): 1 em cada 4 ofertas de presente usa o gancho da epoca
  const epoca = GANCHOS_DE_EPOCA[data.getMonth() + 1];
  if (categoria && epoca?.length && PRESENTE.test(categoria.id) && h % 4 === 0) return epoca[(h >>> 2) % epoca.length];
  const opcoes = categoria ? categoria.frases : GANCHOS_GERAIS;
  return opcoes[h % opcoes.length];
}

/** Total de ganchos do banco (para o painel e para os testes). */
export function totalDeGanchos(): number {
  const epoca = Object.values(GANCHOS_DE_EPOCA).reduce((s, l) => s + l.length, 0);
  return CATEGORIAS_GANCHO.reduce((s, c) => s + c.frases.length, 0) + GANCHOS_GERAIS.length + epoca;
}
