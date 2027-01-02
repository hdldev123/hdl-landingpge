import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITES_REELS, SUGESTOES_REELS, gerarIdReel, problemaDoVideo, situacaoDoReel, validarReel,
} from '../../src/cms/reels.js';
import {
  CHAVE_REELS, CHAVE_REELS_OCULTOS, chaveReelFalha, chaveReelPublicado, chaveReelTrava, lerReels, liberarVideo, primeiroDiaDisponivel, reelsDoMomento,
  reelsPendentes,
} from '../_lib/caderno/reels.js';
import { CHAVE_CONFIG, PADRAO } from '../_lib/caderno/agenda.js';
import { CHAVE_AUTORAIS, chaveMetricas } from '../_lib/caderno/metricas.js';
import { montarPainelAgenda } from '../_lib/cms/agendamentos.js';
import { criarHandlerCms } from '../_lib/cms/rotas.js';
import { criarUsuario } from '../_lib/cms/usuarios.js';
import { criarSessao } from '../_lib/cms/sessao.js';
import { executarAgendamento } from '../caderno/agendador.js';
import { processar } from '../caderno/ig/[arquivo].js';

const AGORA = new Date('2027-01-05T22:00:00Z'); // terça, 19h em Brasília
const HOJE = '2027-01-05';
const PUBLICA = 'https://loja.public.blob.vercel-storage.com/';
const PRIVADA = 'https://loja.private.blob.vercel-storage.com/';
const TOKEN = 'vercel_blob_rw_loja_segredo';

const video = (nome = 'a', extra = {}) => ({
  pathname: `cms/reels/${nome}.mp4`, tipo: 'video/mp4', tamanho: 1000, duracao: 36, largura: 1080, altura: 1920, url: `${PUBLICA}cms/reels/${nome}.mp4`, ...extra,
});
const reel = (extra = {}) => ({
  id: 'teste-1', titulo: 'Teste', legenda: 'Oi', video: video(), capaMs: 1500, data: HOJE, hora: 19, ativo: true, ...extra,
});
const gravados = (...itens) => ({ [CHAVE_REELS]: JSON.stringify({ itens }) });

function criarRedis(inicial = {}) {
  const kv = new Map(Object.entries(inicial));
  const listas = new Map();
  return {
    kv,
    listas,
    async get(k) { return kv.get(k) ?? null; },
    async set(k, v, op = {}) { if (op.nx && kv.has(k)) return null; kv.set(k, v); return 'OK'; },
    async del(k) { return kv.delete(k) ? 1 : 0; },
    async incr(k) { const n = (kv.get(k) || 0) + 1; kv.set(k, n); return n; },
    async expire() { return 1; },
    async sadd(k, ...m) { kv.set(k, new Set([...(kv.get(k) || []), ...m])); return m.length; },
    async srem() { return 0; },
    async smembers(k) { return [...(kv.get(k) || [])]; },
    async lpush(k, ...v) { listas.set(k, [...v, ...(listas.get(k) || [])]); return 1; },
    async ltrim() { return 'OK'; },
    async lrange(k) { return listas.get(k) || []; },
    async exists(k) { return kv.has(k) ? 1 : 0; },
    async hset(k, obj) { kv.set(k, new Map([...(kv.get(k) || []), ...Object.entries(obj)])); return 1; },
    async hget(k, c) { return kv.get(k)?.get(c) ?? null; },
    async hgetall(k) { const h = kv.get(k); return h?.size ? Object.fromEntries(h) : null; },
    async hdel() { return 1; },
    async hlen(k) { return kv.get(k)?.size || 0; },
  };
}

/** Loja de arquivos falsa: `arquivos` é { caminho: { tamanho, tipo } }. */
function lojaFalsa(arquivos = {}, base = PUBLICA) {
  const apagados = [];
  return {
    apagados,
    async head(caminho) {
      const a = arquivos[caminho];
      if (!a) throw new Error('Vercel Blob: The requested blob does not exist');
      return { url: `${base}${caminho}`, pathname: caminho, size: a.tamanho, contentType: a.tipo };
    },
    async del(alvo) { apagados.push(...[alvo].flat()); },
    async list() { return { blobs: Object.entries(arquivos).map(([pathname, a]) => ({ pathname, url: `${base}${pathname}`, uploadedAt: a.em || AGORA })) }; },
    async issueSignedToken(op) { return { op }; },
    async presignUrl(assinatura, op) { return { presignedUrl: `${PRIVADA}${op.pathname}?assinado=${op.access}` }; },
  };
}

