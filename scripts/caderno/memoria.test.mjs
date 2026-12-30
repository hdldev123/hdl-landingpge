import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisosDeFontesFora, ordenarPorReprovacao, registrarReprovados } from './memoria.mjs';
import { buscarFonte } from './rss.mjs';

const HORA = 3600_000;
const redisFalso = () => {
  const mem = new Map();
  return { mem, async get(k) { return mem.get(k) ?? null; }, async set(k, v) { mem.set(k, v); return 'OK'; } };
};
const redisFora = { get: async () => { throw new Error('fora'); }, set: async () => { throw new Error('fora'); } };
const falha = (id) => ({ fonte: { id, nome: id.toUpperCase() }, erro: 'HTTP 403' });
const assunto = (id) => ({ titulo: id, itens: [{ url: `https://x.example/${id}`, publicadoEm: '2026-12-30T10:00:00Z' }] });
const titulos = (lista) => lista.map((c) => c.titulo);

test('fonte fora do ar só avisa depois de 24 h seguidas', async () => {
  const redis = redisFalso();
  assert.deepEqual(await avisosDeFontesFora(redis, [falha('a')], 0), []);
  assert.deepEqual(await avisosDeFontesFora(redis, [falha('a'), falha('b')], 23 * HORA), []);
  assert.deepEqual(await avisosDeFontesFora(redis, [falha('a'), falha('b')], 25 * HORA), ['a fonte de notícias A não responde há 25 h (HTTP 403).']);
  assert.deepEqual(await avisosDeFontesFora(redis, [falha('b')], 26 * HORA), []); // a "a" voltou
  assert.deepEqual(await avisosDeFontesFora(redis, [falha('a')], 48 * HORA), []); // e a contagem dela recomeça
});

test('assunto reprovado em 2 rodadas vai para o fim da fila e volta depois de 6 h', async () => {
  const redis = redisFalso();
  const fila = [assunto('a'), assunto('b'), assunto('c')];
  await registrarReprovados(redis, [fila[0]], 0);
  assert.deepEqual(titulos(await ordenarPorReprovacao(redis, fila, HORA)), ['a', 'b', 'c']);
  await registrarReprovados(redis, [fila[0]], HORA);
  assert.deepEqual(titulos(await ordenarPorReprovacao(redis, fila, 2 * HORA)), ['b', 'c', 'a']);
  assert.deepEqual(titulos(await ordenarPorReprovacao(redis, fila, 7 * HORA)), ['a', 'b', 'c']);
  await registrarReprovados(redis, [fila[1]], 8 * HORA);
  assert.equal(Object.keys(JSON.parse([...redis.mem.values()][0])).length, 1); // a reprovação antiga foi esquecida
});

test('sem Redis, ou com ele fora do ar, a coleta segue igual', async () => {
  const fila = [assunto('a'), assunto('b')];
  for (const redis of [null, redisFora]) {
    assert.deepEqual(await avisosDeFontesFora(redis, [falha('a')]), []);
    assert.equal(await ordenarPorReprovacao(redis, fila), fila);
    await assert.doesNotReject(registrarReprovados(redis, fila));
  }
});

test('buscarFonte tenta de novo uma vez antes de desistir', async () => {
  const fonte = { id: 'x', nome: 'X', feed: 'https://x.example/rss', site: 'x.example', idioma: 'pt' };
  const rss = '<rss><channel><item><title>Notícia</title><link>https://x.example/1</link><pubDate>Wed, 30 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
  const buscar = async (respostas) => {
    let n = 0;
    const r = await buscarFonte(fonte, { esperaMs: 0, fetchImpl: async () => respostas[n++] });
    return [r.itens.length, r.erro, n];
  };
  const bom = { ok: true, text: async () => rss };
  const ruim = { ok: false, status: 403 };
  assert.deepEqual(await buscar([bom]), [1, null, 1]);
  assert.deepEqual(await buscar([ruim, bom]), [1, null, 2]);
  assert.deepEqual(await buscar([ruim, ruim]), [0, 'HTTP 403', 2]);
});
