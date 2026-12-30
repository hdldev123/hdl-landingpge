// O que a coleta lembra de uma rodada para a outra (Redis): fontes fora do ar e assuntos reprovados.
// Sem Redis, ou se ele falhar, a coleta segue sem essa memória.
import { idDoAssunto } from '../../api/_lib/caderno/radar.js';

const CHAVE_FONTES = 'caderno:coleta:fontes-fora';
const CHAVE_REPROVADOS = 'caderno:coleta:reprovados';
const HORA_MS = 3600_000;
const HORAS_FONTE_FORA = 24;
const RODADAS_REPROVADO = 2;
const HORAS_REPROVADO = 6; // depois disso, o assunto volta a ter a vez dele
const TTL_S = 7 * 24 * 3600;

async function ler(redis, chave) {
  const valor = await redis.get(chave);
  const mapa = typeof valor === 'string' ? JSON.parse(valor) : valor;
  return mapa && typeof mapa === 'object' ? mapa : {};
}

const gravar = (redis, chave, mapa) => redis.set(chave, JSON.stringify(mapa), { ex: TTL_S });

/**
 * Registra as fontes que falharam nesta rodada e devolve o aviso das que não respondem há 24 h ou mais.
 * Falha passageira não avisa: são mais de 20 fontes e a rodada seguinte tenta de novo.
 * @param {{ fonte: { id: string, nome: string }, erro: string }[]} falhas
 * @returns {Promise<string[]>}
 */
export async function avisosDeFontesFora(redis, falhas, agora = Date.now()) {
  if (!redis) return [];
  try {
    const antes = await ler(redis, CHAVE_FONTES);
    const mapa = Object.fromEntries(falhas.map(({ fonte }) => [fonte.id, antes[fonte.id] ?? agora]));
    if (falhas.length || Object.keys(antes).length) await gravar(redis, CHAVE_FONTES, mapa);
    return falhas
      .map(({ fonte, erro }) => ({ fonte, erro, horas: Math.floor((agora - mapa[fonte.id]) / HORA_MS) }))
      .filter(({ horas }) => horas >= HORAS_FONTE_FORA)
      .map(({ fonte, erro, horas }) => `a fonte de notícias ${fonte.nome} não responde há ${horas} h (${erro}).`);
  } catch (e) {
    console.warn(`Memória das fontes indisponível: ${e?.message || e}`);
    return [];
  }
}

/** Põe no fim da fila os assuntos reprovados em 2 rodadas nas últimas 6 h, para não gastarem as tentativas dos outros. */
export async function ordenarPorReprovacao(redis, candidatos, agora = Date.now()) {
  if (!redis) return candidatos;
  try {
    const mapa = await ler(redis, CHAVE_REPROVADOS);
    const travado = (c) => {
      const r = mapa[idDoAssunto(c.itens)];
      return Boolean(r) && r.vezes >= RODADAS_REPROVADO && agora - r.em < HORAS_REPROVADO * HORA_MS;
    };
    return [...candidatos.filter((c) => !travado(c)), ...candidatos.filter(travado)];
  } catch (e) {
    console.warn(`Memória dos assuntos indisponível: ${e?.message || e}`);
    return candidatos;
  }
}

/** Soma uma reprovação a cada assunto da lista e esquece as antigas. */
export async function registrarReprovados(redis, clusters, agora = Date.now()) {
  if (!redis || !clusters.length) return;
  try {
    const validos = Object.entries(await ler(redis, CHAVE_REPROVADOS)).filter(([, r]) => agora - r.em < HORAS_REPROVADO * HORA_MS);
    const mapa = Object.fromEntries(validos);
    for (const c of clusters) {
      const id = idDoAssunto(c.itens);
      if (id) mapa[id] = { vezes: (mapa[id]?.vezes || 0) + 1, em: agora };
    }
    await gravar(redis, CHAVE_REPROVADOS, mapa);
  } catch (e) {
    console.warn(`Memória dos assuntos indisponível: ${e?.message || e}`);
  }
}
