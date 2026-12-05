import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, FileText, Grid3x3, ListChecks } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { InfoDocumento } from './comum.jsx';

const TIPO_CAMPO = { data: 'Data', mes: 'Mês/ano', texto: 'Texto', texto_longo: 'Texto livre', opcao: 'Escolha' };

/** The mapped template, as the application understands the source document. */
export default function ModeloAuditoria() {
  const { codigo } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const [m, setM] = useState(null);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    api.auditorias.modelo(codigo).then(setM).catch((e) => setErro(e.message));
  }, [codigo]);

  async function nova() {
    try {
      const a = await api.auditorias.criar(codigo);
      navigate(`/auditorias/${a.id}`);
    } catch (e) {
      toast.error(e.message);
    }
  }

  if (erro) return <div className="card"><p className="error-text">{erro}</p></div>;
  if (!m) return <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div>;

  return (
    <div>
      <Link to="/auditorias" className="aud-voltar"><ArrowLeft size={14} /> Auditorias</Link>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>{m.setor}</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{m.titulo}</div>
        </div>
        {m.podeCriar !== false && <button onClick={nova}><Plus size={14} /> Nova auditoria</button>}
      </div>

      <div className="card">
        <div className="card-title"><FileText size={16} /> Documento de origem</div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{m.descricao}</p>
        <InfoDocumento documento={m.documento} />
        <p className="muted" style={{ fontSize: 12, margin: '10px 0 0' }}>
          Mapeado de <b>{m.documento.origem}</b> · {m.totalItens} pontos avaliados · respostas: {m.escalaRotulo}
          {m.observacaoPorItem ? ' · observação por item' : ''}
        </p>
      </div>

      <div className="card">
        <div className="card-title">Campos do formulário</div>
        <div className="aud-campos-lista">
          {m.campos.map((c) => (
            <span key={c.id} className="chip">
              {c.rotulo} <small className="muted">· {TIPO_CAMPO[c.tipo]}{c.obrigatorio ? ' · obrigatório' : ''}{c.posicao === 'fim' ? ' · no final' : ''}</small>
            </span>
          ))}
        </div>
        <div className="aud-escala">
          {m.opcoes.map((o) => (
            <span key={o.valor} className={`resp-legenda ${o.conforme === true ? 'ok' : o.conforme === false ? 'nok' : 'na'}`}>
              <b>{o.sigla}</b> {o.rotulo}{o.conforme == null ? ' (fora do consolidado)' : ''}
            </span>
          ))}
        </div>
      </div>

      {m.tipo === 'checklist' ? m.secoes.map((s) => (
        <div key={s.id} className="card">
          <div className="card-title"><ListChecks size={16} /> {s.titulo} <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>{s.itens.length} itens</span></div>
          <ol className="aud-itens-modelo">
            {s.itens.map((i) => <li key={i.id}><span>{i.texto}</span><code>{i.id}</code></li>)}
          </ol>
        </div>
      )) : (
        <div className="card">
          <div className="card-title"><Grid3x3 size={16} /> Matriz: {m.linhas.itens.length} {m.linhas.rotulo.toLowerCase()}s × {m.grupos.reduce((n, g) => n + g.colunas.length, 0)} colunas</div>
          <p className="muted" style={{ fontSize: 12.5 }}>
            Cada {m.linhas.rotulo.toLowerCase()} ({m.linhas.itens[0].id} a {m.linhas.itens.at(-1).id}) é avaliado nos grupos abaixo.
            Em cada grupo com não conformidade, registra-se o {m.conduta.rotulo.toLowerCase()}: {m.conduta.opcoes.map((o) => `${o.valor} = ${o.rotulo}`).join(' / ')}.
          </p>
          <div className="aud-grupos-modelo">
            {m.grupos.map((g) => (
              <div key={g.id} className="aud-grupo-modelo">
                <b>{g.titulo}</b>
                <ul>{g.colunas.map((c) => <li key={c.id}>{c.rotulo}</li>)}</ul>
                {g.conduta && <small>+ código de conduta</small>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
