import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp, readdir, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { executarReels } from './instagram-reels.mjs';
import { ErroInstagram } from './instagram-api.mjs';
import { CHAVE_CONFIG, PADRAO } from '../../api/_lib/caderno/agenda.js';
import {
  CHAVE_REELS, chaveReelAcesso, chaveReelFalha, chaveReelPublicado, chaveReelTrava,
} from '../../api/_lib/caderno/reels.js';

const AGORA = new Date('2027-01-05T22:00:00Z'); // 19h em Brasília
const ENV = { INSTAGRAM_ATIVO: 'true', INSTAGRAM_ACCESS_TOKEN: 'segredo', SITE_URL: 'https://site.test/' };
const [MARCA, TRAVA, FALHA] = [chaveReelPublicado('r1'), chaveReelTrava('r1'), chaveReelFalha('r1')];

const VIDEO = Buffer.from('conteúdo do vídeo');

const reel = (extra = {}) => ({
  id: 'r1', titulo: 'Teste', legenda: 'Legenda', capaMs: 1500, data: '2027-01-05', hora: 19, ativo: true, ...extra,
  video: { pathname: 'cms/reels/a.mp4', tipo: 'video/mp4', tamanho: VIDEO.length, duracao: 30, largura: 1080, altura: 1920, url: 'https://loja.test/a.mp4', ...extra.video },
});

function redisFalso(itens = [reel()], extra = {}) {
  const m = new Map(Object.entries({ [CHAVE_REELS]: JSON.stringify({ itens }), ...extra }));
  const prazos = new Map();
  return {
    m,
    prazos,
    async get(k) { return m.get(k) ?? null; },
    async set(k, v, op = {}) { if (op.nx && m.has(k)) return null; m.set(k, v); prazos.set(k, op.ex); return 'OK'; },
    async del(k) { m.delete(k); return 1; },
  };
}

function igFalso({ criar, publicar, link, container = 'FINISHED' } = {}) {
  const chamadas = [];
  return {
    chamadas,
    async criarReel(op) { chamadas.push(['criar', op]); if (criar) throw criar; return { id: 'c1', uri: 'u' }; },
    async enviarVideo(id, buffer, uri) { chamadas.push(['enviar', id, buffer, uri]); },
    async aguardarContainer(id) { chamadas.push(['aguardar', id]); },
    async publicar(id) { chamadas.push(['publicar', id]); if (publicar) throw publicar; return 'm1'; },
    async statusContainer() { if (container instanceof Error) throw container; return { status_code: container }; },
    async buscarLink() { if (link) throw link; return 'https://instagram.test/p'; },
  };
}

const servir = (video) => async () => new Response(video, { status: 200 });
const rodar = (redis, instagram, extra = {}) => executarReels({
  redis, instagram, env: ENV, agora: AGORA, relogio: () => AGORA.getTime(), fetchFn: servir(VIDEO), esperar: async () => {}, executar: async (cmd, args) => { await writeFile(args.at(-1), VIDEO); }, ...extra,
});
const publicacoes = (ig) => ig.chamadas.filter(([n]) => n === 'publicar').length;

test('publica com legenda, capa e vídeo, grava a marca com o link e não repete', async () => {
  const redis = redisFalso([reel()], { [FALHA]: '{}' });
  const ig = igFalso();
  const pedidos = [];
  assert.equal(await rodar(redis, ig, { fetchFn: async (url, op) => { pedidos.push([url, op.headers.Authorization]); return new Response(VIDEO); } }), 0);
  assert.deepEqual(pedidos, [['https://site.test/api/caderno/ig/r1.reel.mp4', `Bearer ${redis.m.get(chaveReelAcesso('r1'))}`]]);
  assert.equal(redis.prazos.get(chaveReelAcesso('r1')), 600);
  assert.deepEqual(ig.chamadas.map(([n]) => n), ['criar', 'enviar', 'aguardar', 'publicar']);
  assert.deepEqual(ig.chamadas[0][1], { legenda: 'Legenda', capaMs: 1500, noFeed: true });
  assert.ok(ig.chamadas[1][2].equals(VIDEO));
  assert.deepEqual(JSON.parse(redis.m.get(MARCA)), { mediaId: 'm1', publicadoEm: AGORA.toISOString(), permalink: 'https://instagram.test/p' });
  assert.equal(redis.m.has(TRAVA), false);
  assert.equal(redis.m.has(FALHA), false);
  assert.equal(await rodar(redis, ig), 0);
  assert.equal(publicacoes(ig), 1);
});

test('sem o link do post, o Reel continua publicado', async () => {
  const redis = redisFalso();
  assert.equal(await rodar(redis, igFalso({ link: new Error('x') })), 0);
  assert.equal(JSON.parse(redis.m.get(MARCA)).permalink, null);
});

