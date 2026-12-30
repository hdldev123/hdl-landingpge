import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarPlus, ImageUp, Pencil, Power, RefreshCw, Trash2, Undo2,
} from 'lucide-react';
import {
  DIAS_SEMANA, LIMITES_DATAS, MESES, SEMANAS, TEMAS, descreverRegra, validarData,
} from '../../cms/datas.js';
import {
  ASPECTOS, chaveArte, completarArte, descreverArte, gerarArte, opcoesDe,
} from '../../cms/arteDatas.js';
import { enviar, enviarArquivo, ler, mensagemDe } from '../api.js';
import { useMensagens, useSessao } from '../Contexto.jsx';
import { dataHoraBrasilia, horasDoDia, rotuloHora } from '../agendaLogica.js';
import { ENQUADRAMENTOS, prepararImagemStory, problemaDoArquivo } from '../imagemStory.js';
import { textoSimples } from '../../cms/textoRico.js';
import { EditorRico } from '../EditorRico.jsx';
import {
  Botao, Carregando, Mensagem, Modal, ModalConfirmar, Pagina, Selo,
} from '../ui.jsx';

const ESPERA_PREVIA_MS = 700;
/** Depois de tantas gerações livres, o painel pergunta o que deve mudar. */
const GERACOES_LIVRES = 2;

const REGRAS = {
  fixa: { rotulo: 'Todo ano, no mesmo dia', inicial: { tipo: 'fixa', dia: 1, mes: 1 } },
  semana: { rotulo: 'Todo ano, em um dia da semana (ex.: 2º domingo de maio)', inicial: { tipo: 'semana', semana: 2, diaSemana: 0, mes: 5 } },
  pascoa: { rotulo: 'Todo ano, contando a partir da Páscoa', inicial: { tipo: 'pascoa', deslocamento: 0 } },
  unica: { rotulo: 'Uma vez só', inicial: { tipo: 'unica', data: '' } },
};

const NOVA = {
  nome: '', regra: REGRAS.fixa.inicial, tema: 'festa', titulo: '', texto: '', hora: 9, ativo: true,
};

const fmtDia = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
});
const formatarDia = (dia) => (dia ? fmtDia.format(new Date(`${dia}T00:00:00Z`)) : '—');

const agruparPorCampo = (erros) => {
  const m = {};
  for (const e of erros || []) (m[e.campo] ||= []).push(e.mensagem);
  return m;
};

function Campo({ id, rotulo, ajuda, erros, rico = false, children }) {
  return (
    <div className="adm-campo">
      {/* Rótulo não foca caixa de edição rica sozinho: ela não é um campo de formulário. */}
      <label className="adm-rotulo" id={`${id}-rotulo`} htmlFor={id} onClick={rico ? () => document.getElementById(id)?.focus() : undefined}>{rotulo}</label>
      {children({
        id,
        className: 'adm-entrada',
        'aria-invalid': erros ? 'true' : undefined,
        'aria-describedby': [ajuda && `${id}-ajuda`, erros && `${id}-erro`].filter(Boolean).join(' ') || undefined,
      })}
      {ajuda && <p className="adm-ajuda" id={`${id}-ajuda`}>{ajuda}</p>}
      {erros && <p className="adm-campo-erro" id={`${id}-erro`}>{erros.join(' ')}</p>}
    </div>
  );
}

function SelectNumero({ rotulo, valor, onChange, opcoes }) {
  return (
    <select className="adm-entrada" aria-label={rotulo} value={valor} onChange={(e) => onChange(Number(e.target.value))}>
      {opcoes.map(([v, texto]) => <option key={v} value={v}>{texto}</option>)}
    </select>
  );
}

const OPCOES_MES = MESES.map((m, i) => [i + 1, m]);

