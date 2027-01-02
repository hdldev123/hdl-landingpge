// Publica no Instagram os Reels próprios agendados para agora (CMS > Reels).
// Roda no GitHub Actions (caderno-instagram.yml com formato=reel-autoral), disparado de hora em hora
// pelo agendador da Vercel enquanto houver Reel ligado, na hora e ainda não publicado.
// Uso: node scripts/caderno/instagram-reels.mjs [--dry-run]
import {
  mkdir, mkdtemp, readFile, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  abrirSessao, aviso, normalizarSite, tratarErroPublicacao,
} from './instagram.mjs';
import { executarProcesso } from './instagram-reel.mjs';
import { lerConfig } from '../../api/_lib/caderno/agenda.js';
import {
  chaveReelFalha, chaveReelPublicado, chaveReelTrava, liberarVideo, reelSeAindaVale, reelsPendentes,
} from '../../api/_lib/caderno/reels.js';
import { acompanharLog, encerrar } from './encerrar.mjs';

const TRAVA_SEGUNDOS = 1800;
const FALHA_SEGUNDOS = 7 * 24 * 3600;
const TIMEOUT_VIDEO_MS = 120000;
const ESPERA_RESERVA_MS = 5000;
// 190: token recusado. 9007: a mídia ainda não foi liberada. Nos dois, a Meta nem começa a publicar.
const RECUSA_ANTES_DE_PUBLICAR = [190, 9007];
const SAIDA_DRY_RUN = 'instagram-preview';
const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Deixa o vídeo pronto para o envio, sem recomprimir: índice no começo do arquivo, como o Instagram pede, e
 * só imagem e som. Os dados que o celular grava junto, como o lugar da filmagem, ficam de fora.
 * Se não der, segue o original: é o mesmo arquivo que a pessoa enviaria pelo app.
 */
async function prepararVideo(video, { executar, env }) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'reel-'));
  try {
    const [entrada, saida] = [path.join(pasta, 'entrada.mp4'), path.join(pasta, 'saida.mp4')];
    await writeFile(entrada, video);
    await executar('ffmpeg', ['-y', '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-c', 'copy', '-movflags', '+faststart', saida]);
    return await readFile(saida);
  } catch (e) {
    await aviso(`AVISO: não foi possível ajustar o vídeo antes do envio (${e?.message || e}). Seguindo com o arquivo original.`, env);
    return video;
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}

async function baixarVideo(item, { site, redis, fetchFn }) {
  const codigo = await liberarVideo(redis, item.id);
  // O código vai só para o site: o fetch tira este cabeçalho ao seguir para a loja de arquivos.
  const r = await fetchFn(`${site}/api/caderno/ig/${item.id}.reel.mp4`, { headers: { Authorization: `Bearer ${codigo}` }, signal: AbortSignal.timeout(TIMEOUT_VIDEO_MS) });
  if (!r.ok) throw new Error(`o vídeo não está acessível (${r.status})`);
  const video = Buffer.from(await r.arrayBuffer());
  if (video.length !== item.video.tamanho) throw new Error('o vídeo chegou incompleto');
  return video;
}

const gravarFalha = (redis, id, em, mensagem) => redis.set(chaveReelFalha(id), JSON.stringify({ em, mensagem: String(mensagem).slice(0, 300) }), { ex: FALHA_SEGUNDOS });

/** O Reel como está agora no painel, ou null se alguém o desligou, mudou de dia, marcou como publicado ou desligou o Instagram. */
async function conferirReel({ redis, relogio }, id) {
  if (!(await lerConfig(redis)).instagram.ativo) return null;
  return reelSeAindaVale(redis, id, new Date(relogio()));
}

/**
 * A Meta recusou o pedido de publicação: dá para garantir que o Reel não saiu? Ela às vezes responde erro
 * depois de publicar, então só vale com um código que recusa antes, ou com o container ainda por publicar.
 */
async function certezaQueNaoSaiu(cliente, containerId, e) {
  if (!(e?.status >= 400 && e.status < 500)) return false;
  if (RECUSA_ANTES_DE_PUBLICAR.includes(e.codigo)) return true;
  const r = await cliente.statusContainer(containerId).catch(() => null);
  return ['FINISHED', 'ERROR', 'EXPIRED'].includes(r?.status_code);
}

/** Reserva o Reel para esta execução. Se alguém estiver salvando no painel, espera: são segundos. */
async function reservar(gravarTrava, esperar) {
  for (let i = 0; i < 4; i += 1) {
    if (i) await esperar(ESPERA_RESERVA_MS);
    if (await gravarTrava('preparando', { nx: true, ex: TRAVA_SEGUNDOS })) return true;
  }
  return false;
}