async function api(redis, rota, {
  papel = 'editor', body, blob = lojaFalsa(), env = { BLOB_READ_WRITE_TOKEN: TOKEN }, agora = AGORA.getTime(), busca = '',
} = {}) {
  const email = `${papel}@hdl.test`;
  if (!redis.kv.has(`teste:${papel}`)) {
    await criarUsuario(redis, { email, nome: papel, papel, senha: 'senha-bem-grande-1' }, agora);
    redis.kv.set(`teste:${papel}`, 1);
  }
  const cookie = `hdl_cms=${await criarSessao(redis, email, agora)}`;
  const res = { headers: {}, setHeader() {}, end(s) { this.corpo = s ? JSON.parse(s) : null; } };
  await criarHandlerCms({ redis, agora, blob, env: { CMS_EMAILS_PERMITIDOS: '@hdl.test', ...env } })({
    method: body ? 'POST' : 'GET',
    url: `/api/cms/${rota}${busca}`,
    query: {},
    body,
    headers: { host: 'site.test', 'x-forwarded-for': '1.2.3.4', cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
  }, res);
  return { status: res.statusCode, corpo: res.corpo };
}
const campos = (r) => r.corpo.erros.map((e) => e.campo);

/* ---------- Regras ---------- */

test('sugestões: válidas, desligadas, sem vídeo, em terças e quintas; o do CPF já saiu e não volta', () => {
  assert.equal(SUGESTOES_REELS.length, 4);
  for (const s of SUGESTOES_REELS) {
    const { ok, erros } = validarReel(s);
    assert.ok(ok, `${s.id}: ${JSON.stringify(erros)}`);
    assert.equal(s.ativo, false);
    assert.equal(s.video, null);
    assert.ok([2, 4].includes(new Date(`${s.data}T00:00:00Z`).getUTCDay()), s.data);
    assert.ok(validarReel({ ...s, video: video(), ativo: true }, { hoje: '2027-01-02' }).ok, s.id);
  }
  assert.equal(new Set(SUGESTOES_REELS.map((s) => s.data)).size, 4);
  assert.ok(!SUGESTOES_REELS.some((s) => /cpf/i.test(`${s.id} ${s.titulo} ${s.legenda}`)));
});

test('validação: rascunho pode ficar incompleto; ligado exige vídeo, legenda e dia que não passou', () => {
  const camposDe = (extra, hoje = HOJE) => validarReel(reel(extra), { hoje }).erros.map((e) => e.campo);
  assert.deepEqual(camposDe({}), []);
  assert.deepEqual(camposDe({ ativo: false, video: null, legenda: '', data: '', capaMs: 0 }), []);
  assert.deepEqual(camposDe({ video: null, legenda: '', data: '' }), ['legenda', 'video', 'data']);
  assert.deepEqual(camposDe({ data: '2027-01-04' }), ['data']);
  assert.deepEqual(camposDe({ data: '2027-02-30' }), ['data']);
  assert.deepEqual(camposDe({ titulo: ' ' }), ['titulo']);
  assert.deepEqual(camposDe({ hora: 23 }), ['hora']);
  assert.deepEqual(camposDe({ legenda: 'a'.repeat(LIMITES_REELS.legenda + 1) }), ['legenda']);
  assert.deepEqual(camposDe({ legenda: '#a '.repeat(31) }), ['legenda']);
  assert.deepEqual(camposDe({ legenda: '@a '.repeat(21) }), ['legenda']);
  assert.deepEqual(camposDe({ capaMs: 36001 }), ['capaMs']);
  assert.deepEqual(camposDe({ video: video('a', { pathname: 'cms/outra-imagem.jpg' }) }), ['video']);
  assert.equal(validarReel(null).ok, false);
});

test('vídeo: tipo, tamanho, duração e largura que o Instagram aceita', () => {
  assert.equal(problemaDoVideo(video()), null);
  for (const ruim of [{ tipo: 'video/webm' }, { tamanho: 0 }, { tamanho: LIMITES_REELS.bytes + 1 }, { duracao: 2 }, { duracao: 901 }, { duracao: NaN }, { largura: 3840 }]) {
    assert.ok(problemaDoVideo(video('a', ruim)), JSON.stringify(ruim));
  }
});

test('identificador muda a cada Reel, mesmo com o título igual', () => {
  assert.match(gerarIdReel('Olha o 9º número!', 1000), /^[a-z0-9-]+-rs$/);
  assert.notEqual(gerarIdReel('Igual', 1000), gerarIdReel('Igual', 2000));
});

test('situação de cada Reel', () => {
  const s = (item, registros = {}) => situacaoDoReel(reel(item), { ...registros, hoje: HOJE, agora: AGORA });
  const ha = (min) => new Date(AGORA.getTime() - min * 60000).toISOString();
  assert.equal(s({}), 'agendado');
  assert.equal(s({ ativo: false }), 'rascunho');
  assert.equal(s({ ativo: false, video: null }), 'sem-video');
  assert.equal(s({ data: '2027-01-04' }), 'passou');
  assert.equal(s({}, { falha: { mensagem: 'x' } }), 'falhou');
  assert.equal(s({}, { trava: { fase: 'preparando', em: ha(25) } }), 'publicando');
  assert.equal(s({}, { trava: { fase: 'publicando', em: ha(5) } }), 'publicando');
  assert.equal(s({}, { trava: { fase: 'publicando', em: ha(25) } }), 'conferir'); // o robô caiu no meio
  assert.equal(s({}, { trava: { fase: 'conferir', em: ha(1) } }), 'conferir');
  assert.equal(s({}, { marca: {}, trava: { fase: 'conferir', em: ha(1) } }), 'publicado');
});

/* ---------- Fila ---------- */

test('fila: só hoje, na hora e ligado; publicado, em andamento ou à espera de conferência não repete', async () => {
  const ids = (iso, item = {}) => reelsDoMomento([reel(item)], new Date(iso)).length;
  assert.equal(ids('2027-01-05T21:59:00Z'), 0); // 18h59
  assert.equal(ids('2027-01-05T22:00:00Z'), 1);
  assert.equal(ids('2027-01-06T02:59:00Z'), 1); // 23h59
  assert.equal(ids('2027-01-06T03:00:00Z'), 0); // não sai sozinho no dia seguinte
  assert.equal(ids('2027-01-05T22:00:00Z', { ativo: false }), 0);
  const redis = criarRedis(gravados(reel()));
  assert.equal((await reelsPendentes(redis, AGORA)).length, 1);
  redis.kv.set(chaveReelTrava('teste-1'), '{"fase":"editando"}');
  assert.equal((await reelsPendentes(redis, AGORA)).length, 1); // alguém salvando: o robô espera
  redis.kv.set(chaveReelTrava('teste-1'), '{"fase":"preparando"}');
  assert.equal((await reelsPendentes(redis, AGORA)).length, 0);
  redis.kv.delete(chaveReelTrava('teste-1'));
  redis.kv.set(chaveReelPublicado('teste-1'), '{}');
  assert.equal((await reelsPendentes(redis, AGORA)).length, 0);
  assert.deepEqual(await reelsPendentes(null, AGORA), []);
});

test('conteúdo inválido no Redis é erro, não volta às sugestões', async () => {
  await assert.rejects(lerReels(criarRedis({ [CHAVE_REELS]: '{"x":1}' })));
  assert.equal((await lerReels(criarRedis())).length, SUGESTOES_REELS.length);
});

test('agendador: dispara só com Reel pendente e com o Instagram ligado no painel', async () => {
  const chamadas = [];
  const fetchFn = async (url, init) => { chamadas.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); };
  const rodar = (redis) => executarAgendamento({ name: 'instagram-reels', executionId: 'e', scheduledAt: AGORA }, { env: { GITHUB_DISPATCH_TOKEN: 't' }, fetchFn, agora: AGORA, redis });
  assert.equal((await rodar(criarRedis())).motivo, 'nenhum Reel para agora');
  const desligado = { ...PADRAO, instagram: { ...PADRAO.instagram, ativo: false } };
  assert.equal((await rodar(criarRedis({ ...gravados(reel()), [CHAVE_CONFIG]: JSON.stringify(desligado) }))).disparado, false);
  assert.equal(chamadas.length, 0);
  assert.equal((await rodar(criarRedis(gravados(reel())))).disparado, true);
  assert.deepEqual(chamadas[0].inputs, { formato: 'reel-autoral', agendado: 'true' });
});

