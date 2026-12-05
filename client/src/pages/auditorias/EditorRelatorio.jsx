import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowUp, Camera, Check, CircleAlert, Columns2, Eye, FileDown, History, KeyRound, Pencil, PenLine, Plus, Printer,
  RefreshCw, RotateCcw, Save, Trash2, Undo2, X,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarDataHora } from '../../components/labels.js';
import DocumentoRelatorio from './DocumentoRelatorio.jsx';
import { Conformidade } from './comum.jsx';
import {
  baixarArquivo, numerarSecoes, numeroDoRelatorio, partesDoCarimbo, dataHoraDaAssinatura, ETAPAS, PAPEIS, PRAZOS, SITUACOES,
} from './relatorioTexto.js';

/** Textarea that grows with its text. */
export function AreaTexto({ value, onChange, linhasMin = 3, ...resto }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} rows={linhasMin} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...resto} />;
}

export function DicaMarcacao() {
  return (
    <p className="muted aud-dica-marcacao">
      Uma linha por parágrafo · <code># </code> no início vira subtítulo · <code>- </code> vira item de lista · <code>**texto**</code> fica em negrito
    </p>
  );
}

/** Deadline of a recommendation as one-click choices; the standard sentence is written after the text. */
export function EscolhaPrazo({ valor, onChange, id }) {
  const frase = PRAZOS.find((p) => p.valor === valor)?.frase;
  return (
    <div className="aud-prazo">
      <div className="segmented segmented-sm" role="radiogroup" aria-label="Prazo de execução" id={id}>
        {PRAZOS.map((p) => (
          <button key={p.valor} type="button" role="radio" aria-checked={valor === p.valor} className={valor === p.valor ? 'active' : ''}
            onClick={() => onChange(valor === p.valor ? '' : p.valor)}>{p.rotulo}</button>
        ))}
      </div>
      <small className="muted">{frase ? `Sai no relatório: "${frase}"` : 'Sem prazo padrão: escreva o prazo no texto, se houver.'}</small>
    </div>
  );
}

/** Photos of a report (findings or photographic record): caption edited here, or taken out of the report. */
function FotosDoRelatorio({ fotos, onChange }) {
  return (
    <ul className="aud-ev-galeria">
      {fotos.map((f, i) => (
        <li key={f.id}>
          <a href={api.auditorias.evidencias.url(f.id)} target="_blank" rel="noreferrer" title="Abrir a foto">
            <img src={api.auditorias.evidencias.url(f.id, true)} alt={f.legenda || 'Evidência'} loading="lazy" />
          </a>
          <input className="aud-ev-legenda" value={f.legenda ?? ''} maxLength={300} placeholder="Legenda da figura"
            aria-label={`Legenda da figura ${i + 1}`}
            onChange={(e) => onChange(fotos.map((x, j) => (j === i ? { ...x, legenda: e.target.value } : x)))} />
          <button type="button" className="aud-ev-remover" aria-label="Tirar a foto do relatório" title="Tirar do relatório (a evidência continua na auditoria)"
            onClick={() => onChange(fotos.filter((_, j) => j !== i))}>
            <X size={13} />
          </button>
        </li>
      ))}
    </ul>
  );
}

const PALAVRA_PAPEL = { elaboracao: 'a elaboração', revisao: 'a revisão', aprovacao: 'a aprovação' };

