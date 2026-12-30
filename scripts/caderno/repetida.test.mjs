import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agrupar, jaPublicado } from './agrupar.mjs';
import { ligarRepetida } from './publicar.mjs';
import { acharRepetida, lerPublicadas } from './repetida.mjs';

// Notícias que saíram no Caderno em dezembro de 2026, em pares [primeira, seguinte], e o vocabulário de outras
// notícias da época (`acervo`): o peso de cada palavra depende de quantas notícias a usam.
const { repetidas, distintas, acervo } = JSON.parse(await readFile(new URL('./repetida.exemplos.json', import.meta.url), 'utf8'));
const todas = [...new Map([...repetidas, ...distintas].flat().map((n) => [n.slug, n])).values()];
const fundo = acervo.map((titulo) => ({ titulo, publicadoEm: '2026-11-25T12:00:00Z' }));
const antesDe = (n) => [...fundo, ...todas.filter((o) => Date.parse(o.publicadoEm) < Date.parse(n.publicadoEm))];
const HORA = 3600_000;

for (const [original, repetida] of repetidas) {
  test(`barra a repetida: ${repetida.titulo}`, () => {
    assert.equal(acharRepetida(repetida, antesDe(repetida), Date.parse(repetida.publicadoEm))?.slug, original.slug);
  });
}

for (const [, seguinte] of distintas) {
  test(`deixa sair o fato novo do mesmo tema: ${seguinte.titulo}`, () => {
    assert.equal(acharRepetida(seguinte, antesDe(seguinte), Date.parse(seguinte.publicadoEm)), null);
  });
}

test('acharRepetida só olha as últimas 72 h e aceita o Caderno vazio', () => {
  const [original, repetida] = repetidas[0];
  const publicada = Date.parse(original.publicadoEm);
  assert.equal(acharRepetida(repetida, [...fundo, original], publicada + 72 * HORA)?.slug, original.slug);
  assert.equal(acharRepetida(repetida, [...fundo, original], publicada + 73 * HORA), null);
  assert.equal(acharRepetida(repetida, []), null);
});

test('lerPublicadas ignora notícia sem arquivo; ligarRepetida faz o assunto ser barrado pelo link', async (t) => {
  const raiz = await mkdtemp(path.join(tmpdir(), 'caderno-repetida-'));
  t.after(() => rm(raiz, { recursive: true, force: true }));
  const publicadoEm = new Date().toISOString();
  const posts = [
    { slug: 'original', publicadoEm, chave: [], entidades: [], urls: ['https://theverge.com/a'] },
    { slug: 'antiga-sem-urls', publicadoEm, chave: [], entidades: [], fontes: [{ url: 'https://theverge.com/b' }] },
  ];
  await mkdir(path.join(raiz, 'posts'));
  await writeFile(path.join(raiz, 'posts', 'original.json'), JSON.stringify({ slug: 'original' }));
  await writeFile(path.join(raiz, 'index.json'), JSON.stringify({ posts }));
  assert.deepEqual(await lerPublicadas(raiz, posts), [{ slug: 'original' }]);

  const [assunto] = agrupar([{ fonteId: 'tecnoblog', titulo: 'Hacker invade empresa', url: 'https://tecnoblog.net/c', publicadoEm }]);
  assert.equal(jaPublicado(assunto, posts), false);
  await ligarRepetida(raiz, 'original', assunto.urls);
  const { posts: depois } = await ligarRepetida(raiz, 'antiga-sem-urls', ['https://tecnoblog.net/d']);
  assert.equal(jaPublicado(assunto, depois), true);
  assert.deepEqual(depois.map((p) => p.urls), [
    ['https://theverge.com/a', 'https://tecnoblog.net/c'],
    ['https://theverge.com/b', 'https://tecnoblog.net/d'],
  ]);
});
