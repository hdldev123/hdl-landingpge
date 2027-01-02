import test from 'node:test';
import assert from 'node:assert/strict';
import { enviarVideo, estaEmPe, tipoDoVideo } from './videoReel.js';

const novo = { arquivo: 'bytes', tipo: 'video/mp4', tamanho: 1000, duracao: 30, largura: 1080, altura: 1920 };
const pedir = async () => ({ ok: true, dados: { caminho: 'cms/reels/a.mp4', token: 't', acesso: 'public' } });

test('tipo do vídeo: usa a extensão quando o sistema não informa', () => {
  assert.equal(tipoDoVideo({ type: 'video/mp4', name: 'a' }), 'video/mp4');
  assert.equal(tipoDoVideo({ type: '', name: 'IMG_1.MOV' }), 'video/quicktime');
  assert.equal(tipoDoVideo({ type: 'image/png', name: 'a.mp4' }), 'image/png');
  assert.equal(tipoDoVideo({ type: '', name: 'a.webm' }), '');
});

test('proporção 9:16', () => {
  assert.equal(estaEmPe({ largura: 1080, altura: 1920 }), true);
  assert.equal(estaEmPe({ largura: 720, altura: 1280 }), true);
  assert.equal(estaEmPe({ largura: 1080, altura: 1350 }), false);
});

test('envio: tenta o outro acesso só quando a loja recusa o acesso', async () => {
  const tentativas = [];
  const loja = (erro) => async () => ({ async put(caminho, arquivo, { access }) { tentativas.push(access); if (access === 'public' && erro) throw new Error(erro); } });
  const r = await enviarVideo(novo, () => {}, { pedir, loja: loja('Cannot use public access on a private store') });
  assert.deepEqual(tentativas.splice(0), ['public', 'private']);
  assert.deepEqual(r, { pathname: 'cms/reels/a.mp4', tipo: 'video/mp4', tamanho: 1000, duracao: 30, largura: 1080, altura: 1920 });
  await assert.rejects(enviarVideo(novo, () => {}, { pedir, loja: loja('Network error') }), /Confira a conexão/);
  assert.deepEqual(tentativas, ['public']);
  await assert.rejects(enviarVideo(novo, () => {}, { pedir: async () => ({ ok: false, dados: { erro: 'Sem permissão.' } }), loja: loja() }), /Sem permissão/);
});
