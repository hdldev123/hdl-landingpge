import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check, Clapperboard, ExternalLink, FileVideo, Pencil, Power, Smartphone, Trash2, X,
} from 'lucide-react';
import { LIMITES_REELS, contarHashtags, validarReel } from '../../cms/reels.js';
import { enviar, ler, mensagemDe } from '../api.js';
import { agruparPorCampo } from '../logica.js';
import { useMensagens, useSessao } from '../Contexto.jsx';
import {
  dataHoraBrasilia, formatarDia, formatarNumero, formatarSegundos, horasDoDia, rotuloHora,
} from '../agendaLogica.js';
import { enviarVideo, estaEmPe, prepararVideo } from '../videoReel.js';
import {
  Botao, Campo, Carregando, Mensagem, Modal, ModalConfirmar, Pagina, Selo, mostrarFocado,
} from '../ui.jsx';

const NOVO = {
  titulo: '', legenda: '', video: null, capaMs: 0, data: '', hora: 19, ativo: false,
};

const SITUACOES = {
  'sem-video': ['Falta o vídeo', 'neutro'],
  rascunho: ['Rascunho', 'neutro'],
  agendado: ['Agendado', 'info'],
  publicando: ['Publicando', 'info'],
  publicado: ['Publicado', 'ok'],
  conferir: ['Confira no app', 'aviso'],
  falhou: ['Falhou', 'erro'],
  passou: ['Não saiu', 'aviso'],
};

/** Sem data vai para o fim dos que ainda vão sair; os publicados vêm depois, do mais novo ao mais antigo. */
function ordenar(reels) {
  const fila = reels.filter((r) => r.situacao !== 'publicado').sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || a.hora - b.hora);
  const noAr = reels.filter((r) => r.situacao === 'publicado').sort((a, b) => (b.publicadoEm || '').localeCompare(a.publicadoEm || ''));
  return [...fila, ...noAr];
}

/* ---------------- Edição ---------------- */

/** Vídeo mostrado na prévia: o arquivo recém-escolhido ou o que já está salvo. */
function useVideo(form) {
  const [novo, setNovo] = useState(null);
  const [salvo, setSalvo] = useState('');
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState('');
  const { id, video } = form;
  const temSalvo = Boolean(id && video);

  const urlNova = novo?.url;
  useEffect(() => () => { if (urlNova) URL.revokeObjectURL(urlNova); }, [urlNova]);

  useEffect(() => {
    if (!temSalvo) return undefined;
    let vivo = true;
    ler('reels-video', { id }).then((r) => {
      if (!vivo) return;
      if (r.ok) setSalvo(r.dados.url);
      else setErro(mensagemDe(r, 'Não foi possível abrir o vídeo salvo.'));
    });
    return () => { vivo = false; };
  }, [id, temSalvo]);

  const escolher = async (arquivo) => {
    setErro('');
    setLendo(true);
    try {
      const preparado = await prepararVideo(arquivo);
      setNovo(preparado);
      return true;
    } catch (e) {
      setErro(e.message);
      return false;
    } finally {
      setLendo(false);
    }
  };

  return {
    novo, url: urlNova || salvo, medidas: novo || video, lendo, erro, escolher,
  };
}

