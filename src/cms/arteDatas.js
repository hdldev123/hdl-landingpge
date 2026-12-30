// Versões da arte das datas comemorativas: o que pode mudar em "Gerar novamente", o sorteio e a
// validação. Compartilhado entre o painel e a API; as cores e os desenhos ficam em
// api/_lib/instagram-datas.js e api/_lib/instagram-simbolos.js.
//
// A versão escolhida é gravada junto da data: a mesma versão gera sempre a mesma imagem, então o
// story publicado é exatamente o da prévia. Data sem versão gravada usa a arte padrão do tema.

const CLIMAS = {
  tema: 'Cores da data',
  noite: 'Noite',
  festivo: 'Festivo',
  acolhedor: 'Acolhedor',
  sereno: 'Sereno',
  claro: 'Claro',
  marca: 'Cores da HDL',
};
const LOGOS = {
  direita: 'No alto, à direita',
  esquerda: 'No alto, à esquerda',
  grande: 'Maior, no alto',
  rodape: 'Embaixo, na assinatura',
};
const LETRAS = {
  impacto: 'Forte',
  central: 'Centralizado',
  maiusculas: 'Maiúsculas',
  leve: 'Leve',
  marcador: 'Destaque com marca-texto',
};
const ESTILOS = {
  quadradinhos: 'Quadradinhos',
  mosaico: 'Mosaico',
  pontos: 'Pontos',
  losangos: 'Losangos',
  blocos: 'Blocos com relevo',
};
const ARRUMACOES = {
  unico: 'Um símbolo grande',
  trio: 'Um grande e dois pequenos',
  padrao: 'Vários símbolos',
};

/** Símbolos de cada tema. O primeiro é o da arte padrão. */
export const SIMBOLOS = Object.freeze({
  natal: { arvore: 'Árvore', estrela: 'Estrela', presente: 'Presente', sino: 'Sino' },
  'ano-novo': { fogos: 'Fogos', tacas: 'Taças', relogio: 'Relógio', estrela: 'Estrela' },
  amor: { coracao: 'Coração', flor: 'Flor', carta: 'Carta' },
  pascoa: { ovo: 'Ovo', coelho: 'Coelho', cenoura: 'Cenoura' },
  brasil: { bandeira: 'Bandeira', ipe: 'Flor de ipê', estrela: 'Estrela' },
  junina: { fogueira: 'Fogueira', chapeu: 'Chapéu de palha', milho: 'Milho' },
  festa: { presente: 'Presente', baloes: 'Balões', bolo: 'Bolo' },
  hdl: { monitor: 'Monitor', codigo: 'Código' },
});

/** O que pode mudar na arte, na ordem em que o painel pergunta. */
export const ASPECTOS = Object.freeze({
  clima: 'Clima e cores',
  logo: 'Logo',
  letra: 'Estilo do texto',
  estilo: 'Estilo da imagem',
  simbolo: 'Símbolo',
  arrumacao: 'Arrumação da imagem',
});

const OPCOES = {
  clima: CLIMAS, logo: LOGOS, letra: LETRAS, estilo: ESTILOS, arrumacao: ARRUMACOES,
};

/** Opções de um aspecto no tema: { id: rótulo }. */
export const opcoesDe = (aspecto, tema) => (aspecto === 'simbolo' ? SIMBOLOS[tema] || SIMBOLOS.hdl : OPCOES[aspecto]);

const SEMENTE_MAX = 9999;

/** Arte completa e válida para o tema: o que falta ou não existe nele vira o padrão. */
export function completarArte(arte, tema) {
  const saida = {};
  for (const aspecto of Object.keys(ASPECTOS)) {
    const opcoes = opcoesDe(aspecto, tema);
    const valor = arte?.[aspecto];
    saida[aspecto] = typeof valor === 'string' && Object.hasOwn(opcoes, valor) ? valor : Object.keys(opcoes)[0];
  }
  // A semente espalha os quadradinhos soltos e a borda da faixa; 0 é o desenho original.
  saida.semente = Number.isInteger(arte?.semente) && arte.semente >= 0 && arte.semente <= SEMENTE_MAX ? arte.semente : 0;
  return saida;
}

/** @returns a arte, `undefined` quando não há versão gravada ou `null` quando é inválida. */
export function validarArte(arte, tema) {
  if (arte === undefined || arte === null) return undefined;
  if (typeof arte !== 'object') return null;
  const completa = completarArte(arte, tema);
  // "escadinha" saiu na 1.28.1: a data gravada com ela fica com o símbolo padrão, sem erro ao salvar.
  const aceito = (k) => completa[k] === arte[k] || (k === 'simbolo' && arte[k] === 'escadinha' && tema === 'hdl');
  return Object.keys(completa).every(aceito) ? completa : null;
}

export const chaveArte = (arte) => Object.keys(ASPECTOS).map((a) => arte[a]).join('|');

/**
 * Sorteia outra versão da arte. Só mexe nos aspectos de `mudar`; em `escolhas`, um aspecto pode vir
 * com a opção já definida. Evita repetir o que está em `vistas` (chaves de chaveArte) enquanto houver
 * combinação nova. Devolve null se, com estas escolhas, não há nada diferente da arte atual.
 */
export function gerarArte(atual, tema, {
  mudar = Object.keys(ASPECTOS), escolhas = {}, vistas = [], sortear = Math.random,
} = {}) {
  const base = completarArte(atual, tema);
  const sorteio = (lista) => lista[Math.floor(sortear() * lista.length)];
  let combinacoes = [base];
  for (const aspecto of mudar) {
    const ids = Object.keys(opcoesDe(aspecto, tema));
    const valores = ids.includes(escolhas[aspecto]) ? [escolhas[aspecto]] : ids;
    combinacoes = combinacoes.flatMap((c) => valores.map((v) => ({ ...c, [aspecto]: v })));
  }
  const outras = combinacoes.filter((c) => chaveArte(c) !== chaveArte(base));
  if (!outras.length) return null;
  // Quanto mais aspectos mudam, mais diferente fica: prefere quem troca todos os que podem trocar.
  const trocas = (c) => mudar.filter((a) => c[a] !== base[a]).length;
  const melhores = (lista) => {
    const max = Math.max(...lista.map(trocas));
    return lista.filter((c) => trocas(c) === max);
  };
  const novas = outras.filter((c) => !vistas.includes(chaveArte(c)));
  const nova = sorteio(melhores(novas.length ? novas : outras));
  return mudar.includes('arrumacao') ? { ...nova, semente: 1 + Math.floor(sortear() * SEMENTE_MAX) } : nova;
}

/** "Clima e cores: Noite · Logo: …", para o painel dizer em texto o que a prévia mostra. */
export function descreverArte(arte, tema) {
  const completa = completarArte(arte, tema);
  return Object.entries(ASPECTOS).map(([a, rotulo]) => `${rotulo}: ${opcoesDe(a, tema)[completa[a]]}`).join(' · ');
}
