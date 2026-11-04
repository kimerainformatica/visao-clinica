import { useEffect, useMemo, useState } from 'react';
import { Search, Download, Users, AlertOctagon } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import Pagination from './Pagination.jsx';
import SkeletonRows from './SkeletonRows.jsx';
import ResultadoEndoTag from './ResultadoEndoTag.jsx';
import { GRUPOS_ENDO, RESULTADOS_ENDO } from './endoLabels.js';
import { formatarData, formatarNumero, nomeProprio, nomeCurto, listarTelefones } from './labels.js';

const ORDENACOES = [
  { value: 'resultado', label: 'Gravidade do resultado' },
  { value: 'inicio', label: 'Abertura mais recente' },
  { value: 'dias', label: 'Mais dias até fechar' },
  { value: 'sessoes', label: 'Mais sessões na Endo' },
];

/**
 * Episode list (one row per root-canal episode) with outcome chips, search,
 * sort, CSV export and pagination. `params` = global filters + any fixed
 * filter (dentist); `contagens` = outcome counts for those same filters.
 */
export default function EpisodiosTabela({ params, contagens, prazo, onAbrir, resultadoInicial = '', ocultarColunaEndo = false }) {
  const toast = useToast();
  const [resultado, setResultado] = useState(resultadoInicial);
  const [busca, setBusca] = useState('');
  const [buscaDigitada, setBuscaDigitada] = useState('');
  const [ordenarPor, setOrdenarPor] = useState('resultado');
  const [pagina, setPagina] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [resp, setResp] = useState({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
  const [carregando, setCarregando] = useState(true);

  useEffect(() => { setResultado(resultadoInicial); setPagina(1); }, [resultadoInicial]);
  useEffect(() => {
    const t = setTimeout(() => { if (buscaDigitada !== busca) { setBusca(buscaDigitada); setPagina(1); } }, 300);
    return () => clearTimeout(t);
  }, [buscaDigitada]);

  const consulta = useMemo(() => ({ ...params, resultado, busca, ordenar_por: ordenarPor }), [params, resultado, busca, ordenarPor]);
  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    api.verificacoes.endoEpisodios({ ...consulta, page: pagina, page_size: pageSize })
      .then((r) => ativo && setResp(r))
      .catch((e) => toast.error(e.message))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [consulta, pagina, pageSize]);

  const total = contagens ? Object.values(contagens).reduce((s, n) => s + n, 0) : null;
  const escolher = (r) => { setResultado(r); setPagina(1); };

  return (
    <div>
      {contagens && (
        <div className="chips-resultado" role="group" aria-label="Filtrar por resultado">
          <button className={`chip${!resultado ? ' active' : ''}`} onClick={() => escolher('')}>Todos <b>{formatarNumero(total)}</b></button>
          {RESULTADOS_ENDO.filter((r) => contagens[r.value] > 0 || resultado === r.value).map((r) => (
            <button key={r.value} className={`chip${resultado === r.value ? ' active' : ''}${r.alvo ? ' alvo' : ''}`} onClick={() => escolher(r.value)} title={r.descricao(prazo)}>
              {r.alvo ? <AlertOctagon size={11} /> : <i style={{ background: GRUPOS_ENDO.find((g) => g.chave === r.grupo).cor }} />}
              {r.curto} <b>{formatarNumero(contagens[r.value])}</b>
            </button>
          ))}
        </div>
      )}
      <div className="filter-bar" style={{ marginTop: 12 }}>
        <div className="search-box">
          <Search size={14} />
          <input placeholder="Buscar paciente por nome, CNS ou telefone…" value={buscaDigitada} onChange={(e) => setBuscaDigitada(e.target.value)} aria-label="Buscar paciente" />
        </div>
        <div className="filter-field">
          <select value={ordenarPor} onChange={(e) => { setOrdenarPor(e.target.value); setPagina(1); }} aria-label="Ordenar por">
            {ORDENACOES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <a className="button secondary" href={api.verificacoes.urlExportacaoEndo(consulta)} download><Download size={14} /> Exportar CSV</a>
      </div>
      <div className="table-wrap">
        <table className="clickable">
          <thead>
            <tr>
              <th>Paciente</th><th>Abertura</th><th className="num">Sessões</th><th>Onde fechou</th><th className="num">Dias</th><th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {carregando && resp.items.length === 0 ? <SkeletonRows columns={6} rows={6} /> : resp.items.length === 0 ? (
              <tr><td colSpan={6}><div className="empty-state"><Users size={28} />Nenhum episódio com os filtros atuais.</div></td></tr>
            ) : resp.items.map((e) => {
              const fechou = e.conclusao
                ? { quando: e.conclusao.dia, onde: 'Endo', quem: e.conclusao.profissional.nome, dias: e.diasAteConclusao }
                : e.dentistica
                  ? { quando: e.dentistica.dia, onde: 'Dentística', quem: e.dentistica.profissional.nome, dias: e.dentistica.diasDesdeAbertura }
                  : null;
              return (
                <tr key={e.id} onClick={() => onAbrir(e.paciente.id)} tabIndex={0} onKeyDown={(ev) => ev.key === 'Enter' && onAbrir(e.paciente.id)} style={{ opacity: carregando ? 0.6 : 1 }}>
                  <td>
                    <div className="cell-main">{nomeProprio(e.paciente.nome)}</div>
                    <div className="cell-sub">{listarTelefones(e.paciente.telefones)[0] ?? `CNS ${e.paciente.cns}`}{e.paciente.idade != null ? ` · ${e.paciente.idade} anos` : ''}</div>
                  </td>
                  <td>
                    <div>{formatarData(e.inicio)}{!e.inicioPorAbertura && <span className="muted" title="Sem abertura registrada nos dados"> *</span>}</div>
                    {!ocultarColunaEndo && <div className="cell-sub">{nomeCurto(e.profissionalAbertura.nome)}</div>}
                  </td>
                  <td className="num">{e.sessoesEndo}{e.faltasEndo ? <div className="cell-sub">{e.faltasEndo} falta(s)</div> : null}</td>
                  <td>
                    {fechou ? (
                      <>
                        <div><span className={`esp-chip ${fechou.onde === 'Endo' ? 'endodontia' : 'dentistica'}`}>{fechou.onde}</span> {formatarData(fechou.quando)}</div>
                        <div className="cell-sub">{nomeCurto(fechou.quem)}</div>
                      </>
                    ) : (
                      <>
                        <div className="muted">não fechou</div>
                        <div className="cell-sub">última Endo {formatarData(e.ultimaEndo)}{e.proximoEndo ? ` · retorno ${formatarData(e.proximoEndo)}` : ''}</div>
                      </>
                    )}
                  </td>
                  <td className="num">{fechou ? fechou.dias : <span className="muted">{e.diasDesdeUltimaEndo} s/ Endo</span>}</td>
                  <td><ResultadoEndoTag resultado={e.resultado} curto /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: 11, margin: '8px 0 0' }}>* sem abertura registrada (sessão única ou abertura antes dos dados). Clique em uma linha para ver o caminho completo do paciente.</p>
      <Pagination
        page={resp.page} pageSize={resp.pageSize} total={resp.total} totalPages={resp.totalPages}
        onPageChange={setPagina}
        onPageSizeChange={(n) => { setPageSize(n); setPagina(1); }}
      />
    </div>
  );
}