function Previa({ form, mudar, video, erros, travada }) {
  const tela = useRef(null);
  const entrada = useRef(null);
  const { medidas, url } = video;
  const segundos = form.capaMs / 1000;
  const erro = [video.erro, ...(erros.video || [])].filter(Boolean).join(' ');

  const mudarCapa = (ms) => {
    mudar('capaMs')(ms);
    if (!tela.current) return;
    tela.current.pause();
    tela.current.currentTime = ms / 1000;
  };

  return (
    <div className="adm-data-previa" inert={travada ? '' : undefined} onFocus={mostrarFocado}>
      <p className="adm-rotulo">Vídeo</p>
      {url ? (
        // As legendas já vêm gravadas na imagem do vídeo.
        <video
          key={url}
          ref={tela}
          className="adm-reel-video"
          src={url}
          controls
          playsInline
          preload="metadata"
          aria-label={`Prévia do Reel ${form.titulo || 'sem título'}`}
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = segundos; }}
        />
      ) : (
        <div className="adm-data-previa-vazia">{video.lendo ? 'Abrindo…' : 'Escolha um vídeo vertical, de 1080 × 1920.'}</div>
      )}
      <div role="status">
        {erro && <p className="adm-campo-erro">{erro}</p>}
        {medidas && <p className="adm-ajuda">{`${formatarSegundos(medidas.duracao)}, ${medidas.largura} × ${medidas.altura}`}</p>}
        {medidas && !estaEmPe(medidas) && <p className="adm-ajuda">Atenção: o vídeo não está em 9:16 e pode aparecer com faixas ou cortado.</p>}
      </div>
      {medidas && (
        <div className="adm-reel-capa">
          <label className="adm-rotulo" htmlFor="adm-rl-capa">Capa</label>
          <input
            id="adm-rl-capa"
            type="range"
            min={0}
            max={Math.floor(medidas.duracao * 10) * 100}
            step={100}
            value={form.capaMs}
            aria-valuetext={`Quadro em ${formatarSegundos(segundos)}`}
            aria-describedby="adm-rl-capa-ajuda"
            onChange={(e) => mudarCapa(Number(e.target.value))}
          />
          <p className="adm-ajuda" id="adm-rl-capa-ajuda">{`Quadro em ${formatarSegundos(segundos)}. Escolha um em que o título esteja legível.`}</p>
          {erros.capaMs && <p className="adm-campo-erro">{erros.capaMs.join(' ')}</p>}
        </div>
      )}
      <Botao className="adm-botao adm-botao--secundario" carregando={video.lendo} onClick={() => entrada.current?.click()}>
        {!video.lendo && <FileVideo size={16} aria-hidden="true" />} {medidas ? 'Trocar vídeo' : 'Escolher vídeo'}
      </Botao>
      <input
        ref={entrada}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        aria-label="Arquivo de vídeo"
        hidden
        onChange={async (e) => {
          const [arquivo] = e.target.files;
          e.target.value = ''; // permite escolher o mesmo arquivo de novo
          if (arquivo && await video.escolher(arquivo)) mudar('video')(form.video);
        }}
      />
      <p className="adm-ajuda">MP4 ou MOV, até 100 MB.</p>
    </div>
  );
}