test('falha certa guarda o motivo e libera a próxima hora', async () => {
  const recusa = new ErroInstagram({ status: 400, mensagem: 'Formato recusado' });
  const casos = [
    [igFalso({ criar: recusa }), {}, /Formato recusado/],
    [igFalso({ publicar: recusa }), {}, /Formato recusado/],
    [igFalso(), { fetchFn: async () => new Response('', { status: 404 }) }, /não está acessível/],
    [igFalso(), { fetchFn: servir(VIDEO.subarray(0, 5)) }, /incompleto/],
  ];
  for (const [ig, extra, motivo] of casos) {
    const redis = redisFalso();
    assert.equal(await rodar(redis, ig, extra), 1);
    assert.match(JSON.parse(redis.m.get(FALHA)).mensagem, motivo);
    assert.equal(redis.m.has(TRAVA), false);
    assert.equal(redis.m.has(MARCA), false);
    assert.equal(await rodar(redis, igFalso()), 0);
    assert.equal(redis.m.has(MARCA), true);
  }
});

test('sem confirmação da Meta não repete: espera a conferência de alguém, sem prazo', async () => {
  for (const status of [0, 500]) {
    const redis = redisFalso();
    const ig = igFalso({ publicar: new ErroInstagram({ status, mensagem: 'sem resposta' }) });
    assert.equal(await rodar(redis, ig), 1);
    assert.equal(JSON.parse(redis.m.get(TRAVA)).fase, 'conferir');
    assert.equal(redis.prazos.get(TRAVA), undefined);
    assert.equal(redis.m.has(FALHA), false);
    assert.equal(await rodar(redis, ig), 0);
    assert.equal(publicacoes(ig), 1);
  }
});

test('Reel no ar sem registro gravado não repete: a trava fica', async () => {
  const redis = redisFalso();
  const { set } = redis;
  redis.set = async (k, v, op) => { if (k === MARCA) throw new Error('fora do ar'); return set(k, v, op); };
  const ig = igFalso();
  assert.equal(await rodar(redis, ig), 1);
  assert.equal(JSON.parse(redis.m.get(TRAVA)).fase, 'publicando');
  assert.equal(await rodar(redis, ig), 0);
  assert.equal(publicacoes(ig), 1);
});

test('desligado no GitHub ou no painel: nada sai', async () => {
  const desligado = { ...PADRAO, instagram: { ...PADRAO.instagram, ativo: false } };
  const ig = igFalso();
  // Desligado ou sem chave no GitHub: o painel mostra o motivo.
  for (const [extra, codigo, motivo] of [[{ INSTAGRAM_ATIVO: 'false' }, 0, /INSTAGRAM_ATIVO/], [{ INSTAGRAM_ACCESS_TOKEN: '' }, 1, /INSTAGRAM_ACCESS_TOKEN/]]) {
    const redis = redisFalso();
    assert.equal(await rodar(redis, ig, { env: { ...ENV, ...extra } }), codigo);
    assert.match(JSON.parse(redis.m.get(FALHA)).mensagem, motivo);
  }
  assert.equal(await rodar(redisFalso([reel()], { [CHAVE_CONFIG]: JSON.stringify(desligado) }), ig), 0);
  assert.equal(await rodar(redisFalso([reel({ ativo: false })]), ig), 0);
  assert.equal(ig.chamadas.length, 0);
  assert.equal(await executarReels({ redis: null, env: ENV }), 1);
});

test('o vídeo vai sem os dados do celular e com o índice no começo; se o ajuste falhar, segue o original', async () => {
  const enviado = async (executar) => {
    const ig = igFalso();
    assert.equal(await rodar(redisFalso(), ig, { executar }), 0);
    return ig.chamadas[1][2];
  };
  const args = [];
  assert.ok((await enviado(async (cmd, a) => { args.push(cmd, ...a); await writeFile(a.at(-1), 'pronto'); })).equals(Buffer.from('pronto')));
  assert.equal(args[0], 'ffmpeg');
  assert.match(args.join(' '), /-map 0:v:0 -map 0:a:0\? -map_metadata -1 -c copy -movflags \+faststart/);
  assert.ok((await enviado(async () => { throw new Error('sem ffmpeg'); })).equals(VIDEO));
});

/* ---------- O painel muda enquanto o robô trabalha ---------- */

const reel2 = (extra = {}) => reel({ id: 'r2', titulo: 'Segundo', legenda: 'Antiga', ...extra });
const gravar = (redis, ...itens) => redis.m.set(CHAVE_REELS, JSON.stringify({ itens }));

