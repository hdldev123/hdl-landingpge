// Reels próprios no Redis: editados no CMS e lidos pelo agendador da Vercel, pela rota do vídeo
// (/api/caderno/ig/{id}.reel.mp4) e pelo publicador (scripts/caderno/instagram-reels.mjs).
// As regras ficam em src/cms/reels.js, compartilhadas com o painel.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { hojeBrt } from '../../../src/cms/datas.js';
import {
  LIMITES_REELS, SUGESTOES_REELS, gerarIdReel, validarReel,
} from '../../../src/cms/reels.js';
import { horaBrt } from './agenda.js';

export const CHAVE_REELS = 'caderno:instagram:reels';
/** Marca de Reel publicado: { mediaId, publicadoEm, permalink }. Com ela, o Reel nunca sai de novo. */
export const chaveReelPublicado = (id) => `caderno:instagram:reel-autoral:${id}`;
/**
 * Trava do Reel: { fase: 'preparando' | 'publicando' | 'conferir', em }, do robô, ou { fase: 'editando', em, dono },
 * do painel. É uma só para os dois: assim ninguém muda um Reel que está saindo, nem o robô publica um que está mudando.
 */
export const chaveReelTrava = (id) => `${chaveReelPublicado(id)}:trava`;
/** Erro da última tentativa: { em, mensagem }. */
export const chaveReelFalha = (id) => `${chaveReelPublicado(id)}:falha`;
/** Código de uso curto com que o robô pede o vídeo à rota pública. */
export const chaveReelAcesso = (id) => `${chaveReelPublicado(id)}:acesso`;
/** Posts de Reels excluídos do painel: sem isto, voltariam à lista como publicados direto no app. */
export const CHAVE_REELS_OCULTOS = 'caderno:instagram:reels:ocultos';
const EDICAO_SEGUNDOS = 60;
const ACESSO_SEGUNDOS = 600;
/** Última rodada do agendador no dia. Depois dela, o que está marcado para hoje não sai mais. */
const ULTIMA_RODADA = 23;

const objeto = (v) => (typeof v === 'string' ? JSON.parse(v) : v) || null;

/** O que está gravado, sem validar: quem salva parte daqui, para não apagar item que deixou de ser válido. */
export async function lerGravados(redis) {
  const bruto = redis ? await redis.get(CHAVE_REELS) : null;
  if (bruto == null) return SUGESTOES_REELS.map((s) => ({ ...s }));
  const salvo = objeto(bruto);
  if (!Array.isArray(salvo?.itens)) throw new Error('Reels: conteúdo inválido no Redis.');
  return salvo.itens;
}

/** Lista de Reels válidos. Erro de leitura é lançado: seguir com as sugestões apagaria o que a equipe cadastrou. */
export async function lerReels(redis) {
  return (await lerGravados(redis)).map((r) => validarReel(r)).filter((v) => v.ok).map((v) => v.item);
}

const gravar = (redis, itens) => redis.set(CHAVE_REELS, JSON.stringify({ itens }));
const invalido = (campo, mensagem) => Object.assign(new Error('Reel inválido.'), { erros: [{ campo, mensagem }] });

/** Primeiro dia em que um Reel ainda pode sair: hoje ou, depois da última rodada, amanhã. */
export function primeiroDiaDisponivel(agora = Date.now()) {
  const passou = horaBrt(new Date(agora)) >= ULTIMA_RODADA;
  return hojeBrt(passou ? new Date(agora).getTime() + 3600 * 1000 : agora);
}

/** Faz `fn` com o Reel reservado para o painel. Devolve null se ele já estiver reservado pelo robô ou por outra pessoa. */
export async function comReelReservado(redis, id, agora, fn) {
  const trava = chaveReelTrava(id);
  const dono = `p${randomBytes(8).toString('hex')}`;
  if (!(await redis.set(trava, JSON.stringify({ fase: 'editando', em: new Date(agora).toISOString(), dono }), { nx: true, ex: EDICAO_SEGUNDOS }))) return null;
  try {
    return await fn();
  } finally {
    // Se o prazo venceu no meio, a trava pode já ser do robô. Se falhar, expira sozinha.
    try {
      if (objeto(await redis.get(trava))?.dono === dono) await redis.del(trava);
    } catch { /* expira em um minuto */ }
  }
}

