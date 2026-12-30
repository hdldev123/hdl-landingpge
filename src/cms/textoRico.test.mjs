import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escreverTexto, formatar, lerTexto, palavrasFormatadas, sinaisAntes, textoSimples,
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

test('gravar e reler: trechos vizinhos sem espaço nunca viram asteriscos no texto', () => {
  assert.equal(escreverTexto([t('Boa', true), t('festa', false, true), t(' junina', false, true)]), '**Boafesta** *junina*');
  assert.equal(formatar('**fes**ta', 0, 5, 'cor'), '***festa***');
  let n = 5;
  const sorteio = (max) => { n = (n * 16807) % 2147483647; return n % max; };
  for (let i = 0; i < 3000; i += 1) {
    const trechos = Array.from({ length: 1 + sorteio(5) }, () => t(['a', 'bc', ' ', 'd e', ' f', 'g '][sorteio(6)], !sorteio(2), !sorteio(2)));
    const marcado = escreverTexto(trechos);
    assert.equal(textoSimples(marcado), trechos.map((x) => x.texto).join(''));
    assert.equal(escreverTexto(lerTexto(marcado)), marcado);
  }
});

test('sinaisAntes: o cursor desconta só os sinais que ficaram para trás', () => {
  assert.equal(sinaisAntes('*Natal*', 1), 1); // o * da frente foi digitado por último
  assert.equal(sinaisAntes('*Natal*', 7), 2);
  assert.equal(sinaisAntes('Um **Natal** de', 5), 2);
  assert.equal(sinaisAntes('Um **Natal** de', 2), 0);
  assert.equal(sinaisAntes('**aberto', 4), 0);
});
