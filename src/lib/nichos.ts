import { ehPanetone, natalAtivo } from "./natal";

// Catalogo de nichos: cada grupo escolhe os seus, cada oferta e classificada aqui.
// Palavra com "!" no fim so casa a palavra inteira (ex.: "pet!" nao pega "peteca").
// Sem "!", casa o comeco da palavra (ex.: "game" pega "gamer" e "games").

export interface FonteNicho {
  nome: string;
  url: string;
}

export interface Nicho {
  id: string;
  nome: string;
  palavras: string[];
  fontes: FonteNicho[];
  /**
   * Subnicho (fork): usa as fontes do nicho pai e e reconhecido so pelo titulo.
   * Ex.: "placas-video" tem pai "tech"; escolher o subnicho liga as fontes de Tech.
   */
  pai?: string;
  /** Fork: termos que tiram a oferta do nicho mesmo casando uma palavra (ex.: "sabao" com "perfume" no titulo). */
  evita?: string[];
}

const promobit = (slug: string, nome: string): FonteNicho => ({
  nome: `Promobit · ${nome}`,
  url: `https://www.promobit.com.br/promocoes/${slug}/`,
});

export const NICHOS: Nicho[] = [
  ...(natalAtivo() ? [{ id: "panetones", nome: "Natal · Panetones e chocotones", pai: "mercado", palavras: [], fontes: [] }] : []),
  {
    id: "tech",
    nome: "Tech & Informática",
    palavras: [
      "notebook", "pc!", "computador", "monitor", "ssd", "hd!", "placa de video", "placa mae", "processador",
      "ryzen", "intel", "memoria ram", "teclado", "mouse", "webcam", "roteador", "impressora", "fone",
      "headset", "earbud", "caixa de som", "soundbar", "tv!", "smart tv", "televis", "tablet", "ipad",
      "kindle", "smartwatch", "smartband", "apple watch", "carregador", "power bank", "cabo usb",
      "filtro de linha", "alexa", "echo dot", "projetor", "camera", "drone", "pendrive", "cartao de memoria",
      "water cooler", "gabinete", "fonte atx", "nobreak", "airpods", "jbl",
    ],
    fontes: [promobit("informatica", "Informática"), promobit("eletronicos-audio-e-video", "Eletrônicos, Áudio e Vídeo")],
  },
  // ---- Subnichos de Tech (fork) ----
  {
    id: "placas-video",
    nome: "Tech · Placas de vídeo",
    pai: "tech",
    palavras: [
      "placa de video", "placa grafica", "rtx", "gtx!", "geforce", "radeon", "rx 5", "rx 6", "rx 7", "rx 9",
      "intel arc", "arc a7", "arc b5", "gpu!",
    ],
    fontes: [],
  },
  {
    id: "notebooks",
    nome: "Tech · Notebooks",
    pai: "tech",
    palavras: [
      "notebook", "laptop", "macbook", "chromebook", "ultrabook", "ideapad", "vivobook", "zenbook", "thinkpad",
      "inspiron", "galaxy book", "acer aspire", "acer nitro", "lenovo legion", "lenovo loq", "asus tuf gaming a",
      "asus tuf gaming f", "dell g15", "predator helios", "omen!", "victus",
    ],
    fontes: [],
  },
  {
    id: "tvs",
    nome: "Tech · TVs",
    pai: "tech",
    palavras: ["smart tv", "tv!", "televis", "tv led", "tv oled", "tv qled", "neo qled", "tv 4k", "tv 50", "tv 55", "tv 65", "tv 75"],
    fontes: [],
  },
  {
    id: "monitores",
    nome: "Tech · Monitores",
    pai: "tech",
    palavras: ["monitor gamer", "monitor led", "monitor ips", "monitor curvo", "monitor 24", "monitor 27", "monitor 32", "monitor lg", "monitor samsung", "monitor dell", "monitor aoc", "monitor asus", "monitor!"],
    fontes: [],
  },
  {
    id: "perifericos",
    nome: "Tech · Periféricos",
    pai: "tech",
    palavras: [
      "teclado", "mouse", "mousepad", "mouse pad", "headset", "webcam", "microfone", "hub usb", "dock station",
      "suporte para monitor", "suporte articulado", "cadeira gamer", "logitech", "razer", "hyperx", "redragon",
      "corsair", "steelseries", "attack shark", "machenike", "aula f", "rapoo",
    ],
    fontes: [],
  },
  {
    id: "celulares",
    nome: "Celulares",
    palavras: [
      "celular", "smartphone", "iphone", "galaxy", "motorola", "moto g", "xiaomi", "redmi", "poco!",
      "realme", "capinha", "capa para celular", "pelicula",
    ],
    fontes: [promobit("smartphones-tablets-e-telefones", "Celulares e Tablets")],
  },
  {
    id: "games",
    nome: "Games",
    palavras: [
      "game", "playstation", "ps4!", "ps5!", "xbox", "nintendo", "switch!", "console", "dualsense",
      "controle sem fio", "joystick", "steam", "jogo!", "jogos!",
    ],
    fontes: [promobit("games", "Games e Consoles")],
  },
  {
    id: "casa",
    nome: "Casa & Cozinha",
    palavras: [
      "airfryer", "air fryer", "fritadeira", "cafeteira", "liquidificador", "batedeira", "panela", "frigideira",
      "micro-ondas", "microondas", "geladeira", "refrigerador", "fogao", "cooktop", "forno", "aspirador",
      "robo aspirador", "ventilador", "ar condicionado", "ar-condicionado", "maquina de lavar", "lava e seca",
      "lava-louca", "jogo de cama", "lencol", "toalha", "travesseiro", "edredom", "colchao", "sofa", "cadeira",
      "mesa!", "tapete", "cortina", "luminaria", "faqueiro", "talheres", "pote", "garrafa termica", "chaleira",
      "sanduicheira", "mixer", "purificador", "ferro de passar",
    ],
    fontes: [
      promobit("eletrodomesticos", "Eletrodomésticos"),
      promobit("eletroportateis", "Eletroportáteis"),
      promobit("utensilios-domesticos", "Utensílios Domésticos"),
      promobit("cama-mesa-e-banho", "Cama, Mesa e Banho"),
      promobit("moveis-e-decoracao", "Móveis e Decoração"),
    ],
  },
  {
    id: "beleza",
    nome: "Beleza & Cuidados",
    palavras: [
      "perfume", "eau de", "colonia", "maquiagem", "batom", "base liquida", "rimel", "mascara de cilios",
      "shampoo", "condicionador", "creme", "hidratante", "protetor solar", "skin care", "serum", "secador",
      "chapinha", "prancha", "escova rotativa", "barbeador", "aparador", "desodorante", "sabonete",
      "escova de dente", "creme dental", "boticario", "natura", "loreal", "nivea",
    ],
    fontes: [promobit("perfumes-e-beleza", "Perfumes e Beleza"), promobit("saude-e-higiene", "Saúde e Higiene")],
  },
  // ---- Perfumes (fork): subnicho de Beleza ----
  {
    id: "perfumes",
    nome: "Perfumes",
    pai: "beleza",
    palavras: [
      "perfume", "eau de parfum", "eau de toilette", "parfum!", "edp!", "edt!", "colonia", "body splash",
      "deo colonia", "dior", "chanel", "paco rabanne", "rabanne", "azzaro", "carolina herrera", "calvin klein",
      "hugo boss", "versace", "lattafa", "armaf", "jean paul gaultier", "giorgio armani", "lancome", "ralph lauren",
      "montblanc", "mont blanc", "invictus", "212 vip", "sauvage", "bleu de chanel", "malbec!", "kaiak!", "egeo!",
      "quasar!", "essencial natura", "al wataniah", "afnan", "maison alhambra",
    ],
    evita: [
      "sabao", "lava roupa", "lava-roupa", "amaciante", "detergente", "lava loucas", "lava louca", "desinfetante",
      "limpador", "multiuso", "agua sanitaria", "alvejante", "tira manchas", "odorizador", "aromatizador de ambiente",
      "purificador de ar", "sabonete", "shampoo", "condicionador", "desodorante aerosol", "lencos umedecidos",
      "racao", "areia para gato",
    ],
    fontes: [],
  },
  // ---- Acessorios (fork): subnicho de Moda ----
  {
    id: "acessorios",
    nome: "Acessórios",
    pai: "moda",
    palavras: [
      "relogio", "oculos", "oculos de sol", "carteira", "bolsa", "mochila", "bone!", "bones!", "pulseira",
      "colar!", "brinco", "cinto!", "chapeu", "gorro", "cachecol", "porta cartao", "pochete", "necessaire",
      "semijoia", "joia", "prata 925", "corrente!", "casio", "technos", "orient!", "seiko", "invicta", "fossil",
      "ray-ban", "rayban", "oakley", "chilli beans", "mondaine", "champion relogio",
    ],
    fontes: [],
  },
  {
    id: "moda",
    nome: "Moda & Acessórios",
    palavras: [
      "camiseta", "camisa", "blusa", "calca", "bermuda", "short", "vestido", "saia", "tenis", "sapato",
      "sandalia", "chinelo", "bota!", "bolsa", "mochila", "carteira", "relogio", "jaqueta", "moletom",
      "casaco", "cueca", "calcinha", "sutia", "meia!", "meias!", "lingerie", "oculos", "bone!", "pijama",
      "nike", "adidas", "puma", "olympikus", "havaianas",
    ],
    fontes: [
      promobit("moda-e-calcados-femininos", "Moda Feminina"),
      promobit("moda-e-calcados-masculinos", "Moda Masculina"),
      promobit("relogios-e-joias", "Relógios e Joias"),
    ],
  },
  {
    id: "fitness",
    nome: "Fitness & Suplementos",
    palavras: [
      "whey", "creatina", "suplemento", "pre-treino", "pre treino", "bcaa", "colageno", "proteina", "barra de proteina",
      "termogenico", "academia", "halter", "anilha", "kettlebell", "elastico de treino", "tapete de yoga",
      "yoga", "bicicleta", "bike!", "corrida", "esteira eletrica", "squeeze", "growth", "max titanium",
      "integralmedica",
      // Fork: energetico (Monster, Red Bull) faz sucesso com o publico de academia e games
      "energetico", "monster energy", "monster ultra", "monster mango", "red bull", "tnt energy", "baly",
    ],
    fontes: [promobit("suplementos-e-fitness", "Suplementos e Fitness"), promobit("esporte-e-lazer", "Esporte e Lazer")],
  },
  {
    id: "bebes",
    nome: "Bebês & Crianças",
    palavras: [
      "bebe", "fralda", "pampers", "huggies", "infantil", "crianca", "brinquedo", "lego", "boneca", "barbie",
      "hot wheels", "carrinho de bebe", "mamadeira", "chupeta", "lenco umedecido", "berco", "cadeirinha",
      "fisher-price", "mega bloks",
    ],
    fontes: [promobit("bebes-e-criancas", "Bebês e Crianças")],
  },
  {
    id: "brinquedos",
    nome: "Brinquedos",
    palavras: [
      "brinquedo", "lego", "boneca", "boneco", "barbie", "hot wheels", "nerf", "pelucia", "quebra-cabeca",
      "quebra cabeca", "jogo de tabuleiro", "tabuleiro", "carrinho de controle", "pista de corrida",
      "playmobil", "funko", "massinha", "play-doh", "slime", "beyblade", "pokemon", "patinete", "velotrol",
      "triciclo", "fisher-price", "mega bloks", "hasbro", "mattel", "monopoly", "uno!", "cubo magico",
      "dinossauro", "action figure", "miniatura", "kit de montar", "blocos de montar", "casinha de boneca",
    ],
    fontes: [promobit("brinquedos-e-hobbies", "Brinquedos e Hobbies")],
  },
  {
    id: "pet",
    nome: "Pet",
    palavras: [
      "pet!", "pets!", "cachorro", "cao!", "caes!", "gato!", "gatos!", "racao", "areia sanitaria", "coleira",
      "peitoral", "petisco", "arranhador", "comedouro", "golden", "premier pet", "pedigree", "whiskas",
    ],
    fontes: [promobit("petshop", "Pet Shop")],
  },
  {
    id: "mercado",
    nome: "Mercado & Bebidas",
    palavras: [
      "biscoito", "bolacha", "cafe!", "capsula", "chocolate", "cerveja", "vinho", "vodka", "whisky", "gin!",
      "refrigerante", "leite", "arroz", "feijao", "azeite", "acucar", "sabao", "lava roupas", "detergente",
      "papel higienico", "amaciante", "nescau", "nescafe", "oreo", "heineken",
    ],
    fontes: [promobit("supermercado-e-delivery", "Supermercado"), promobit("bebidas", "Bebidas")],
  },
  {
    id: "ferramentas",
    nome: "Ferramentas & Reforma",
    palavras: [
      "furadeira", "parafusadeira", "martelete", "serra!", "esmerilhadeira", "ferramenta", "jogo de chaves",
      "lavadora de alta pressao", "wap", "torneira", "chuveiro", "jardim", "mangueira", "bosch", "makita",
      "dewalt", "black+decker", "tramontina",
    ],
    fontes: [promobit("ferramentas-e-jardim", "Ferramentas e Jardim"), promobit("casa-e-construcao", "Casa e Construção")],
  },
  {
    id: "auto",
    nome: "Carro & Moto",
    palavras: ["pneu", "carro", "moto!", "automotivo", "oleo de motor", "capacete", "som automotivo", "calibrador", "aspirador automotivo"],
    fontes: [promobit("pecas-e-acessorios-para-automoveis", "Carro e Moto")],
  },
  {
    id: "livros",
    nome: "Livros",
    palavras: ["livro", "ebook", "e-book", "box!", "hq!", "manga!", "colecao"],
    fontes: [promobit("livros-ebooks-e-ereaders", "Livros e eBooks")],
  },
  {
    id: "viagem",
    nome: "Viagem",
    palavras: ["passagem", "passagens", "hotel", "hospedagem", "viagem", "mala de viagem", "pacote", "voo!", "voos!", "milhas"],
    fontes: [promobit("viagem", "Viagem")],
  },
];

