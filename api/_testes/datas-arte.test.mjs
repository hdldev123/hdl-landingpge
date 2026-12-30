// Versões da arte ("Gerar novamente") e imagem importada das datas comemorativas.
import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { LIMITES_DATAS, SUGESTOES, TEMAS, validarData } from '../../src/cms/datas.js';
import {
  ASPECTOS, SIMBOLOS, chaveArte, completarArte, descreverArte, gerarArte, opcoesDe, validarArte,
} from '../../src/cms/arteDatas.js';
import { CHAVE_DATAS, lerDatas } from '../_lib/caderno/datas.js';
import { procDatasPost } from '../_lib/cms/datas.js';
import { ROTAS } from '../_lib/cms/rotas.js';
import { enviarMidia } from '../_lib/cms/midia.js';
import { DESENHOS } from '../_lib/instagram-simbolos.js';
import { contraste, coresDaArte, medirTextos, renderizarStoryData } from '../_lib/instagram-datas.js';
import { processar } from '../caderno/ig/[arquivo].js';

const natal = SUGESTOES.find((s) => s.id === 'natal');
const NATAL_9H = new Date('2026-12-25T12:00:00Z');
const aspectos = Object.keys(ASPECTOS);
/** Sorteio repetível, para o teste não depender da sorte. */
const sorteio = (semente = 1) => {
  let n = semente;
  return () => { n = (n * 16807) % 2147483647; return (n - 1) / 2147483646; };
};

/* ---------- Gerar novamente ---------- */

test('gerar novamente: muda todos os aspectos e sempre vale para o tema', () => {
  const sortear = sorteio();
  for (const tema of Object.keys(TEMAS)) {
    const atual = completarArte(undefined, tema);
    const nova = gerarArte(atual, tema, { sortear });
    for (const a of aspectos) assert.notEqual(nova[a], atual[a], `${tema}: ${a}`);
    assert.deepEqual(validarArte(nova, tema), nova);
    assert.notEqual(nova.semente, 0);
  }
});

test('gerar novamente: só muda o que foi marcado e respeita a opção escolhida', () => {
  const sortear = sorteio(7);
  const atual = completarArte({ clima: 'noite', logo: 'rodape', semente: 42 }, 'natal');
  const nova = gerarArte(atual, 'natal', { mudar: ['clima', 'simbolo'], escolhas: { clima: '', simbolo: 'sino' }, sortear });
  assert.equal(nova.simbolo, 'sino');
  assert.notEqual(nova.clima, 'noite');
  assert.deepEqual({ ...nova, clima: 'noite', simbolo: atual.simbolo }, atual);
  // Pedir o que a arte já tem não gera nada.
  assert.equal(gerarArte(atual, 'natal', { mudar: ['clima'], escolhas: { clima: 'noite' }, sortear }), null);
});

test('gerar novamente: passa por todas as opções antes de repetir e nunca devolve a atual', () => {
  const sortear = sorteio(3);
  let arte = completarArte(undefined, 'hdl');
  const vistas = [chaveArte(arte)];
  const total = Object.keys(opcoesDe('clima', 'hdl')).length;
  for (let i = 1; i < total; i += 1) {
    arte = gerarArte(arte, 'hdl', { mudar: ['clima'], vistas, sortear });
    assert.ok(!vistas.includes(chaveArte(arte)));
    vistas.push(chaveArte(arte));
  }
  const repetida = gerarArte(arte, 'hdl', { mudar: ['clima'], vistas, sortear });
  assert.notEqual(chaveArte(repetida), chaveArte(arte));
});

test('troca de tema: o símbolo volta ao padrão do tema novo e o resto fica', () => {
  const arte = completarArte({ clima: 'noite', simbolo: 'sino' }, 'natal');
  const outra = completarArte(arte, 'pascoa');
  assert.deepEqual([outra.simbolo, outra.clima], ['ovo', 'noite']);
  assert.match(descreverArte(outra, 'pascoa'), /^Clima e cores: Noite · .*Símbolo: Ovo/);
});

test('validação: aceita data sem versão, guarda a versão válida e recusa o resto', () => {
  assert.ok(!('arte' in validarData(natal).item) && !('imagem' in validarData(natal).item));
  const arte = completarArte({ clima: 'claro' }, 'natal');
  assert.deepEqual(validarData({ ...natal, arte: { ...arte, extra: 1 } }).item.arte, arte);
  const campos = (extra) => validarData({ ...natal, ...extra }).erros.map((e) => e.campo);
  for (const ruim of ['x', { ...arte, clima: 'constructor' }, { ...arte, simbolo: 'ovo' }, { ...arte, semente: -1 }, {}]) {
    assert.deepEqual(campos({ arte: ruim }), ['arte'], JSON.stringify(ruim));
  }
  for (const boa of ['', null, 'https://loja.test/cms/a.jpg', '/api/cms/midia-arquivo?p=cms%2Fa.jpg']) assert.deepEqual(campos({ imagem: boa }), []);
  for (const ruim of [1, 'http://loja.test/a.jpg', '//loja.test/a.jpg', '/etc/passwd', `https://x/${'a'.repeat(LIMITES_DATAS.imagem)}`]) {
    assert.deepEqual(campos({ imagem: ruim }), ['imagem'], String(ruim).slice(0, 40));
  }
});

