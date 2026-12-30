// Arte dos stories de datas comemorativas da HDL (JPEG 1080x1920).
//
// Todas as datas usam a mesma linguagem: desenhos feitos com os quadradinhos do logo
// da HDL, a paleta da data predominando e o laranja da marca no detalhe. Em cima, o desenho; embaixo,
// uma faixa com borda em degraus e a mensagem. "Gerar novamente", no painel, troca clima, logo, texto,
// estilo, símbolo e arrumação (as opções ficam em src/cms/arteDatas.js).
import {
  LARGURA, ALTURA_STORY, MARGEM, CORES, caixaAlta, limpar, div, img, larguraLogo, logo, selo, manchete, partesMarcadas, renderizarJpeg, tamanhoSelo,
} from './instagram-base.js';
import { DESENHOS } from './instagram-simbolos.js';
import { TEMAS } from '../../src/cms/datas.js';
import { completarArte } from '../../src/cms/arteDatas.js';
import {
  escreverTexto, lerTexto, palavrasFormatadas, textoSimples,
} from '../../src/cms/textoRico.js';

// O Instagram cobre o topo e o rodapé do story com a interface dele.
const SEGURA_TOPO = 250;
const TOPO_FAIXA = 1120;
const FIM_TEXTO = 1660;
const BRANCO = '#FFFFFF';

/** Cores da arte padrão de cada tema. Os desenhos ficam em instagram-simbolos.js. */
const PALETAS = {
  natal: {
    fundo: '#0B3B2A',
    faixa: '#A61E22',
    destaque: '#F5C542',
    respingo: CORES.creme,
  },
  'ano-novo': {
    fundo: '#101B3D',
    faixa: '#E9C46A',
    destaque: '#8A3A0E',
    texto: CORES.tinta,
    respingo: '#F5C542',
  },
  amor: {
    fundo: '#5B1235',
    faixa: '#F7D9DF',
    destaque: '#B3204D',
    texto: CORES.tinta,
    respingo: '#F7B8C6',
  },
  pascoa: {
    fundo: '#4B2E83',
    faixa: '#F6E7C1',
    destaque: '#6B3FB5',
    texto: CORES.tinta,
    respingo: '#CDB8F2',
  },
  brasil: {
    fundo: '#0A5C36',
    faixa: '#F7C600',
    destaque: '#0B3D91',
    texto: CORES.tinta,
    respingo: '#F7C600',
  },
  junina: {
    fundo: '#1D2559',
    faixa: '#C8421F',
    destaque: '#FFD34D',
    respingo: '#FFD34D',
  },
  festa: {
    fundo: '#0E5E6F',
    faixa: '#F0592A',
    destaque: BRANCO,
    texto: '#1A0B04',
    respingo: '#FFE08A',
  },
  hdl: {
    fundo: CORES.escuro,
    faixa: CORES.creme,
    destaque: '#A8620A',
    texto: CORES.tinta,
    respingo: CORES.laranja,
  },
};

/** Climas de "Gerar novamente", no lugar das cores do tema. `topo`: cor do selo e do logo em fundo claro. */
const CLIMAS = {
  noite: { fundo: '#0B1026', faixa: CORES.creme, destaque: '#3B3FA8', texto: CORES.tinta, respingo: '#9DB2FF' },
  festivo: { fundo: '#5A1A8A', faixa: '#FFC93C', destaque: '#8A1260', texto: CORES.tinta, respingo: '#FF8AD0' },
  acolhedor: { fundo: '#6B2A1A', faixa: '#F3DDC3', destaque: '#9A3412', texto: CORES.tinta, respingo: '#F0B27A' },
  sereno: { fundo: '#0F4C5C', faixa: '#D8EEF0', destaque: '#0B6475', texto: CORES.tinta, respingo: '#9FDCE4' },
  claro: { fundo: CORES.creme, faixa: '#17324D', destaque: '#F5C542', respingo: CORES.laranja, topo: CORES.tinta },
  marca: { fundo: CORES.escuro, faixa: CORES.laranja, destaque: '#6B2A00', texto: CORES.tinta, respingo: CORES.creme },
};

