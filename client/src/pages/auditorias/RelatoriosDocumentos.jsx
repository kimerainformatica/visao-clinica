import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FilePlus2, FileText, ClipboardCheck, PenLine } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarDataHora } from '../../components/labels.js';
import { AbasRelatorios, Conformidade, rotuloNucleo } from './comum.jsx';
import { hoje, intervaloDe, numeroDoRelatorio, ETAPAS, PAPEIS } from './relatorioTexto.js';

const TIPOS = [
  { id: 'semanal', label: 'Semanal' },
  { id: 'mensal', label: 'Mensal' },
  { id: 'trimestral', label: 'Trimestral' },
  { id: 'personalizado', label: 'Personalizado' },
];

function refPadrao(tipo) {
  const h = hoje();
  if (tipo === 'mensal') return h.slice(0, 7);
  if (tipo === 'trimestral') return `${h.slice(0, 4)}-T${Math.floor((Number(h.slice(5, 7)) - 1) / 3) + 1}`;
  return h;
}

function trimestres() {
  const ano = Number(hoje().slice(0, 4));
  const lista = [];
  for (let y = ano; y >= ano - 2; y--) for (let t = 4; t >= 1; t--) lista.push({ valor: `${y}-T${t}`, rotulo: `${t}º trimestre de ${y}` });
  return lista;
}

/**
 * Report documents of the Auditorias module (Norma Zero): the list and a new
 * report from the template of a sector, for a week, a month, a quarter or
 * any range. The consolidated page sends ?modelo&inicio&fim to start one.
 */