/** Fontes de varios nichos ao mesmo tempo (cada oferta e classificada pelo titulo). */
export const FONTES_GERAIS: FonteNicho[] = [
  { nome: "Pechinchou · Ofertas do Dia", url: "https://www.pechinchou.com.br/" },
  // Fork: canais publicos do Telegram usados como referencia (lidos pela previa publica, 1x por minuto)
  { nome: "Telegram · EconoMister", url: "https://t.me/EconoMister" },
  { nome: "Telegram · La Promotion", url: "https://t.me/LaPromotion" },
  { nome: "Telegram · Fraguas84 Promoções", url: "https://t.me/Fraguas84Oficial" },
];

export const NICHOS_POR_ID = new Map(NICHOS.map((n) => [n.id, n]));

function normalizar(texto: string): string {
  return ` ${texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+\-]+/g, " ")} `;
}

function regexDe(p: string): RegExp {
  const inteira = p.endsWith("!");
  const termo = normalizar(inteira ? p.slice(0, -1) : p).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(inteira ? ` ${termo} ` : ` ${termo}`);
}

const PADROES = NICHOS.map((n) => ({
  id: n.id,
  testes: n.palavras.map(regexDe),
  evita: (n.evita || []).map(regexDe),
}));

/** Descobre os nichos de uma oferta pelo titulo (pode ser mais de um). */
export function classificarNichos(titulo: string, agora = Date.now()): string[] {
  if (natalAtivo(agora) && ehPanetone(titulo)) return ["panetones"];
  const t = normalizar(titulo);
  return PADROES.filter((p) => p.testes.some((re) => re.test(t)) && !p.evita.some((re) => re.test(t))).map((p) => p.id);
}

export function lerListaNichos(valor: string | null | undefined): string[] {
  return (valor || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => NICHOS_POR_ID.has(s));
}