test('cronograma: mostra os Reels ligados que ainda vão sair', async () => {
  const redis = criarRedis(gravados(
    reel({ id: 'b', titulo: 'B', data: '2027-01-12' }), reel({ id: 'a', titulo: 'A', data: '2027-01-07' }),
    reel({ id: 'c', data: '2027-01-14', ativo: false }), reel({ id: 'd', data: '2027-01-14' }),
  ));
  redis.kv.set(chaveReelPublicado('d'), '{}');
  const painel = await montarPainelAgenda({ redis, env: {}, agora: AGORA.getTime(), fetch: async () => new Response('{}', { status: 500 }) });
  assert.deepEqual(painel.previsao.reels, [{ iso: '2027-01-07T22:00:00.000Z', titulo: 'A' }, { iso: '2027-01-12T22:00:00.000Z', titulo: 'B' }]);
});

test('vídeo só para o robô, no dia, na hora e ligado; loja privada ganha link assinado', async () => {
  const pedir = async (item, agora = AGORA, autorizar = (c) => `Bearer ${c}`) => {
    const redis = criarRedis(gravados(item));
    return processar({
      arquivo: 'teste-1.reel.mp4', redis, agora, env: { BLOB_READ_WRITE_TOKEN: TOKEN }, blob: async () => lojaFalsa(), autorizacao: autorizar(await liberarVideo(redis, item.id)),
    });
  };
  for (const errado of [() => undefined, () => '', () => 'Bearer x', (c) => c]) assert.equal((await pedir(reel(), AGORA, errado)).status, 404);
  const semCodigo = { arquivo: 'teste-1.reel.mp4', redis: criarRedis(gravados(reel())), agora: AGORA, env: {} };
  for (const autorizacao of [undefined, 'Bearer null', 'Bearer undefined', 'Bearer ']) assert.equal((await processar({ ...semCodigo, autorizacao })).status, 404);
  const r = await pedir(reel());
  assert.equal(r.status, 302);
  assert.equal(r.headers.Location, video().url);
  assert.equal(r.headers['Cache-Control'], 'no-store');
  assert.equal((await pedir(reel({ video: video('a', { acesso: 'privado' }) }))).headers.Location, `${PRIVADA}cms/reels/a.mp4?assinado=private`);
  assert.equal((await pedir(reel(), new Date('2027-01-05T21:00:00Z'))).status, 404);
  assert.equal((await pedir(reel({ ativo: false }))).status, 404);
});

