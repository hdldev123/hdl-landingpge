// Barra a notícia que conta um fato já publicado. Compara o texto pronto, que está sempre em português:
// os títulos das fontes (ver jaPublicado) não se parecem quando uma versão veio do inglês e a outra, do português.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { JANELA_DEDUPE_MS, semAcento } from './agrupar.mjs';

// Conferido com as 159 notícias publicadas até 30/12/2026: 4 repetidas ficam em 0,36 ou mais; um fato novo do mesmo
// tema chega a 0,33. Uma continuação com pouca novidade também fica nessa faixa e passa: baixar o limite barraria
// fatos novos. Vale para o Caderno com 60 notícias ou mais (o índice guarda 300).
const SEMELHANCA_REPETIDA = 0.35;

function contarTermos({ titulo, subtitulo, resumo, pontosChave = [], secoes = [] }) {
  const texto = [titulo, subtitulo, resumo, ...pontosChave, ...secoes.flatMap((s) => s.paragrafos)].join(' ');
  const termos = new Map();
  for (const [palavra] of semAcento(texto.toLowerCase()).matchAll(/[a-z0-9]+(?:\.[0-9]+)?/g)) {
    if (palavra.length < 3 && !/\d/.test(palavra)) continue;
    const termo = palavra.replace(/s$/, ''); // plural simples
    termos.set(termo, (termos.get(termo) || 0) + 1);
  }
  return termos;
}

/** Semelhança de 0 a 1 entre dois textos; palavra rara no Caderno pesa mais que palavra comum. */
function semelhanca(a, b, peso) {
  const vetor = (termos) => new Map([...termos].map(([t, vezes]) => [t, (1 + Math.log(vezes)) * peso(t)]));
  const norma = (v) => Math.hypot(...v.values());
  const [va, vb] = [vetor(a), vetor(b)];
  let soma = 0;
  for (const [t, x] of va) soma += x * (vb.get(t) || 0);
  return soma / (norma(va) * norma(vb) || 1);
}

/** Textos das notícias do índice; a que não tiver arquivo fica de fora. */
export async function lerPublicadas(raiz, posts) {
  const lidas = await Promise.all(posts.map(async ({ slug }) => {
    try {
      return JSON.parse(await readFile(path.join(raiz, 'posts', `${slug}.json`), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }));
  return lidas.filter(Boolean);
}

/** Notícia das últimas 72 h que conta o mesmo fato que `nova`, ou null. */
export function acharRepetida(nova, publicadas, agora = Date.now()) {
  const termosDaNova = contarTermos(nova);
  const antigas = publicadas.map((noticia) => ({ noticia, termos: contarTermos(noticia) }));
  const total = antigas.length + 1;
  const noticiasCom = new Map();
  for (const { termos } of [...antigas, { termos: termosDaNova }]) {
    for (const t of termos.keys()) noticiasCom.set(t, (noticiasCom.get(t) || 0) + 1);
  }
  const peso = (t) => Math.log(1 + total / noticiasCom.get(t));

  let melhor = null;
  for (const { noticia, termos } of antigas) {
    if (!(agora - Date.parse(noticia.publicadoEm) <= JANELA_DEDUPE_MS)) continue;
    const valor = semelhanca(termosDaNova, termos, peso);
    if (valor >= SEMELHANCA_REPETIDA && valor > (melhor?.valor ?? 0)) melhor = { noticia, valor };
  }
  return melhor?.noticia ?? null;
}
