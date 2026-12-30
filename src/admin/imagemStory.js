// Prepara, no navegador, a imagem importada para uma data comemorativa: vira um JPEG de 1080x1920, o
// formato do story. Assim fotos grandes do celular cabem no limite de envio, a orientação sai certa e
// os metadados do arquivo (como o local da foto) não vão para a internet.

export const STORY = Object.freeze({ largura: 1080, altura: 1920 });
/** Enquadramentos: o que fazer quando a imagem não tem a proporção do story. */
export const ENQUADRAMENTOS = Object.freeze({
  preencher: 'Preencher a tela',
  inteira: 'Mostrar inteira',
});

const MAX_ARQUIVO = 30 * 1024 * 1024;
const MAX_ENVIO = 4 * 1024 * 1024;
const QUALIDADES = [0.92, 0.84, 0.72, 0.6];

/** Mensagem de erro para um arquivo que nem vale a pena abrir, ou null. */
export function problemaDoArquivo(arquivo) {
  if (!arquivo) return 'Nenhum arquivo selecionado.';
  if (!/^image\//.test(arquivo.type) || arquivo.type === 'image/svg+xml') return 'Escolha uma imagem JPEG, PNG ou WebP.';
  if (arquivo.size > MAX_ARQUIVO) return 'A imagem passa de 30 MB. Escolha uma menor.';
  return null;
}

/** Posição e tamanho da imagem no story, centralizada. `escala` acima de 1 é ampliação. */
export function encaixar(largura, altura, modo, caixa = STORY) {
  const escalas = [caixa.largura / largura, caixa.altura / altura];
  const escala = modo === 'inteira' ? Math.min(...escalas) : Math.max(...escalas);
  const [w, h] = [largura * escala, altura * escala];
  return { x: (caixa.largura - w) / 2, y: (caixa.altura - h) / 2, largura: w, altura: h, escala };
}

function tela({ largura, altura }) {
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function desenhar(ctx, imagem, modo, caixa) {
  const e = encaixar(imagem.width, imagem.height, modo, caixa);
  ctx.drawImage(imagem, e.x, e.y, e.largura, e.altura);
  return e;
}

const emJpeg = (canvas, qualidade) => new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', qualidade); });

/**
 * @returns { arquivo: File JPEG 1080x1920, pequena: boolean } — `pequena` avisa que a imagem foi muito
 * ampliada e pode sair borrada. Lança Error com mensagem para a pessoa se não conseguir abrir.
 */
export async function prepararImagemStory(original, modo) {
  let imagem;
  try {
    imagem = await createImageBitmap(original);
  } catch {
    throw new Error('Não foi possível abrir esta imagem. Use um arquivo JPEG, PNG ou WebP.');
  }
  try {
    const { canvas, ctx } = tela(STORY);
    ctx.fillStyle = '#FFFFFF'; // imagem com transparência
    ctx.fillRect(0, 0, STORY.largura, STORY.altura);
    if (modo === 'inteira') {
      // Fundo com a própria imagem desfocada: reduzir e ampliar desfoca em qualquer navegador.
      const mini = tela({ largura: 27, altura: 48 });
      mini.ctx.fillStyle = '#FFFFFF';
      mini.ctx.fillRect(0, 0, 27, 48);
      desenhar(mini.ctx, imagem, 'preencher', { largura: 27, altura: 48 });
      ctx.drawImage(mini.canvas, 0, 0, STORY.largura, STORY.altura);
      ctx.fillStyle = 'rgba(12, 9, 2, 0.35)';
      ctx.fillRect(0, 0, STORY.largura, STORY.altura);
    }
    const { escala } = desenhar(ctx, imagem, modo, STORY);
    for (const qualidade of QUALIDADES) {
      const blob = await emJpeg(canvas, qualidade);
      if (blob && blob.size <= MAX_ENVIO) {
        // Nome fixo: o original pode ter o nome de alguém e iria para o endereço público da imagem.
        return { arquivo: new File([blob], 'story.jpg', { type: 'image/jpeg' }), pequena: escala > 1.6 };
      }
    }
    throw new Error('Não foi possível preparar esta imagem. Tente outro arquivo.');
  } finally {
    imagem.close?.();
  }
}