function Editor({ inicial, hoje, salvando, setSalvando, aoSalvar, aoFechar }) {
  const [form, setForm] = useState(inicial);
  const [erros, setErros] = useState({});
  const [erroGeral, setErroGeral] = useState('');
  const [progresso, setProgresso] = useState(null);
  const video = useVideo(inicial);
  const enviado = useRef(null); // { arquivo, video }: se salvar falhar, não envia o mesmo vídeo de novo

  // O erro some assim que o campo muda; ao salvar, tudo é conferido de novo.
  const mudar = (campo) => (valor) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    setErros((e) => ({ ...e, [campo]: undefined }));
    setErroGeral('');
  };

  const conferir = () => {
    const { novo } = video;
    // O caminho definitivo só existe depois do envio: aqui vale um de exemplo.
    const provisorio = novo ? { ...novo, url: undefined, pathname: 'cms/reels/novo.mp4' } : form.video;
    const duracaoMs = (provisorio?.duracao || 0) * 1000;
    const item = { ...form, capaMs: provisorio ? Math.min(form.capaMs, Math.floor(duracaoMs)) : form.capaMs };
    const { ok, erros: lista } = validarReel({ ...item, id: form.id || 'novo', video: provisorio }, { hoje });
    setErros(agruparPorCampo(lista));
    setErroGeral(ok ? '' : 'Corrija os campos destacados.');
    return ok ? item : null;
  };

  const submeter = async (e) => {
    e.preventDefault();
    const item = conferir();
    if (!item) return;
    setSalvando(true);
    const { novo } = video;
    if (novo && enviado.current?.arquivo !== novo.arquivo) {
      setProgresso(0);
      try {
        enviado.current = { arquivo: novo.arquivo, video: await enviarVideo(novo, setProgresso) };
      } catch (falha) {
        setErroGeral(`O Reel não foi salvo. ${falha.message}`);
        setSalvando(false);
        return;
      } finally {
        setProgresso(null);
      }
    }
    const r = await enviar('reels', { acao: 'salvar', item: novo ? { ...item, video: enviado.current.video } : item, aberto: form.id ? inicial : undefined });
    setSalvando(false);
    if (r.ok) {
      aoSalvar(r.dados.item);
      return;
    }
    const doServidor = agruparPorCampo(r.dados?.erros);
    if (doServidor.video) enviado.current = null;
    setErros(doServidor);
    setErroGeral(doServidor['']?.join(' ') || mensagemDe(r, 'Não foi possível salvar o Reel.'));
  };

  const hashtags = contarHashtags(form.legenda);

  return (
    <form className="adm-data-editor" onSubmit={submeter} noValidate>
      <div className="adm-data-colunas">
        {/* Durante o envio, o que mudasse aqui se perderia. */}
        <div className="adm-formulario" inert={salvando ? '' : undefined}>
          {erroGeral && <Mensagem tipo="erro"><p>{erroGeral}</p></Mensagem>}
          <Campo id="adm-rl-titulo" rotulo="Título" ajuda="Só para a equipe se achar no painel. Não aparece no Instagram." erros={erros.titulo}>
            {(props) => <input {...props} value={form.titulo} maxLength={LIMITES_REELS.titulo} onChange={(e) => mudar('titulo')(e.target.value)} autoComplete="off" />}
          </Campo>
          <Campo
            id="adm-rl-legenda"
            rotulo="Legenda"
            ajuda={`${formatarNumero(form.legenda.length)} de ${formatarNumero(LIMITES_REELS.legenda)} caracteres, ${hashtags} de ${LIMITES_REELS.hashtags} hashtags. As duas primeiras linhas aparecem antes do "mais".`}
            erros={erros.legenda}
          >
            {(props) => <textarea {...props} rows={12} value={form.legenda} onChange={(e) => mudar('legenda')(e.target.value)} />}
          </Campo>
          <Campo id="adm-rl-data" rotulo="Dia" erros={erros.data}>
            {(props) => <input {...props} type="date" min={hoje} value={form.data} onChange={(e) => mudar('data')(e.target.value)} />}
          </Campo>
          <Campo id="adm-rl-hora" rotulo="Horário (Brasília)" ajuda="Sai alguns minutos depois da hora cheia. Se falhar, tenta de novo de hora em hora até o fim do dia." erros={erros.hora}>
            {(props) => (
              <select {...props} value={form.hora} onChange={(e) => mudar('hora')(Number(e.target.value))}>
                {horasDoDia().slice(0, LIMITES_REELS.hora + 1).map((h) => <option key={h} value={h}>{rotuloHora(h)}</option>)}
              </select>
            )}
          </Campo>
          <label className="adm-check" htmlFor="adm-rl-ativo">
            <input id="adm-rl-ativo" type="checkbox" checked={form.ativo} onChange={(e) => mudar('ativo')(e.target.checked)} />
            <span className="adm-check-caixa" aria-hidden="true" />
            <span>Aprovado: publicar sozinho neste dia e horário</span>
          </label>
        </div>
        <Previa form={form} mudar={mudar} video={video} erros={erros} travada={salvando} />
      </div>
      {progresso !== null && (
        <div className="adm-reel-envio">
          <label htmlFor="adm-rl-progresso">{`Enviando o vídeo: ${progresso}%. Não feche esta página.`}</label>
          <progress id="adm-rl-progresso" max={100} value={progresso} />
        </div>
      )}
      <div className="adm-modal-acoes">
        <button type="button" className="adm-botao adm-botao--secundario" disabled={salvando} onClick={aoFechar}>Cancelar</button>
        <Botao type="submit" className="adm-botao adm-botao--primario" carregando={salvando} disabled={video.lendo}>Salvar Reel</Botao>
      </div>
    </form>
  );
}