function CamposRegra({ regra, onChange, erros }) {
  const mudar = (campo) => (valor) => onChange({ ...regra, [campo]: valor });
  return (
    <fieldset className="adm-data-regra" aria-describedby={erros ? 'adm-dt-regra-erro' : undefined}>
      <legend className="adm-rotulo">Quando acontece</legend>
      <select className="adm-entrada" aria-label="Tipo de data" value={regra.tipo} onChange={(e) => onChange(REGRAS[e.target.value].inicial)}>
        {Object.entries(REGRAS).map(([v, r]) => <option key={v} value={v}>{r.rotulo}</option>)}
      </select>
      <div className="adm-agenda-linha">
        {regra.tipo === 'fixa' && (
          <>
            <SelectNumero rotulo="Dia" valor={regra.dia} onChange={mudar('dia')} opcoes={Array.from({ length: 31 }, (_, i) => [i + 1, i + 1])} />
            <SelectNumero rotulo="Mês" valor={regra.mes} onChange={mudar('mes')} opcoes={OPCOES_MES} />
          </>
        )}
        {regra.tipo === 'semana' && (
          <>
            <SelectNumero rotulo="Semana do mês" valor={regra.semana} onChange={mudar('semana')} opcoes={SEMANAS.map((s, i) => [i + 1, s])} />
            <SelectNumero rotulo="Dia da semana" valor={regra.diaSemana} onChange={mudar('diaSemana')} opcoes={DIAS_SEMANA.map((d, i) => [i, d])} />
            <SelectNumero rotulo="Mês" valor={regra.mes} onChange={mudar('mes')} opcoes={OPCOES_MES} />
          </>
        )}
        {regra.tipo === 'pascoa' && (
          <input
            className="adm-entrada"
            type="number"
            aria-label="Dias em relação à Páscoa"
            aria-describedby="adm-dt-pascoa-ajuda"
            min={-LIMITES_DATAS.deslocamento}
            max={LIMITES_DATAS.deslocamento}
            value={regra.deslocamento ?? ''}
            onChange={(e) => mudar('deslocamento')(e.target.value === '' ? null : Number(e.target.value))}
          />
        )}
        {regra.tipo === 'unica' && (
          <input className="adm-entrada" type="date" aria-label="Data" value={regra.data} onChange={(e) => mudar('data')(e.target.value)} />
        )}
      </div>
      {regra.tipo === 'pascoa' && (
        <p className="adm-ajuda" id="adm-dt-pascoa-ajuda">
          Em dias: 0 é o domingo de Páscoa, -47 a terça de Carnaval, -2 a Sexta-feira Santa e 60 o Corpus Christi.
        </p>
      )}
      {erros && <p className="adm-campo-erro" id="adm-dt-regra-erro">{erros.join(' ')}</p>}
    </fieldset>
  );
}

/** Arte gerada pelo servidor, atualizada sozinha pouco depois da última mudança. */
function useArteGerada(form, ativa) {
  const [estado, setEstado] = useState({ imagem: '', erro: '', carregando: false });
  const { nome, tema, titulo, texto, arte } = form;
  const ultimaArte = useRef(arte);

  useEffect(() => {
    if (!ativa || !nome.trim() || !titulo.trim()) {
      setEstado((e) => ({ ...e, carregando: false }));
      return undefined;
    }
    let vivo = true;
    // A espera é para quem está digitando; "Gerar novamente" responde na hora.
    const espera = ultimaArte.current === arte ? ESPERA_PREVIA_MS : 0;
    const timer = setTimeout(async () => {
      ultimaArte.current = arte;
      setEstado((e) => ({ ...e, carregando: true }));
      // A arte não depende de quando a data acontece: a prévia sai mesmo com esses campos incompletos.
      const r = await enviar('datas-previa', { item: { ...NOVA, nome, tema, titulo, texto, arte } });
      if (!vivo) return;
      if (r.ok) setEstado({ imagem: r.dados.imagem, erro: '', carregando: false });
      else setEstado({ imagem: '', erro: r.dados?.erros?.map((e) => e.mensagem).join(' ') || mensagemDe(r, 'Não foi possível gerar a prévia.'), carregando: false });
    }, espera);
    return () => { vivo = false; clearTimeout(timer); };
  }, [nome, tema, titulo, texto, arte, ativa]);

  return estado;
}