/** Publica um Reel. Devolve o código de saída (1 = falhou; a próxima hora tenta de novo). */
async function publicarReel(ctx, ig, { id: reelId, titulo }) {
  const { redis, env, esperar } = ctx;
  const trava = chaveReelTrava(reelId);
  const agoraIso = () => new Date(ctx.relogio()).toISOString();
  const gravarTrava = (fase, op) => redis.set(trava, JSON.stringify({ fase, em: agoraIso() }), op);
  if (!(await reservar(gravarTrava, esperar))) {
    await aviso(`Instagram: o Reel "${titulo}" está sendo publicado por outra execução.`, env);
    return 0;
  }
  const desistir = async () => {
    await redis.del(trava);
    await aviso(`Instagram: o Reel "${titulo}" mudou no painel e não sai nesta rodada.`, env);
    return 0;
  };
  let incerto = false; // o pedido de publicação saiu daqui e a Meta não deu certeza
  let mediaId = null;
  try {
    // A lista foi lida antes do Reel anterior, que leva minutos: vale o que está no painel agora.
    const item = await conferirReel(ctx, reelId);
    if (!item) return await desistir();
    const video = await prepararVideo(await baixarVideo(item, ctx), ctx);
    let link = null;
    mediaId = await ig.executar(async (cliente) => {
      incerto = false;
      const { id, uri } = await cliente.criarReel({ legenda: item.legenda, capaMs: item.capaMs, noFeed: true });
      await cliente.enviarVideo(id, video, uri);
      await cliente.aguardarContainer(id, { esperar, tentativas: 60, intervaloMs: 5000 });
      if (!(await conferirReel(ctx, reelId))) return null;
      // Sem prazo: daqui em diante só a marca ou a resposta de alguém no painel libera este Reel.
      await gravarTrava('publicando');
      incerto = true;
      let novo;
      try {
        novo = await cliente.publicar(id, { esperar });
      } catch (e) {
        incerto = !(await certezaQueNaoSaiu(cliente, id, e));
        throw e;
      }
      link = await cliente.buscarLink(novo).catch(() => null);
      return novo;
    });
    if (!mediaId) return await desistir();
    await redis.set(chaveReelPublicado(reelId), JSON.stringify({ mediaId, publicadoEm: agoraIso(), permalink: link }));
    await redis.del(trava).catch(() => {});
    await redis.del(chaveReelFalha(reelId)).catch(() => {});
    await aviso(`Instagram: Reel "${titulo}" publicado. mediaId: ${mediaId}${link ? ` ${link}` : ''}`, env);
    return 0;
  } catch (e) {
    if (mediaId) {
      console.error(`ERRO: o Reel "${titulo}" saiu, mas o registro não foi gravado (${e?.message || e}). Responda no painel, em Reels, que ele saiu.`);
      return 1;
    }
    if (incerto) await gravarTrava('conferir').catch(() => {});
    else {
      await gravarFalha(redis, reelId, agoraIso(), e?.mensagem || e?.message || e).catch(() => {});
      await redis.del(trava).catch(() => {}); // senão, expira sozinha
    }
    const codigo = await tratarErroPublicacao(e, env);
    // Por último: o alerta do monitoramento usa a última linha de erro, e esta diz o que fazer.
    if (!incerto) return codigo;
    console.error(`ERRO: a Meta não confirmou o Reel "${titulo}". Confira no app e responda no painel, em Reels, se ele saiu.`);
    return 1;
  }
}

export async function executarReels({
  instagram, redis, env = process.env, agora = new Date(), relogio = Date.now, fetchFn = fetch, esperar = dormir, executar = executarProcesso, dryRun = false,
} = {}) {
  if (!redis) {
    console.error('ERRO: Redis (UPSTASH_REDIS_REST_URL/TOKEN) não configurado. Nada será publicado.');
    return 1;
  }
  const pendentes = await reelsPendentes(redis, agora);
  if (!pendentes.length) {
    await aviso('Instagram: nenhum Reel próprio para agora. Nada a fazer.', env);
    return 0;
  }
  const titulos = pendentes.map((i) => `- ${i.titulo}`).join('\n');
  const ctx = {
    instagram, redis, env, agora, relogio, fetchFn, esperar, executar, site: normalizarSite(env),
  };
  if (dryRun) {
    await mkdir(SAIDA_DRY_RUN, { recursive: true });
    for (const i of pendentes) {
      // O artifact do GitHub é público: o vídeo passa por todo o preparo, mas só a legenda fica guardada.
      await prepararVideo(await baixarVideo(i, ctx), ctx);
      await writeFile(path.join(SAIDA_DRY_RUN, `${i.id}.txt`), i.legenda);
    }
    await aviso(`Instagram (dry-run): Reels que sairiam agora, com o vídeo conferido e a legenda em ${SAIDA_DRY_RUN}:\n${titulos}`, env);
    return 0;
  }
  // O motivo aparece no painel: sem ele, o Reel ficaria "Agendado" e o dia passaria sem explicação.
  const explicar = async (mensagem) => { for (const i of pendentes) await gravarFalha(redis, i.id, new Date(relogio()).toISOString(), mensagem); };
  if (env.INSTAGRAM_ATIVO !== 'true') {
    await explicar('O Instagram está desligado nas variáveis do GitHub (INSTAGRAM_ATIVO).');
    await aviso(`Instagram desligado nas variáveis do GitHub (INSTAGRAM_ATIVO). Reels que sairiam agora:\n${titulos}`, env);
    return 0;
  }
  if (!(await lerConfig(redis)).instagram.ativo) {
    await aviso('Instagram: postagem desativada no CMS (Agendamentos). Nada publicado nesta rodada.', env);
    return 0;
  }
  const ig = await abrirSessao(ctx);
  if (!ig) {
    await explicar('Falta a chave do Instagram nos segredos do GitHub (INSTAGRAM_ACCESS_TOKEN).');
    return 1;
  }
  let codigo = 0;
  for (const item of pendentes) codigo = Math.max(codigo, await publicarReel(ctx, ig, item));
  return codigo;
}

async function main() {
  const { obterRedis } = await import('../../api/_lib/redis.js');
  return executarReels({ redis: obterRedis(process.env), dryRun: process.argv.includes('--dry-run') });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  acompanharLog();
  main().then(
    (codigo) => encerrar('instagram-reels', codigo),
    (e) => {
      console.error('Falha inesperada:', e?.message || e);
      return encerrar('instagram-reels', 1, e);
    },
  );
}
