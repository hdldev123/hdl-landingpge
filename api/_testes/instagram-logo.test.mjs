// Logo oficial da HDL nas artes do Instagram: contorno, cores e espaço para o selo ao lado.
import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { div, larguraLogo, logo, renderizarJpeg } from '../_lib/instagram-base.js';
import { renderizarStoryData } from '../_lib/instagram-datas.js';
import { renderizarSlideMarca } from '../_lib/instagram-marca.js';
import { SIMBOLOS, validarArte, completarArte } from '../../src/cms/arteDatas.js';
import { LIMITES_DATAS, SUGESTOES } from '../../src/cms/datas.js';

const cor = (img, x, y) => {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const perto = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 30);

test('a logo tem as letras HDL e os dois pontos amarelos do arquivo oficial', async () => {
  const altura = 510;
  const largura = larguraLogo(altura);
  assert.equal(largura, 873);
  const img = jpeg.decode(await renderizarJpeg(
    div({ width: largura, height: altura, backgroundColor: '#FFFFFF' }, logo({ cor: '#000000', altura, posicao: { left: 0, top: 0 } })),
    { largura, altura },
  ));
  // Pontos medidos em src/assets/Logo HDL.png, descontado o canto da logo (228, 346).
  const letras = [[29, 28], [57, 300], [172, 300], [287, 300], [540, 300], [620, 200], [740, 460], [847, 445]];
  const amarelos = [[87, 82], [800, 490]];
  const vazios = [[172, 180], [172, 420], [400, 300], [586, 302], [760, 200], [860, 490], [29, 100]];
  for (const [x, y] of letras) assert.ok(perto(cor(img, x, y), [0, 0, 0]), `letra em ${x},${y}`);
  for (const [x, y] of amarelos) assert.ok(perto(cor(img, x, y), [250, 189, 32]), `ponto em ${x},${y}`);
  for (const [x, y] of vazios) assert.ok(perto(cor(img, x, y), [255, 255, 255]), `vazio em ${x},${y}`);
});

test('nem o nome mais longo faz o selo encostar na logo', async () => {
  const comum = 'Dia Mundial da Mulher Trabalhadora'.slice(0, LIMITES_DATAS.nome);
  const largo = 'MW'.repeat(LIMITES_DATAS.nome / 2);
  for (const [posicao, altura, nome] of [['direita', 92, comum], ['grande', 122, comum], ['direita', 92, largo]]) {
    const img = jpeg.decode(await renderizarStoryData({ ...SUGESTOES[0], tema: 'ano-novo', nome, arte: { logo: posicao } }));
    const x = 1080 - 80 - larguraLogo(altura) - 14;
    const fundo = cor(img, x, 262);
    for (let y = 262; y < 330; y += 2) assert.ok(perto(cor(img, x, y), fundo), `${posicao}: selo invade o espaço em y ${y}`);
  }
});

test('post da marca com rótulo longo não invade a logo', async () => {
  const spec = { categoria: 'cases', rotulo: 'Case · Construtora Santa Helena SA', slides: [{ tipo: 'cta', titulo: 'Vamos *conversar?*' }] };
  const img = jpeg.decode(await renderizarSlideMarca(spec, 1));
  const x = 1080 - 80 - larguraLogo(92) - 14;
  for (let y = 74; y < 130; y += 2) assert.ok(perto(cor(img, x, y), [14, 14, 13]), `selo invade o espaço em y ${y}`);
});

test('a escadinha não é mais opção, e a data gravada com ela continua válida', () => {
  assert.ok(!Object.hasOwn(SIMBOLOS.hdl, 'escadinha'));
  const antiga = { ...completarArte({}, 'hdl'), simbolo: 'escadinha' };
  assert.equal(validarArte(antiga, 'hdl').simbolo, 'monitor');
  assert.equal(validarArte({ ...completarArte({}, 'natal'), simbolo: 'escadinha' }, 'natal'), null);
});