/* ---------- API do CMS ---------- */

test('API: redator vê, mas não altera nem envia vídeo', async () => {
  const redis = criarRedis();
  const { status, corpo } = await api(redis, 'reels', { papel: 'redator' });
  assert.equal(status, 200);
  assert.ok(corpo.reels.every((r) => r.situacao === 'sem-video'));
  assert.equal((await api(redis, 'reels', { papel: 'redator', body: { acao: 'excluir', id: 'senha-132-anos' } })).status, 403);
  assert.equal((await api(redis, 'reels-envio', { papel: 'redator', body: { tipo: 'video/mp4' } })).status, 403);
});

test('API: o envio autoriza um caminho só, com tipo, tamanho e prazo, e não mostra a chave da loja', async () => {
  const redis = criarRedis();
  const { status, corpo } = await api(redis, 'reels-envio', { body: { tipo: 'video/quicktime' } });
  assert.equal(status, 200);
  assert.match(corpo.caminho, /^cms\/reels\/\d+-[0-9a-f]{16}\.mov$/);
  assert.equal(corpo.acesso, 'public');
  assert.match(corpo.token, /^vercel_blob_client_loja_/);
  const [, dados] = Buffer.from(corpo.token.split('_').at(-1), 'base64').toString().split('.');
  const regras = JSON.parse(Buffer.from(dados, 'base64').toString());
  assert.deepEqual([regras.pathname, regras.allowedContentTypes, regras.maximumSizeInBytes, regras.allowOverwrite, regras.validUntil], [corpo.caminho, ['video/quicktime'], LIMITES_REELS.bytes, false, AGORA.getTime() + 3600000]);
  assert.ok(!JSON.stringify(corpo).includes(TOKEN));
  redis.listas.set('cms:midia', [JSON.stringify({ url: 'x', acesso: 'privado' })]);
  assert.equal((await api(redis, 'reels-envio', { body: { tipo: 'video/mp4' } })).corpo.acesso, 'private');
  assert.equal((await api(redis, 'reels-envio', { body: { tipo: 'image/png' } })).status, 415);
  assert.equal((await api(redis, 'reels-envio', { body: { tipo: 'video/mp4' }, env: {} })).status, 503);
});