/** Caixas "O que deve mudar?": o que não estiver marcado fica como está nas próximas gerações. */
function PerguntasArte({ tema, escolhas, onChange, erro }) {
  const primeira = useRef(null);
  useEffect(() => { primeira.current?.focus(); }, []);
  return (
    <fieldset className="adm-data-mudar" aria-describedby={erro ? 'adm-dt-mudar-ajuda adm-dt-mudar-erro' : 'adm-dt-mudar-ajuda'}>
      <legend className="adm-rotulo">O que deve mudar nas próximas gerações?</legend>
      <p className="adm-ajuda" id="adm-dt-mudar-ajuda">O que não for marcado continua igual.</p>
      <div className="adm-data-mudar-itens">{Object.entries(ASPECTOS).map(([aspecto, rotulo], i) => {
        const marcado = aspecto in escolhas;
        return (
          <div key={aspecto} className="adm-data-mudar-item">
            <label className="adm-check">
              <input
                ref={i === 0 ? primeira : undefined}
                type="checkbox"
                checked={marcado}
                onChange={(e) => {
                  const { [aspecto]: _, ...resto } = escolhas;
                  onChange(e.target.checked ? { ...escolhas, [aspecto]: '' } : resto);
                }}
              />
              <span className="adm-check-caixa" aria-hidden="true" />
              <span>{rotulo}</span>
            </label>
            {marcado && (
              <select className="adm-entrada" aria-label={`${rotulo}: como deve ficar`} value={escolhas[aspecto]} onChange={(e) => onChange({ ...escolhas, [aspecto]: e.target.value })}>
                <option value="">Surpreenda-me</option>
                {Object.entries(opcoesDe(aspecto, tema)).map(([v, texto]) => <option key={v} value={v}>{texto}</option>)}
              </select>
            )}
          </div>
        );
      })}
      </div>
      {erro && <p className="adm-campo-erro" id="adm-dt-mudar-erro" role="alert">{erro}</p>}
    </fieldset>
  );
}

/** "Gerar novamente": as primeiras vezes mudam tudo; depois, o painel pergunta o que deve mudar. */
function useGerador(form, onArte) {
  const { tema, arte } = form;
  const [historico, setHistorico] = useState([]);
  const [vistas, setVistas] = useState([]);
  const [geracoes, setGeracoes] = useState(0);
  const [escolhas, setEscolhas] = useState(null); // null: as perguntas ainda não abriram
  const [erro, setErro] = useState('');

  // Os símbolos mudam com o tema: voltar a uma versão de outro tema não faria sentido.
  useEffect(() => {
    setHistorico([]);
    setVistas([]);
    setEscolhas((e) => (e?.simbolo ? { ...e, simbolo: '' } : e));
  }, [tema]);

  const gerar = () => {
    if (!escolhas && geracoes >= GERACOES_LIVRES) {
      setEscolhas({});
      return;
    }
    if (escolhas && !Object.keys(escolhas).length) {
      setErro('Marque pelo menos um item para mudar.');
      return;
    }
    const atual = completarArte(arte, tema);
    const jaVistas = [...vistas, chaveArte(atual)];
    const nova = gerarArte(atual, tema, { ...(escolhas ? { mudar: Object.keys(escolhas), escolhas } : {}), vistas: jaVistas });
    if (!nova) {
      setErro('A arte já está assim. Escolha outra opção ou marque mais itens.');
      return;
    }
    setErro('');
    setVistas(jaVistas);
    setHistorico((h) => [...h, arte]);
    setGeracoes((n) => n + 1);
    onArte(nova);
  };

  const voltar = () => {
    setErro('');
    onArte(historico.at(-1));
    setHistorico((h) => h.slice(0, -1));
  };

  const escolher = (e) => {
    setEscolhas(e);
    setErro('');
  };

  return {
    escolhas, erro, escolher, gerar, voltar: historico.length ? voltar : null,
  };
}

function BotoesGerar({ form, gerador, carregando }) {
  const { gerar, voltar } = gerador;
  return (
    <>
      <p className="adm-sr" aria-live="polite">{descreverArte(form.arte, form.tema)}</p>
      <Botao className="adm-botao adm-botao--secundario" carregando={carregando} onClick={gerar}>
        {!carregando && <RefreshCw size={16} aria-hidden="true" />} Gerar novamente
      </Botao>
      {voltar && (
        <button type="button" className="adm-botao adm-botao--secundario" disabled={carregando} onClick={voltar}>
          <Undo2 size={16} aria-hidden="true" /> Voltar à versão anterior
        </button>
      )}
    </>
  );
}

