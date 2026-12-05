import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardCheck, FileText, Plus, UserCog, Users, AlertTriangle, WifiOff, CloudUpload } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, nomeCurto } from '../../components/labels.js';
import { Conformidade, StatusAuditoria, Progresso, referenciaDaAuditoria, rotuloNucleo } from './comum.jsx';
import { ehFalhaDeRede, lerPainel, gravarPainel, lerPendente } from './offline.js';

const FILTROS_STATUS = [
  { id: '', label: 'Todas' },
  { id: 'rascunho', label: 'Rascunhos' },
  { id: 'concluida', label: 'Concluídas' },
];

/** Start of the module: one card per sector template, then the audits list. */
export default function PainelAuditorias({ admin }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [dados, setDados] = useState(null);
  const [auditorias, setAuditorias] = useState(null);
  const [modelo, setModelo] = useState('');
  const [status, setStatus] = useState('');
  const [criando, setCriando] = useState(null);
  // Núcleo picked on each card, when the user's position acts in more than one.
  const [nucleoEscolhido, setNucleoEscolhido] = useState({});
  // Offline: the last data seen on this device, with when it was saved.
  const [copiaDe, setCopiaDe] = useState(null);

  useEffect(() => {
    api.auditorias.modelos()
      .then((d) => { setDados(d); gravarPainel({ dados: d }); })
      .catch((e) => {
        const copia = ehFalhaDeRede(e) ? lerPainel() : null;
        if (copia?.dados) { setDados(copia.dados); setCopiaDe(copia.em); } else toast.error(e.message);
      });
  }, []);

  useEffect(() => {
    setAuditorias(null);
    const chave = `${modelo}|${status}`;
    api.auditorias.listar({ modelo, status })
      .then((l) => { setAuditorias(l); gravarPainel({ listas: { [chave]: l } }); })
      .catch((e) => {
        const copia = ehFalhaDeRede(e) ? lerPainel() : null;
        if (copia?.listas?.[chave]) { setAuditorias(copia.listas[chave]); setCopiaDe(copia.em); return; }
        if (!ehFalhaDeRede(e)) toast.error(e.message);
        setAuditorias([]);
      });
  }, [modelo, status]);

  async function nova(codigo, nucleo) {
    setCriando(codigo);
    try {
      const a = await api.auditorias.criar(codigo, nucleo);
      navigate(`/auditorias/${a.id}`);
    } catch (e) {
      toast.error(ehFalhaDeRede(e)
        ? 'Sem conexão: para abrir uma auditoria nova é preciso estar na rede. As que já estão abertas podem ser preenchidas sem rede.'
        : e.message);
      setCriando(null);
    }
  }

  const modelos = dados?.modelos ?? [];
  // Núcleos of the templates this person sees (SCIRAS, Qualidade…), for the subtitle.
  const nucleosVisiveis = (dados?.nucleos ?? []).filter((n) => modelos.some((m) => (m.nucleos ?? [m.nucleo]).includes(n.id)));

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Auditorias</h2>
          {nucleosVisiveis.length ? (
            <div className="aud-nucleos-lista" aria-label="Núcleos">
              {nucleosVisiveis.map((n) => <span key={n.id}><b>{n.id}</b>{n.nome}</span>)}
            </div>
          ) : <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Checklists e fichas de auditoria por setor</div>}
        </div>
        {admin && <Link className="button secondary" to="/auditorias/responsaveis"><UserCog size={14} /> Responsáveis</Link>}
      </div>

      {copiaDe && (
        <div className="aud-sem-rede" role="status">
          <WifiOff size={18} />
          <div>
            <b>Sem conexão com o servidor.</b>
            <span>Mostrando os dados salvos neste aparelho às {new Date(copiaDe).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. As auditorias já abertas podem ser preenchidas; as marcações sobem quando a rede voltar.</span>
          </div>
        </div>
      )}

      {dados && modelos.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <ClipboardCheck size={34} />
            <strong>Você ainda não tem função em nenhuma auditoria</strong>
            <span>O master define, em Auditorias → Responsáveis, quem audita, revisa e aprova cada setor.</span>
          </div>
        </div>
      )}

      <div className="aud-modelos">
        {!dados && [0, 1, 2].map((i) => <div key={i} className="card aud-modelo"><span className="skeleton skeleton-line" style={{ width: '60%' }} /></div>)}
        {modelos.map((m) => (
          <article key={m.codigo} className="card aud-modelo">
            <div className="aud-modelo-topo">
              <span className="aud-nucleo">{m.nucleo}</span>
              <span className="muted" style={{ fontSize: 11.5 }}>{m.documento.codigo} · v{m.documento.versao}</span>
            </div>
            <h3>{m.setor}</h3>
            <p className="muted">{m.titulo}</p>

            <div className="aud-modelo-numeros">
              <div><b>{m.concluidas}</b><small>concluídas</small></div>
              <div><b>{m.rascunhos}</b><small>em rascunho</small></div>
              <div>
                <Conformidade valor={m.ultima?.conformidade ?? null} />
                <small>{m.ultima ? `última, ${formatarData(m.ultima.data_referencia)}` : 'sem auditoria concluída'}</small>
              </div>
            </div>

            <div className="aud-responsaveis">
              <Users size={13} />
              {m.responsaveis.some((r) => r.funcao !== 'revisor')
                ? m.responsaveis.filter((r) => r.funcao !== 'revisor').map((r) => <span key={r.id} className="tag">{nomeCurto(r.nome || r.usuario)}</span>)
                : <span className="tag aviso"><AlertTriangle size={11} /> Sem auditor</span>}
              {m.responsaveis.filter((r) => r.funcao === 'revisor').map((r) => (
                <span key={r.id} className="tag status-em_andamento" title="Revisa os relatórios">rev. {nomeCurto(r.nome || r.usuario)}</span>
              ))}
            </div>

            {m.escreve !== false && m.meusNucleos?.length > 1 && (
              <div className="aud-modelo-nucleo">
                <span id={`nucleo-${m.codigo}`}>Núcleo desta auditoria</span>
                <div className="segmented segmented-sm" role="radiogroup" aria-labelledby={`nucleo-${m.codigo}`}>
                  {m.meusNucleos.map((id) => {
                    const ativo = (nucleoEscolhido[m.codigo] ?? m.meusNucleos[0]) === id;
                    return (
                      <button key={id} type="button" role="radio" aria-checked={ativo} className={ativo ? 'active' : ''}
                        title={rotuloNucleo(dados.nucleos, id)}
                        onClick={() => setNucleoEscolhido((s) => ({ ...s, [m.codigo]: id }))}>
                        {rotuloNucleo(dados.nucleos, id, true)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="aud-modelo-acoes">
              {m.escreve !== false ? (
                <button onClick={() => nova(m.codigo, m.meusNucleos?.length > 1 ? (nucleoEscolhido[m.codigo] ?? m.meusNucleos[0]) : undefined)} disabled={criando === m.codigo}>
                  <Plus size={14} /> {criando === m.codigo ? 'Abrindo…' : 'Nova auditoria'}
                </button>
              ) : (
                <Link className="button" to="/auditorias/documentos">
                  <FileText size={14} /> {m.funcao === 'revisor' ? 'Relatórios para revisar' : 'Relatórios para aprovar'}
                </Link>
              )}
              <Link className="button secondary" to={`/auditorias/modelos/${m.codigo}`}><FileText size={14} /> Ver modelo</Link>
            </div>
          </article>
        ))}
      </div>

      {modelos.length > 0 && (
        <div className="card">
          <div className="aud-lista-topo">
            <div className="card-title" style={{ margin: 0 }}><ClipboardCheck size={16} /> Auditorias realizadas</div>
            <div className="fat-filtros">
              <select value={modelo} onChange={(e) => setModelo(e.target.value)} aria-label="Setor">
                <option value="">Todos os setores</option>
                {modelos.map((m) => <option key={m.codigo} value={m.codigo}>{m.setor}</option>)}
              </select>
              <div className="segmented segmented-sm" role="group" aria-label="Situação">
                {FILTROS_STATUS.map((f) => (
                  <button key={f.id} type="button" className={status === f.id ? 'active' : ''} onClick={() => setStatus(f.id)}>{f.label}</button>
                ))}
              </div>
            </div>
          </div>

          {!auditorias ? <p className="muted">Carregando…</p> : auditorias.length === 0 ? (
            <div className="empty-state"><ClipboardCheck size={26} /> Nenhuma auditoria {status === 'concluida' ? 'concluída' : status === 'rascunho' ? 'em rascunho' : 'registrada'} ainda.</div>
          ) : (
            <div className="table-wrap">
              <table className="clickable">
                <thead>
                  <tr>
                    <th>Referência</th>
                    <th>Setor</th>
                    <th>Situação</th>
                    <th>Respondido</th>
                    <th className="num">Não conformes</th>
                    <th className="num">Conformidade</th>
                    <th>Auditor(a)</th>
                  </tr>
                </thead>
                <tbody>
                  {auditorias.map((a) => (
                    <tr key={a.id} tabIndex={0} onClick={() => navigate(`/auditorias/${a.id}`)}
                      onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/auditorias/${a.id}`); }}>
                      <td className="nowrap">{referenciaDaAuditoria(a)}</td>
                      <td><div className="cell-main">{a.setor}</div><div className="cell-sub">{a.titulo}</div></td>
                      <td>
                        <StatusAuditoria status={a.status} />
                        {lerPendente(a.id) && <span className="tag aviso" style={{ marginLeft: 4 }} title="Marcações feitas sem rede, guardadas neste aparelho; sobem ao abrir a auditoria com rede"><CloudUpload size={11} /> no aparelho</span>}
                      </td>
                      <td><Progresso respondidos={a.respondidos} total={a.total_itens} /></td>
                      <td className="num">{a.nao_conformes}</td>
                      <td className="num"><Conformidade valor={a.conformidade} /></td>
                      <td>{a.campos?.auditor || a.campos?.avaliador || a.autor || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
