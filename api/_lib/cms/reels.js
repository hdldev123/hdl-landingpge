// Tela "Reels" do CMS: lista com a situação e o resultado de cada vídeo, cadastro, aprovação, envio do
// arquivo e conferência. As regras ficam em src/cms/reels.js e a gravação em ../caderno/reels.js.
import { randomBytes } from 'node:crypto';
import { hojeBrt } from '../../../src/cms/datas.js';
import {
  LIMITES_REELS, RE_CAMINHO_VIDEO, TIPOS_VIDEO, situacaoDoReel, validarReel,
} from '../../../src/cms/reels.js';
import {
  CHAVE_REELS_OCULTOS, chaveReelFalha, chaveReelPublicado, chaveReelTrava, comReelReservado, excluirReel, lerGravados, lerReels, primeiroDiaDisponivel,
  salvarReel, urlDoVideo,
} from '../caderno/reels.js';
import { lerConfig } from '../caderno/agenda.js';
import { CHAVE_AUTORAIS, chaveMetricas } from '../caderno/metricas.js';
import { ErroHttp } from '../http.js';
import { reportarErro } from '../monitoramento.js';
import { lerChaves } from './agendamentos.js';
import { listarMidia, midiaDisponivel, traduzirErroBlob } from './midia.js';
import { lerJson, registrar } from './registro.js';

const VALIDADE_ENVIO_MS = 3600 * 1000;
/** Vídeo enviado e nunca salvo em um Reel: depois deste prazo, sai da loja. */
const SOBRA_MS = 24 * 3600 * 1000;
/** Plano de marketing: Reel com 3 vezes a mediana de visualizações merece outro vídeo do mesmo tema. */
const VEZES_DESTAQUE = 3;
const MINIMO_PARA_MEDIANA = 5;

/** A coleta de métricas guarda só o começo da legenda (scripts/caderno/instagram-metricas.mjs). */
const LEGENDA_GUARDADA = 120;

const objeto = (v) => (typeof v === 'string' ? lerJson(v) : v) || null;
const invalido = (campo, mensagem) => Object.assign(new Error('Reel inválido.'), { erros: [{ campo, mensagem }] });
const sumiu = () => new ErroHttp(404, 'Este Reel não existe mais. Recarregue a página.');

/* ---------- Situação e resultados ---------- */

async function lerRegistros(redis, ids) {
  if (!ids.length) return [];
  const n = ids.length;
  const v = (await lerChaves(redis, [...ids.map(chaveReelPublicado), ...ids.map(chaveReelTrava), ...ids.map(chaveReelFalha)])).map(objeto);
  return ids.map((_, i) => ({ marca: v[i], trava: v[n + i], falha: v[2 * n + i] }));
}

function situar(item, registros, agora) {
  const situacao = situacaoDoReel(item, { ...registros, hoje: hojeBrt(agora), agora });
  return {
    ...item,
    situacao,
    publicadoEm: registros.marca?.publicadoEm || null,
    link: registros.marca?.permalink || null,
    erro: situacao === 'falhou' ? registros.falha?.mensagem || '' : '',
  };
}

const mediana = (valores) => {
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
};

/** Resultados por número do post e a mediana de visualizações dos Reels próprios já medidos. */
async function lerResultados(redis) {
  const ids = objeto(await redis.get(CHAVE_AUTORAIS));
  const lista = Array.isArray(ids) && ids.length ? (await lerChaves(redis, ids.map((id) => chaveMetricas('reel-autoral', id)))).map(objeto) : [];
  const porPost = new Map();
  lista.forEach((m, i) => { if (m) porPost.set(String(ids[i]), m); });
  const vistos = [...porPost.values()].map((m) => m.visualizacoes).filter(Number.isFinite);
  return { porPost, mediana: vistos.length >= MINIMO_PARA_MEDIANA ? mediana(vistos) : null };
}

/** O post do Reel. Quem foi publicado pelo app não tem o número guardado: vale a legenda igual. */
function postDoReel(item, marca, { porPost }) {
  if (!marca) return null;
  if (marca.mediaId) return porPost.get(String(marca.mediaId)) || null;
  const legenda = item.legenda.slice(0, LEGENDA_GUARDADA);
  return (legenda && [...porPost.values()].find((m) => m.legenda === legenda)) || null;
}

function resultadoDe(m, { mediana: meio }) {
  if (!m) return null;
  return {
    visualizacoes: m.visualizacoes ?? null,
    alcance: m.alcance ?? null,
    compartilhamentos: m.compartilhamentos ?? null,
    salvamentos: m.salvamentos ?? null,
    tempoMedio: m.tempoMedioAssistidoSeg ?? null,
    destaque: meio > 0 && m.visualizacoes >= meio * VEZES_DESTAQUE,
  };
}