export default function RelatoriosDocumentos({ admin }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [modelos, setModelos] = useState(null);
  const [lista, setLista] = useState(null);
  const [modelo, setModelo] = useState(params.get('modelo') || '');
  const vindoDoConsolidado = Boolean(params.get('inicio') && params.get('fim'));
  const [tipo, setTipo] = useState(vindoDoConsolidado ? 'personalizado' : 'mensal');
  const [ref, setRef] = useState(refPadrao('mensal'));
  const [inicio, setInicio] = useState(params.get('inicio') || '');
  const [fim, setFim] = useState(params.get('fim') || '');
  const [criando, setCriando] = useState(false);
  const [nucleos, setNucleos] = useState([]);
  const [nucleo, setNucleo] = useState('');
  const [filtro, setFiltro] = useState('');
  const [soMinhas, setSoMinhas] = useState(params.get('assinar') === '1');

  useEffect(() => {
    api.auditorias.modelos()
      .then((d) => {
        setModelos(d.modelos);
        setNucleos(d.nucleos ?? []);
        // A new report is written by the template's auditors (reviewers and directors sign).
        setModelo((m) => m || d.modelos.find((x) => x.escreve)?.codigo || '');
      })
      .catch((e) => { toast.error(e.message); setModelos([]); });
    api.auditorias.documentos.listar().then(setLista).catch((e) => { toast.error(e.message); setLista([]); });
  }, []);

  const intervalo = useMemo(() => intervaloDe(tipo, ref, inicio, fim), [tipo, ref, inicio, fim]);

  function escolherTipo(t) {
    setTipo(t);
    if (t !== 'personalizado') setRef(refPadrao(t));
    else if (intervalo) { setInicio(intervalo.inicio); setFim(intervalo.fim); }
  }

  async function criar(e) {
    e.preventDefault();
    if (!modelo || !intervalo) return;
    setCriando(true);
    try {
      const r = await api.auditorias.documentos.criar({ modelo, ...intervalo, nucleo: opcoesNucleo.length > 1 ? (nucleo || opcoesNucleo[0]) : undefined });
      toast.success('Relatório criado a partir do modelo. Revise os textos antes de emitir.');
      navigate(`/auditorias/documentos/${r.id}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCriando(false);
    }
  }

  const paraAssinar = (lista ?? []).filter((r) => r.minhaAssinatura);
  const visiveis = (lista ?? []).filter((r) => (!filtro || r.modelo === filtro) && (!soMinhas || r.minhaAssinatura));
  const escreve = (modelos ?? []).filter((m) => m.escreve);
  // A position in more than one núcleo (NEP/SCIRAS) picks the report's: it takes the audits of that núcleo.
  const opcoesNucleo = (modelos ?? []).find((m) => m.codigo === modelo)?.meusNucleos ?? [];

  return (
    <div className="aud-docs">
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Relatórios de auditoria</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Documento padronizado pela Norma Zero, feito a partir do modelo de cada setor e das auditorias concluídas no período</div>
        </div>
      </div>
      <AbasRelatorios admin={admin} />

      {modelos && modelos.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <ClipboardCheck size={34} />
            <strong>Nenhuma auditoria disponível</strong>
            <span>Os relatórios aparecem para os setores em que você é responsável.</span>
          </div>
        </div>
      )}

      {paraAssinar.length > 0 && !soMinhas && (
        <button type="button" className="card aud-docs-pendentes" onClick={() => setSoMinhas(true)}>
          <PenLine size={18} />
          <span><b>{paraAssinar.length} relatório(s) aguardando a sua assinatura</b><small>Abra, confira e assine (ou devolva ao autor com o motivo).</small></span>
        </button>
      )}

      {escreve.length > 0 && (
        <form className="card aud-docs-novo" onSubmit={criar}>
          <h3><FilePlus2 size={16} /> Novo relatório</h3>
          <div className="aud-rel-controles">
            <div className="form-row">
              <label htmlFor="doc-modelo">Auditoria</label>
              <select id="doc-modelo" value={modelo} onChange={(e) => { setModelo(e.target.value); setNucleo(''); }}>
                {escreve.map((m) => <option key={m.codigo} value={m.codigo}>{m.setor} · {m.titulo}</option>)}
              </select>
            </div>
            {opcoesNucleo.length > 1 && (
              <div className="form-row">
                <label htmlFor="doc-nucleo">Núcleo</label>
                <select id="doc-nucleo" value={nucleo || opcoesNucleo[0]} onChange={(e) => setNucleo(e.target.value)}>
                  {opcoesNucleo.map((id) => <option key={id} value={id}>{rotuloNucleo(nucleos, id)}</option>)}
                </select>
              </div>
            )}
            <div className="form-row">
              <span className="aud-rel-rotulo" id="doc-periodo">Período</span>
              <div className="segmented" role="group" aria-labelledby="doc-periodo">
                {TIPOS.map((t) => (
                  <button key={t.id} type="button" className={tipo === t.id ? 'active' : ''} onClick={() => escolherTipo(t.id)}>{t.label}</button>
                ))}
              </div>
            </div>
            {tipo === 'semanal' && (
              <div className="form-row">
                <label htmlFor="doc-semana">Semana (qualquer dia dela)</label>
                <input id="doc-semana" type="date" value={ref} onChange={(e) => setRef(e.target.value)} />
              </div>
            )}
            {tipo === 'mensal' && (
              <div className="form-row">
                <label htmlFor="doc-mes">Mês</label>
                <input id="doc-mes" type="month" value={ref} onChange={(e) => setRef(e.target.value)} />
              </div>
            )}
            {tipo === 'trimestral' && (
              <div className="form-row">
                <label htmlFor="doc-tri">Trimestre</label>
                <select id="doc-tri" value={ref} onChange={(e) => setRef(e.target.value)}>
                  {trimestres().map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
              </div>
            )}
            {tipo === 'personalizado' && (
              <>
                <div className="form-row">
                  <label htmlFor="doc-inicio">De</label>
                  <input id="doc-inicio" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
                </div>
                <div className="form-row">
                  <label htmlFor="doc-fim">Até</label>
                  <input id="doc-fim" type="date" value={fim} min={inicio || undefined} onChange={(e) => setFim(e.target.value)} />
                </div>
              </>
            )}
            <div className="form-row aud-docs-criar">
              <span className="muted">{intervalo ? `${formatarData(intervalo.inicio)} a ${formatarData(intervalo.fim)}` : 'Escolha o período'}</span>
              <button type="submit" disabled={!intervalo || !modelo || criando}><FilePlus2 size={14} /> {criando ? 'Gerando…' : 'Gerar relatório'}</button>
            </div>
          </div>
          <p className="muted aud-docs-dica">
            O relatório começa com os textos do modelo do setor, as não conformidades das auditorias concluídas no período e os números
            de conformidade. Tudo pode ser editado no rascunho. Ao assinar e enviar, ele recebe o número e segue para a revisão e a aprovação.
          </p>
        </form>
      )}

      <div className="card">
        <div className="aud-docs-topo">
          <h3><FileText size={16} /> Relatórios</h3>
          <div className="segmented segmented-sm" role="group" aria-label="Mostrar">
            <button type="button" className={!soMinhas ? 'active' : ''} aria-pressed={!soMinhas} onClick={() => setSoMinhas(false)}>Todos</button>
            <button type="button" className={soMinhas ? 'active' : ''} aria-pressed={soMinhas} onClick={() => setSoMinhas(true)}>Para assinar ({paraAssinar.length})</button>
          </div>
          {modelos?.length > 1 && (
            <select aria-label="Filtrar por auditoria" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
              <option value="">Todas as auditorias</option>
              {modelos.map((m) => <option key={m.codigo} value={m.codigo}>{m.setor}</option>)}
            </select>
          )}
        </div>
        {!lista ? <span className="skeleton skeleton-line" style={{ width: '40%' }} /> : visiveis.length === 0 ? (
          <p className="muted">{soMinhas ? 'Nenhum relatório aguardando a sua assinatura.' : 'Nenhum relatório ainda.'}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Nº</th><th>Setor</th><th>Período</th><th className="num">Auditorias</th><th>Conformidade</th><th>Situação</th><th>Atualizado</th></tr>
              </thead>
              <tbody>
                {visiveis.map((r) => (
                  <tr key={r.id} className="linha-clicavel" onClick={() => navigate(`/auditorias/documentos/${r.id}`)}>
                    <td><Link to={`/auditorias/documentos/${r.id}`} onClick={(e) => e.stopPropagation()}>{numeroDoRelatorio(r) ?? '—'}</Link></td>
                    <td><div className="cell-main">{r.setor}</div>{r.titulo && <div className="cell-sub">{r.titulo}</div>}</td>
                    <td>{r.periodo_texto ?? `${formatarData(r.inicio)} a ${formatarData(r.fim)}`}</td>
                    <td className="num">{r.quantidade ?? '—'}</td>
                    <td><Conformidade valor={r.conformidade} /></td>
                    <td>
                      <span className={`tag ${ETAPAS[r.status]?.tag ?? ''}`}>{r.etapa ?? ETAPAS[r.status]?.rotulo}</span>
                      {r.minhaAssinatura && <span className="tag aviso" style={{ marginLeft: 4 }}><PenLine size={11} /> sua {PAPEIS[r.minhaAssinatura]?.toLowerCase()}</span>}
                    </td>
                    <td className="muted">{formatarDataHora(r.emitido_em ?? r.atualizado_em)}{r.autor ? ` · ${r.autor}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