test('API: cria, troca o vídeo, liga e exclui, limpando a loja', async () => {
  const redis = criarRedis();
  const blob = lojaFalsa({ 'cms/reels/um.mp4': { tamanho: 1000, tipo: 'video/mp4' }, 'cms/reels/dois.mp4': { tamanho: 2000, tipo: 'video/mp4' } });
  const salvar = (item) => api(redis, 'reels', { blob, body: { acao: 'salvar', item } });
  // O painel mente sobre o tamanho e o endereço: vale o que a loja diz.
  let r = await salvar({ ...reel({ ativo: false }), id: undefined, video: video('um', { tamanho: 5, url: 'https://mal.test/x.mp4' }) });
  assert.equal(r.status, 200);
  const { item } = r.corpo;
  assert.equal(item.situacao, 'rascunho');
  assert.equal(item.video.tamanho, 1000);
  assert.equal(item.video.url, `${PUBLICA}cms/reels/um.mp4`);
  r = await api(redis, 'reels', { blob, body: { acao: 'ligar', id: item.id, ativo: true } });
  assert.equal(r.corpo.item.situacao, 'agendado');
  assert.deepEqual(blob.apagados, []);
  r = await salvar({ ...item, ativo: true, video: video('dois') });
  assert.equal(r.corpo.item.video.tamanho, 2000);
  assert.deepEqual(blob.apagados, [`${PUBLICA}cms/reels/um.mp4`]);
  assert.equal((await api(redis, 'reels-video', { blob, busca: `?id=${item.id}` })).corpo.url, `${PUBLICA}cms/reels/dois.mp4`);
  assert.equal((await api(redis, 'reels', { blob, body: { acao: 'excluir', id: item.id } })).status, 200);
  assert.equal(blob.apagados.length, 2);
  assert.equal((await lerReels(redis)).length, SUGESTOES_REELS.length);
  assert.equal((await api(redis, 'reels', { blob, body: { acao: 'excluir', id: item.id } })).status, 404);
});

test('API: recusa vídeo que não chegou, de outro Reel, fora da pasta ou com tipo trocado', async () => {
  const blob = lojaFalsa({ 'cms/reels/falso.mp4': { tamanho: 10, tipo: 'text/html' } });
  const redis = criarRedis(gravados(reel({ id: 'dono' })));
  for (const v of [video('sumiu'), video('a'), video('falso'), { ...video(), pathname: 'cms/1-foto.jpg' }, { ...video(), pathname: 'https://mal.test/v.mp4' }, { ...video(), pathname: ['cms/reels/a.mp4'] }]) {
    const r = await api(redis, 'reels', { blob, body: { acao: 'salvar', item: { ...reel(), id: undefined, video: v } } });
    assert.equal(r.status, 422, v.pathname);
    assert.deepEqual(campos(r), ['video']);
  }
  assert.deepEqual(campos(await api(redis, 'reels', { body: { acao: 'salvar', item: { ...reel(), id: undefined, video: null } } })), ['video']);
  assert.equal((await lerReels(redis)).length, 1);
  assert.deepEqual(blob.apagados, []);
});

test('API: publicado, saindo ou à espera de conferência não muda; publicado pode sair da lista', async () => {
  const redis = criarRedis(gravados(reel()));
  const agir = (body) => api(redis, 'reels', { body: { id: 'teste-1', ...body } });
  const todas = [{ acao: 'salvar', item: reel() }, { acao: 'ligar', ativo: false }, { acao: 'pelo-app' }, { acao: 'excluir' }];
  for (const fase of ['preparando', 'conferir']) {
    redis.kv.set(chaveReelTrava('teste-1'), JSON.stringify({ fase, em: AGORA.toISOString() }));
    for (const body of todas) assert.equal((await agir(body)).status, 409, `${fase} ${body.acao}`);
  }
  redis.kv.delete(chaveReelTrava('teste-1'));
  redis.kv.set(chaveReelPublicado('teste-1'), JSON.stringify({ mediaId: '1' }));
  for (const body of todas.slice(0, 3)) assert.equal((await agir(body)).status, 409, body.acao);
  assert.equal((await agir({ acao: 'excluir' })).status, 200);
  assert.equal((await lerReels(redis)).length, 0);
  assert.equal(redis.kv.has(chaveReelPublicado('teste-1')), true); // se o item voltar por uma gravação simultânea, não sai de novo
});