/* ---------- Cor ---------- */

const canais = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const emHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;

function luminancia(hex) {
  const [r, g, b] = canais(hex).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste entre duas cores (WCAG): de 1 a 21. */
export function contraste(a, b) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

const CONTRASTE_DESENHO = 1.9;

const AREIA = '#B0A48A';

/** Cor do desenho que aparece no fundo: em fundo claro, o branco vira `neutra`; o resto escurece ou clareia. */
function corVisivel(cor, fundo, neutra) {
  if (contraste(cor, fundo) >= CONTRASTE_DESENHO) return cor;
  const fundoClaro = luminancia(fundo) > 0.4;
  const rgb = canais(cor);
  if (Math.max(...rgb) - Math.min(...rgb) < 60) return fundoClaro ? neutra : CORES.creme;
  const alvo = fundoClaro ? 0 : 255;
  for (let p = 0.1; p < 1; p += 0.1) {
    const nova = emHex(rgb.map((c) => c + (alvo - c) * p));
    if (contraste(nova, fundo) >= CONTRASTE_DESENHO) return nova;
  }
  return fundoClaro ? CORES.tinta : CORES.creme;
}

/** Ajusta ao fundo só as cores que encostam nele: as de dentro do desenho contrastam com as vizinhas. */
function ajustarCores({ cores, desenho }, fundo) {
  const vazio = (l, c) => !cores[desenho[l]?.[c]];
  const naBorda = new Set();
  desenho.forEach((linha, l) => [...linha].forEach((letra, c) => {
    if (vazio(l - 1, c) || vazio(l + 1, c) || vazio(l, c - 1) || vazio(l, c + 1)) naBorda.add(letra);
  }));
  // Silhueta de duas cores (o código) fica preta; nas outras, o preto apagaria os detalhes de dentro.
  const neutra = Object.keys(cores).length > 2 ? AREIA : CORES.tinta;
  return {
    desenho,
    cores: Object.fromEntries(Object.entries(cores).map(([k, cor]) => [k, naBorda.has(k) ? corVisivel(cor, fundo, neutra) : cor])),
  };
}

/* ---------- Desenho ---------- */

const AREA = { left: 160, top: SEGURA_TOPO + 130, largura: 760, altura: TOPO_FAIXA - 90 - SEGURA_TOPO - 130 };

/** Quadradinhos do desenho, centralizados na caixa: [{ left, top, passo, lado, cor }]. */
function celulasDoDesenho({ desenho, cores }, caixa = AREA) {
  const colunas = Math.max(...desenho.map((l) => l.length));
  const passo = Math.min(Math.floor(caixa.largura / colunas), Math.floor(caixa.altura / desenho.length));
  const vao = Math.round(passo / 5);
  const esquerda = Math.round(caixa.left + (caixa.largura - (colunas * passo - vao)) / 2);
  const topo = caixa.top + Math.round((caixa.altura - (desenho.length * passo - vao)) / 2);
  return desenho.flatMap((linha, l) => [...linha].map((letra, c) => (cores[letra] ? {
    left: esquerda + c * passo, top: topo + l * passo, passo, lado: passo - vao, cor: cores[letra],
  } : null))).filter(Boolean);
}

const PEQUENO = { largura: 190, altura: 190 };
const ARRUMACOES = {
  // Com o logo maior, o desenho desce um pouco para não encostar nele.
  unico: ([principal], logoGrande) => celulasDoDesenho(principal, logoGrande ? { ...AREA, top: AREA.top + 30, altura: AREA.altura - 30 } : AREA),
  trio: ([principal, segundo]) => [
    ...celulasDoDesenho(principal, { left: 290, top: 470, largura: 500, altura: 540 }),
    ...celulasDoDesenho(segundo, { left: 80, top: 440, ...PEQUENO }),
    ...celulasDoDesenho(segundo, { left: 810, top: 440, ...PEQUENO }),
  ],
  padrao: ([principal, segundo]) => [0, 1, 2].flatMap((l) => [0, 1, 2, 3].flatMap((c) => celulasDoDesenho(
    (l + c) % 2 ? segundo : principal,
    { left: 80 + c * 243, top: 390 + l * 222, ...PEQUENO },
  ))),
};

const rect = (x, y, w, h, cor, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${cor}"${extra}/>`;
const ESTILOS = {
  quadradinhos: ({ left, top, lado, cor }) => rect(left, top, lado, lado, cor),
  // Meio pixel a mais fecha a emenda entre os blocos.
  mosaico: ({ left, top, passo, cor }) => rect(left, top, passo + 0.5, passo + 0.5, cor),
  pontos: ({ left, top, lado, cor }) => `<circle cx="${left + lado / 2}" cy="${top + lado / 2}" r="${lado * 0.56}" fill="${cor}"/>`,
  losangos: ({ left, top, lado, cor }) => {
    const [x, y, r] = [left + lado / 2, top + lado / 2, lado * 0.68];
    return `<path d="M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z" fill="${cor}"/>`;
  },
  blocos: ({ left, top, passo, cor }) => {
    const [lado, borda] = [passo - 2, Math.max(2, Math.round(passo * 0.16))];
    return rect(left, top, lado, lado, cor)
      + rect(left, top, lado, borda, '#FFFFFF', ' fill-opacity="0.35"')
      + rect(left, top + lado - borda, lado, borda, '#000000', ' fill-opacity="0.28"')
      + rect(left + lado - borda, top, borda, lado, '#000000', ' fill-opacity="0.16"');
  },
};

/** Desenho inteiro como uma imagem SVG só: centenas de caixas no satori deixariam a prévia lenta. */
function imagemSvg(formas) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGURA}" height="${ALTURA_STORY}" viewBox="0 0 ${LARGURA} ${ALTURA_STORY}">${formas.join('')}</svg>`;
  return img(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, {
    position: 'absolute', left: 0, top: 0, width: LARGURA, height: ALTURA_STORY,
  });
}

