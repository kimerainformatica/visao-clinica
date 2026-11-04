import { useEffect, useMemo, useState } from 'react';
import { Search, Download, Users, AlertOctagon, X, Phone, CalendarClock } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import Pagination from '../../components/Pagination.jsx';
import SkeletonRows from '../../components/SkeletonRows.jsx';
import ResultadoEndoTag from '../../components/ResultadoEndoTag.jsx';
import { GRUPOS_ENDO, RESULTADOS_ENDO, resultadoEndo, corResultado } from '../../components/endoLabels.js';
import { formatarData, formatarNumero, nomeProprio, nomeCurto, listarTelefones } from '../../components/labels.js';

const ORDENACOES = [
  { value: 'gravidade', label: 'Prioridade (situação mais grave)' },
  { value: 'dias_sem_endo', label: 'Mais dias sem ir à Endo' },
  { value: 'ultima_endo', label: 'Última Endo mais recente' },
  { value: 'episodios', label: 'Mais episódios (dentes)' },
  { value: 'nome', label: 'Nome' },
];
const CHAVES = ['resultado', 'busca', 'profissional_id', 'dentista_dentistica_id', 'ordenar_por'];

/** Patient work list: one row per patient, worst episode first. */
export default function PacientesEndo({ dados, params, prazo, sp, definir, abrirPaciente }) {
  const toast = useToast();
  const f = useMemo(() => Object.fromEntries(CHAVES.map((k) => [k, sp.get(k) ?? ''])), [sp]);
  const [buscaDigitada, setBuscaDigitada] = useState(f.busca);
  const [pagina, setPagina] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [resp, setResp] = useState(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => { if (buscaDigitada !== f.busca) { definir({ busca: buscaDigitada }); setPagina(1); } }, 300);
    return () => clearTimeout(t);
  }, [buscaDigitada]);

  const consulta = useMemo(() => ({ ...params, ...f }), [params, f]);
  useEffect(() => { setPagina(1); }, [consulta]);
  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    api.verificacoes.endoPacientes({ ...consulta, page: pagina, page_size: pageSize })
      .then((r) => ativo && setResp(r))
      .catch((e) => toast.error(e.message))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [consulta, pagina, pageSize]);

  const mudar = (m) => { definir(m); setPagina(1); };
  const nomeEndo = dados.profissionais.find((p) => String(p.id) === f.profissional_id)?.nome;
  const nomeDent = dados.profissionaisDentistica.find((p) => String(p.id) === f.dentista_dentistica_id)?.nome;
  const temFiltro = CHAVES.some((k) => k !== 'ordenar_por' && f[k]);
  const multiplo = f.resultado.includes(',');

  return (
    <>
      <div className="card">
        <div className="card-title" style={{ justifyContent: 'space-between' }}>
          <span>Pacientes {resp ? `(${formatarNumero(resp.total)}${resp.total !== resp.totalPacientes ? ` de ${formatarNumero(resp.totalPacientes)}` : ''})` : ''}</span>
          <a className="button secondary" href={api.verificacoes.urlExportacaoPacientesEndo(consulta)} download><Download size={14} /> Exportar CSV</a>
        </div>
        <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>
          Uma linha por paciente. Um paciente pode ter mais de um episódio (dentes diferentes), e a situação mostrada é a do episódio mais grave. Clique em uma linha para ver o caminho completo.
        </p>

        <div className="chips-resultado" role="group" aria-label="Filtrar por situação">
          <button className={`chip${!f.resultado ? ' active' : ''}`} onClick={() => mudar({ resultado: '' })}>Todos <b>{resp ? formatarNumero(resp.totalPacientes) : '…'}</b></button>
          {RESULTADOS_ENDO.map((r) => (
            <button key={r.value} className={`chip${f.resultado === r.value ? ' active' : ''}${r.alvo ? ' alvo' : ''}`} onClick={() => mudar({ resultado: r.value })} title={r.descricao(prazo)}>
              {r.alvo ? <AlertOctagon size={11} /> : <i style={{ background: GRUPOS_ENDO.find((g) => g.chave === r.grupo).cor }} />}
              {r.curto} <b>{resp ? formatarNumero(resp.contagem[r.value]) : '…'}</b>
            </button>
          ))}
        </div>
        {multiplo && <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>Mostrando pacientes com: {f.resultado.split(',').map((v) => resultadoEndo(v)?.curto).join(' ou ')}</p>}

        <div className="filter-bar" style={{ marginTop: 12, marginBottom: 0 }}>
          <div className="search-box">
            <Search size={14} />
            <input placeholder="Nome, CNS ou telefone…" value={buscaDigitada} onChange={(e) => setBuscaDigitada(e.target.value)} aria-label="Buscar paciente" />
          </div>
          <div className="filter-field">
            <select value={f.profissional_id} onChange={(e) => mudar({ profissional_id: e.target.value })} aria-label="Dentista da Endo">
              <option value="">Dentista da Endo: todos</option>
              {dados.profissionais.map((p) => <option key={p.id} value={p.id}>{nomeProprio(p.nome)}</option>)}
            </select>
          </div>
          <div className="filter-field">
            <select value={f.dentista_dentistica_id} onChange={(e) => mudar({ dentista_dentistica_id: e.target.value })} aria-label="Dentista da Dentística">
              <option value="">Dentista da Dentística: todos</option>
              {dados.profissionaisDentistica.map((p) => <option key={p.id} value={p.id}>{nomeProprio(p.nome)}</option>)}
            </select>
          </div>
          <div className="filter-field">
            <select value={f.ordenar_por || 'gravidade'} onChange={(e) => mudar({ ordenar_por: e.target.value === 'gravidade' ? '' : e.target.value })} aria-label="Ordenar por">
              {ORDENACOES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {temFiltro && <button className="ghost" onClick={() => { setBuscaDigitada(''); mudar({ resultado: '', busca: '', profissional_id: '', dentista_dentistica_id: '' }); }}><X size={14} /> Limpar</button>}
        </div>
        {(nomeEndo || nomeDent) && (
          <div className="filtros-ativos">
            {nomeEndo && <button className="chip active" onClick={() => mudar({ profissional_id: '' })}>Endo: {nomeProprio(nomeEndo)} <X size={11} /></button>}
            {nomeDent && <button className="chip active" onClick={() => mudar({ dentista_dentistica_id: '' })}>Dentística: {nomeProprio(nomeDent)} <X size={11} /></button>}
          </div>
        )}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="clickable tabela-pacientes">
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Situação</th>
                <th>Episódios</th>
                <th>Dentista Endo</th>
                <th>Última Endo</th>
                <th className="num">Dias s/ Endo</th>
                <th>Dentística</th>
              </tr>
            </thead>
            <tbody>
              {!resp || (carregando && resp.items.length === 0) ? <SkeletonRows columns={7} rows={10} /> : resp.items.length === 0 ? (
                <tr><td colSpan={7}><div className="empty-state"><Users size={28} />Nenhum paciente com os filtros atuais.</div></td></tr>
              ) : resp.items.map((l) => {
                const tel = listarTelefones(l.paciente.telefones)[0];
                const alvo = resultadoEndo(l.pior)?.alvo;
                return (
                  <tr key={l.paciente.id} className={alvo ? 'linha-alvo' : ''} onClick={() => abrirPaciente(l.paciente.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && abrirPaciente(l.paciente.id)} style={{ opacity: carregando ? 0.6 : 1 }}>
                    <td>
                      <div className="cell-main">{nomeProprio(l.paciente.nome)}</div>
                      <div className="cell-sub">
                        {tel ? <a href={`tel:${tel.replace(/\D/g, '')}`} onClick={(e) => e.stopPropagation()}><Phone size={10} /> {tel}</a> : `CNS ${l.paciente.cns}`}
                        {l.paciente.idade != null ? ` · ${l.paciente.idade} anos` : ''}{l.paciente.municipio ? ` · ${l.paciente.municipio}` : ''}
                      </div>
                    </td>
                    <td><ResultadoEndoTag resultado={l.pior} curto /></td>
                    <td>
                      <span className="pac-dots" title={l.episodios.map((e) => `${formatarData(e.inicio)}: ${resultadoEndo(e.resultado)?.curto}`).join('\n')}>
                        {l.episodios.map((e) => <i key={e.id} style={{ background: corResultado(e.resultado) }} className={resultadoEndo(e.resultado)?.alvo ? 'alvo' : ''} />)}
                      </span>
                      <span className="cell-sub"> {l.episodios.length} · {l.sessoesEndo} sess.{l.faltasEndo ? ` · ${l.faltasEndo} falta(s)` : ''}</span>
                    </td>
                    <td>{l.dentistasEndo.map((n) => <div key={n} className="nowrap">{nomeCurto(n)}</div>)}</td>
                    <td>
                      <div>{formatarData(l.ultimaEndo)}</div>
                      {l.proximoEndo && <div className="cell-sub"><CalendarClock size={10} /> retorno {formatarData(l.proximoEndo)}</div>}
                    </td>
                    <td className="num">{l.diasSemEndo ?? '—'}</td>
                    <td>
                      {l.dentistica ? (
                        <>
                          <div className="nowrap">{formatarData(l.dentistica.dia)}</div>
                          <div className="cell-sub nowrap">{nomeCurto(l.dentistica.profissional)} · {l.dentistica.diasDesdeAbertura} d da abertura</div>
                        </>
                      ) : <span className="muted">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {resp && (
          <Pagination
            page={resp.page} pageSize={resp.pageSize} total={resp.total} totalPages={resp.totalPages}
            onPageChange={setPagina}
            onPageSizeChange={(n) => { setPageSize(n); setPagina(1); }}
          />
        )}
      </div>
    </>
  );
}
