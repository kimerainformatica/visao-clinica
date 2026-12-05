import { useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertOctagon, CalendarDays, CheckCircle2, ClipboardList, LayoutGrid, Search, Users, Wallet, X } from 'lucide-react';
import StatTile from '../../components/StatTile.jsx';
import { compararNomes, formatarData, formatarNumero, formatarPct, nomeProprio } from '../../components/labels.js';
import { LegendaMapa, MapaMes, ORDENS, PainelExtracao, formatarCpf, formatarReais, nomeEspecialidade, normalizar } from './comum.jsx';

const VISOES = [
  { id: 'mapa', label: 'Mapa do mês', icon: LayoutGrid },
  { id: 'profissionais', label: 'Profissionais', icon: Users },
  { id: 'alertas', label: 'Dias só consulta', icon: AlertOctagon },
];

/**
 * The month's single workspace. One set of filters (search, "só com alerta",
 * day and ordering, kept in the URL) feeds three views of the same data, and
 * one extraction panel at the end follows the selected day.
 */
export default function PainelMes({ dados, arquivo, situacao }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [sp, setSp] = useSearchParams();

  const visao = VISOES.some((v) => v.id === sp.get('visao')) ? sp.get('visao') : 'mapa';
  const busca = sp.get('q') ?? '';
  const soAlerta = sp.get('alerta') === '1';
  const data = dados.dias.includes(sp.get('data')) ? sp.get('data') : '';
  const ordem = ORDENS[sp.get('ordem')] ? sp.get('ordem') : 'alerta';

  const definir = (mudancas) => setSp((atual) => {
    const novo = new URLSearchParams(atual);
    for (const [k, v] of Object.entries(mudancas)) (v ? novo.set(k, v) : novo.delete(k));
    return novo;
  }, { replace: true });

  const r = dados.resumo;
  const ativos = useMemo(() => dados.profissionais.filter((p) => p.diasAtendidos > 0), [dados]);
  const diaDe = (p) => (data ? p.dias.find((d) => d.data === data) : null);

  const filtrados = useMemo(() => {
    const termo = normalizar(busca);
    const digitos = busca.replace(/\D/g, '');
    return ativos
      .filter((p) => !termo || normalizar(p.nome).includes(termo) || (digitos && p.cpf.includes(digitos)))
      .filter((p) => !data || p.dias.some((d) => d.data === data))
      .filter((p) => !soAlerta || (data ? p.dias.some((d) => d.data === data && d.soConsulta) : p.diasSoConsulta > 0))
      .sort(ORDENS[ordem].fn);
  }, [ativos, busca, data, soAlerta, ordem]);

  const alertas = useMemo(() => filtrados
    .flatMap((p) => p.dias.filter((d) => d.soConsulta && (!data || d.data === data)).map((d) => ({ ...d, p })))
    .sort((a, b) => a.data.localeCompare(b.data) || compararNomes(a.p.nome, b.p.nome)), [filtrados, data]);

  // Extraction ignores the on-screen search: count alert days in its own scope.
  const diasAlertaEscopo = useMemo(() => ativos.reduce((s, p) => s + p.dias.filter((d) => d.soConsulta && (!data || d.data === data)).length, 0), [ativos, data]);
  const diasComAtendimento = useMemo(() => dados.dias.filter((d) => ativos.some((p) => p.dias.some((x) => x.data === d))), [dados, ativos]);

  // Previous/next in the ficha walk the list on screen: in the alert view,
  // only the professionals that appear in it.
  const listaFicha = visao === 'alertas' ? [...new Set(alertas.map((x) => x.p.cpf))] : filtrados.map((p) => p.cpf);
  const abrirFicha = (cpf, dia) => navigate(`/faturamento/profissional/${cpf}`, {
    state: { voltar: location.search, lista: listaFicha, dia: dia ?? (data || undefined) },
  });
  const alternarDia = (d) => definir({ data: d === data ? '' : d });
  const temFiltro = busca || soAlerta || data;

  return (
    <div>
      <div className="stat-grid fat-stats">
        <StatTile label="Dias só consulta" icon={AlertOctagon} value={formatarNumero(r.diasSoConsulta)} tone={r.diasSoConsulta ? 'critical' : 'good'}
          hint={`${formatarPct(r.diasAtendidos ? r.diasSoConsulta / r.diasAtendidos : null)} dos dias atendidos`}
          onClick={() => definir({ visao: 'alertas' })} active={visao === 'alertas'} />
        <StatTile label="Profissionais em alerta" icon={Users} value={formatarNumero(r.profissionaisComAlerta)} tone={r.profissionaisComAlerta ? 'critical' : undefined}
          hint={`de ${formatarNumero(r.profissionais)} atendendo`} onClick={() => definir({ alerta: soAlerta ? '' : '1' })} active={soAlerta} />
        <StatTile label="Dias atendidos" icon={CalendarDays} value={formatarNumero(r.diasAtendidos)} hint="soma de dias por profissional" />
        <StatTile label="Atendimentos" icon={ClipboardList} value={formatarNumero(r.atendimentos)}
          hint={`${formatarNumero(r.consultas)} consultas · ${formatarNumero(r.procedimentos)} procedimentos`} />
        <StatTile label="Valor SISREG" icon={Wallet} value={formatarReais(r.valor)} hint={situacao === 'confirmados' ? 'linhas confirmadas' : 'todas as linhas'} />
      </div>

      <div className="card">
        <div className="fat-barra">
          <div className="segmented" role="tablist" aria-label="Visualização">
            {VISOES.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={visao === v.id} className={visao === v.id ? 'active' : ''} onClick={() => definir({ visao: v.id === 'mapa' ? '' : v.id })}>
                <v.icon size={14} /> {v.label}{v.id === 'alertas' && alertas.length ? ` (${formatarNumero(alertas.length)})` : ''}
              </button>
            ))}
          </div>
          <div className="fat-filtros">
            <div className="busca-inline">
              <Search size={14} />
              <input type="search" placeholder="Profissional ou CPF" value={busca} onChange={(e) => definir({ q: e.target.value })} aria-label="Buscar profissional" />
            </div>
            <select value={data} onChange={(e) => definir({ data: e.target.value })} aria-label="Dia">
              <option value="">Mês inteiro</option>
              {diasComAtendimento.map((d) => <option key={d} value={d}>{formatarData(d)}</option>)}
            </select>
            {visao !== 'alertas' && (
              <>
                <select value={ordem} onChange={(e) => definir({ ordem: e.target.value === 'alerta' ? '' : e.target.value })} aria-label="Ordenar por">
                  {Object.entries(ORDENS).map(([id, o]) => <option key={id} value={id}>{o.label}</option>)}
                </select>
                <label className="check-inline">
                  <input type="checkbox" checked={soAlerta} onChange={(e) => definir({ alerta: e.target.checked ? '1' : '' })} /> Só com alerta
                </label>
              </>
            )}
            {temFiltro && <button type="button" className="ghost" onClick={() => definir({ q: '', alerta: '', data: '' })}><X size={14} /> Limpar</button>}
          </div>
        </div>

        {visao === 'mapa' && (
          <>
            <LegendaMapa />
            {filtrados.length === 0
              ? <Vazio filtro={temFiltro} />
              : <MapaMes dados={dados} profissionais={filtrados} onProfissional={(cpf) => abrirFicha(cpf)} onDia={alternarDia} diaSelecionado={data} />}
          </>
        )}
        {visao === 'profissionais' && <TabelaProfissionais dados={dados} lista={filtrados} data={data} diaDe={diaDe} onAbrir={abrirFicha} temFiltro={temFiltro} />}
        {visao === 'alertas' && <TabelaAlertas dados={dados} lista={alertas} onAbrir={abrirFicha} temFiltro={temFiltro} />}

        <PainelExtracao arquivo={arquivo} situacao={situacao} data={data} diasAlerta={diasAlertaEscopo} />
      </div>
    </div>
  );
}