/** Reels que alguém publicou direto no app: entram na lista quando a coleta mede o post, cerca de 48 h depois. */
function publicadosNoApp(usados, ocultos, resultados) {
  return [...resultados.porPost.values()].filter((m) => !usados.has(m) && !ocultos.has(String(m.mediaId))).map((m) => ({
    id: `app-${m.mediaId}`,
    titulo: String(m.legenda || '').split('\n')[0].trim() || 'Reel sem legenda',
    situacao: 'publicado',
    peloApp: true,
    publicadoEm: m.publicadoEm || null,
    link: m.permalink || null,
    resultado: resultadoDe(m, resultados),
  }));
}

export async function procReelsGet({ redis, env, agora }) {
  const [itens, config, ocultos] = await Promise.all([lerReels(redis), lerConfig(redis), redis.smembers(CHAVE_REELS_OCULTOS)]);
  const registros = await lerRegistros(redis, itens.map((i) => i.id));
  // Sem os resultados a tela ainda serve: a falha vai para o monitoramento.
  const resultados = await lerResultados(redis).catch((e) => {
    reportarErro(e, { origem: 'cms:reels' });
    return { porPost: new Map(), mediana: null };
  });
  const posts = itens.map((item, n) => postDoReel(item, registros[n].marca, resultados));
  const reels = itens.map((item, n) => {
    const reel = situar(item, registros[n], agora);
    return { ...reel, link: reel.link || posts[n]?.permalink || null, resultado: resultadoDe(posts[n], resultados) };
  });
  return {
    status: 200,
    corpo: {
      hoje: hojeBrt(agora),
      primeiroDia: primeiroDiaDisponivel(agora),
      instagramAtivo: config.instagram.ativo,
      envioDisponivel: midiaDisponivel(env),
      reels: [...reels, ...publicadosNoApp(new Set(posts), new Set((ocultos || []).map(String)), resultados)],
    },
  };
}

/* ---------- Vídeo ---------- */

/** Apaga vídeos enviados que nenhum Reel usa: o envio terminou, mas a pessoa fechou a tela sem salvar. */
async function limparSobras(redis, { env, blob, agora }) {
  try {
    const { list, del } = await blob();
    const usados = new Set((await lerGravados(redis)).map((i) => i?.video?.pathname));
    const { blobs } = await list({ prefix: 'cms/reels/', limit: 1000, token: env.BLOB_READ_WRITE_TOKEN });
    const sobras = blobs.filter((b) => !usados.has(b.pathname) && agora - new Date(b.uploadedAt).getTime() > SOBRA_MS);
    if (sobras.length) await del(sobras.map((b) => b.url), { token: env.BLOB_READ_WRITE_TOKEN });
  } catch (e) {
    console.error('[reels] sobras não apagadas da loja:', e?.message);
    reportarErro(e, { origem: 'cms:reels' });
  }
}

/** Autoriza o navegador a enviar um vídeo direto à loja: ele é maior do que uma função da Vercel recebe. */
export async function procReelsEnvio({ redis, env, blob, corpo, agora }) {
  if (!midiaDisponivel(env)) {
    reportarErro('BLOB_READ_WRITE_TOKEN ausente: o painel não envia vídeos.', { origem: 'cms:reels' });
    throw new ErroHttp(503, 'O envio de vídeos não está configurado.');
  }
  const extensao = Object.hasOwn(TIPOS_VIDEO, corpo.tipo) ? TIPOS_VIDEO[corpo.tipo] : null;
  if (!extensao) throw new ErroHttp(415, 'Use um vídeo MP4 ou MOV.');
  await limparSobras(redis, { env, blob, agora });
  const caminho = `cms/reels/${agora}-${randomBytes(8).toString('hex')}.${extensao}`;
  const gerar = (await blob()).generateClientTokenFromReadWriteToken
    || (await import('@vercel/blob/client')).generateClientTokenFromReadWriteToken;
  const token = await gerar({
    token: env.BLOB_READ_WRITE_TOKEN,
    pathname: caminho,
    allowedContentTypes: [corpo.tipo],
    maximumSizeInBytes: LIMITES_REELS.bytes,
    addRandomSuffix: false,
    allowOverwrite: false,
    validUntil: agora + VALIDADE_ENVIO_MS,
  });
  // A loja é pública ou privada, e só ela sabe: a biblioteca de mídia dá a pista, e o painel tenta a outra se errar.
  const { itens } = await listarMidia(redis, env);
  return { status: 200, corpo: { caminho, token, acesso: itens[0]?.acesso === 'privado' ? 'private' : 'public' } };
}

