// Formatação do título e da mensagem das datas comemorativas. O texto é gravado com sinais simples:
// **negrito**, *cor de destaque* e ***os dois***. Compartilhado entre o editor do painel, a validação
// e o gerador da arte.

// Dentro dos sinais, o texto não começa nem termina com espaço: "2 * 3 * 4" continua como está.
const MIOLO = '([^*\\s](?:[^*]*[^*\\s])?)';
const RE = new RegExp(`\\*\\*\\*${MIOLO}\\*\\*\\*(?!\\*)|\\*\\*${MIOLO}\\*\\*(?!\\*)|\\*${MIOLO}\\*(?!\\*)|\\*+|[^*]+`, 'g');

const igual = (a, b) => a.negrito === b.negrito && a.cor === b.cor;

/** Junta trechos vizinhos com a mesma formatação. */
function juntar(trechos) {
  const saida = [];
  for (const t of trechos) {
    const ultimo = saida.at(-1);
    if (!t.texto) continue;
    if (ultimo && igual(ultimo, t)) ultimo.texto += t.texto;
    else saida.push({ texto: t.texto, negrito: Boolean(t.negrito), cor: Boolean(t.cor) });
  }
  return saida;
}

/** "Feliz **Natal**" → [{ texto, negrito, cor }]. Sinal sem par fica no texto. */
export function lerTexto(marcado) {
  return juntar([...String(marcado ?? '').matchAll(RE)].map(([tudo, ambos, negrito, cor]) => ({
    texto: ambos ?? negrito ?? cor ?? tudo,
    negrito: ambos !== undefined || negrito !== undefined,
    cor: ambos !== undefined || cor !== undefined,
  })));
}

/** Contrário de lerTexto. Espaço na ponta de um trecho fica fora dos sinais. */
export function escreverTexto(trechos) {
  return juntar(trechos).map(({ texto, negrito, cor }) => {
    const sinal = '*'.repeat((negrito ? 2 : 0) + (cor ? 1 : 0));
    const [, antes, miolo, depois] = /^(\s*)([\s\S]*?)(\s*)$/.exec(texto);
    return miolo && sinal ? `${antes}${sinal}${miolo}${sinal}${depois}` : texto;
  }).join('');
}

/** Só o que se lê, sem os sinais. É o que conta para o limite de caracteres. */
export const textoSimples = (marcado) => lerTexto(marcado).map((t) => t.texto).join('');

/** Trechos separados por palavra: [[{ texto, negrito, cor }]]. Uma palavra pode ter mais de um trecho. */
export function palavrasFormatadas(marcado) {
  const palavras = [[]];
  for (const t of lerTexto(marcado)) {
    t.texto.split(/\s+/).forEach((parte, i) => {
      if (i) palavras.push([]);
      if (parte) palavras.at(-1).push({ ...t, texto: parte });
    });
  }
  return palavras.filter((p) => p.length);
}

/**
 * Liga ou desliga uma formatação de `inicio` a `fim` (posições no texto lido), sempre em palavras
 * inteiras. `campo` null limpa tudo. Devolve o texto marcado, ou null se não há palavra ali.
 */
export function formatar(marcado, inicio, fim, campo) {
  const letras = lerTexto(marcado).flatMap(({ texto, negrito, cor }) => texto.split('').map((texto_) => ({ texto: texto_, negrito, cor })));
  const palavra = (i) => i >= 0 && i < letras.length && !/\s/.test(letras[i].texto);
  let [a, b] = [Math.min(inicio, fim), Math.max(inicio, fim)];
  while (a < b && !palavra(a)) a += 1;
  while (b > a && !palavra(b - 1)) b -= 1;
  while (palavra(a - 1)) a -= 1;
  while (palavra(b)) b += 1;
  if (a >= b) return null;
  const alvo = letras.slice(a, b);
  const ligar = !alvo.every((l) => l[campo] || /\s/.test(l.texto));
  for (const l of alvo) {
    if (campo) l[campo] = ligar;
    else Object.assign(l, { negrito: false, cor: false });
  }
  // Um * solto dentro do trecho se confundiria com os sinais.
  return escreverTexto(letras.filter((l) => l.texto !== '*' || !(l.negrito || l.cor)));
}