/** Atualiza o Reel de mesmo id ou, sem id, cria um novo. Lança Error com `.erros` se inválido. */
export async function salvarReel(redis, entrada, agora = Date.now()) {
  const itens = await lerGravados(redis);
  const novo = !entrada?.id;
  const { ok, erros, item } = validarReel(novo ? { ...entrada, id: gerarIdReel(entrada?.titulo, agora) } : entrada, { hoje: primeiroDiaDisponivel(agora) });
  if (!ok) throw Object.assign(new Error('Reel inválido.'), { erros });
  const n = itens.findIndex((i) => i.id === item.id);
  if (n < 0 && !novo) throw invalido('', 'Este Reel não existe mais. Recarregue a página.');
  if (n >= 0) itens[n] = item;
  else if (itens.length >= LIMITES_REELS.itens) throw invalido('', `No máximo ${LIMITES_REELS.itens} Reels. Exclua os antigos.`);
  else itens.push(item);
  await gravar(redis, itens);
  return item;
}

/**
 * Remove um Reel da lista. Devolve o item removido, ou null se não existir. A marca de publicado fica de
 * propósito: se uma gravação simultânea trouxer o item de volta, ele não sai de novo.
 */
export async function excluirReel(redis, id) {
  const itens = await lerGravados(redis);
  const item = itens.find((i) => i.id === id);
  if (!item) return null;
  await gravar(redis, itens.filter((i) => i.id !== id));
  await redis.del(chaveReelFalha(id));
  return item;
}

/** Reels ligados de hoje cujo horário já chegou. Quem já saiu é conferido pela marca no Redis. */
export function reelsDoMomento(itens, agora = new Date()) {
  const hoje = hojeBrt(agora);
  const hora = horaBrt(agora);
  return itens.filter((i) => i.ativo && i.data === hoje && hora >= i.hora);
}

/** O Reel já saiu, está saindo ou espera conferência? Alguém editando no painel não conta: são segundos. */
async function foraDaFila(redis, id) {
  if (await redis.get(chaveReelPublicado(id))) return true;
  const trava = objeto(await redis.get(chaveReelTrava(id)));
  return Boolean(trava) && trava.fase !== 'editando';
}

/** Reels que precisam sair agora. Quem espera conferência da equipe fica de fora. Sem Redis, nenhum. */
export async function reelsPendentes(redis, agora = new Date()) {
  if (!redis) return [];
  const saida = [];
  for (const item of reelsDoMomento(await lerReels(redis), agora)) {
    if (!(await foraDaFila(redis, item.id))) saida.push(item);
  }
  return saida;
}

/** O Reel como está agora, se ainda deve sair: ligado, no dia, na hora e sem marca. Senão, null. */
export async function reelSeAindaVale(redis, id, agora) {
  if (await redis.get(chaveReelPublicado(id))) return null;
  return reelsDoMomento(await lerReels(redis), agora).find((i) => i.id === id) || null;
}

/** Cria o código que libera o vídeo na rota pública, só para o robô e por poucos minutos. */
export async function liberarVideo(redis, id) {
  const codigo = `r${randomBytes(24).toString('hex')}`;
  await redis.set(chaveReelAcesso(id), codigo, { ex: ACESSO_SEGUNDOS });
  return codigo;
}

export async function videoLiberado(redis, id, autorizacao) {
  const codigo = await redis.get(chaveReelAcesso(id));
  if (typeof codigo !== 'string' || !codigo) return false;
  const [recebido, esperado] = [Buffer.from(String(autorizacao ?? '')), Buffer.from(`Bearer ${codigo}`)];
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

/** Endereço do vídeo para baixar ou assistir. Na loja privada, um link assinado que vale uma hora. */
export async function urlDoVideo(video, { env, blob, agora = Date.now() }) {
  if (video.acesso !== 'privado') return video.url;
  const { issueSignedToken, presignUrl } = await blob();
  const { pathname } = video;
  const validUntil = new Date(agora).getTime() + 3600 * 1000;
  const assinatura = await issueSignedToken({
    pathname, operations: ['get'], validUntil, token: env.BLOB_READ_WRITE_TOKEN,
  });
  const { presignedUrl } = await presignUrl(assinatura, {
    operation: 'get', access: 'private', pathname, validUntil,
  });
  return presignedUrl;
}