/** Confere na loja o vídeo que o navegador diz ter enviado. O tipo, o tamanho e o endereço vêm da loja. */
async function conferirVideo(video, { itens, id, env, blob }) {
  if (video == null) return null;
  const atual = itens.find((i) => i.id === id)?.video;
  if (atual && atual.pathname === video.pathname) return atual;
  const recusar = () => invalido('video', 'O vídeo não chegou. Envie o arquivo de novo.');
  if (typeof video.pathname !== 'string' || !RE_CAMINHO_VIDEO.test(video.pathname) || !midiaDisponivel(env)) throw recusar();
  if (itens.some((i) => i.video?.pathname === video.pathname)) throw invalido('video', 'Este vídeo já está em outro Reel. Envie o arquivo de novo.');
  const { head } = await blob();
  let achado;
  try {
    achado = await head(video.pathname, { token: env.BLOB_READ_WRITE_TOKEN });
  } catch (e) {
    if (/not.?found|does not exist/i.test(`${e?.name} ${e?.constructor?.name} ${e?.message}`)) throw recusar();
    throw traduzirErroBlob(e);
  }
  const privado = new URL(achado.url).hostname.includes('.private.');
  return {
    pathname: video.pathname,
    tipo: achado.contentType,
    tamanho: achado.size,
    duracao: video.duracao,
    largura: video.largura,
    altura: video.altura,
    url: achado.url,
    ...(privado ? { acesso: 'privado' } : {}),
  };
}

/** Apaga o arquivo que nenhum Reel usa mais. Se falhar, só sobra um arquivo na loja: não desfaz o que a pessoa fez. */
async function apagarVideo(video, { env, blob }) {
  if (!video || !midiaDisponivel(env)) return;
  try {
    const { del } = await blob();
    await del(video.acesso === 'privado' ? video.pathname : video.url, { token: env.BLOB_READ_WRITE_TOKEN });
  } catch (e) {
    console.error('[reels] vídeo não apagado da loja:', e?.message);
    reportarErro(e, { origem: 'cms:reels' });
  }
}

/** Endereço para assistir ao vídeo salvo no painel. */
export async function procReelsVideo({ redis, env, blob, query, agora }) {
  const item = (await lerReels(redis)).find((i) => i.id === query.id);
  if (!item?.video) throw new ErroHttp(404, 'Este Reel não tem vídeo.');
  try {
    return { status: 200, corpo: { url: await urlDoVideo(item.video, { env, blob, agora }) } };
  } catch (e) {
    throw traduzirErroBlob(e);
  }
}

/* ---------- Alterações ---------- */

const MSG_BLOQUEIO = {
  publicado: 'Este Reel já foi publicado e não muda mais por aqui. Edite a legenda no app do Instagram.',
  publicando: 'Este Reel está saindo agora. Espere alguns minutos e recarregue a página.',
  conferir: 'O Instagram não confirmou este Reel. Antes de mudar, confira no app se ele saiu e responda na lista.',
};
const MSG_OCUPADO = 'Este Reel está saindo ou sendo alterado por outra pessoa. Espere um minuto e recarregue a página.';
const MSG_MUDOU = 'Outra pessoa mudou este Reel enquanto você editava. Feche, confira a lista e edite de novo.';

/** O Reel ainda está como a pessoa abriu? Sem isto, salvar um texto religaria um Reel que alguém desligou. */
const mudouDepoisDeAbrir = (aberto, atual) => JSON.stringify(validarReel(aberto).item) !== JSON.stringify(validarReel(atual).item);

/** Resposta de quem olhou o app, quando a Meta não confirmou a publicação. */
async function confirmar(redis, { item, registros, saiu, agora }) {
  if (situacaoDoReel(item, { ...registros, hoje: hojeBrt(agora), agora }) !== 'conferir') throw new ErroHttp(409, 'Este Reel não espera mais conferência. Recarregue a página.');
  if (typeof saiu !== 'boolean') throw new ErroHttp(400, 'Responda se o Reel saiu.');
  // A marca vem antes: se a trava caísse primeiro, uma falha no meio publicaria o Reel de novo.
  if (saiu) await redis.set(chaveReelPublicado(item.id), JSON.stringify({ mediaId: null, publicadoEm: registros.trava.em, permalink: null }));
  await redis.del(chaveReelTrava(item.id));
  await redis.del(chaveReelFalha(item.id));
}