/* ---------------- Lista ---------------- */

function Situacao({ reel }) {
  const [rotulo, tipo] = SITUACOES[reel.situacao];
  return (
    <div className="adm-reel-situacao">
      <Selo tipo={tipo}>{rotulo}</Selo>
      {reel.link && (
        <a href={reel.link} target="_blank" rel="noopener noreferrer">
          Ver no Instagram <ExternalLink size={14} aria-hidden="true" /><span className="adm-sr"> (abre em nova aba)</span>
        </a>
      )}
      {reel.situacao === 'falhou' && <span className="adm-ajuda">{reel.erro}</span>}
      {reel.situacao === 'conferir' && <span className="adm-ajuda">O Instagram não confirmou. Veja no app se o Reel saiu e responda ao lado.</span>}
      {reel.situacao === 'passou' && <span className="adm-ajuda">O dia passou sem publicar. Escolha outro dia.</span>}
    </div>
  );
}

function Resultado({ reel }) {
  const r = reel.resultado;
  if (!r) return reel.situacao === 'publicado' ? <span className="adm-ajuda">Cerca de 48 h depois</span> : '—';
  const numero = (v) => (v === null ? '—' : formatarNumero(v));
  return (
    <div className="adm-reel-resultado">
      <strong>{numero(r.visualizacoes)} visualizações</strong>
      <span className="adm-ajuda">{numero(r.alcance)} pessoas alcançadas</span>
      <span className="adm-ajuda">{numero(r.compartilhamentos)} envios, {numero(r.salvamentos)} salvos</span>
      <span className="adm-ajuda">{formatarSegundos(r.tempoMedio)} assistidos em média</span>
      {r.destaque && <Selo tipo="ok">3x a mediana: repita o tema</Selo>}
    </div>
  );
}

function Acoes({ reel, ocupado, aoEditar, aoAlternar, aoExcluir, aoConfirmar, aoMarcar }) {
  const nome = <span className="adm-sr"> {reel.titulo}</span>;
  if (reel.situacao === 'publicando' || reel.peloApp) return null;
  if (reel.situacao === 'conferir') {
    return (
      <>
        <Botao className="adm-botao adm-botao--secundario adm-botao--pequeno" carregando={ocupado} onClick={() => aoConfirmar(reel, true)}>
          <Check size={14} aria-hidden="true" /> Saiu{nome}
        </Botao>
        <Botao className="adm-botao adm-botao--secundario adm-botao--pequeno" disabled={ocupado} onClick={() => aoConfirmar(reel, false)}>
          <X size={14} aria-hidden="true" /> Não saiu{nome}
        </Botao>
      </>
    );
  }
  return (
    <>
      {reel.situacao !== 'publicado' && (
        <button type="button" className="adm-botao adm-botao--secundario adm-botao--pequeno" onClick={() => aoEditar(reel)}>
          <Pencil size={14} aria-hidden="true" /> Editar{nome}
        </button>
      )}
      {reel.video && reel.situacao !== 'publicado' && (
        <Botao className="adm-botao adm-botao--secundario adm-botao--pequeno" carregando={ocupado} onClick={() => aoAlternar(reel)}>
          <Power size={14} aria-hidden="true" /> {reel.ativo ? 'Desligar' : 'Ligar'}{nome}
        </Botao>
      )}
      {reel.situacao !== 'publicado' && (
        <button type="button" className="adm-botao adm-botao--secundario adm-botao--pequeno" onClick={() => aoMarcar(reel)}>
          <Smartphone size={14} aria-hidden="true" /> Já saiu pelo app{nome}
        </button>
      )}
      <button type="button" className="adm-botao adm-botao--perigo-contorno adm-botao--pequeno" onClick={() => aoExcluir(reel)}>
        <Trash2 size={14} aria-hidden="true" /> Excluir{nome}
      </button>
    </>
  );
}