/* ---------- Arte ---------- */

test('símbolos: painel e gerador têm a mesma lista, com desenhos inteiros', () => {
  assert.deepEqual(Object.keys(SIMBOLOS), Object.keys(TEMAS));
  for (const tema of Object.keys(SIMBOLOS)) {
    assert.deepEqual(Object.keys(DESENHOS[tema]), Object.keys(SIMBOLOS[tema]), tema);
    for (const [id, { desenho, cores }] of Object.entries(DESENHOS[tema])) {
      assert.equal(new Set(desenho.map((l) => l.length)).size, 1, `${tema}/${id}: linhas de tamanhos diferentes`);
      assert.deepEqual([...new Set(desenho.join('').replaceAll('.', ''))].filter((l) => !cores[l]), [], `${tema}/${id}: letra sem cor`);
    }
  }
});

test('climas novos: título, destaque e marca-texto são legíveis em todos', () => {
  for (const clima of Object.keys(opcoesDe('clima')).filter((c) => c !== 'tema')) {
    const c = coresDaArte(clima, 'hdl');
    assert.ok(contraste(c.texto, c.faixa) >= 4.5, `${clima}: texto`);
    assert.ok(contraste(c.destaque, c.faixa) >= 4.5, `${clima}: destaque`);
  }
});

test('textos longos cabem em todos os estilos', () => {
  for (const letra of Object.keys(opcoesDe('letra'))) {
    assert.ok(medirTextos('Boa *Confraternização!*', natal.texto, letra).titulo < 124, letra);
  }
  assert.ok(medirTextos(natal.titulo, natal.texto, 'maiusculas').titulo <= medirTextos(natal.titulo, natal.texto).titulo);
});

test('arte: cada opção muda a imagem, no tamanho do story, e a mesma versão sai sempre igual', async () => {
  const versoes = [undefined, ...aspectos.flatMap((a) => Object.keys(opcoesDe(a, 'natal')).slice(1).map((v) => ({ [a]: v }))), { semente: 5 }];
  const artes = await Promise.all(versoes.map((v) => renderizarStoryData({ ...natal, arte: v && completarArte(v, 'natal') })));
  assert.equal(new Set(artes.map((a) => a.toString('base64'))).size, versoes.length);
  const { width, height } = jpeg.decode(artes.at(-1));
  assert.deepEqual([width, height], [1080, 1920]);
  assert.ok((await renderizarStoryData({ ...natal, arte: completarArte({ semente: 5 }, 'natal') })).equals(artes.at(-1)));
});

/* ---------- Imagem importada ---------- */

const PUBLICA = 'https://loja.test/cms/story.jpg';
const PRIVADA = '/api/cms/midia-arquivo?p=cms%2Fstory.jpg';
const BYTES = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);

function criarRedis({ itens = [natal], midia = [] } = {}) {
  const kv = new Map([[CHAVE_DATAS, JSON.stringify({ itens })]]);
  return {
    async get(k) { return kv.get(k) ?? null; },
    async set(k, v) { kv.set(k, v); return 'OK'; },
    async lpush() { return 1; },
    async ltrim() { return 'OK'; },
    async lrange(k) { return k === 'cms:midia' ? midia.map((m) => JSON.stringify(m)) : []; },
  };
}
const publica = { url: PUBLICA, pathname: 'cms/story.jpg', tipo: 'image/jpeg' };
const privada = { url: PRIVADA, pathname: 'cms/story.jpg', tipo: 'image/jpeg', acesso: 'privado' };

test('salvar: a imagem precisa ser um JPEG da biblioteca de mídia', async () => {
  const salvar = (redis, imagem) => procDatasPost({
    redis, corpo: { acao: 'salvar', item: { ...natal, imagem } }, usuario: { email: 'e@hdl.test' }, agora: NATAL_9H.getTime(),
  });
  const redis = criarRedis({ midia: [publica, { ...publica, url: 'https://loja.test/a.png', tipo: 'image/png' }] });
  const ok = await salvar(redis, PUBLICA);
  assert.equal(ok.corpo.item.imagem, PUBLICA);
  assert.equal((await lerDatas(redis))[0].imagem, PUBLICA);
  for (const fora of ['https://outro.test/x.jpg', 'https://loja.test/a.png']) {
    const r = await salvar(redis, fora);
    assert.deepEqual([r.status, r.corpo.erros[0].campo], [422, 'imagem'], fora);
  }
  assert.ok(!('imagem' in (await salvar(redis, '')).corpo.item)); // voltar para a arte gerada
});

