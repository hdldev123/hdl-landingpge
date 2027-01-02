// Vídeo do Reel no navegador: leitura da duração e do tamanho, e envio direto à loja de arquivos (Vercel Blob).
import { TIPOS_VIDEO, problemaDoVideo } from '../cms/reels.js';
import { enviar, mensagemDe } from './api.js';

const ESPERA_LEITURA_MS = 20000;
const GRANDE_BYTES = 20 * 1024 * 1024;

/** O Windows nem sempre informa o tipo do .mov: nesse caso vale a extensão. */
export function tipoDoVideo({ type = '', name = '' }) {
  if (Object.hasOwn(TIPOS_VIDEO, type)) return type;
  const extensao = name.split('.').pop().toLowerCase();
  return Object.keys(TIPOS_VIDEO).find((t) => !type && TIPOS_VIDEO[t] === extensao) || type;
}

/** O Instagram mostra Reels em 9:16; fora disso, sobra faixa nas bordas. */
export const estaEmPe = ({ largura, altura }) => Math.abs(largura / altura - 9 / 16) < 0.02;

function lerMedidas(url) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const falhar = () => reject(new Error('O navegador não conseguiu abrir este vídeo. Exporte em MP4 (H.264) e tente de novo.'));
    const prazo = setTimeout(falhar, ESPERA_LEITURA_MS);
    video.preload = 'metadata';
    video.onerror = () => { clearTimeout(prazo); falhar(); };
    video.onloadedmetadata = () => {
      clearTimeout(prazo);
      resolve({ duracao: video.duration, largura: video.videoWidth, altura: video.videoHeight });
    };
    video.src = url;
  });
}

/** Confere o arquivo escolhido. Devolve { arquivo, url, tipo, tamanho, duracao, largura, altura } ou lança o motivo. */
export async function prepararVideo(arquivo) {
  const base = { tipo: tipoDoVideo(arquivo), tamanho: arquivo.size };
  // Tipo e tamanho antes de abrir: a duração e a largura aqui são só para passar nessa primeira conferência.
  const antes = problemaDoVideo({ ...base, duracao: 10, largura: 1080 });
  if (antes) throw new Error(antes);
  const url = URL.createObjectURL(arquivo);
  try {
    const video = { ...base, ...await lerMedidas(url) };
    const problema = problemaDoVideo(video);
    if (problema) throw new Error(problema);
    return { arquivo, url, ...video };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Envia o vídeo e devolve o que a API precisa para salvar o Reel. Lança Error com mensagem para a pessoa. */
export async function enviarVideo({ arquivo, tipo, tamanho, duracao, largura, altura }, aoProgresso, { pedir = enviar, loja = () => import('@vercel/blob/client') } = {}) {
  const r = await pedir('reels-envio', { tipo });
  if (!r.ok) throw new Error(mensagemDe(r, 'Não foi possível iniciar o envio do vídeo.'));
  const { caminho, token, acesso } = r.dados;
  const { put } = await loja();
  const mandar = (access) => put(caminho, arquivo, {
    access, token, contentType: tipo, multipart: tamanho > GRANDE_BYTES, onUploadProgress: ({ percentage }) => aoProgresso(Math.round(percentage)),
  });
  try {
    await mandar(acesso);
  } catch (e) {
    // A loja só aceita um dos dois acessos, e o servidor pode ter indicado o errado.
    if (!/private|public|access/i.test(e?.message || '')) throw new Error('O envio do vídeo falhou. Confira a conexão e tente de novo.');
    aoProgresso(0);
    try {
      await mandar(acesso === 'private' ? 'public' : 'private');
    } catch {
      throw new Error('A loja de arquivos recusou o vídeo. Tente de novo; se continuar, confira o Vercel Blob do projeto.');
    }
  }
  return {
    pathname: caminho, tipo, tamanho, duracao, largura, altura,
  };
}
