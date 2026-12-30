import { useEffect, useRef, useState } from 'react';
import { Baseline, Bold, RemoveFormatting } from 'lucide-react';
import {
  escreverTexto, formatar, lerTexto, sinaisAntes, textoSimples,
} from '../cms/textoRico.js';

const BOTOES = {
  negrito: { rotulo: 'Negrito', Icone: Bold, atalho: ' (Ctrl+B)' },
  cor: { rotulo: 'Cor de destaque', Icone: Baseline, atalho: '' },
};
const MAX_HISTORICO = 100;
/** Digitação seguida, sem pausa maior que esta, é desfeita de uma vez. */
const PAUSA_MS = 800;

/** Trechos com a formatação lida da caixa. */
function lerCaixa(caixa) {
  const trechos = [];
  const andar = (no, negrito, cor) => {
    if (no.nodeType === Node.TEXT_NODE) trechos.push({ texto: no.data.replace(/[\n\r\u00a0]/g, ' '), negrito, cor });
    else for (const f of no.childNodes) andar(f, negrito || /^(B|STRONG)$/.test(f.nodeName), cor || f.nodeName === 'MARK');
  };
  andar(caixa, false, false);
  return trechos;
}

function desenhar(caixa, marcado) {
  caixa.replaceChildren(...lerTexto(marcado).map(({ texto, negrito, cor }) => {
    let no = document.createTextNode(texto);
    for (const [ligado, tag] of [[negrito, 'strong'], [cor, 'mark']]) {
      if (!ligado) continue;
      const pai = document.createElement(tag);
      pai.append(no);
      no = pai;
    }
    return no;
  }));
}

/** Junta vizinhos sem formatação: o navegador divide o texto em vários nós, e um par de sinais pode ficar entre eles. */
function juntarSimples(trechos) {
  const saida = [];
  for (const trecho of trechos) {
    const ultimo = saida.at(-1);
    if (ultimo && !(ultimo.negrito || ultimo.cor || trecho.negrito || trecho.cor)) ultimo.texto += trecho.texto;
    else saida.push({ ...trecho });
  }
  return saida;
}

/** A caixa mostra exatamente este texto? O navegador às vezes põe marcação própria nela. */
function confere(caixa, marcado) {
  const certa = document.createElement('div');
  desenhar(certa, marcado);
  return certa.innerHTML === caixa.innerHTML;
}

/** Seleção dentro da caixa, em posições do texto lido, ou null. */
function lerSelecao(caixa) {
  const s = window.getSelection();
  if (!s?.rangeCount || !caixa.contains(s.anchorNode) || !caixa.contains(s.focusNode)) return null;
  const r = s.getRangeAt(0);
  const antes = document.createRange();
  antes.selectNodeContents(caixa);
  antes.setEnd(r.startContainer, r.startOffset);
  const inicio = antes.toString().length;
  return [inicio, inicio + r.toString().length];
}

function selecionar(caixa, inicio, fim = inicio) {
  const ponto = (posicao) => {
    const nos = document.createTreeWalker(caixa, NodeFilter.SHOW_TEXT);
    let resto = Math.max(0, posicao);
    let ultimo = null;
    while (nos.nextNode()) {
      ultimo = nos.currentNode;
      if (resto <= ultimo.length) return [ultimo, resto];
      resto -= ultimo.length;
    }
    return ultimo ? [ultimo, ultimo.length] : [caixa, 0];
  };
  window.getSelection().setBaseAndExtent(...ponto(inicio), ...ponto(fim));
}

/**
 * Caixa de texto com formatação visível, no jeito de um editor como o CKEditor: botões, Ctrl+B e
 * **negrito** ou *cor* enquanto digita. `valor` é o texto com os sinais (src/cms/textoRico.js).
 * `soCor`: no título, que já é negrito, só existe a cor.
 */