/** Dois Reels na mesma rodada; `mudar` roda enquanto o primeiro é enviado. Devolve as legendas que saíram. */
async function doisReels(mudar, quando = 'enviar') {
  const redis = redisFalso([reel(), reel2()]);
  const ig = igFalso();
  const metodo = { enviar: 'enviarVideo', aguardar: 'aguardarContainer' }[quando];
  const original = ig[metodo];
  let feito = false;
  ig[metodo] = async (...a) => { if (!feito) { feito = true; await mudar(redis); } return original(...a); };
  const codigo = await rodar(redis, ig);
  return { redis, codigo, publicacoes: publicacoes(ig), legendas: ig.chamadas.filter(([n]) => n === 'criar').map(([, op]) => op.legenda) };
}

test('segundo Reel marcado como publicado pelo app durante o primeiro: não sai de novo, e a marca fica', async () => {
  const marca = JSON.stringify({ mediaId: null });
  const r = await doisReels((redis) => redis.m.set(chaveReelPublicado('r2'), marca));
  assert.deepEqual([r.codigo, r.publicacoes, r.legendas], [0, 1, ['Legenda']]);
  assert.equal(r.redis.m.get(chaveReelPublicado('r2')), marca);
  assert.equal(r.redis.m.has(chaveReelTrava('r2')), false);
});

test('segundo Reel corrigido durante o primeiro: sai a legenda nova', async () => {
  const r = await doisReels((redis) => gravar(redis, reel(), reel2({ legenda: 'Nova' })));
  assert.deepEqual([r.publicacoes, r.legendas], [2, ['Legenda', 'Nova']]);
});

test('segundo Reel desligado, adiado ou excluído durante o primeiro: não sai nem vira erro', async () => {
  for (const itens of [[reel(), reel2({ ativo: false })], [reel(), reel2({ data: '2027-01-07' })], [reel()]]) {
    const r = await doisReels((redis) => gravar(redis, ...itens));
    assert.deepEqual([r.codigo, r.publicacoes], [0, 1]);
    assert.equal(r.redis.m.has(chaveReelFalha('r2')), false);
  }
});

test('Instagram desligado no painel depois do envio: nem o Reel que já subiu sai', async () => {
  const desligado = { ...PADRAO, instagram: { ...PADRAO.instagram, ativo: false } };
  const r = await doisReels((redis) => redis.m.set(CHAVE_CONFIG, JSON.stringify(desligado)), 'aguardar');
  assert.deepEqual([r.codigo, r.publicacoes], [0, 0]);
  assert.equal(r.redis.m.has(TRAVA), false);
  assert.equal(r.redis.m.has(MARCA), false);
});

test('alguém salvando no painel na hora: o robô espera e publica', async () => {
  const redis = redisFalso([reel()], { [TRAVA]: JSON.stringify({ fase: 'editando', em: AGORA.toISOString(), dono: 'p1' }) });
  const ig = igFalso();
  assert.equal(await rodar(redis, ig, { esperar: async () => { redis.m.delete(TRAVA); } }), 0);
  assert.equal(publicacoes(ig), 1);
});

test('recusa da Meta na publicação: só libera a próxima hora com certeza de que não saiu', async () => {
  const casos = [
    [new ErroInstagram({ status: 400, codigo: -1 }), { container: 'PUBLISHED' }, 'conferir'],
    [new ErroInstagram({ status: 400, codigo: -1 }), { container: 'IN_PROGRESS' }, 'conferir'],
    [new ErroInstagram({ status: 400, codigo: 4 }), { container: new Error('limite') }, 'conferir'],
    [new ErroInstagram({ status: 400, codigo: -1 }), { container: 'FINISHED' }, undefined],
    [new ErroInstagram({ status: 400, codigo: 9007 }), { container: new Error('x') }, undefined],
  ];
  for (const [publicar, extra, fase] of casos) {
    const redis = redisFalso();
    assert.equal(await rodar(redis, igFalso({ publicar, ...extra })), 1);
    assert.equal(redis.m.has(TRAVA) ? JSON.parse(redis.m.get(TRAVA)).fase : undefined, fase, `${publicar.codigo} ${extra.container}`);
    assert.equal(redis.m.has(FALHA), !fase);
  }
});

test('teste sem publicar: confere o vídeo, mas não deixa o arquivo no artifact público', async () => {
  const antes = process.cwd();
  const pasta = await mkdtemp(path.join(tmpdir(), 'dry-'));
  process.chdir(pasta);
  try {
    const redis = redisFalso();
    const ig = igFalso();
    assert.equal(await rodar(redis, ig, { dryRun: true }), 0);
    assert.deepEqual(await readdir('instagram-preview'), ['r1.txt']);
    assert.equal(ig.chamadas.length, 0);
  } finally {
    process.chdir(antes);
    await rm(pasta, { recursive: true, force: true });
  }
});