test('rota da arte: serve a imagem importada e nunca a troca pela arte se ela falhar', async () => {
  const pedir = (op) => processar({
    arquivo: 'natal.data.jpg', agora: NATAL_9H, env: { BLOB_READ_WRITE_TOKEN: 't' }, fetchFn: async () => { throw new Error('não deveria buscar'); }, ...op,
  });
  const comImagem = (imagem, midia) => criarRedis({ itens: [{ ...natal, imagem }], midia });
  const buscadas = [];
  const daPublica = await pedir({ redis: comImagem(PUBLICA, [publica]), fetchFn: async (url) => { buscadas.push(url); return new Response(BYTES); } });
  assert.deepEqual([daPublica.status, daPublica.headers['Content-Type'], buscadas], [200, 'image/jpeg', [PUBLICA]]);
  assert.ok(BYTES.equals(daPublica.corpo));
  const blob = async () => ({ get: async () => ({ statusCode: 200, stream: new Blob([BYTES]).stream() }) });
  assert.ok(BYTES.equals((await pedir({ redis: comImagem(PRIVADA, [privada]), blob })).corpo));
  // Fora da biblioteca, nenhum endereço é buscado; loja fora do ar também dá erro.
  assert.equal((await pedir({ redis: comImagem('https://interno.test/x.jpg', []) })).status, 500);
  assert.equal((await pedir({ redis: comImagem(PUBLICA, [publica]), fetchFn: async () => new Response('', { status: 503 }) })).status, 500);
});

test('mídia: imagem em uso por uma data não pode ser removida', async () => {
  const redis = criarRedis({ itens: [{ ...natal, imagem: PUBLICA }], midia: [publica] });
  const r = await ROTAS['midia-remover'].processar({
    redis, corpo: { url: PUBLICA }, usuario: { email: 'e@hdl.test' }, env: { BLOB_READ_WRITE_TOKEN: 't' }, blob: async () => ({ del: async () => assert.fail('não deveria remover') }),
  });
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /"Natal"/);
});

test('mídia: biblioteca cheia recusa o envio em vez de descartar a imagem de uma data', async () => {
  const enviar = (midia) => enviarMidia(criarRedis({ midia }), {
    req: { headers: { 'content-type': 'image/jpeg' }, body: BYTES }, quem: 'e@hdl.test', env: { BLOB_READ_WRITE_TOKEN: 't' }, blob: async () => ({ put: async (pathname) => ({ url: PUBLICA, pathname }) }),
  });
  await assert.rejects(enviar(Array(500).fill(publica)), (e) => e.status === 409 && /cheia/.test(e.message));
  assert.equal((await enviar(Array(499).fill(publica))).url, PUBLICA);
});

/* ---------- Texto com formatação ---------- */

test('mensagem com formatação: muda a arte, e os sinais não contam no limite', async () => {
  const comTexto = (texto) => renderizarStoryData({ ...natal, texto });
  const [lisa, negrito, cor, titulo] = await Promise.all([
    comTexto('Um Natal de paz.'), comTexto('Um **Natal** de paz.'), comTexto('Um *Natal* de paz.'), renderizarStoryData({ ...natal, titulo: 'Feliz **Natal!**' }),
  ]);
  assert.equal(new Set([lisa, negrito, cor].map((a) => a.toString('base64'))).size, 3);
  assert.ok(titulo.equals(await renderizarStoryData(natal))); // no título, ** vale como a cor
  // Emoji sai da arte sem levar junto a formatação; cor em parte da palavra não a separa.
  assert.ok((await comTexto('Um **Natal 🎄** de paz.')).equals(negrito));
  const [junto, separado] = await Promise.all(['Feliz *Natal*!', 'Feliz *Natal* !'].map((x) => renderizarStoryData({ ...natal, titulo: x })));
  assert.ok(!junto.equals(separado));
  const erros = (extra) => validarData({ ...natal, ...extra }).erros.map((e) => e.campo);
  const cheia = 'a'.repeat(LIMITES_DATAS.texto);
  assert.deepEqual(erros({ texto: `**${cheia}**` }), []);
  assert.deepEqual(erros({ texto: `**${cheia}b**` }), ['texto']);
  assert.deepEqual(erros({ texto: '*'.repeat(2000) }), ['texto']);
  assert.deepEqual(medirTextos(natal.titulo, 'Um **Natal** de paz.'), medirTextos(natal.titulo, 'Um Natal de paz.'));
});
