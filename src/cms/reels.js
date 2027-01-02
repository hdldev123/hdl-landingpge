// Reels próprios da HDL (vídeo pronto, feito pela equipe): sugestões, situação e validação.
// Compartilhado entre o painel (tela "Reels") e a API. A gravação fica em api/_lib/caderno/reels.js.
// Os Reels montados a partir das notícias são outra coisa: ver scripts/caderno/instagram-reel.mjs.
import { gerarId } from './datas.js';

// hora: a última rodada do dia é a das 23h, então 22h garante ao menos uma nova tentativa.
// legenda, hashtags e mencoes: limites da API do Instagram. duracao e largura: limites do Reel.
export const LIMITES_REELS = Object.freeze({
  itens: 100, id: 60, titulo: 80, legenda: 2200, hashtags: 30, mencoes: 20, hora: 22,
  bytes: 100 * 1024 * 1024, duracaoMin: 3, duracaoMax: 900, largura: 1920,
});

/** Tipo do vídeo → extensão do arquivo. */
export const TIPOS_VIDEO = Object.freeze({ 'video/mp4': 'mp4', 'video/quicktime': 'mov' });

const ASSINATURA = 'A HDL faz sites, apps e sistemas sob medida em Cataguases/MG.';

const sugestao = (id, titulo, data, paragrafos, hashtags) => ({
  id, titulo, legenda: [...paragrafos, ASSINATURA, hashtags].join('\n\n'), video: null, capaMs: 1500, data, hora: 19, ativo: false,
});

// Lista inicial, como rascunho e sem vídeo: nenhum sai sem alguém da HDL enviar o arquivo, revisar a
// legenda e ligar. O primeiro da série, o do 9º número do CPF, já foi publicado pelo app e não entra
// aqui. Fontes dos números: scripts/caderno/INSTAGRAM.md.
export const SUGESTOES_REELS = Object.freeze([
  sugestao('fechar-apps-bateria', 'Para de fazer isso com o seu celular', '2027-01-05', [
    'Arrastar todos os apps para cima não economiza bateria.',
    'Em 2016, o chefe de software da Apple respondeu "não e não" para essa pergunta. O chefe do Android disse que fechar tudo pode até piorar um pouquinho, porque o celular precisa abrir o app do zero depois.',
    'Feche só o app que travou ou que está gastando bateria à toa.',
    'Mande para aquela pessoa que vive arrastando tudo para cima.',
  ], '#celular #bateria #dicasdetecnologia #tecnologia #cataguases'),
  sugestao('senha-132-anos', 'Sua senha cai em 132 anos ou em 3 segundos?', '2027-01-07', [
    'Duas senhas de 8 caracteres. Uma resiste 132 anos. A outra cai em segundos.',
    'A diferença não é só misturar letra, número e símbolo: a senha precisa ser sorteada. Nome com ano de nascimento, ou senha que já vazou, cai quase na hora.',
    'O que fazer hoje:\n• uma senha diferente em cada site\n• um gerenciador de senhas para lembrar por você\n• verificação em duas etapas ligada',
    'Mande para quem usa a mesma senha em tudo.',
    'Fonte: Hive Systems, tabela de 2026.',
  ], '#segurancadigital #senha #dicasdetecnologia #tecnologia #cataguases'),
  sugestao('carregador-apollo-11', 'Seu carregador pode ser mais potente que o computador que foi à Lua', '2027-01-12', [
    'O chip de um carregador USB-C roda a 48 MHz. O computador que levou a Apollo 11 à Lua rodava a cerca de 1 MHz.',
    'E ele quase parou na hora do pouso. No alarme 1202, o programa largou o que não importava, reiniciou e continuou.',
    'Potência ajuda. Programa bem feito é que pousa.',
    'Mande para quem troca de celular todo ano.',
    'Comparação de Forrest Heller (2020) com um carregador da Anker.',
  ], '#apollo11 #curiosidades #tecnologia #programacao #cataguases'),
  sugestao('recaptcha-google', 'Você já trabalhou de graça para o Google', '2027-01-14', [
    'Lembra daquelas duas palavras tortas que o site pedia para você digitar? Uma era o teste. A outra era um pedaço de texto antigo que o computador não conseguia ler.',
    'Assim, gente do mundo todo ajudou a digitar 13 milhões de artigos do New York Times. Em 2009, o Google comprou a ideia. Depois vieram os números de casa e os semáforos.',
    'Quem precisa aprender a enxergar semáforo? Comente aqui.',
  ], '#google #recaptcha #curiosidades #tecnologia #cataguases'),
]);

/* ---------- Situação ---------- */

/** Passado esse tempo sem resposta, a publicação precisa ser conferida no app. */
const ESPERA_PUBLICACAO_MS = 20 * 60 * 1000;

/**
 * Em que pé está o Reel. `marca`, `trava` e `falha` são os registros do publicador no Redis.
 * publicado: no ar. conferir: a Meta não confirmou e alguém precisa olhar o app. publicando: saindo agora.
 * falhou: a última tentativa deu erro. passou: o dia acabou sem publicar.
 */
export function situacaoDoReel(item, { marca, trava, falha, hoje, agora }) {
  if (marca) return 'publicado';
  // 'editando' é alguém salvando no painel, por segundos: não muda a situação.
  if (trava && trava.fase !== 'editando') {
    const parada = new Date(agora).getTime() - Date.parse(trava.em) > ESPERA_PUBLICACAO_MS;
    return trava.fase === 'conferir' || (trava.fase === 'publicando' && parada) ? 'conferir' : 'publicando';
  }
  if (!item.ativo) return item.video ? 'rascunho' : 'sem-video';
  if (falha) return 'falhou';
  return item.data < hoje ? 'passou' : 'agendado';
}