const agoraSQL = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`;
};

/**
 * Electronic signature with the password confirmed at the moment (as in the
 * Planner de Ofícios). Shows the block as it will be printed.
 */
function ModalAssinatura({ rel, onAssinar, onFechar }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const papel = rel.podeAssinar;
  const eu = rel.assinante ?? {};
  const c = partesDoCarimbo({ ...eu, assinadoEm: agoraSQL() });
  const revisor = rel.revisores?.find((r) => r.id === rel.revisor_id);
  const efeito = {
    elaboracao: `O relatório recebe o número${rel.numero ? '' : ' da sequência do setor'}, o texto deixa de ser editável e segue para a revisão${revisor ? ` de ${revisor.nome}` : ''}.`,
    revisao: 'O relatório segue para a aprovação da direção.',
    aprovacao: 'O relatório fica aprovado, com as três assinaturas.',
  }[papel];

  async function enviar(e) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await onAssinar(senha);
    } catch (err) {
      setErro(err.message);
      setEnviando(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onFechar}>
      <div className="modal aud-assinar" role="dialog" aria-modal="true" aria-labelledby="assinar-titulo" onClick={(e) => e.stopPropagation()}>
        <h3 id="assinar-titulo"><PenLine size={16} /> Assinar {PALAVRA_PAPEL[papel]}</h3>
        <form onSubmit={enviar}>
          <p className="muted" style={{ marginTop: 0 }}>{efeito}</p>
          <div className="aud-assinar-previa" aria-label="Como a assinatura sai no relatório">
            <b>{(PAPEIS[papel] ?? '').toUpperCase()}</b>
            <p className="doc-carimbo">{c.antes}<b>{c.nome}</b>{c.depois}</p>
            <strong>{eu.nome}</strong>
            <small>{eu.cargo || <span className="error-text">sem cargo cadastrado</span>}</small>
            {eu.registro ? <small>{eu.registro}</small> : <small className="muted">sem registro em conselho</small>}
          </div>
          <p className="muted aud-assinar-nota">Cargo e registro vêm do seu cadastro. Se estiverem errados, peça ao master para corrigir em Usuários antes de assinar.</p>
          <div className="form-row">
            <label htmlFor="assinar-senha"><KeyRound size={13} style={{ verticalAlign: -2 }} /> Sua senha</label>
            <input id="assinar-senha" type="password" autoComplete="current-password" autoFocus required value={senha} onChange={(e) => setSenha(e.target.value)} />
          </div>
          {erro && <p className="error-text" role="alert">{erro}</p>}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onFechar} disabled={enviando}>Cancelar</button>
            <button type="submit" disabled={!senha || enviando}><PenLine size={14} /> {enviando ? 'Assinando…' : 'Assinar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Reason to send a report back to the author (reviewer/director) or to reopen it (master). */
function ModalMotivo({ titulo, explicacao, obrigatorio, rotuloBotao, onConfirmar, onFechar }) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    setEnviando(true);
    try {
      await onConfirmar(motivo.trim());
    } catch (err) {
      setErro(err.message);
      setEnviando(false);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onFechar}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="motivo-titulo" onClick={(e) => e.stopPropagation()}>
        <h3 id="motivo-titulo">{titulo}</h3>
        <form onSubmit={enviar}>
          <p className="muted" style={{ marginTop: 0 }}>{explicacao}</p>
          <div className="form-row">
            <label htmlFor="motivo-texto">Motivo{obrigatorio ? '' : ' (opcional)'}</label>
            <AreaTexto id="motivo-texto" value={motivo} onChange={setMotivo} linhasMin={3} maxLength={1000} autoFocus
              placeholder={obrigatorio ? 'O que precisa ser corrigido' : ''} />
          </div>
          {erro && <p className="error-text" role="alert">{erro}</p>}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onFechar} disabled={enviando}>Cancelar</button>
            <button type="submit" disabled={enviando || (obrigatorio && motivo.trim().length < 5)}>{rotuloBotao}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** The three signatures as steps: signed (with date) or waiting. */
function FluxoAssinaturas({ rel }) {
  const blocos = rel.conteudo?.assinaturas ?? [];
  return (
    <ol className="aud-fluxo" aria-label="Assinaturas do relatório">
      {blocos.map((b) => {
        const vez = !b.assinadoEm && (rel.etapas ?? []).find((e) => e.status === rel.status)?.aguarda === b.papel;
        return (
          <li key={b.papel} className={b.assinadoEm ? 'feito' : vez ? 'vez' : ''}>
            <span className="aud-fluxo-marca">{b.assinadoEm ? <Check size={12} /> : <PenLine size={12} />}</span>
            <span>
              <b>{PAPEIS[b.papel]}</b>
              <small>
                {b.assinadoEm
                  ? `${b.nome} · ${dataHoraDaAssinatura(b.assinadoEm).data} às ${dataHoraDaAssinatura(b.assinadoEm).hora}`
                  : vez ? `aguardando${b.nome ? ` ${b.nome}` : b.papel === 'aprovacao' ? ' a direção' : ''}` : b.nome || '—'}
              </small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const novaNc = (avaliador) => ({ chave: null, titulo: '', situacao: 'nc', avaliador: avaliador ?? '', descricao: '', recomendacao: '', prazo: '' });
const MODO_INICIAL = () => (typeof window !== 'undefined' && window.innerWidth >= 1280 ? 'lado' : 'editar');
const ESPERA_AUTOSALVAR = 2000;

/**
 * A report document. The draft is edited beside a live preview of the sheet
 * and saves itself a moment after each change; "Emitir" gives it a number and
 * locks it (the master reopens). Prints in the Norma Zero layout and
 * downloads as Word.
 */
export default function EditorRelatorio({ admin }) {
  const { id } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const [rel, setRel] = useState(null);
  const [conteudo, setConteudo] = useState(null);
  const [alterado, setAlterado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [modo, setModo] = useState(MODO_INICIAL);
  const [imprimir, setImprimir] = useState(false);
  const [timbrado, setTimbrado] = useState(null);
  const [gravacao, setGravacao] = useState(null); // 'salvando' | 'erro' | Date of the last save
  const [repetir, setRepetir] = useState(0);
  const [modal, setModal] = useState(null); // 'assinar' | 'devolver' | 'reabrir'
  const versao = useRef(0);
  const salvandoAgora = useRef(false);
  const atual = useRef(null);
  const revisao = useRef(null); // draft revision last seen (optimistic lock against another editor)
  const previa = useRef(null);
  atual.current = conteudo;
  const conteudoPrevia = useDeferredValue(conteudo);

  function receber(r) {
    revisao.current = r.revisao;
    setRel(r);
    setConteudo(r.conteudo);
    setAlterado(false);
    if (!r.podeEditar) setModo('ver');
  }

  useEffect(() => {
    api.auditorias.documentos.obter(id).then(receber).catch((e) => { toast.error(e.message); navigate('/auditorias/documentos'); });
    api.auditorias.timbrado.info().then(setTimbrado).catch(() => setTimbrado({ existe: false }));
  }, [id]);

  // Saves by itself a moment after the last change; text typed while saving is kept.
  useEffect(() => {
    if (!alterado || !rel?.podeEditar) return undefined;
    const t = setTimeout(async () => {
      if (salvandoAgora.current) return;
      salvandoAgora.current = true;
      const v = versao.current;
      setGravacao('salvando');
      try {
        const r = await api.auditorias.documentos.salvar(rel.id, atual.current, revisao.current);
        revisao.current = r.revisao;
        setRel(r);
        if (versao.current === v) setAlterado(false);
        setGravacao(new Date());
      } catch (e) {
        setGravacao('erro');
        toast.error(`Não foi possível salvar: ${e.message}`);
      } finally {
        salvandoAgora.current = false;
        if (versao.current !== v) setRepetir((n) => n + 1);
      }
    }, ESPERA_AUTOSALVAR);
    return () => clearTimeout(t);
  }, [conteudo, alterado, repetir]);

  useEffect(() => {
    if (!alterado) return undefined;
    const aviso = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [alterado]);

  useEffect(() => {
    if (imprimir && modo === 'ver') {
      setImprimir(false);
      setTimeout(() => window.print(), 50);
    }
  }, [imprimir, modo]);

  if (!rel || !conteudo) return <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div>;

  const editavel = rel.podeEditar;
  const numero = numeroDoRelatorio(rel);
  const mudar = (fn) => { versao.current++; setConteudo((c) => fn(structuredClone(c))); setAlterado(true); };

  async function salvar({ silencioso = false } = {}) {
    if (!alterado) return rel;
    versao.current++;
    const r = await api.auditorias.documentos.salvar(rel.id, atual.current, revisao.current);
    receber(r);
    setGravacao(new Date());
    if (!silencioso) toast.success('Rascunho salvo.');
    return r;
  }

  async function acao(fn) {
    setOcupado(true);
    try { await fn(); } catch (e) { toast.error(e.message); } finally { setOcupado(false); }
  }

  /** The author saves first; the reviewer and the director sign what is there. */
  const abrirAssinatura = () => acao(async () => {
    if (rel.podeEditar) {
      const r = await salvar({ silencioso: true });
      if (r.pendencias?.length) { toast.error('Complete o relatório antes de assinar (veja o que falta, acima).'); return; }
    }
    setModal('assinar');
  });

  async function assinar(senha) {
    const r = await api.auditorias.documentos.assinar(rel.id, senha);
    const papel = rel.podeAssinar;
    setModal(null);
    receber(r);
    window.dispatchEvent(new Event('auditorias:assinaturas'));
    toast.success(papel === 'elaboracao' ? `Assinado: relatório nº ${numeroDoRelatorio(r)} enviado para revisão.`
      : papel === 'revisao' ? 'Revisão assinada: o relatório segue para a aprovação.' : 'Aprovação assinada: relatório aprovado.');
  }

  /** Sent back, the report is a draft again: only its authors see it, so the list opens. */
  async function devolver(motivo) {
    await api.auditorias.documentos.devolver(rel.id, motivo);
    setModal(null);
    window.dispatchEvent(new Event('auditorias:assinaturas'));
    toast.success('Relatório devolvido ao autor, com o motivo.');
    navigate('/auditorias/documentos');
  }

  async function reabrir(motivo) {
    receber(await api.auditorias.documentos.reabrir(rel.id, motivo));
    setModal(null);
    setModo(MODO_INICIAL());
    toast.success('Relatório reaberto como rascunho (mantém o número; as assinaturas foram retiradas).');
  }

  const escolherRevisor = (valor) => acao(async () => {
    const r = await api.auditorias.documentos.definirRevisor(rel.id, valor ? Number(valor) : null);
    setRel(r);
    setConteudo((c) => ({ ...c, assinaturas: r.conteudo.assinaturas }));
  });

  const atualizarDados = () => acao(async () => {
    await salvar({ silencioso: true });
    const r = await api.auditorias.documentos.atualizarDados(rel.id);
    receber(r);
    const partes = [
      r.adicionadas ? `${r.adicionadas} não conformidade(s) nova(s) no fim da análise` : null,
      r.fotosNovas ? `${r.fotosNovas} foto(s) nova(s)` : null,
    ].filter(Boolean);
    toast.success(partes.length ? `Números atualizados; incluídas ${partes.join(' e ')}.` : 'Números do período atualizados; nada novo a incluir.');
  });

  const excluir = () => acao(async () => {
    if (!window.confirm(rel.status !== 'rascunho' ? 'Excluir este relatório assinado? Não há como desfazer.' : 'Excluir este rascunho?')) return;
    await api.auditorias.documentos.remover(rel.id);
    setAlterado(false);
    toast.success('Relatório excluído.');
    navigate('/auditorias/documentos');
  });

  const baixarWord = () => acao(async () => {
    await salvar({ silencioso: true });
    await baixarArquivo(api.auditorias.documentos.urlDocx(rel.id), 'relatorio-auditoria.docx');
  });

  /** In the side-by-side mode the preview follows the section being edited. */
  function acompanhar(secaoId) {
    const caixa = previa.current;
    const alvo = caixa?.querySelector(`[data-secao="${secaoId}"]`);
    if (!caixa || !alvo) return;
    const topo = caixa.scrollTop + alvo.getBoundingClientRect().top - caixa.getBoundingClientRect().top - 12;
    caixa.scrollTo({ top: topo, behavior: 'smooth' });
  }

  const secoes = numerarSecoes(conteudo.secoes);
  const setSecao = (sid, campo, valor) => mudar((c) => { c.secoes.find((s) => s.id === sid)[campo] = valor; return c; });
  const setNc = (i, campo, valor) => mudar((c) => { c.analise.ncs[i][campo] = valor; return c; });
  const moverNc = (i, d) => mudar((c) => { const [x] = c.analise.ncs.splice(i, 1); c.analise.ncs.splice(i + d, 0, x); return c; });

  const statusGravacao = gravacao === 'salvando' ? 'Salvando…'
    : gravacao === 'erro' ? 'Não salvo: tente "Salvar"'
      : alterado ? 'Alterações a salvar…'
        : gravacao instanceof Date ? `Salvo às ${gravacao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Tudo salvo';

  const formulario = (
    <div className="aud-doc-form">
      {secoes.map((s) => (
        <section key={s.id} className="card aud-doc-secao" onFocusCapture={() => acompanhar(s.id)}>
          <div className="aud-doc-secao-titulo">
            <span className="aud-doc-numero">{s.numero}</span>
            <input aria-label={`Título da seção ${s.numero}`} value={s.titulo} onChange={(e) => setSecao(s.id, 'titulo', e.target.value)} />
          </div>

          {s.tipo === 'texto' && (
            <>
              <AreaTexto value={s.texto} onChange={(v) => setSecao(s.id, 'texto', v)} aria-label={s.titulo} linhasMin={4} />
              <DicaMarcacao />
            </>
          )}

          {s.tipo === 'dados' && (
            <div className="aud-doc-grade">
              {[
                ['setor', 'Setor auditado'], ['responsavel', 'Profissional responsável'], ['direcao', 'Direção vinculada'],
                ['email', 'E-mail do setor'], ['competencia', 'Mês de competência'], ['ano', 'Ano'],
              ].map(([campo, rotulo]) => (
                <div className="form-row" key={campo}>
                  <label htmlFor={`id-${campo}`}>{rotulo}</label>
                  <input id={`id-${campo}`} value={conteudo.identificacao?.[campo] ?? ''} maxLength={120}
                    onChange={(e) => mudar((c) => { c.identificacao[campo] = e.target.value; return c; })} />
                </div>
              ))}
            </div>
          )}

          {s.tipo === 'analise' && (
            <>
              <label className="aud-rel-rotulo" htmlFor="an-intro">Introdução da análise</label>
              <AreaTexto id="an-intro" value={conteudo.analise.intro} onChange={(v) => mudar((c) => { c.analise.intro = v; return c; })} linhasMin={2} />
              <label className="aud-doc-check">
                <input type="checkbox" checked={conteudo.analise.tabelas} onChange={(e) => mudar((c) => { c.analise.tabelas = e.target.checked; return c; })} />
                Incluir os quadros de conformidade por seção e das auditorias do período
              </label>

              <h4 className="aud-doc-subtitulo">Não conformidades e melhorias ({conteudo.analise.ncs.length})</h4>
              {conteudo.analise.ncs.length === 0 && <p className="muted">Nenhuma não conformidade nas auditorias concluídas do período. Inclua itens à mão, se precisar.</p>}
              {conteudo.analise.ncs.map((nc, i) => (
                <div key={i} className="aud-doc-nc">
                  <div className="aud-doc-nc-topo">
                    <span className="aud-doc-numero">{i + 1}</span>
                    <input aria-label={`Título do item ${i + 1}`} placeholder="Título (ex.: Ausência de sinalização de segurança)" value={nc.titulo}
                      onChange={(e) => setNc(i, 'titulo', e.target.value)} />
                    <select aria-label={`Situação do item ${i + 1}`} value={nc.situacao} onChange={(e) => setNc(i, 'situacao', e.target.value)}>
                      {SITUACOES.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
                    </select>
                    <span className="aud-doc-nc-botoes">
                      <button type="button" className="ghost" aria-label="Subir" disabled={i === 0} onClick={() => moverNc(i, -1)}><ArrowUp size={14} /></button>
                      <button type="button" className="ghost" aria-label="Descer" disabled={i === conteudo.analise.ncs.length - 1} onClick={() => moverNc(i, 1)}><ArrowDown size={14} /></button>
                      <button type="button" className="ghost danger" aria-label={`Remover item ${i + 1}`}
                        onClick={() => mudar((c) => { c.analise.ncs.splice(i, 1); return c; })}><Trash2 size={14} /></button>
                    </span>
                  </div>
                  <div className="form-row">
                    <label htmlFor={`nc-av-${i}`}>Avaliador</label>
                    <input id={`nc-av-${i}`} value={nc.avaliador} onChange={(e) => setNc(i, 'avaliador', e.target.value)} />
                  </div>
                  <div className="form-row">
                    <label htmlFor={`nc-desc-${i}`}>Descrição primária</label>
                    <AreaTexto id={`nc-desc-${i}`} value={nc.descricao} onChange={(v) => setNc(i, 'descricao', v)} linhasMin={2} />
                  </div>
                  <div className="form-row">
                    <label htmlFor={`nc-rec-${i}`}>Recomendação de melhoria</label>
                    <AreaTexto id={`nc-rec-${i}`} value={nc.recomendacao} onChange={(v) => setNc(i, 'recomendacao', v)} linhasMin={2}
                      placeholder="Ex.: Providenciar a instalação de sinalização de segurança visível e adequada…" />
                  </div>
                  <div className="form-row">
                    <span className="aud-rel-rotulo">Prazo de execução</span>
                    <EscolhaPrazo valor={nc.prazo ?? ''} onChange={(v) => setNc(i, 'prazo', v)} />
                  </div>
                  {(nc.evidencias ?? []).length > 0 && (
                    <div className="form-row">
                      <span className="aud-rel-rotulo"><Camera size={12} /> Evidências (saem como figuras abaixo do item)</span>
                      <FotosDoRelatorio fotos={nc.evidencias} onChange={(lista) => setNc(i, 'evidencias', lista)} />
                    </div>
                  )}
                </div>
              ))}
              <button type="button" className="secondary" onClick={() => mudar((c) => { c.analise.ncs.push(novaNc(c.avaliador)); return c; })}>
                <Plus size={14} /> Incluir item
              </button>

              <label className="aud-rel-rotulo" htmlFor="an-nota" style={{ marginTop: 14 }}>Nota ao fim da análise</label>
              <AreaTexto id="an-nota" value={conteudo.analise.nota} onChange={(v) => mudar((c) => { c.analise.nota = v; return c; })} linhasMin={1} />
            </>
          )}
        </section>
      ))}

      <section className="card aud-doc-secao" onFocusCapture={() => acompanhar('registros')}>
        <div className="aud-doc-secao-titulo"><span className="aud-doc-numero"><Camera size={14} /></span><strong>Registro fotográfico da auditoria (Apêndice A)</strong></div>
        {(conteudo.registros ?? []).length > 0
          ? <FotosDoRelatorio fotos={conteudo.registros} onChange={(lista) => mudar((c) => { c.registros = lista; return c; })} />
          : <p className="muted" style={{ margin: 0 }}>Sem fotos gerais nas auditorias do período. As fotos anexadas em "Evidências da auditoria" (ou em itens que não ficaram não conformes) aparecem aqui.</p>}
      </section>

      <section className="card aud-doc-secao" onFocusCapture={() => acompanhar('assinaturas')}>
        <div className="aud-doc-secao-titulo"><span className="aud-doc-numero">✎</span><strong>Assinaturas (elaboração, revisão e aprovação)</strong></div>
        <p className="muted" style={{ margin: '0 0 4px', fontSize: 12.5 }}>
          Cada pessoa assina no sistema com a própria senha; nome, cargo e registro no conselho saem do cadastro de usuários.
        </p>
        <div className="aud-doc-assinaturas">
          <fieldset>
            <legend>{PAPEIS.elaboracao}</legend>
            <span>Quem assinar e enviar (auditor deste setor). {rel.assinante && <>Se for você: <b>{rel.assinante.nome}</b>{rel.assinante.cargo ? `, ${rel.assinante.cargo}` : ''}{rel.assinante.registro ? `, ${rel.assinante.registro}` : ''}.</>}</span>
          </fieldset>
          <fieldset>
            <legend>{PAPEIS.revisao}</legend>
            {(rel.revisores ?? []).length ? (
              <select aria-label="Quem revisa" value={rel.revisor_id ?? ''} onChange={(e) => escolherRevisor(e.target.value)} disabled={ocupado}>
                <option value="">Escolha quem revisa…</option>
                {rel.revisores.map((r) => <option key={r.id} value={r.id}>{r.nome}{r.cargo ? ` – ${r.cargo}` : ''}</option>)}
              </select>
            ) : <span className="error-text">Nenhum revisor definido para esta auditoria: peça ao master (Auditorias → Responsáveis).</span>}
          </fieldset>
          <fieldset>
            <legend>{PAPEIS.aprovacao}</legend>
            {(rel.aprovadores ?? []).length
              ? <span>Direção: {rel.aprovadores.join(', ')}{rel.aprovadores.length > 1 ? ' (qualquer um aprova)' : ''}.</span>
              : <span className="error-text">Nenhum diretor definido para aprovar: peça ao master (Auditorias → Responsáveis).</span>}
          </fieldset>
        </div>
      </section>
    </div>
  );

  const folha = (
    <DocumentoRelatorio relatorio={modo === 'lado' ? conteudoPrevia : conteudo} numero={numero} rascunho={rel.status === 'rascunho'} timbrado={timbrado} />
  );

  return (
    <div className="aud-doc-editor">
      <div className="toolbar aud-doc-barra">
        <div>
          <Link to="/auditorias/documentos" className="aud-voltar"><ArrowLeft size={14} /> Relatórios</Link>
          <h2 style={{ margin: '4px 0 0' }}>
            Relatório {numero ? `nº ${numero}` : '(rascunho)'} · {rel.modelo.setor}
          </h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {conteudo.periodo?.texto} · <span className={`tag ${ETAPAS[rel.status]?.tag ?? ''}`}>{rel.etapa}</span>{' '}
            {rel.status !== 'rascunho'
              ? `emitido em ${formatarDataHora(rel.emitido_em)}${rel.emitido_por_nome ? ` por ${rel.emitido_por_nome}` : ''}`
              : `rascunho de ${rel.autor ?? '—'}`}
            {editavel && <span className={`aud-gravacao${gravacao === 'erro' ? ' erro' : ''}`} role="status"> · {statusGravacao}</span>}
          </div>
        </div>
        <div className="aud-doc-acoes">
          {editavel && (
            <div className="segmented" role="group" aria-label="Modo">
              <button type="button" className={modo === 'lado' ? 'active' : ''} onClick={() => setModo('lado')} title="Editar com a folha ao lado"><Columns2 size={13} /> Lado a lado</button>
              <button type="button" className={modo === 'editar' ? 'active' : ''} onClick={() => setModo('editar')}><Pencil size={13} /> Editar</button>
              <button type="button" className={modo === 'ver' ? 'active' : ''} onClick={() => setModo('ver')}><Eye size={13} /> Visualizar</button>
            </div>
          )}
          {editavel && <button type="button" className="secondary" onClick={() => acao(() => salvar())} disabled={!alterado || ocupado}><Save size={14} /> Salvar</button>}
          <button type="button" className="secondary" onClick={() => { setModo('ver'); setImprimir(true); }} disabled={ocupado}><Printer size={14} /> Imprimir / PDF</button>
          <button type="button" className="secondary" onClick={baixarWord} disabled={ocupado}><FileDown size={14} /> Word</button>
          {editavel && <button type="button" className="secondary" onClick={atualizarDados} disabled={ocupado} title="Recalcula os números do período e inclui não conformidades de auditorias concluídas depois"><RefreshCw size={14} /> Atualizar dados</button>}
          {rel.podeDevolver && <button type="button" className="secondary" onClick={() => setModal('devolver')} disabled={ocupado}><Undo2 size={14} /> Devolver ao autor</button>}
          {rel.podeAssinar && (
            <button type="button" onClick={abrirAssinatura} disabled={ocupado}>
              <PenLine size={14} /> {rel.podeAssinar === 'elaboracao' ? 'Assinar e enviar' : `Assinar ${PALAVRA_PAPEL[rel.podeAssinar]}`}
            </button>
          )}
          {rel.podeReabrir && admin && <button type="button" className="secondary" onClick={() => setModal('reabrir')} disabled={ocupado}><RotateCcw size={14} /> Reabrir</button>}
          {rel.podeExcluir && <button type="button" className="ghost danger" onClick={excluir} disabled={ocupado} aria-label="Excluir relatório" title="Excluir"><Trash2 size={14} /></button>}
        </div>
      </div>

      {modal === 'assinar' && <ModalAssinatura rel={rel} onAssinar={assinar} onFechar={() => setModal(null)} />}
      {modal === 'devolver' && (
        <ModalMotivo titulo="Devolver ao autor" obrigatorio rotuloBotao="Devolver" onConfirmar={devolver} onFechar={() => setModal(null)}
          explicacao="O relatório volta a ser rascunho, com o mesmo número, para o autor corrigir e assinar de novo. As assinaturas dadas são retiradas e o motivo fica no histórico." />
      )}
      {modal === 'reabrir' && (
        <ModalMotivo titulo="Reabrir o relatório" rotuloBotao="Reabrir" onConfirmar={reabrir} onFechar={() => setModal(null)}
          explicacao="O relatório volta a ser rascunho, com o mesmo número. As assinaturas são retiradas: autor, revisor e direção assinam de novo." />
      )}

      <div className="card aud-doc-tramite">
        <FluxoAssinaturas rel={rel} />
        {rel.status === 'rascunho' && rel.tramites?.at(-1)?.acao === 'devolveu' && (
          <p className="aud-devolvido" role="status">
            <Undo2 size={14} /> <span><b>Devolvido por {rel.tramites.at(-1).nome}</b> em {formatarDataHora(rel.tramites.at(-1).criado_em)}: {rel.tramites.at(-1).motivo}</span>
          </p>
        )}
        {rel.tramites?.length > 0 && (
          <details className="aud-tramites">
            <summary><History size={13} /> Histórico ({rel.tramites.length})</summary>
            <ul>
              {rel.tramites.map((t, i) => (
                <li key={i}>
                  <span className="muted">{formatarDataHora(t.criado_em)}</span> · <b>{t.nome}</b> · {t.rotulo}{t.motivo ? `: "${t.motivo}"` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {editavel && rel.pendencias?.length > 0 && (
        <div className="card aud-doc-pendencias" role="status">
          <CircleAlert size={16} />
          <div>
            <strong>Para assinar e enviar, falta:</strong>
            <ul>{rel.pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        </div>
      )}

      <div className="card aud-doc-resumo">
        <span>Período: <b>{formatarData(conteudo.periodo?.inicio)} a {formatarData(conteudo.periodo?.fim)}</b></span>
        <span>Auditorias concluídas: <b>{conteudo.resumo?.quantidade ?? 0}</b></span>
        <span>Conformidade: <Conformidade valor={conteudo.resumo?.conformidade} /></span>
        <span>Itens não conformes: <b>{conteudo.resumo?.naoConformes ?? 0}</b></span>
        <span className="muted">Modelo {conteudo.controle?.codigo} · versão {conteudo.controle?.versao}</span>
      </div>

      {!editavel || modo === 'ver' ? (
        <div className="aud-doc-previa">{folha}</div>
      ) : modo === 'lado' ? (
        <div className="aud-doc-lado">
          {formulario}
          <div className="aud-doc-previa aud-doc-previa-lateral" ref={previa} aria-label="Prévia da folha">{folha}</div>
        </div>
      ) : formulario}
    </div>
  );
}