/** Muda um Reel que já existe, ou cria um novo. Quem já existe chega aqui reservado (comReelReservado). */
async function alterar(ctx, id) {
  const { redis, corpo, usuario, ipHash, agora } = ctx;
  const log = (acao, item, detalhe) => registrar(redis, {
    quem: usuario.email, acao, detalhe: `${item.titulo}${detalhe}`, ipHash,
  }, agora);
  const itens = await lerReels(redis);
  const atual = id ? itens.find((i) => i.id === id) : null;
  if (id && !atual) throw sumiu();

  // Saiu pelo app: a marca tira o Reel da fila, para o robô não publicar o mesmo vídeo de novo.
  if (corpo.acao === 'pelo-app') {
    await redis.set(chaveReelPublicado(id), JSON.stringify({ mediaId: null, publicadoEm: new Date(agora).toISOString(), permalink: null }));
    await redis.del(chaveReelFalha(id));
    await log('reel-confirmar', atual, ': publicado pelo app');
    return { status: 200, corpo: { ok: true } };
  }
  if (corpo.acao === 'excluir') {
    const marca = objeto(await redis.get(chaveReelPublicado(id)));
    const post = marca?.mediaId || (marca && postDoReel(atual, marca, await lerResultados(redis))?.mediaId);
    if (post) await redis.sadd(CHAVE_REELS_OCULTOS, String(post));
    const item = await excluirReel(redis, id);
    if (!item) throw sumiu();
    await apagarVideo(item.video, ctx);
    await log('reel-excluir', item, '');
    return { status: 200, corpo: { ok: true } };
  }
  if (corpo.acao === 'salvar' && atual && corpo.aberto && mudouDepoisDeAbrir(corpo.aberto, atual)) throw new ErroHttp(409, MSG_MUDOU);
  try {
    const entrada = corpo.acao === 'ligar'
      ? { ...atual, ativo: corpo.ativo }
      : { ...corpo.item, video: await conferirVideo(corpo.item?.video, { ...ctx, itens, id }) };
    const item = await salvarReel(redis, entrada, agora);
    // O erro era da versão anterior do Reel.
    await redis.del(chaveReelFalha(item.id));
    if (atual?.video && atual.video.pathname !== item.video?.pathname) await apagarVideo(atual.video, ctx);
    await log(atual ? 'reel-salvar' : 'reel-criar', item, item.ativo ? ` (ligado para ${item.data}, ${item.hora}h)` : ' (rascunho)');
    return { status: 200, corpo: { item: situar(item, {}, agora) } };
  } catch (e) {
    if (Array.isArray(e?.erros)) return { status: 422, corpo: { erro: 'O Reel tem campos inválidos.', erros: e.erros } };
    throw e;
  }
}

export async function procReelsPost(ctx) {
  const { redis, corpo, usuario, ipHash, agora } = ctx;
  if (!['salvar', 'ligar', 'excluir', 'confirmar', 'pelo-app'].includes(corpo.acao)) throw new ErroHttp(400, 'Ação inválida.');
  const id = corpo.acao === 'salvar' ? corpo.item?.id : corpo.id;
  if (corpo.acao === 'salvar' && !id) return alterar(ctx, null);
  const atual = (await lerReels(redis)).find((i) => i.id === id);
  if (!atual) throw sumiu();
  const lerSituacao = async () => {
    const [registros] = await lerRegistros(redis, [id]);
    return { registros, situacao: situacaoDoReel(atual, { ...registros, hoje: hojeBrt(agora), agora }) };
  };
  const conferirBloqueio = ({ situacao }) => {
    if (corpo.acao === 'excluir' && situacao === 'publicado') return;
    if (MSG_BLOQUEIO[situacao]) throw new ErroHttp(409, MSG_BLOQUEIO[situacao]);
  };
  const estado = await lerSituacao();

  if (corpo.acao === 'confirmar') {
    await confirmar(redis, { item: atual, registros: estado.registros, saiu: corpo.saiu, agora });
    await registrar(redis, {
      quem: usuario.email, acao: 'reel-confirmar', detalhe: `${atual.titulo}${corpo.saiu ? ': saiu' : ': não saiu'}`, ipHash,
    }, agora);
    return { status: 200, corpo: { ok: true, naFila: !corpo.saiu && atual.ativo && atual.data >= primeiroDiaDisponivel(agora) } };
  }
  conferirBloqueio(estado);
  const resposta = await comReelReservado(redis, id, agora, async () => {
    // De novo, já com a reserva: o robô pode ter publicado entre a primeira leitura e agora.
    conferirBloqueio(await lerSituacao());
    return alterar(ctx, id);
  });
  if (!resposta) throw new ErroHttp(409, MSG_OCUPADO);
  return resposta;
}