function BotaoImportar({ rotulo, ocupado, aoEscolher }) {
  const entrada = useRef(null);
  return (
    <>
      <Botao className="adm-botao adm-botao--secundario" carregando={ocupado} onClick={() => entrada.current?.click()}>
        {!ocupado && <ImageUp size={16} aria-hidden="true" />} {rotulo}
      </Botao>
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const [arquivo] = e.target.files;
          e.target.value = ''; // permite escolher o mesmo arquivo de novo
          if (arquivo) aoEscolher(arquivo);
        }}
      />
    </>
  );
}

/** Imagem escolhida e ainda não enviada: só vai para a biblioteca de mídia ao salvar a data. */
function useImagemImportada() {
  const [importada, setImportada] = useState(null); // { original, modo, arquivo, url, pequena }
  const [preparando, setPreparando] = useState(false);
  const [erro, setErro] = useState('');
  const pedido = useRef(0);

  // Libera a memória da prévia quando ela é trocada e quando o editor fecha.
  const url = importada?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const preparar = async (original, modo) => {
    const problema = problemaDoArquivo(original);
    setErro(problema || '');
    if (problema) return;
    pedido.current += 1;
    const este = pedido.current;
    setPreparando(true);
    try {
      const { arquivo, pequena } = await prepararImagemStory(original, modo);
      if (este === pedido.current) {
        setImportada({
          original, modo, arquivo, pequena, url: URL.createObjectURL(arquivo),
        });
      }
    } catch (e) {
      if (este === pedido.current) setErro(e.message);
    } finally {
      if (este === pedido.current) setPreparando(false);
    }
  };

  const descartar = () => {
    pedido.current += 1;
    setPreparando(false);
    setImportada(null);
    setErro('');
  };

  return {
    importada, preparando, erro, preparar, descartar,
  };
}

/** Em janela baixa, o fim da prévia fixa fica atrás dos botões: quem chega pelo teclado precisa ver onde está. */
function mostrarFocado({ target }) {
  const janela = target.closest('dialog');
  const botoes = janela.querySelector('.adm-modal-acoes');
  if (target.matches(':focus-visible') && target.getBoundingClientRect().bottom > botoes.getBoundingClientRect().top) janela.scrollTop = janela.scrollHeight;
}

/** Prévia do story, com as duas saídas para quem não gostou: gerar de novo ou importar uma imagem. */
function Previa({ form, mudar, imagem, gerador, erroImagem, travada }) {
  const {
    importada, preparando, erro, preparar, descartar,
  } = imagem;
  const { nome, titulo, texto } = form;
  const url = importada?.url || form.imagem || '';
  const gerada = useArteGerada(form, !url);
  const mostrar = url || gerada.imagem;
  const temTexto = Boolean(nome.trim() && titulo.trim());

  return (
    <div className="adm-data-previa" inert={travada ? '' : undefined} onFocus={mostrarFocado}>
      <p className="adm-rotulo">Prévia do story</p>
      {mostrar
        ? <img src={mostrar} width="1080" height="1920" alt={url ? `Imagem importada para o story de ${nome || 'uma nova data'}` : `Story de ${nome}: ${textoSimples(titulo)} ${textoSimples(texto)}`} />
        : <div className="adm-data-previa-vazia">{gerada.carregando ? 'Gerando…' : 'Preencha o nome e o título para ver a arte.'}</div>}
      <div role="status">
        {!url && gerada.imagem && gerada.carregando && <p className="adm-ajuda">Atualizando…</p>}
        {!url && gerada.erro && <p className="adm-campo-erro">{gerada.erro}</p>}
        {(erro || erroImagem) && <p className="adm-campo-erro">{erro || erroImagem}</p>}
        {url && <p className="adm-ajuda">O story sai com esta imagem. O título, a mensagem e o tema não aparecem nela.</p>}
        {importada?.pequena && <p className="adm-ajuda">Atenção: a imagem é pequena e pode sair borrada. O ideal é 1080 × 1920.</p>}
      </div>
      {importada && (
        <label className="adm-data-enquadrar">
          <span className="adm-rotulo">Enquadramento</span>
          <select className="adm-entrada" value={importada.modo} disabled={preparando} onChange={(e) => preparar(importada.original, e.target.value)}>
            {Object.entries(ENQUADRAMENTOS).map(([v, rotulo]) => <option key={v} value={v}>{rotulo}</option>)}
          </select>
        </label>
      )}
      {!url && temTexto && <BotoesGerar form={form} gerador={gerador} carregando={gerada.carregando} />}
      <BotaoImportar rotulo={url ? 'Trocar imagem' : 'Importar imagem'} ocupado={preparando} aoEscolher={(arquivo) => { mudar('imagem')(form.imagem); preparar(arquivo, importada?.modo || 'preencher'); }} />
      {url && (
        <button type="button" className="adm-botao adm-botao--secundario" onClick={() => { descartar(); mudar('imagem')(''); }}>
          <Undo2 size={16} aria-hidden="true" /> Usar a arte gerada
        </button>
      )}
    </div>
  );
}