export function EditorRico({
  id, valor, onChange, maximo, soCor = false, linhas = 1, 'aria-invalid': invalido, 'aria-describedby': descrito,
}) {
  const caixa = useRef(null);
  const atual = useRef(null); // o que a caixa mostra
  const selecao = useRef(null); // null: a pessoa ainda não tocou na caixa
  const historico = useRef({ antes: [], depois: [] });
  const ultima = useRef({ tipo: '', quando: 0 });
  const [ativos, setAtivos] = useState({});
  const [aviso, setAviso] = useState('');
  const tamanho = textoSimples(valor).length;
  const campos = soCor ? ['cor'] : ['negrito', 'cor'];

  // No título, **texto** vale como cor.
  const normalizar = (marcado) => (soCor ? escreverTexto(lerTexto(marcado).map((t) => ({ texto: t.texto, cor: t.negrito || t.cor }))) : marcado);

  useEffect(() => {
    if (valor === atual.current) return;
    desenhar(caixa.current, valor);
    atual.current = valor;
  }, [valor]);

  const mostrarAtivos = () => {
    if (!selecao.current) return;
    const [a, b] = selecao.current;
    let posicao = 0;
    const tocados = lerTexto(atual.current).filter((t) => {
      const de = posicao;
      posicao += t.texto.length;
      return t.texto.trim() && (a === b ? de < a && posicao >= a : de < b && posicao > a);
    });
    setAtivos(Object.fromEntries(campos.map((c) => [c, tocados.length > 0 && tocados.every((t) => t[c])])));
  };

  /** Troca o conteúdo e a posição do cursor. `tipo` junta a digitação seguida em um passo só do Ctrl+Z. */
  const aplicar = (marcado, inicio, fim = inicio, { guardar = true, tipo = '' } = {}) => {
    const agora = Date.now();
    const seguida = tipo && tipo === ultima.current.tipo && agora - ultima.current.quando < PAUSA_MS;
    if (guardar && marcado !== atual.current && !seguida) {
      const h = historico.current;
      h.antes = [...h.antes, { marcado: atual.current, onde: selecao.current }].slice(-MAX_HISTORICO);
      h.depois = [];
    }
    ultima.current = { tipo, quando: agora };
    atual.current = marcado;
    if (!confere(caixa.current, marcado)) desenhar(caixa.current, marcado);
    caixa.current.focus();
    selecionar(caixa.current, inicio, fim);
    selecao.current = [inicio, fim];
    setAviso('');
    mostrarAtivos();
    onChange(marcado);
  };

  const aoDigitar = (e) => {
    // Acento em composição (´ + a): mexer na caixa agora perderia a letra.
    if (e.nativeEvent.isComposing) return;
    const lido = lerCaixa(caixa.current);
    const visivel = lido.map((x) => x.texto).join('');
    const [, cursor] = lerSelecao(caixa.current) || [0, visivel.length];
    const recusar = (motivo) => {
      const volta = cursor - (visivel.length - textoSimples(atual.current).length);
      desenhar(caixa.current, atual.current);
      selecionar(caixa.current, volta);
      setAviso(motivo);
    };
    // Sinal dentro ou encostado em trecho formatado não teria leitura única.
    const formatado = (x) => Boolean(x && (x.negrito || x.cor));
    const letras = lido.flatMap((x) => x.texto.split('').map((texto) => ({ ...x, texto })));
    if (letras.some((l, i) => l.texto === '*' && [letras[i - 1], l, letras[i + 1]].some(formatado))) {
      recusar('Este trecho já tem formatação. Para mudar, selecione e use os botões.');
      return;
    }
    // Só o texto sem formatação pode ter sinais: eles saem da caixa, e o cursor anda junto.
    let inicio = 0;
    let retirados = 0;
    const trechos = juntarSimples(lido).flatMap((x) => {
      const de = inicio;
      inicio += x.texto.length;
      if (formatado(x)) return [x];
      retirados += sinaisAntes(x.texto, cursor - de);
      return lerTexto(x.texto);
    });
    const marcado = normalizar(escreverTexto(trechos));
    const novo = textoSimples(marcado).length;
    if (novo > maximo && novo > textoSimples(atual.current).length) {
      recusar(`Limite de ${maximo} caracteres atingido.`);
      return;
    }
    aplicar(marcado, cursor - retirados, undefined, { tipo: retirados ? '' : e.nativeEvent.inputType });
  };

  const alternar = (campo) => {
    const [a, b] = selecao.current || [];
    const marcado = selecao.current ? formatar(atual.current, a, b, campo) : null;
    if (marcado === null) setAviso('Selecione na caixa o trecho que deve mudar.');
    else aplicar(marcado, a, b);
  };

  const inserir = (texto) => {
    const [a, b] = lerSelecao(caixa.current) || selecao.current || [0, 0];
    const letras = lerTexto(atual.current).flatMap((t) => t.texto.split('').map((l) => ({ ...t, texto: l })));
    const cabe = maximo - (letras.length - (b - a));
    const limpo = textoSimples(texto).replace(/\s+/g, ' ').slice(0, Math.max(0, cabe));
    letras.splice(a, b - a, ...limpo.split('').map((l) => ({ texto: l, negrito: false, cor: false })));
    const marcado = normalizar(escreverTexto(letras));
    aplicar(marcado, Math.min(a + limpo.length, textoSimples(marcado).length));
  };

  const desfazer = (de, para) => {
    const h = historico.current;
    if (!h[de].length) return;
    h[para].push({ marcado: atual.current, onde: selecao.current });
    const { marcado, onde } = h[de].pop();
    const fim = textoSimples(marcado).length;
    aplicar(marcado, ...(onde || [fim, fim]), { guardar: false });
  };

  // O navegador tem formatação e desfazer próprios, que não conhecem os sinais. React não expõe o
  // beforeinput nativo; as funções mudam a cada desenho, por isso a referência.
  const acoes = useRef({});
  acoes.current = { alternar, desfazer, mostrarAtivos };
  useEffect(() => {
    const el = caixa.current;
    const antesDeInserir = (e) => {
      if (/^(format|insertParagraph|insertLineBreak|history)/.test(e.inputType)) e.preventDefault();
      if (e.inputType === 'formatBold' && !soCor) acoes.current.alternar('negrito');
      if (e.inputType === 'historyUndo') acoes.current.desfazer('antes', 'depois');
      if (e.inputType === 'historyRedo') acoes.current.desfazer('depois', 'antes');
    };
    const aoSelecionar = () => {
      const s = lerSelecao(el);
      if (!s) return;
      selecao.current = s;
      acoes.current.mostrarAtivos();
    };
    el.addEventListener('beforeinput', antesDeInserir);
    document.addEventListener('selectionchange', aoSelecionar);
    return () => {
      el.removeEventListener('beforeinput', antesDeInserir);
      document.removeEventListener('selectionchange', aoSelecionar);
    };
  }, [soCor]);

  const aoTeclar = (e) => {
    if (e.key === 'Enter') e.preventDefault();
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const tecla = e.key.toLowerCase();
    if (tecla === 'b' && !soCor) alternar('negrito');
    else if (tecla === 'z') desfazer(...(e.shiftKey ? ['depois', 'antes'] : ['antes', 'depois']));
    else if (tecla === 'y') desfazer('depois', 'antes');
    else if (!['b', 'i', 'u'].includes(tecla)) return;
    e.preventDefault();
  };

  // Sem isto, o clique no botão tiraria a seleção da caixa.
  const manterSelecao = (e) => e.preventDefault();

  return (
    <div className="adm-rico" data-invalido={invalido}>
      <div className="adm-rico-barra" role="toolbar" aria-label="Formatação do texto" aria-controls={id}>
        {campos.map((campo) => {
          const { rotulo, Icone, atalho } = BOTOES[campo];
          return (
            <button key={campo} type="button" className="adm-rico-botao" aria-pressed={Boolean(ativos[campo])} title={`${rotulo}${atalho}`} onMouseDown={manterSelecao} onClick={() => alternar(campo)}>
              <Icone size={16} aria-hidden="true" /> {rotulo}
            </button>
          );
        })}
        <button type="button" className="adm-rico-botao" title="Tirar a formatação do trecho" onMouseDown={manterSelecao} onClick={() => alternar(null)}>
          <RemoveFormatting size={16} aria-hidden="true" /> Limpar
        </button>
      </div>
      <div
        ref={caixa}
        id={id}
        className="adm-rico-caixa"
        style={{ minHeight: `${linhas * 1.5 + 1.3}em` }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="false"
        aria-labelledby={`${id}-rotulo`}
        aria-invalid={invalido}
        aria-describedby={descrito}
        spellCheck
        onInput={aoDigitar}
        onCompositionEnd={aoDigitar}
        onKeyDown={aoTeclar}
        onPaste={(e) => { e.preventDefault(); inserir(e.clipboardData.getData('text/plain')); }}
        onDrop={(e) => e.preventDefault()}
      />
      <p className="adm-rico-pe">
        <span role="status">{aviso}</span>
        <span aria-label={`${tamanho} de ${maximo} caracteres`}>{tamanho}/{maximo}</span>
      </p>
    </div>
  );
}
