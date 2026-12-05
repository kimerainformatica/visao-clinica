import { useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, FileSpreadsheet, FileText, Info, Loader2, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useAuth } from '../../components/AuthContext.jsx';
import { formatarData, formatarDataHora, formatarMes, formatarNumero } from '../../components/labels.js';

/**
 * Upload of the month's SISREG file for billing, and the list of stored
 * competências. Viewing and extracting happen in the panel ("Abrir no painel").
 */
export default function ArquivosFaturamento({ arquivos, competenciaAtual, onEnviado, onRemovido, onAbrir }) {
  const toast = useToast();
  const { usuario } = useAuth();
  const inputRef = useRef(null);
  const [itens, setItens] = useState([]);
  const [arrastando, setArrastando] = useState(false);
  const admin = usuario?.papel === 'admin';

  const atualizar = (id, mudancas) => setItens((l) => l.map((i) => (i.id === id ? { ...i, ...mudancas } : i)));

  async function adicionar(lista) {
    const novos = [...lista]
      .filter((f) => /\.(csv|txt)$/i.test(f.name))
      .map((f) => ({ id: `${f.name}-${f.size}-${Math.random()}`, arquivo: f, estado: 'enviando' }));
    if (!novos.length) {
      toast.error('Selecione o(s) arquivo(s) .csv exportado(s) do SISREG.');
      return;
    }
    setItens((l) => [...novos, ...l]);
    for (const item of novos) {
      try {
        const r = await api.faturamento.enviar(item.arquivo);
        atualizar(item.id, { estado: 'enviado', resultado: r });
        toast.success(`${formatarMes(r.competencia)}: ${formatarNumero(r.totalLinhas)} linhas carregadas.`);
        await onEnviado(r);
      } catch (e) {
        atualizar(item.id, { estado: 'erro', erro: e.message });
      }
    }
  }

  async function remover(a) {
    if (!window.confirm(`Remover o arquivo de ${formatarMes(a.competencia)} do faturamento? O Visão Clínica não é afetado.`)) return;
    try {
      await api.faturamento.remover(a.id);
      toast.success(`Competência ${formatarMes(a.competencia)} removida.`);
      onRemovido();
    } catch (e) {
      toast.error(e.message);
    }
  }

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Arquivos do mês</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Exportações do SISREG usadas no Faturamento Clínico</div>
        </div>
      </div>

      <div className="card">
        <div className="info-box">
          <Info size={15} />
          <span>
            Use a mesma exportação de <strong>agendamentos da unidade executante</strong> do SISREG que alimenta o Visão Clínica (um arquivo por mês).
            O arquivo fica guardado como foi enviado para as extrações. <strong>Enviar outro arquivo do mesmo mês substitui o anterior.</strong>
            Este envio não altera os dados do Visão Clínica. Para atualizá-los, use <em>Importar SISREG</em> no outro módulo.
          </span>
        </div>
        <div
          className={`dropzone${arrastando ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files); }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        >
          <Upload size={22} />
          <div><strong>Arraste os arquivos .csv aqui</strong> ou clique para escolher</div>
          <input ref={inputRef} type="file" accept=".csv,.txt" multiple hidden onChange={(e) => { adicionar(e.target.files); e.target.value = ''; }} />
        </div>

        {itens.length > 0 && (
          <div className="import-lista">
            {itens.map((item) => (
              <div key={item.id} className={`import-item ${item.estado === 'enviado' ? 'importado' : item.estado}`}>
                <div className="import-item-head">
                  <FileText size={16} />
                  <strong style={{ overflowWrap: 'anywhere' }}>{item.arquivo.name}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{(item.arquivo.size / 1024 / 1024).toFixed(1)} MB</span>
                  <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {item.estado === 'enviando' && <span className="tag"><Loader2 size={11} className="girando" /> Enviando…</span>}
                    {item.estado === 'enviado' && <span className="tag ativo"><CheckCircle2 size={11} /> {formatarMes(item.resultado.competencia)}</span>}
                    {item.estado === 'erro' && <span className="tag erro"><AlertTriangle size={11} /> Erro</span>}
                    {item.estado !== 'enviando' && <button className="ghost icon-btn" onClick={() => setItens((l) => l.filter((x) => x.id !== item.id))} aria-label="Tirar da lista"><X size={14} /></button>}
                  </span>
                </div>
                {item.erro && <p className="error-text" style={{ margin: '6px 0 0' }}>{item.erro}</p>}
                {item.resultado && (
                  <div className="detection-strip" style={{ marginTop: 8, marginBottom: 0 }}>
                    <button type="button" className="secondary mini-btn" onClick={() => onAbrir(item.resultado.competencia)}>Abrir no painel <ArrowRight size={13} /></button>
                    <span className="chip">Agendamentos de {formatarData(item.resultado.periodo.inicio)} a {formatarData(item.resultado.periodo.fim)}</span>
                    <span className="chip">{formatarNumero(item.resultado.totalLinhas)} linhas</span>
                    <span className="chip">{item.resultado.codificacao}</span>
                    {item.resultado.substituiu && <span className="chip">substituiu {item.resultado.substituiu}</span>}
                    {item.resultado.totalErros > 0 && <span className="tag aviso" title={item.resultado.erros.map((e) => `Linha ${e.linha}: ${e.motivo}`).join('\n')}><AlertTriangle size={11} /> {formatarNumero(item.resultado.totalErros)} linha(s) ignorada(s)</span>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title"><FileSpreadsheet size={15} /> Competências carregadas</div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Competência</th><th>Arquivo</th><th className="num">Linhas</th><th>Enviado</th><th />{admin && <th />}</tr></thead>
            <tbody>
              {arquivos === null && <tr><td colSpan={admin ? 6 : 5} className="muted">Carregando…</td></tr>}
              {arquivos?.length === 0 && <tr><td colSpan={admin ? 6 : 5} className="muted">Nenhum arquivo enviado ainda.</td></tr>}
              {arquivos?.map((a) => (
                <tr key={a.id} className={a.competencia === competenciaAtual ? 'linha-sel' : ''}>
                  <td><b>{formatarMes(a.competencia)}</b>{a.competencia === competenciaAtual && <div className="cell-sub">aberta no painel</div>}</td>
                  <td><div style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{a.arquivo}</div><div className="cell-sub">{formatarData(a.periodo_inicio)} a {formatarData(a.periodo_fim)} · {a.codificacao}</div></td>
                  <td className="num">{formatarNumero(a.total_linhas)}{a.linhas_ignoradas > 0 && <div className="cell-sub warning-text">{formatarNumero(a.linhas_ignoradas)} ignoradas</div>}</td>
                  <td className="nowrap">{formatarDataHora(a.criado_em)}<div className="cell-sub">{a.usuario ?? '—'}</div></td>
                  <td><button type="button" className="secondary mini-btn" onClick={() => onAbrir(a.competencia)}>Abrir no painel <ArrowRight size={13} /></button></td>
                  {admin && <td><button className="ghost icon-btn" onClick={() => remover(a)} aria-label={`Remover ${formatarMes(a.competencia)}`} title="Remover"><Trash2 size={14} /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