export default function Reels() {
  const { pode } = useSessao();
  const { adicionar } = useMensagens();
  const podeEditar = pode('agenda.editar');
  const [estado, setEstado] = useState({ carregando: true, dados: null, erro: '' });
  const [editando, setEditando] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(null);
  const [marcando, setMarcando] = useState(null);
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(async () => {
    const r = await ler('reels');
    if (r.ok) setEstado({ carregando: false, dados: r.dados, erro: '' });
    else setEstado((e) => ({ carregando: false, dados: e.dados, erro: mensagemDe(r, 'Não foi possível carregar os Reels.') }));
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const { dados } = estado;
  const reels = ordenar(dados?.reels || []);

  const relatarSalvo = (item) => {
    if (!item.ativo) adicionar('status', `"${item.titulo}" salvo como rascunho: não sai enquanto não for ligado.`);
    else if (item.data === dados.hoje) adicionar('status', `"${item.titulo}" ligado para hoje, às ${rotuloHora(item.hora)}. Se o horário já passou, sai na próxima hora cheia.`);
    else adicionar('status', `"${item.titulo}" ligado. Sai em ${formatarDia(item.data)}, às ${rotuloHora(item.hora)}.`);
    carregar();
  };

  const agir = async (reel, corpo, falha) => {
    setOcupado(reel.id);
    const r = await enviar('reels', { id: reel.id, ...corpo });
    setOcupado('');
    if (!r.ok) {
      adicionar('erro', r.dados?.erros?.map((e) => e.mensagem).join(' ') || mensagemDe(r, falha));
      carregar();
    }
    return r;
  };

  const alternar = async (reel) => {
    const r = await agir(reel, { acao: 'ligar', ativo: !reel.ativo }, 'Não foi possível alterar o Reel.');
    if (r.ok) relatarSalvo(r.dados.item);
  };

  const confirmar = async (reel, saiu) => {
    const r = await agir(reel, { acao: 'confirmar', saiu }, 'Não foi possível registrar a resposta.');
    if (!r.ok) return;
    if (saiu) adicionar('status', `"${reel.titulo}" marcado como publicado.`);
    else if (r.dados.naFila) adicionar('status', `"${reel.titulo}" volta para a fila e sai na próxima hora cheia.`);
    else adicionar('status', `"${reel.titulo}" liberado. Escolha outro dia para publicar.`);
    carregar();
  };

  const marcar = async () => {
    const r = await agir(marcando, { acao: 'pelo-app' }, 'Não foi possível marcar o Reel.');
    setMarcando(null);
    if (!r.ok) return;
    adicionar('status', `"${marcando.titulo}" saiu da fila: o painel não vai publicar este vídeo.`);
    carregar();
  };

  const excluir = async () => {
    const r = await agir(excluindo, { acao: 'excluir' }, 'Não foi possível excluir o Reel.');
    setExcluindo(null);
    if (!r.ok) return;
    adicionar('status', `"${excluindo.titulo}" foi excluído do painel.`);
    carregar();
  };

  return (
    <Pagina
      titulo="Reels"
      descricao="Vídeos prontos da HDL. Cada Reel ligado sai sozinho no Instagram, no dia e no horário marcados. Os Reels automáticos das notícias ficam em Agendamentos."
      acoes={podeEditar && dados && (
        <button type="button" className="adm-botao adm-botao--primario" onClick={() => setEditando(NOVO)}>
          <Clapperboard size={16} aria-hidden="true" /> Novo Reel
        </button>
      )}
    >
      {estado.carregando && <Carregando />}
      {estado.erro && <Mensagem tipo="erro"><p>{estado.erro}</p></Mensagem>}
      {dados && !dados.instagramAtivo && (
        <Mensagem tipo="aviso"><p>A postagem no Instagram está desligada em <a href="#/agendamentos">Agendamentos</a>. Enquanto estiver assim, nenhum Reel é publicado.</p></Mensagem>
      )}
      {dados && !dados.envioDisponivel && (
        <Mensagem tipo="aviso"><p>O envio de vídeos está indisponível: o Vercel Blob não está configurado neste ambiente.</p></Mensagem>
      )}
      {dados && reels.length === 0 && <p className="adm-vazio">Nenhum Reel cadastrado.</p>}
      {reels.length > 0 && (
        <div className="adm-tabela-rolagem">
          <table className="adm-tabela">
            <caption className="adm-sr">Reels: primeiro os que ainda vão sair, depois os publicados</caption>
            <thead>
              <tr>
                <th scope="col">Reel</th>
                <th scope="col">Dia e horário</th>
                <th scope="col">Situação</th>
                <th scope="col">Resultado</th>
                {podeEditar && <th scope="col"><span className="adm-sr">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {reels.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="adm-celula-titulo">{r.titulo}{r.peloApp && <div className="adm-ajuda">Publicado direto no app</div>}{r.video && <div className="adm-ajuda">{formatarSegundos(r.video.duracao)}</div>}</th>
                  <td>{r.publicadoEm ? dataHoraBrasilia(r.publicadoEm) : r.data ? `${formatarDia(r.data)}, ${rotuloHora(r.hora)}` : '—'}</td>
                  <td><Situacao reel={r} /></td>
                  <td><Resultado reel={r} /></td>
                  {podeEditar && (
                    <td>
                      <div className="adm-botoes adm-botoes--tabela adm-reel-acoes">
                        <Acoes reel={r} ocupado={ocupado === r.id} aoEditar={setEditando} aoAlternar={alternar} aoExcluir={setExcluindo} aoConfirmar={confirmar} aoMarcar={setMarcando} />
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dados && !podeEditar && <p className="adm-ajuda">Só administradores e editores alteram os Reels.</p>}

      <Modal aberto={Boolean(editando)} onFechar={() => setEditando(null)} titulo={editando?.id ? `Editar ${editando.titulo}` : 'Novo Reel'} largo travado={salvando}>
        {editando && (
          <Editor
            inicial={editando}
            hoje={dados.primeiroDia}
            salvando={salvando}
            setSalvando={setSalvando}
            aoFechar={() => setEditando(null)}
            aoSalvar={(item) => { setEditando(null); relatarSalvo(item); }}
          />
        )}
      </Modal>
      <ModalConfirmar
        aberto={Boolean(marcando)}
        titulo={`"${marcando?.titulo}" já saiu pelo app?`}
        rotuloConfirmar="Já saiu pelo app"
        ocupado={Boolean(ocupado)}
        onCancelar={() => setMarcando(null)}
        onConfirmar={marcar}
      >
        <p>Use quando alguém da equipe publicou este vídeo direto no Instagram. Ele sai da fila e o painel não o publica de novo.</p>
      </ModalConfirmar>
      <ModalConfirmar
        aberto={Boolean(excluindo)}
        titulo={`Excluir "${excluindo?.titulo}"?`}
        rotuloConfirmar="Excluir Reel"
        perigo
        ocupado={Boolean(ocupado)}
        onCancelar={() => setExcluindo(null)}
        onConfirmar={excluir}
      >
        {excluindo?.situacao === 'publicado'
          ? <p>O Reel sai só do painel, com o vídeo guardado. No Instagram ele continua no ar: para tirar de lá, use o app.</p>
          : <p>O vídeo e a legenda são apagados. Para só pausar, use Desligar.</p>}
      </ModalConfirmar>
    </Pagina>
  );
}