function Editor({ inicial, salvando, setSalvando, aoSalvar, aoFechar }) {
  const [form, setForm] = useState(inicial);
  const [erros, setErros] = useState({});
  const [erroGeral, setErroGeral] = useState('');
  const imagem = useImagemImportada();
  const usaImagem = Boolean(imagem.importada || form.imagem);
  const enviada = useRef(null); // { arquivo, url }: se salvar falhar, não envia a mesma imagem de novo
  // O erro some assim que o campo muda; ao salvar, tudo é conferido de novo.
  const mudar = (campo) => (valor) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    setErros((e) => ({ ...e, [campo]: undefined }));
    setErroGeral('');
  };

  const gerador = useGerador(form, mudar('arte'));

  // Cada tema tem os próprios símbolos: a versão da arte precisa valer para o tema novo.
  const mudarTema = (tema) => {
    mudar('tema')(tema);
    setForm((f) => (f.arte ? { ...f, arte: completarArte(f.arte, tema) } : f));
  };

  const submeter = async (e) => {
    e.preventDefault();
    const { ok, erros: lista } = validarData({ ...form, id: form.id || 'nova' });
    setErros(agruparPorCampo(lista));
    setErroGeral(ok ? '' : 'Corrija os campos destacados.');
    if (!ok) return;
    setSalvando(true);
    const arquivo = imagem.importada?.arquivo;
    if (arquivo && enviada.current?.arquivo !== arquivo) {
      const envio = await enviarArquivo(arquivo);
      if (!envio.ok) {
        setSalvando(false);
        setErroGeral(`A imagem não foi enviada, e a data não foi salva. ${mensagemDe(envio)}`);
        return;
      }
      enviada.current = { arquivo, url: envio.dados.item.url };
    }
    const item = arquivo ? { ...form, imagem: enviada.current.url } : form;
    const r = await enviar('datas', { acao: 'salvar', item });
    setSalvando(false);
    if (r.ok) {
      aoSalvar(r.dados.item);
      return;
    }
    const doServidor = agruparPorCampo(r.dados?.erros);
    setErros(doServidor);
    setErroGeral(doServidor['']?.join(' ') || mensagemDe(r, 'Não foi possível salvar a data.'));
  };

  const texto = (campo) => (props) => (
    <input {...props} value={form[campo]} maxLength={LIMITES_DATAS[campo]} onChange={(e) => mudar(campo)(e.target.value)} autoComplete="off" />
  );

  return (
    <form className="adm-data-editor" onSubmit={submeter} noValidate>
      <div className="adm-data-colunas">
        {/* Durante o envio, o que mudasse aqui se perderia. */}
        <div className="adm-formulario" inert={salvando ? '' : undefined}>
          {erroGeral && <Mensagem tipo="erro"><p>{erroGeral}</p></Mensagem>}
          <Campo id="adm-dt-nome" rotulo="Nome da data" ajuda="Aparece no selo, no alto da arte." erros={erros.nome}>{texto('nome')}</Campo>
          <CamposRegra regra={form.regra} onChange={mudar('regra')} erros={erros.regra} />
          <Campo id="adm-dt-hora" rotulo="Horário do story (Brasília)" erros={erros.hora}>
            {(props) => (
              <select {...props} value={form.hora} onChange={(e) => mudar('hora')(Number(e.target.value))}>
                {horasDoDia().slice(0, LIMITES_DATAS.hora + 1).map((h) => <option key={h} value={h}>{rotuloHora(h)}</option>)}
              </select>
            )}
          </Campo>
          <Campo id="adm-dt-tema" rotulo="Tema da arte" erros={erros.tema}>
            {(props) => (
              <select {...props} value={form.tema} onChange={(e) => mudarTema(e.target.value)}>
                {Object.entries(TEMAS).map(([v, rotulo]) => <option key={v} value={v}>{rotulo}</option>)}
              </select>
            )}
          </Campo>
          <Campo id="adm-dt-titulo" rotulo="Título" rico ajuda="Editor com formatação: selecione um trecho e clique em Cor de destaque, ou digite *assim*. Sem cor marcada, a última palavra sai colorida." erros={erros.titulo}>
            {(props) => <EditorRico {...props} valor={form.titulo} maximo={LIMITES_DATAS.titulo} onChange={mudar('titulo')} soCor />}
          </Campo>
          <Campo id="adm-dt-texto" rotulo="Mensagem" rico ajuda="Editor com formatação: selecione um trecho e use os botões, ou digite **negrito** e *cor de destaque*. Emojis não aparecem na arte." erros={erros.texto}>
            {(props) => <EditorRico {...props} valor={form.texto} maximo={LIMITES_DATAS.texto} linhas={3} onChange={mudar('texto')} />}
          </Campo>
          <label className="adm-check" htmlFor="adm-dt-ativo">
            <input id="adm-dt-ativo" type="checkbox" checked={form.ativo} onChange={(e) => mudar('ativo')(e.target.checked)} />
            <span className="adm-check-caixa" aria-hidden="true" />
            <span>Publicar o story automaticamente nesta data</span>
          </label>
          {gerador.escolhas && !usaImagem && <PerguntasArte tema={form.tema} escolhas={gerador.escolhas} erro={gerador.erro} onChange={gerador.escolher} />}
        </div>
        <Previa form={form} mudar={mudar} imagem={imagem} gerador={gerador} travada={salvando} erroImagem={[...(erros.imagem || []), ...(erros.arte || [])].join(' ')} />
      </div>
      <div className="adm-modal-acoes">
        <button type="button" className="adm-botao adm-botao--secundario" disabled={salvando} onClick={aoFechar}>Cancelar</button>
        <Botao type="submit" className="adm-botao adm-botao--primario" carregando={salvando} disabled={imagem.preparando}>Salvar data</Botao>
      </div>
    </form>
  );
}

