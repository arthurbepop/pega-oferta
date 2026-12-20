import { categoriaDoGancho } from "./ganchos";

/** Modelos de Reels que viram series numeradas no TikTok e no Instagram. */
export type ModeloReel = "top3" | "raiox" | "shownota" | "adivinha" | "caroubarato" | "setup" | "noticia";

const NOME_SERIE: Record<ModeloReel, string> = {
  adivinha: "adivinha o preço",
  top3: "top 3 do dia",
  raiox: "raio-x do preço",
  shownota: "show da nota",
  caroubarato: "caro ou barato?",
  setup: "setup com ofertas",
  noticia: "plantão dois pila",
};

/** Pergunta do fim: puxa comentario (e o pedido vira o proximo video). */
const PERGUNTA: Record<ModeloReel, string> = {
  adivinha: "chutou quanto? comenta teu chute antes de ver o preço",
  top3: "qual dos 3 tu levava? comenta o número",
  raiox: "qual produto tu quer no próximo raio-x? comenta aqui",
  shownota: "concorda com a nota? comenta a tua",
  caroubarato: "chutou caro ou barato? comenta antes de ver o final",
  setup: "quanto tu chutou que dava? e qual peça tu trocava?",
  noticia: "e tu, o que acha? comenta aqui",
};

/** Categoria do gancho -> termo que as pessoas digitam na busca. */
const BUSCA: Record<string, string> = {
  jogo: "jogo de videogame",
  controle: "controle de videogame",
  vr: "óculos vr",
  ps5: "playstation 5",
  xbox: "xbox",
  nintendo: "nintendo switch",
  "gift-card": "gift card",
  "acessorio-notebook": "acessório para notebook",
  notebook: "notebook",
  pc: "pc gamer",
  "placa-video": "placa de vídeo",
  processador: "processador",
  "memoria-ram": "memória ram",
  ssd: "ssd",
  hd: "hd externo",
  pendrive: "pendrive",
  monitor: "monitor",
  "tv-box": "tv box",
  tv: "smart tv",
  projetor: "projetor",
  soundbar: "soundbar",
  "caixa-som": "caixa de som bluetooth",
  "fone-tws": "fone bluetooth",
  headset: "headset gamer",
  mousepad: "mousepad",
  mouse: "mouse gamer",
  teclado: "teclado mecânico",
  cadeira: "cadeira gamer",
  stream: "equipamento de stream",
  roteador: "roteador wifi",
  smartwatch: "smartwatch",
  iphone: "iphone",
  celular: "celular",
  tablet: "tablet",
  kindle: "kindle",
  cabo: "cabo usb",
  carregador: "carregador",
  capinha: "capinha de celular",
  camera: "câmera",
  impressora: "impressora",
  "casa-inteligente": "casa inteligente",
  "perfume-masculino": "perfume masculino",
  "perfume-feminino": "perfume feminino",
  "perfume-arabe": "perfume árabe",
  "perfume-kit": "kit de perfume",
  "body-splash": "body splash",
  relogio: "relógio",
  oculos: "óculos de sol",
  carteira: "carteira",
  mochila: "mochila",
  bolsa: "bolsa",
  mala: "mala de viagem",
  bone: "boné",
  joia: "joias",
  cinto: "cinto",
  tenis: "tênis",
  creatina: "creatina",
  whey: "whey protein",
  "pre-treino": "pré-treino",
  energetico: "energético",
  termogenico: "termogênico",
  vitaminas: "vitaminas",
  "lanche-fit": "lanche fit",
  "equipamento-treino": "equipamento de treino",
  garrafa: "garrafa térmica",
  bike: "bike",
  panelas: "jogo de panelas",
  "air-fryer": "air fryer",
  cafe: "cafeteira",
  "eletro-cozinha": "eletro de cozinha",
  toalha: "toalha",
  travesseiro: "travesseiro",
  edredom: "edredom",
  cama: "jogo de cama",
  limpeza: "produtos de limpeza",
};

const PERFUME = /\b(perfume|eau de|edp|edt|colonia|desodorante colonia|parfum|body splash)\b/;

function normalizar(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Termo de busca do produto ("fone bluetooth", "perfume"), ou "" se nao der pra saber. */
export function termoDeBusca(titulo: string): string {
  const cat = categoriaDoGancho(titulo);
  if (cat && BUSCA[cat.id]) return BUSCA[cat.id];
  // o resto das categorias e marca de perfume (natura, boticario, dior...)
  if (cat || PERFUME.test(normalizar(titulo))) return "perfume";
  return "";
}

/** Hashtags da categoria: poucas e de assunto (o TikTok le como rotulo, nao como alcance). */
export function hashtagsDaBusca(busca: string): string[] {
  const base = ["#achadinhos", "#promoção"];
  if (!busca) return [...base, "#ofertas"];
  const tag = "#" + normalizar(busca).replace(/[^a-z0-9]/g, "");
  return [tag, ...base];
}

export interface SerieDoReel {
  modelo: ModeloReel;
  numero: number;
  busca: string;
  /** "raio-x do preço #12": vai no selo do video. */
  selo: string;
  pergunta: string;
  /** Rede do video: no TikTok o fim mostra o endereco sendo digitado numa barra de busca. */
  rede?: "instagram" | "tiktok";
}

export function montarSerie(modelo: ModeloReel, numero: number, tituloPrincipal: string): SerieDoReel {
  const busca = termoDeBusca(tituloPrincipal);
  return { modelo, numero, busca, selo: `${NOME_SERIE[modelo]} #${numero}`, pergunta: PERGUNTA[modelo] };
}

/**
 * Legenda do TikTok: 1a linha no formato de busca, depois a legenda do modelo,
 * a pergunta do fim e as hashtags da categoria. Sem quebras (a API junta tudo).
 */
export function legendaTikTokComSerie(legenda: string, s: SerieDoReel | null): string {
  const corpo = legenda
    .split(/\n+/)
    // no TikTok ainda nao tem link na bio: o caminho e digitar o endereco
    .map((l) => l.trim().replace(/que você acha no link da bio|o link da bio leva até lá/g, "é só digitar doispila.me no navegador"))
    .filter((l) => l && !/^#/.test(l));
  if (!s) return corpo.join(" ").replace(/\s+/g, " ").slice(0, 2200);
  const busca = s.busca ? `${s.busca} em promoção hoje · ${s.selo}.` : `${s.selo}.`;
  const tags = hashtagsDaBusca(s.busca).join(" ");
  return [busca, ...corpo, `${s.pergunta} 👇`, tags].join(" ").replace(/\s+/g, " ").slice(0, 2200);
}

// Serie do Reels que esta sendo gerado agora (o agendador define antes e limpa depois)
let ATUAL: SerieDoReel | null = null;
export function definirSerieDoReel(s: SerieDoReel | null): void {
  ATUAL = s;
}
export function serieDoReel(): SerieDoReel | null {
  return ATUAL;
}