test('API: o robô publica entre a leitura e a alteração: nada muda', async () => {
  for (const body of [{ acao: 'salvar', item: reel({ legenda: 'Outra' }) }, { acao: 'ligar', ativo: false }, { acao: 'pelo-app' }, { acao: 'excluir' }]) {
    const redis = criarRedis(gravados(reel()));
    const { set } = redis;
    // O robô pega a trava primeiro.
    redis.set = async (k, v, op) => {
      if (k === chaveReelTrava('teste-1') && op?.nx) redis.kv.set(k, JSON.stringify({ fase: 'preparando', em: AGORA.toISOString() }));
      return set(k, v, op);
    };
    assert.equal((await api(redis, 'reels', { body: { id: 'teste-1', ...body } })).status, 409, body.acao);
    assert.deepEqual((await lerReels(redis)).map((i) => [i.legenda, i.ativo]), [['Oi', true]]);
    assert.equal(JSON.parse(redis.kv.get(chaveReelTrava('teste-1'))).fase, 'preparando'); // a trava do robô continua
    assert.equal(redis.kv.has(chaveReelPublicado('teste-1')), false);
  }
});

test('API: a reserva do painel acaba junto com a alteração, mesmo com erro', async () => {
  const redis = criarRedis(gravados(reel()));
  assert.equal((await api(redis, 'reels', { body: { acao: 'ligar', id: 'teste-1', ativo: false } })).status, 200);
  assert.equal(redis.kv.has(chaveReelTrava('teste-1')), false);
  assert.equal((await api(redis, 'reels', { body: { acao: 'salvar', item: reel({ titulo: '' }) } })).status, 422);
  assert.equal(redis.kv.has(chaveReelTrava('teste-1')), false);
});

test('API: salvar com a tela antiga não religa o Reel que outra pessoa desligou', async () => {
  const redis = criarRedis(gravados(reel()));
  const [aberto] = (await api(redis, 'reels')).corpo.reels;
  const salvar = (base) => api(redis, 'reels', { body: { acao: 'salvar', item: { ...aberto, legenda: 'Com vírgula,' }, aberto: base } });
  await api(redis, 'reels', { body: { acao: 'ligar', id: 'teste-1', ativo: false } });
  assert.equal((await salvar(aberto)).status, 409);
  assert.equal((await lerReels(redis))[0].ativo, false);
  assert.equal((await salvar((await api(redis, 'reels')).corpo.reels[0])).status, 200);
});

test('API: depois da última rodada do dia, hoje não serve mais', async () => {
  const noite = new Date('2027-01-06T02:20:00Z'); // 23h20 do dia 5
  assert.equal(primeiroDiaDisponivel(AGORA), HOJE);
  assert.equal(primeiroDiaDisponivel(noite), '2027-01-06');
  const redis = criarRedis(gravados(reel({ ativo: false })));
  const r = await api(redis, 'reels', { agora: noite.getTime(), body: { acao: 'ligar', id: 'teste-1', ativo: true } });
  assert.equal(r.status, 422);
  assert.deepEqual(campos(r), ['data']);
});

test('API: o envio apaga vídeos de mais de um dia que nenhum Reel usa', async () => {
  const velho = new Date(AGORA.getTime() - 25 * 3600000);
  const arquivos = { 'cms/reels/a.mp4': { em: velho }, 'cms/reels/sobra.mp4': { em: velho }, 'cms/reels/recente.mp4': {} };
  const blob = lojaFalsa(arquivos);
  assert.equal((await api(criarRedis(gravados(reel())), 'reels-envio', { blob, body: { tipo: 'video/mp4' } })).status, 200);
  assert.deepEqual(blob.apagados, [`${PUBLICA}cms/reels/sobra.mp4`]);
  blob.list = async () => { throw new Error('fora do ar'); };
  assert.equal((await api(criarRedis(), 'reels-envio', { blob, body: { tipo: 'video/mp4' } })).status, 200);
});

