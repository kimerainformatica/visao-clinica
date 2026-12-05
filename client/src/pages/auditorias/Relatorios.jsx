import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ClipboardCheck, FileBarChart, FileText, Printer, CircleAlert } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarDataHora } from '../../components/labels.js';
import { NomeUnidade } from '../../components/Unidade.jsx';
import { AbasRelatorios, Conformidade, faixaConformidade, ROTULO_TURNO } from './comum.jsx';

const PERIODOS = [
  { id: 'semanal', label: 'Semanal', dica: 'Segunda a domingo, por dia da semana' },
  { id: 'mensal', label: 'Mensal', dica: 'O mês inteiro, por semana do mês' },
];

const hoje = () => new Date().toLocaleDateString('sv-SE');
const referenciaPadrao = (periodo) => (periodo === 'mensal' ? hoje().slice(0, 7) : hoje());

/** Conformity as a thin bar coloured by band, with the value pill beside it. */
function BarraConformidade({ valor }) {
  return (
    <span className="aud-rel-barra">
      <i><b className={faixaConformidade(valor)} style={{ width: `${valor ?? 0}%` }} /></i>
      <Conformidade valor={valor} />
    </span>
  );
}

function Numero({ rotulo, valor, classe }) {
  return (
    <div className="stat-tile">
      <span className="label">{rotulo}</span>
      <span className={`value${classe ? ` ${classe}` : ''}`}>{valor}</span>
    </div>
  );
}

/**
 * Reports of the Auditorias module: pick the sector template and whether the
 * report is weekly or monthly; the page consolidates the audits concluded in
 * that period. Base model, the same for every template.
 */
