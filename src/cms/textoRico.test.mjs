import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escreverTexto, formatar, lerTexto, palavrasFormatadas, textoSimples,
} from './textoRico.js';

const t = (texto, negrito = false, cor = false) => ({ texto, negrito, cor });

test('lerTexto: negrito, cor e os dois; sinal sem par fica no texto', () => {
  assert.deepEqual(lerTexto('Um **Natal** de *paz* e ***luz***!'), [t('Um '), t('Natal', true), t(' de '), t('paz', false, true), t(' e '), t('luz', true, true), t('!')]);
  for (const cru of ['', 'sem sinais', '2 * 3 * 4', '**aberto', '**quase*', '* solto', '****']) assert.deepEqual(textoSimples(cru), cru);
  assert.deepEqual(lerTexto('**duas palavras**'), [t('duas palavras', true)]);
  assert.deepEqual(lerTexto(null), []);
});

test('escreverTexto: desfaz lerTexto e deixa os espaços fora dos sinais', () => {
  for (const marcado of ['Um **Natal** de *paz* e ***luz***!', 'a**b**c', 'sem sinais', '2 * 3']) assert.equal(escreverTexto(lerTexto(marcado)), marcado);
  assert.equal(escreverTexto([t('a'), t(' b ', true), t('c')]), 'a **b** c');
  assert.equal(escreverTexto([t('a', true), t('b', true)]), '**ab**');
});

test('formatar: palavras inteiras, liga, soma, desliga e limpa', () => {
  assert.equal(formatar('Um Natal de paz', 4, 6, 'negrito'), 'Um **Natal** de paz');
  assert.equal(formatar('Um Natal de paz', 4, 4, 'negrito'), 'Um **Natal** de paz'); // só o cursor na palavra
  assert.equal(formatar('Um **Natal** de paz', 3, 8, 'cor'), 'Um ***Natal*** de paz');
  assert.equal(formatar('Um **Natal** de paz', 3, 8, 'negrito'), 'Um Natal de paz');
  assert.equal(formatar('Um **Natal** de paz', 0, 15, 'negrito'), '**Um Natal de paz**');
  assert.equal(formatar('***Um*** **Natal**', 0, 8, null), 'Um Natal');
  assert.equal(formatar('2*3 é seis', 0, 3, 'cor'), '*23* é seis');
  assert.equal(formatar('a  b', 2, 2, 'cor'), null);
  assert.equal(formatar('', 0, 0, 'cor'), null);
});

test('palavrasFormatadas: uma palavra pode ter trechos diferentes', () => {
  assert.deepEqual(palavrasFormatadas('Boa **fes**ta *a todos*'), [[t('Boa')], [t('fes', true), t('ta')], [t('a', false, true)], [t('todos', false, true)]]);
});