test('API: a resposta de quem conferiu o app encerra ou devolve o Reel à fila', async () => {
  const trava = JSON.stringify({ fase: 'conferir', em: AGORA.toISOString() });
  for (const saiu of [true, false]) {
    const redis = criarRedis({ ...gravados(reel()), [chaveReelTrava('teste-1')]: trava });
    assert.equal((await api(redis, 'reels', { body: { acao: 'confirmar', id: 'teste-1' } })).status, 400);
    const r = await api(redis, 'reels', { body: { acao: 'confirmar', id: 'teste-1', saiu } });
    assert.deepEqual([r.status, r.corpo.naFila], [200, !saiu]);
    assert.equal((await reelsPendentes(redis, AGORA)).length, saiu ? 0 : 1);
    assert.equal((await api(redis, 'reels', { body: { acao: 'confirmar', id: 'teste-1', saiu } })).status, 409);
  }
});

test('API: Reel publicado pelo app sai da fila e não é publicado de novo', async () => {
  const redis = criarRedis(gravados(reel()));
  assert.equal((await reelsPendentes(redis, AGORA)).length, 1);
  assert.equal((await api(redis, 'reels', { body: { acao: 'pelo-app', id: 'teste-1' } })).status, 200);
  assert.equal((await reelsPendentes(redis, AGORA)).length, 0);
  assert.equal((await api(redis, 'reels')).corpo.reels[0].situacao, 'publicado');
});

test('API: corrigir o Reel apaga o erro da tentativa anterior', async () => {
  const redis = criarRedis({ ...gravados(reel()), [chaveReelFalha('teste-1')]: JSON.stringify({ mensagem: 'Formato recusado' }) });
  const [antes] = (await api(redis, 'reels')).corpo.reels;
  assert.deepEqual([antes.situacao, antes.erro], ['falhou', 'Formato recusado']);
  await api(redis, 'reels', { body: { acao: 'salvar', item: reel() } });
  assert.equal((await api(redis, 'reels')).corpo.reels[0].situacao, 'agendado');
});

test('API: resultados, destaque de 3 vezes a mediana e Reels publicados direto no app', async () => {
  const medida = (id, visualizacoes, legenda) => [chaveMetricas('reel-autoral', id), JSON.stringify({ mediaId: id, visualizacoes, alcance: 50, legenda, permalink: `https://instagram.test/${id}`, publicadoEm: '2027-01-02T12:00:00Z' })];
  const redis = criarRedis({
    ...gravados(reel(), reel({ id: 'teste-2', legenda: 'Saiu pelo app', video: null, ativo: false })),
    [CHAVE_AUTORAIS]: JSON.stringify(['10', '11', '12', '13', '14']),
    ...Object.fromEntries([medida('10', 300, 'Oi'), medida('11', 100, 'Saiu pelo app'), medida('12', 100, 'Olha o CPF\nmais texto'), medida('13', 90, ''), medida('14', 80, 'Outro')]),
    [chaveReelPublicado('teste-1')]: JSON.stringify({ mediaId: '10', publicadoEm: AGORA.toISOString(), permalink: 'https://instagram.test/p' }),
    [chaveReelPublicado('teste-2')]: JSON.stringify({ mediaId: null, publicadoEm: AGORA.toISOString(), permalink: null }),
  });
  const { reels } = (await api(redis, 'reels')).corpo;
  assert.deepEqual([reels[0].resultado.visualizacoes, reels[0].resultado.destaque, reels[0].link], [300, true, 'https://instagram.test/p']);
  assert.deepEqual([reels[1].resultado.visualizacoes, reels[1].resultado.destaque, reels[1].link], [100, false, 'https://instagram.test/11']);
  assert.deepEqual(reels.slice(2).map((r) => [r.id, r.titulo, r.peloApp]), [['app-12', 'Olha o CPF', true], ['app-13', 'Reel sem legenda', true], ['app-14', 'Outro', true]]);
  // Excluído do painel não volta à lista como publicado direto no app.
  for (const id of ['teste-1', 'teste-2']) assert.equal((await api(redis, 'reels', { body: { acao: 'excluir', id } })).status, 200);
  assert.deepEqual([...redis.kv.get(CHAVE_REELS_OCULTOS)], ['10', '11']);
  assert.deepEqual((await api(redis, 'reels')).corpo.reels.map((r) => r.id), ['app-12', 'app-13', 'app-14']);
});