/* ---------- Validação ---------- */

const RE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Só os caminhos criados pela rota reels-envio: o painel nunca aponta para outro arquivo da loja. */
export const RE_CAMINHO_VIDEO = /^cms\/reels\/[a-z0-9-]{1,80}\.(?:mp4|mov)$/;
const TEM_LETRA = /[A-Za-z0-9À-ÖØ-öø-ÿ]/;
const inteiro = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** Identificador do Reel. O fim muda sempre, para um Reel novo não herdar a marca de um excluído. */
export const gerarIdReel = (titulo, agora = Date.now()) => `${gerarId(titulo)}-${new Date(agora).getTime().toString(36)}`;

export const contarHashtags = (texto) => (String(texto).match(/#[\p{L}\p{N}_]+/gu) || []).length;
const contarMencoes = (texto) => (String(texto).match(/@[\w.]+/g) || []).length;

const dataValida = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Motivo para recusar o vídeo, ou null. `v`: { tipo, tamanho, duracao, largura }. */
export function problemaDoVideo({ tipo, tamanho, duracao, largura }) {
  if (!Object.hasOwn(TIPOS_VIDEO, tipo)) return 'Use um vídeo MP4 ou MOV.';
  if (!(tamanho > 0)) return 'O arquivo está vazio.';
  if (tamanho > LIMITES_REELS.bytes) return 'O vídeo passa de 100 MB. Exporte em 1080 × 1920 com qualidade menor.';
  if (!(duracao >= LIMITES_REELS.duracaoMin && duracao <= LIMITES_REELS.duracaoMax)) return 'O Instagram aceita Reels de 3 segundos a 15 minutos.';
  if (!(largura > 0 && largura <= LIMITES_REELS.largura)) return 'O vídeo é largo demais para Reel. Exporte em 1080 × 1920.';
  return null;
}

function validarVideo(v, erros) {
  if (v == null) return null;
  const problema = typeof v !== 'object' || typeof v.pathname !== 'string' || !RE_CAMINHO_VIDEO.test(v.pathname) ? 'Vídeo inválido. Envie o arquivo de novo.' : problemaDoVideo(v);
  if (problema) {
    erros.push({ campo: 'video', mensagem: problema });
    return null;
  }
  return {
    pathname: v.pathname, tipo: v.tipo, tamanho: v.tamanho, duracao: v.duracao, largura: v.largura, altura: Number(v.altura) || 0, ...(typeof v.url === 'string' ? { url: v.url } : {}), ...(v.acesso === 'privado' ? { acesso: 'privado' } : {}),
  };
}

/**
 * Valida um Reel. Rascunho pode ficar incompleto; ligado, precisa de vídeo, legenda e data.
 * Com `hoje`, a data de um Reel ligado também não pode ter passado (só ao salvar, não ao ler).
 * @returns { ok, erros: [{campo, mensagem}], item }
 */
export function validarReel(entrada, { hoje } = {}) {
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const erros = [];
  const erro = (campo, mensagem) => erros.push({ campo, mensagem });
  const ativo = e.ativo === true;
  if (typeof e.ativo !== 'boolean') erro('ativo', 'Use verdadeiro ou falso.');
  if (typeof e.id !== 'string' || e.id.length > LIMITES_REELS.id || !RE_ID.test(e.id)) erro('id', 'Identificador inválido.');

  const titulo = typeof e.titulo === 'string' ? e.titulo.replace(/\s+/g, ' ').trim() : '';
  if (!TEM_LETRA.test(titulo)) erro('titulo', 'Preencha o título.');
  if (titulo.length > LIMITES_REELS.titulo) erro('titulo', `Use até ${LIMITES_REELS.titulo} caracteres.`);

  const legenda = typeof e.legenda === 'string' ? e.legenda.replace(/\r\n?/g, '\n').trim() : '';
  if (ativo && !legenda) erro('legenda', 'Escreva a legenda antes de ligar o Reel.');
  if (legenda.length > LIMITES_REELS.legenda) erro('legenda', `Use até ${LIMITES_REELS.legenda} caracteres.`);
  if (contarHashtags(legenda) > LIMITES_REELS.hashtags) erro('legenda', `O Instagram aceita até ${LIMITES_REELS.hashtags} hashtags.`);
  if (contarMencoes(legenda) > LIMITES_REELS.mencoes) erro('legenda', `O Instagram aceita até ${LIMITES_REELS.mencoes} menções com @.`);

  const video = validarVideo(e.video, erros);
  if (ativo && e.video == null) erro('video', 'Envie o vídeo antes de ligar o Reel.');

  const capaMs = e.capaMs ?? 0;
  if (!inteiro(capaMs, 0, LIMITES_REELS.duracaoMax * 1000) || (video && capaMs > video.duracao * 1000)) erro('capaMs', 'Escolha um momento que exista no vídeo.');

  const data = e.data ?? '';
  if (data !== '' && !dataValida(data)) erro('data', 'Escolha uma data válida.');
  else if (ativo && !data) erro('data', 'Escolha o dia antes de ligar o Reel.');
  else if (ativo && hoje && data < hoje) erro('data', 'Não dá mais tempo de publicar neste dia. Escolha outro.');
  if (!inteiro(e.hora, 0, LIMITES_REELS.hora)) erro('hora', `Hora inválida (use de 0 a ${LIMITES_REELS.hora}).`);

  return {
    ok: erros.length === 0,
    erros,
    item: {
      id: e.id, titulo, legenda, video, capaMs, data, hora: e.hora, ativo,
    },
  };
}
