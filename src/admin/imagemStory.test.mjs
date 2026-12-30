import test from 'node:test';
import assert from 'node:assert/strict';
import { encaixar, problemaDoArquivo } from './imagemStory.js';

test('encaixar: preencher cobre o story inteiro e "inteira" não corta nada', () => {
  assert.deepEqual(encaixar(1080, 1920, 'preencher'), { x: 0, y: 0, largura: 1080, altura: 1920, escala: 1 });
  const cheia = encaixar(1600, 900, 'preencher');
  assert.equal(cheia.altura, 1920);
  assert.ok(cheia.largura > 1080 && cheia.x < 0 && cheia.y === 0);
  const inteira = encaixar(1600, 900, 'inteira');
  assert.equal(Math.round(inteira.largura), 1080);
  assert.ok(inteira.altura < 1920 && inteira.y > 0);
  assert.ok(encaixar(300, 300, 'preencher').escala > 6);
});

test('arquivo: recusa o que não é imagem, SVG e arquivo grande demais', () => {
  assert.equal(problemaDoArquivo({ type: 'image/jpeg', size: 9e6 }), null);
  assert.match(problemaDoArquivo({ type: 'application/pdf', size: 1 }), /JPEG, PNG ou WebP/);
  assert.match(problemaDoArquivo({ type: 'image/svg+xml', size: 1 }), /JPEG, PNG ou WebP/);
  assert.match(problemaDoArquivo({ type: 'image/png', size: 31 * 1024 * 1024 }), /30 MB/);
  assert.ok(problemaDoArquivo(null));
});