function Vazio({ filtro, texto = 'Nenhum profissional com atendimento nesta competência.' }) {
  return <p className="muted" style={{ margin: '12px 0' }}>{filtro ? 'Nada encontrado com estes filtros.' : texto}</p>;
}

/** Month totals per professional or, with a day selected, that day's numbers. */
function TabelaProfissionais({ dados, lista, data, diaDe, onAbrir, temFiltro }) {
  if (!lista.length) return <Vazio filtro={temFiltro} />;
  return (
    <div className="table-wrap" style={{ marginTop: 6 }}>
      <table>
        <thead>
          <tr>
            <th>Profissional</th><th>Especialidade</th>
            {data
              ? <><th>Situação em {formatarData(data)}</th><th className="num">Atendimentos</th><th className="num">Pacientes</th><th className="num">Consultas</th><th className="num">Procedimentos</th><th className="num">Valor</th></>
              : <><th className="num">Dias atendidos</th><th className="num">Dias só consulta</th><th className="num">Atendimentos</th><th className="num">Consultas</th><th className="num">Procedimentos</th><th className="num">Valor</th></>}
          </tr>
        </thead>
        <tbody>
          {lista.map((p) => {
            const d = diaDe(p);
            const alerta = data ? d?.soConsulta : p.diasSoConsulta > 0;
            return (
              <tr key={p.cpf} className={`linha-clicavel${alerta ? ' linha-alerta' : ''}`} onClick={() => onAbrir(p.cpf)} title="Abrir a ficha do profissional">
                <td><b>{nomeProprio(p.nome)}</b><div className="cell-sub">{formatarCpf(p.cpf)}</div></td>
                <td>{nomeEspecialidade(dados, p.especialidade)}</td>
                {data ? (
                  <>
                    <td>{d.soConsulta ? <span className="tag critical"><AlertOctagon size={11} /> Só consulta</span> : <span className="tag ativo">Com procedimento</span>}</td>
                    <td className="num">{d.atendimentos}</td>
                    <td className="num">{d.pacientes}</td>
                    <td className="num">{d.consultas}</td>
                    <td className="num">{d.procedimentos}</td>
                    <td className="num nowrap">{formatarReais(d.valor)}</td>
                  </>
                ) : (
                  <>
                    <td className="num">{p.diasAtendidos}</td>
                    <td className="num">
                      {p.diasSoConsulta ? <span className="tag critical"><AlertOctagon size={11} /> {p.diasSoConsulta}</span> : <span className="muted">0</span>}
                      {p.diasSoConsulta > 0 && <div className="cell-sub">{formatarPct(p.taxaSoConsulta)} dos dias</div>}
                    </td>
                    <td className="num">{formatarNumero(p.atendimentos)}</td>
                    <td className="num">{formatarNumero(p.consultas)}</td>
                    <td className="num">{formatarNumero(p.procedimentos)}</td>
                    <td className="num nowrap">{formatarReais(p.valor)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One row per professional-day with only consultations. */
function TabelaAlertas({ dados, lista, onAbrir, temFiltro }) {
  if (!lista.length) {
    return (
      <p style={{ margin: '12px 0' }}>
        <span className="tag ativo"><CheckCircle2 size={11} /> Nenhum dia só com consulta{temFiltro ? ' com estes filtros' : ' nesta competência'}.</span>
      </p>
    );
  }
  return (
    <div className="table-wrap" style={{ marginTop: 6 }}>
      <table>
        <thead>
          <tr><th>Data</th><th>Profissional</th><th>Especialidade</th><th className="num">Atendimentos</th><th className="num">Pacientes</th><th className="num">Consultas</th><th className="num">Valor</th></tr>
        </thead>
        <tbody>
          {lista.map((x) => (
            <tr key={`${x.p.cpf}-${x.data}`} className="linha-clicavel linha-alerta" onClick={() => onAbrir(x.p.cpf, x.data)} title="Abrir a ficha neste dia">
              <td className="nowrap"><b>{formatarData(x.data)}</b><div className="cell-sub">{x.diaSemana}</div></td>
              <td>{nomeProprio(x.p.nome)}<div className="cell-sub">{formatarCpf(x.p.cpf)}</div></td>
              <td>{nomeEspecialidade(dados, x.p.especialidade)}</td>
              <td className="num">{x.atendimentos}</td>
              <td className="num">{x.pacientes}</td>
              <td className="num">{x.consultas}</td>
              <td className="num nowrap">{formatarReais(x.valor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