function Situacao({ data }) {
  if (!data.proxima) return <Selo>Encerrada</Selo>;
  return data.ativo ? <Selo tipo="ok">Ligada</Selo> : <Selo>Desligada</Selo>;
}

export default function Datas() {
  const { pode } = useSessao();
  const { adicionar } = useMensagens();
  const podeEditar = pode('agenda.editar');
  const [estado, setEstado] = useState({ carregando: true, dados: null, erro: '' });
  const [editando, setEditando] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(null);
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(async () => {
    const r = await ler('datas');
    if (r.ok) setEstado({ carregando: false, dados: r.dados, erro: '' });
    else setEstado((e) => ({ carregando: false, dados: e.dados, erro: mensagemDe(r, 'Não foi possível carregar as datas.') }));
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const { dados } = estado;
  const datas = [...(dados?.datas || [])].sort((a, b) => (a.proxima || '9999').localeCompare(b.proxima || '9999'));

  const relatarSalva = (item) => {
    const dia = item.proxima;
    if (!item.ativo) adicionar('status', `${item.nome} salva e desligada: o story não sai enquanto ela estiver assim.`);
    else if (!dia) adicionar('aviso', `${item.nome} salva, mas nenhum story vai sair: o prazo já passou ou o story deste ano já foi publicado.`);
    else if (dia === dados.hoje) adicionar('status', `${item.nome} salva. É hoje: se o horário já passou, o story sai na próxima hora cheia.`);
    else adicionar('status', `${item.nome} salva. O story sai em ${formatarDia(dia)}, às ${rotuloHora(item.hora)}.`);
    carregar();
  };

  const alternar = async (data) => {
    setOcupado(data.id);
    const r = await enviar('datas', { acao: 'ligar', id: data.id, ativo: !data.ativo });
    setOcupado('');
    if (r.ok) {
      relatarSalva(r.dados.item);
      return;
    }
    adicionar('erro', r.dados?.erros?.map((e) => e.mensagem).join(' ') || mensagemDe(r, 'Não foi possível alterar a data.'));
    carregar();
  };

  const excluir = async () => {
    setOcupado(excluindo.id);
    const r = await enviar('datas', { acao: 'excluir', id: excluindo.id });
    setOcupado('');
    setExcluindo(null);
    if (r.ok) adicionar('status', `${excluindo.nome} foi excluída.`);
    else adicionar('erro', mensagemDe(r, 'Não foi possível excluir a data.'));
    carregar();
  };

  return (
    <Pagina
      titulo="Datas comemorativas"
      descricao="No dia e no horário de cada data ligada, o story sai sozinho no Instagram da HDL, com a arte e a mensagem definidas aqui."
      acoes={podeEditar && dados && (
        <button type="button" className="adm-botao adm-botao--primario" onClick={() => setEditando(NOVA)}>
          <CalendarPlus size={16} aria-hidden="true" /> Nova data
        </button>
      )}
    >
      {estado.carregando && <Carregando />}
      {estado.erro && <Mensagem tipo="erro"><p>{estado.erro}</p></Mensagem>}
      {dados && !dados.instagramAtivo && (
        <Mensagem tipo="aviso"><p>A postagem no Instagram está desligada em <a href="#/agendamentos">Agendamentos</a>. Enquanto estiver assim, nenhuma data é publicada.</p></Mensagem>
      )}
      {dados && datas.length === 0 && <p className="adm-vazio">Nenhuma data cadastrada.</p>}
      {datas.length > 0 && (
        <div className="adm-tabela-rolagem">
          <table className="adm-tabela">
            <caption className="adm-sr">Datas comemorativas, da mais próxima para a mais distante</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Próximo story</th>
                <th scope="col">Situação</th>
                <th scope="col" className="adm-data-quebra">Publicado este ano</th>
                {podeEditar && <th scope="col"><span className="adm-sr">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {datas.map((d) => (
                <tr key={d.id}>
                  <th scope="row" className="adm-celula-titulo">{d.nome}<div className="adm-ajuda">{descreverRegra(d.regra)}</div></th>
                  <td className="adm-nowrap">{d.proxima ? `${formatarDia(d.proxima)}, ${rotuloHora(d.hora)}` : '—'}</td>
                  <td><Situacao data={d} /></td>
                  <td className="adm-nowrap">{d.publicadoEm ? dataHoraBrasilia(d.publicadoEm) : '—'}</td>
                  {podeEditar && (
                    <td>
                      <div className="adm-botoes adm-botoes--tabela adm-data-acoes">
                        <button type="button" className="adm-botao adm-botao--secundario adm-botao--pequeno" onClick={() => setEditando(d)}>
                          <Pencil size={14} aria-hidden="true" /> Editar<span className="adm-sr"> {d.nome}</span>
                        </button>
                        <Botao className="adm-botao adm-botao--secundario adm-botao--pequeno" carregando={ocupado === d.id} onClick={() => alternar(d)}>
                          <Power size={14} aria-hidden="true" /> {d.ativo ? 'Desligar' : 'Ligar'}<span className="adm-sr"> {d.nome}</span>
                        </Botao>
                        <button type="button" className="adm-botao adm-botao--perigo-contorno adm-botao--pequeno" onClick={() => setExcluindo(d)}>
                          <Trash2 size={14} aria-hidden="true" /> Excluir<span className="adm-sr"> {d.nome}</span>
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dados && !podeEditar && <p className="adm-ajuda">Só administradores e editores alteram as datas.</p>}

      <Modal aberto={Boolean(editando)} onFechar={() => setEditando(null)} titulo={editando?.id ? `Editar ${editando.nome}` : 'Nova data comemorativa'} largo travado={salvando}>
        {editando && (
          <Editor
            inicial={editando}
            salvando={salvando}
            setSalvando={setSalvando}
            aoFechar={() => setEditando(null)}
            aoSalvar={(item) => { setEditando(null); relatarSalva(item); }}
          />
        )}
      </Modal>
      <ModalConfirmar
        aberto={Boolean(excluindo)}
        titulo={`Excluir ${excluindo?.nome}?`}
        rotuloConfirmar="Excluir data"
        perigo
        ocupado={Boolean(ocupado)}
        onCancelar={() => setExcluindo(null)}
        onConfirmar={excluir}
      >
        <p>O story desta data deixa de sair. Para só pausar, use Desligar: o texto e a arte ficam guardados.</p>
      </ModalConfirmar>
    </Pagina>
  );
}