export default function Relatorios({ admin }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [modelos, setModelos] = useState(null);
  const [rel, setRel] = useState(null);
  const [carregando, setCarregando] = useState(false);

  const periodo = params.get('periodo') === 'mensal' ? 'mensal' : 'semanal';
  const referencia = params.get('ref') || referenciaPadrao(periodo);
  const modelo = params.get('modelo') || modelos?.[0]?.codigo || '';

  function mudar(novos) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(novos)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p, { replace: true });
  }

  useEffect(() => {
    api.auditorias.modelos().then((d) => setModelos(d.modelos)).catch((e) => { toast.error(e.message); setModelos([]); });
  }, []);

  useEffect(() => {
    if (!modelo) return undefined;
    let ativo = true;
    setCarregando(true);
    api.auditorias.relatorio({ modelo, periodo, referencia })
      .then((r) => { if (ativo) setRel(r); })
      .catch((e) => { if (ativo) { toast.error(e.message); setRel(null); } })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [modelo, periodo, referencia]);

  const intervalo = rel?.intervalo;
  const m = rel?.modelo;
  const mensal = periodo === 'mensal';

  return (
    <div className="aud-relatorio">
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Relatórios</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Consolidado das auditorias concluídas de cada setor, por semana ou por mês</div>
        </div>
        <div className="aud-doc-acoes">
          <button className="secondary" disabled={!intervalo} title="Abre o relatório padronizado (Norma Zero) deste setor e período"
            onClick={() => navigate(`/auditorias/documentos?${new URLSearchParams({ modelo, inicio: intervalo.inicio, fim: intervalo.fim })}`)}>
            <FileText size={14} /> Gerar relatório (documento)
          </button>
          <button className="secondary" onClick={() => window.print()} disabled={!rel}><Printer size={14} /> Imprimir</button>
        </div>
      </div>
      <AbasRelatorios admin={admin} />

      {modelos && modelos.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <ClipboardCheck size={34} />
            <strong>Nenhuma auditoria disponível para relatório</strong>
            <span>Os relatórios aparecem para os setores em que você é responsável.</span>
          </div>
        </div>
      )}

      {modelos?.length > 0 && (
        <div className="card aud-rel-controles">
          <div className="form-row">
            <label htmlFor="rel-modelo">Auditoria</label>
            <select id="rel-modelo" value={modelo} onChange={(e) => mudar({ modelo: e.target.value })}>
              {modelos.map((x) => <option key={x.codigo} value={x.codigo}>{x.setor} · {x.titulo}</option>)}
            </select>
          </div>
          <div className="form-row">
            <span className="aud-rel-rotulo" id="rel-periodo">Relatório</span>
            <div className="segmented" role="group" aria-labelledby="rel-periodo">
              {PERIODOS.map((p) => (
                <button key={p.id} type="button" className={periodo === p.id ? 'active' : ''} title={p.dica}
                  onClick={() => mudar({ periodo: p.id, ref: referenciaPadrao(p.id) })}>{p.label}</button>
              ))}
            </div>
          </div>
          <div className="form-row">
            <label htmlFor="rel-ref">{mensal ? 'Mês' : 'Semana (qualquer dia dela)'}</label>
            <div className="aud-rel-navega">
              <button type="button" className="ghost" aria-label={mensal ? 'Mês anterior' : 'Semana anterior'}
                disabled={!intervalo} onClick={() => mudar({ ref: intervalo.anterior })}><ChevronLeft size={16} /></button>
              {mensal
                ? <input id="rel-ref" type="month" value={referencia.slice(0, 7)} onChange={(e) => e.target.value && mudar({ ref: e.target.value })} />
                : <input id="rel-ref" type="date" value={referencia} onChange={(e) => e.target.value && mudar({ ref: e.target.value })} />}
              <button type="button" className="ghost" aria-label={mensal ? 'Próximo mês' : 'Próxima semana'}
                disabled={!intervalo} onClick={() => mudar({ ref: intervalo.proximo })}><ChevronRight size={16} /></button>
            </div>
          </div>
        </div>
      )}

      {carregando && !rel && <div className="card"><span className="skeleton skeleton-line" style={{ width: '50%' }} /></div>}

      {rel && (
        <div style={{ opacity: carregando ? 0.55 : 1, transition: 'opacity .15s' }}>
          <div className="card aud-rel-cabecalho">
            <div>
              <span className="aud-nucleo">{m.nucleo}</span>
              <h3>Relatório {periodo} · {m.setor}</h3>
              <p className="muted">{m.titulo} · {m.documento.codigo}</p>
            </div>
            <div className="aud-rel-periodo">
              <b>{intervalo.rotulo}</b>
              <small>{formatarData(intervalo.inicio)} a {formatarData(intervalo.fim)}</small>
              <small><NomeUnidade /> · gerado em {formatarDataHora(rel.geradoEm)}</small>
            </div>
          </div>

          {rel.rascunhos > 0 && (
            <div className="info-box">
              <CircleAlert size={14} /> {rel.rascunhos === 1
                ? '1 auditoria em rascunho neste período ainda não entra no relatório (só as concluídas entram).'
                : `${rel.rascunhos} auditorias em rascunho neste período ainda não entram no relatório (só as concluídas entram).`}
            </div>
          )}

          {rel.quantidade === 0 ? (
            <div className="card">
              <div className="empty-state">
                <FileBarChart size={30} />
                <strong>Nenhuma auditoria concluída neste período</strong>
                <span>Escolha {mensal ? 'outro mês' : 'outra semana'} ou conclua as auditorias do setor.</span>
              </div>
            </div>
          ) : (
            <>
              <div className="stat-grid">
                <div className="stat-tile">
                  <span className="label">Consolidado do período</span>
                  <Conformidade valor={rel.conformidade} grande />
                </div>
                <Numero rotulo="Auditorias concluídas" valor={rel.quantidade} />
                <Numero rotulo="Conformes (C)" valor={rel.conformes} classe="good" />
                <Numero rotulo="Não conformes (NC)" valor={rel.naoConformes} classe={rel.naoConformes ? 'critical' : ''} />
                <Numero rotulo="Não se aplica (NA)" valor={rel.naoAplica} />
              </div>

              <div className="aud-rel-grade">
                <div className="card">
                  <div className="card-title">{mensal ? 'Por semana do mês' : 'Por dia da semana'}</div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>{mensal ? 'Semana' : 'Dia'}</th><th className="num">Auditorias</th><th className="num">C</th><th className="num">NC</th><th>Conformidade</th></tr></thead>
                      <tbody>
                        {rel.subperiodos.map((s) => (
                          <tr key={s.inicio} className={s.auditorias ? '' : 'aud-rel-vazio'}>
                            <td className="nowrap">{s.rotulo}</td>
                            <td className="num">{s.auditorias || '—'}</td>
                            <td className="num">{s.auditorias ? s.conformes : ''}</td>
                            <td className="num">{s.auditorias ? s.naoConformes : ''}</td>
                            <td>{s.auditorias ? <BarraConformidade valor={s.conformidade} /> : <span className="muted">sem auditoria</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card">
                  <div className="card-title">{m.tipo === 'matriz' ? 'Por grupo avaliado' : 'Por seção do checklist'}</div>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>{m.tipo === 'matriz' ? 'Grupo' : 'Seção'}</th><th className="num">C</th><th className="num">NC</th><th className="num">NA</th><th>Conformidade</th></tr></thead>
                      <tbody>
                        {rel.secoes.map((s) => (
                          <tr key={s.id}>
                            <td>{s.titulo}</td>
                            <td className="num">{s.conformes}</td>
                            <td className="num">{s.naoConformes}</td>
                            <td className="num">{s.naoAplica}</td>
                            <td><BarraConformidade valor={s.conformidade} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {rel.linhas.length > 0 && (
                <div className="card">
                  <div className="card-title">Por {m.linhasRotulo?.toLowerCase() ?? 'linha'}</div>
                  <div className="aud-rel-linhas">
                    {rel.linhas.map((l) => (
                      <div key={l.id} className="aud-rel-linha" title={`${l.rotulo}: ${l.conformes} C · ${l.naoConformes} NC · ${l.naoAplica} NA`}>
                        <small>{l.rotulo}</small>
                        <Conformidade valor={l.conformidade} />
                        {l.naoConformes > 0 && <em>{l.naoConformes} NC</em>}
                      </div>
                    ))}
                  </div>
                  {rel.condutas.length > 0 && (
                    <p className="muted aud-rel-condutas">
                      Códigos de conduta registrados: {rel.condutas.map((c) => `${c.rotulo} (${c.valor}): ${c.quantidade}`).join(' · ')}
                    </p>
                  )}
                </div>
              )}

              <div className="card">
                <div className="card-title">Itens não conformes no período ({rel.itensNaoConformes.length})</div>
                {rel.itensNaoConformes.length === 0 ? (
                  <p className="aud-pronta">Nenhuma não conformidade no período.</p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Item</th><th className="num">Vezes NC</th><th>Observações</th></tr></thead>
                      <tbody>
                        {rel.itensNaoConformes.map((i) => (
                          <tr key={i.chave}>
                            <td>
                              <div className="cell-main">{i.texto}</div>
                              <div className="cell-sub">{i.linha ? `${i.linha} · ` : ''}{i.secao}</div>
                            </td>
                            <td className="num nowrap"><b>{i.ocorrencias}</b><span className="muted"> de {rel.quantidade}</span></td>
                            <td className="aud-rel-obs">
                              {i.observacoes.length === 0 ? <span className="muted">—</span>
                                : i.observacoes.map((o) => <div key={`${o.auditoria}-${o.obs}`}><small>{formatarData(o.data)}</small> {o.obs}</div>)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card">
                <div className="card-title">Auditorias do período ({rel.quantidade})</div>
                <div className="table-wrap">
                  <table className="clickable">
                    <thead>
                      <tr><th>Data</th>{m.tipo === 'matriz' && <th>Turno</th>}<th>Auditor(a)</th><th className="num">C</th><th className="num">NC</th><th className="num">NA</th><th className="num">Conformidade</th></tr>
                    </thead>
                    <tbody>
                      {rel.auditorias.map((a) => (
                        <tr key={a.id} tabIndex={0} onClick={() => navigate(`/auditorias/${a.id}`)}
                          onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/auditorias/${a.id}`); }}>
                          <td className="nowrap"><Link to={`/auditorias/${a.id}`} onClick={(e) => e.stopPropagation()}>{formatarData(a.data)}</Link></td>
                          {m.tipo === 'matriz' && <td>{ROTULO_TURNO[a.turno] ?? '—'}</td>}
                          <td>{a.auditor ?? '—'}</td>
                          <td className="num">{a.conformes}</td>
                          <td className="num">{a.naoConformes}</td>
                          <td className="num">{a.naoAplica}</td>
                          <td className="num"><Conformidade valor={a.conformidade} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
          <p className="muted aud-rel-nota">
            Conformidade = conformes ÷ (conformes + não conformes), somando todos os itens respondidos das auditorias concluídas no período; “não se aplica” fica de fora.
          </p>
        </div>
      )}
    </div>
  );
}