// Quadradinhos soltos ao redor do desenho (neve, confete, brilho) da arte padrão. Posições fixas: a
// mesma data gera sempre a mesma imagem. [x, y, lado, opacidade]
const RESPINGOS = [
  [96, 470, 18, 0.7], [178, 610, 12, 0.45], [70, 760, 14, 0.5], [214, 860, 20, 0.6], [120, 960, 12, 0.4],
  [250, 440, 12, 0.5], [936, 450, 14, 0.6], [860, 560, 20, 0.7], [984, 660, 12, 0.45], [900, 790, 14, 0.5],
  [972, 900, 20, 0.65], [842, 960, 12, 0.4], [60, 130, 14, 0.4], [330, 190, 12, 0.35], [560, 110, 16, 0.4],
  [780, 180, 12, 0.35], [1000, 120, 16, 0.4],
];
// Borda da faixa em degraus.
const DEGRAUS = [0, 1, 2, 1, 0, 0, 1, 0, 1, 2, 1, 0];

/** Sorteio repetível (mulberry32): a mesma semente devolve sempre a mesma sequência. */
function sorteador(semente) {
  let a = semente;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Respingos e degraus da faixa para a semente; 0 é a arte padrão. */
function cenario(semente) {
  if (!semente) return { respingos: RESPINGOS, degraus: DEGRAUS };
  const s = sorteador(semente);
  const respingos = Array.from({ length: 26 }, () => [
    40 + Math.floor(s() * 980), 100 + Math.floor(s() * 900), 12 + Math.floor(s() * 11), 0.35 + s() * 0.35,
  ]);
  let nivel = 0;
  const degraus = DEGRAUS.map((_, i) => {
    nivel = i ? Math.min(2, Math.max(0, nivel + Math.floor(s() * 3) - 1)) : Math.floor(s() * 3);
    return nivel;
  });
  return { respingos, degraus };
}

function faixa(cor, degraus) {
  const largura = LARGURA / degraus.length;
  const degrau = 30;
  return [
    div({
      position: 'absolute', left: 0, top: TOPO_FAIXA, width: LARGURA, height: ALTURA_STORY - TOPO_FAIXA, backgroundColor: cor,
    }),
    ...degraus.map((n, i) => (n ? div({
      position: 'absolute', left: i * largura, top: TOPO_FAIXA - n * degrau, width: largura, height: n * degrau + 1, backgroundColor: cor,
    }) : null)),
  ];
}

/* ---------- Texto ---------- */

/** `limpar` por trecho: um emoji retirado de dentro dos sinais deixaria um espaço, e eles perderiam o efeito. */
function limparMarcado(marcado) {
  const trechos = lerTexto(marcado).map((t) => ({
    ...t, texto: `${/^\s/.test(t.texto) ? ' ' : ''}${limpar(t.texto)}${/\s$/.test(t.texto) ? ' ' : ''}`,
  }));
  return escreverTexto(trechos).replace(/\s+/g, ' ').trim();
}

/** Título em palavras para a manchete. Cor em parte da palavra não abre espaço nela. */
function partesDoTitulo(titulo) {
  if (!titulo.includes('*')) return partesMarcadas(titulo);
  const palavras = [];
  let colar = false;
  titulo.split('*').forEach((trecho, i) => trecho.split(/(\s+)/).filter(Boolean).forEach((texto) => {
    if (!texto.trim()) {
      colar = false;
      return;
    }
    const parte = { texto, destaque: i % 2 === 1 };
    if (colar) palavras.at(-1).push(parte);
    else palavras.push([parte]);
    colar = true;
  }));
  return palavras.map((p) => (p.length > 1 ? { trechos: p } : p[0]));
}

/** Estilos do título e da mensagem. `folga`: largura extra de cada palavra, em frações do tamanho. */
const LETRAS = {
  impacto: { peso: 800, espacamento: -0.03, altura: 1.04 },
  central: { peso: 800, espacamento: -0.03, altura: 1.04, centro: true },
  maiusculas: { peso: 800, espacamento: 0.01, altura: 1.08, caixaAlta: true },
  leve: { peso: 400, espacamento: -0.02, altura: 1.1 },
  marcador: { peso: 800, espacamento: -0.02, altura: 1.22, marcador: true, folga: 0.24 },
};

// Largura aproximada de cada letra da Inter em peso alto, em frações do tamanho da fonte.
function larguraLetra(c) {
  const letra = c.normalize('NFD')[0];
  if (/[iljI!.,:;'|]/.test(letra)) return 0.29;
  if (/[tfr -]/.test(letra)) return 0.39;
  if (/[mwMW]/.test(letra)) return 0.88;
  return /[A-Z0-9]/.test(letra) ? 0.74 : 0.61;
}

const larguraPalavra = (palavra, tamanho, espacamento) => [...palavra].reduce((soma, c) => soma + larguraLetra(c) + espacamento, 0) * tamanho;

/** Quantas linhas o texto deve ocupar, quebrando só entre palavras. Infinity se uma palavra não couber na linha. */
function contarLinhas(texto, tamanho, largura, espacamento = 0, folga = 0) {
  let linhas = 1;
  let x = 0;
  for (const palavra of texto.split(' ')) {
    const w = larguraPalavra(palavra, tamanho, espacamento) + folga * tamanho;
    if (w > largura) return Infinity;
    if (x && x + w > largura) {
      linhas += 1;
      x = 0;
    }
    x += w + 0.26 * tamanho;
  }
  return linhas;
}

const TAMANHOS_TITULO = [160, 124, 104, 88, 76, 66, 56, 48, 40, 32];
const TAMANHOS_TEXTO = [44, 40, 36, 32, 28];
const LINHAS_TEXTO = 4;
const ALTURA_MENSAGEM = FIM_TEXTO - TOPO_FAIXA - 50;

/** Maiores tamanhos de título e mensagem que cabem na faixa, com a assinatura e sem cortar palavra. */
export function medirTextos(titulo, texto, letra = 'impacto') {
  const l = LETRAS[letra];
  const semMarca = limparMarcado(titulo).replace(/\*/g, '');
  const limpo = l.caixaAlta ? caixaAlta(semMarca) : semMarca;
  const mensagem = textoSimples(limparMarcado(texto));
  const tamanhoTexto = TAMANHOS_TEXTO.find((t) => contarLinhas(mensagem, t, 900) <= LINHAS_TEXTO) || TAMANHOS_TEXTO.at(-1);
  const linhasTexto = mensagem ? Math.min(LINHAS_TEXTO, contarLinhas(mensagem, tamanhoTexto, 900)) : 0;
  const livre = ALTURA_MENSAGEM - 28 - linhasTexto * tamanhoTexto * 1.34 - 80;
  const tamanhoTitulo = TAMANHOS_TITULO.find((t) => contarLinhas(limpo, t, 900, l.espacamento, l.folga) * t * l.altura <= livre) || TAMANHOS_TITULO.at(-1);
  return { titulo: tamanhoTitulo, texto: tamanhoTexto };
}

/** Mensagem na faixa. O satori não mistura estilos na mesma linha: com formatação, cada palavra é uma caixa. */
function blocoMensagem(mensagem, tamanho, cores, centro) {
  const estilo = {
    fontFamily: 'Inter', fontWeight: 600, fontSize: tamanho, lineHeight: 1.34, color: cores.texto, marginTop: 28, maxWidth: 920,
  };
  const trechos = lerTexto(mensagem);
  if (!trechos.some((t) => t.negrito || t.cor)) return div({ ...estilo, lineClamp: LINHAS_TEXTO, ...(centro ? { textAlign: 'center' } : {}) }, textoSimples(mensagem));
  // O texto normal já é encorpado: fica mais leve para o negrito aparecer.
  const peso = trechos.some((t) => t.negrito) ? 400 : 600;
  return div(
    {
      ...estilo, flexWrap: 'wrap', columnGap: Math.round(tamanho * 0.26), maxHeight: Math.ceil(LINHAS_TEXTO * tamanho * 1.34), overflow: 'hidden', ...(centro ? { justifyContent: 'center' } : {}),
    },
    ...palavrasFormatadas(mensagem).map((palavra) => div({}, ...palavra.map((t) => div({
      fontWeight: t.negrito ? 800 : peso, ...(t.cor ? { color: cores.destaque } : {}),
    }, t.texto)))),
  );
}

function mensagemDaFaixa(data, cores, arte) {
  const l = LETRAS[arte.letra];
  const mensagem = limparMarcado(data.texto);
  const tamanhos = medirTextos(data.titulo, data.texto, arte.letra);
  // No título, **texto** vale como *texto*: ele já é negrito.
  const titulo = limparMarcado(data.titulo).replace(/\*+/g, '*');
  const partes = partesDoTitulo(l.caixaAlta ? caixaAlta(titulo) : titulo);
  const alinhar = l.centro ? { alignItems: 'center' } : {};
  return div(
    {
      position: 'absolute', left: MARGEM, right: MARGEM, top: TOPO_FAIXA + 50, height: ALTURA_MENSAGEM, flexDirection: 'column', justifyContent: 'space-between', overflow: 'hidden', ...alinhar,
    },
    div(
      { flexDirection: 'column', ...alinhar },
      manchete(partes, {
        tamanho: tamanhos.titulo,
        cor: cores.texto,
        corDestaque: l.marcador ? cores.faixa : cores.destaque,
        fundoDestaque: l.marcador ? cores.destaque : undefined,
        peso: l.peso,
        pesoDestaque: 800,
        altura: l.altura,
        espacamento: `${l.espacamento}em`,
        centro: l.centro,
      }),
      mensagem ? blocoMensagem(mensagem, tamanhos.texto, cores, l.centro) : null,
    ),
    div(
      { alignItems: 'center' },
      arte.logo === 'rodape'
        ? logo({
          cor: cores.texto, destaque: cores.destaque, altura: 60, posicao: { position: 'relative', marginRight: 24 },
        })
        : div({
          width: 16, height: 16, backgroundColor: cores.destaque, marginRight: 18,
        }),
      div({
        fontFamily: 'Inter', fontWeight: 700, fontSize: 32, color: cores.texto,
      }, 'Equipe HDL Soluções · @hdlsolucoes'),
    ),
  );
}

/** Selo com o nome da data e logo da HDL, no alto. */
function topo(data, cores, arte) {
  const cor = cores.topo || CORES.creme;
  const ladoSelo = arte.logo === 'esquerda' ? { right: MARGEM } : { left: MARGEM };
  const ladoLogo = arte.logo === 'esquerda' ? { left: MARGEM } : { right: MARGEM };
  const altura = arte.logo === 'grande' ? 122 : 92;
  const nome = limpar(data.nome);
  const tamanho = tamanhoSelo(nome, arte.logo === 'rodape' ? 0 : larguraLogo(altura));
  return [
    div({ position: 'absolute', top: SEGURA_TOPO + 10, ...ladoSelo }, selo(nome, { fundo: cor, cor: cores.topo ? CORES.creme : CORES.tinta, tamanho })),
    arte.logo === 'rodape' ? null : logo({ cor, altura, posicao: { ...ladoLogo, top: SEGURA_TOPO - 4 } }),
  ];
}

/** Cores da arte: as do tema ou as do clima escolhido. */
export function coresDaArte(clima, tema) {
  const cores = CLIMAS[clima] || PALETAS[tema];
  return { ...cores, texto: cores.texto || CORES.creme };
}

/** Desenho principal e o que o acompanha (o símbolo seguinte do tema), com as cores certas para o fundo. */
function desenhosDaArte(arte, tema, fundo) {
  const ids = Object.keys(DESENHOS[tema]);
  const segundo = ids[(ids.indexOf(arte.simbolo) + 1) % ids.length];
  const desenhos = [DESENHOS[tema][arte.simbolo], DESENHOS[tema][segundo]];
  return arte.clima === 'tema' ? desenhos : desenhos.map((d) => ajustarCores(d, fundo));
}

/** Renderiza o story de uma data ({ nome, tema, titulo, texto, arte }). Sem `arte`, sai a arte padrão do tema. */
export async function renderizarStoryData(data) {
  const tema = Object.hasOwn(TEMAS, String(data?.tema)) ? data.tema : 'hdl';
  const arte = completarArte(data?.arte, tema);
  const cores = coresDaArte(arte.clima, tema);
  const celulas = ARRUMACOES[arte.arrumacao](desenhosDaArte(arte, tema, cores.fundo), arte.logo === 'grande');
  const { respingos, degraus } = cenario(arte.semente);
  // Respingo por cima do desenho, do selo ou do logo pareceria defeito: só entram os que não encostam neles.
  const ocupado = [...celulas.map((c) => [c.left, c.top, c.left + c.lado, c.top + c.lado]), ...(arte.semente ? [[0, SEGURA_TOPO, LARGURA, SEGURA_TOPO + 150]] : [])];
  const folga = arte.semente ? 34 : 8;
  const livre = ([x, y, lado]) => !ocupado.some(([x1, y1, x2, y2]) => x < x2 + folga && x + lado + folga > x1 && y < y2 + folga && y + lado + folga > y1);
  return renderizarJpeg(div(
    {
      position: 'relative', width: LARGURA, height: ALTURA_STORY, backgroundColor: cores.fundo, overflow: 'hidden',
    },
    imagemSvg([
      ...respingos.filter(livre).map(([x, y, lado, opacidade]) => rect(x, y, lado, lado, cores.respingo, ` fill-opacity="${opacidade}"`)),
      ...celulas.map(ESTILOS[arte.estilo]),
    ]),
    ...faixa(cores.faixa, degraus),
    ...topo(data, cores, arte),
    mensagemDaFaixa(data, cores, arte),
  ), { qualidade: 92, largura: LARGURA, altura: ALTURA_STORY });
}
