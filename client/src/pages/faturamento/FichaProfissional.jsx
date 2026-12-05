import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Rows3 } from 'lucide-react';
import { formatarData, formatarNumero, formatarPct, nomeCurto, nomeProprio } from '../../components/labels.js';
import { CalendarioProfissional, ORDENS, PainelExtracao, formatarCpf, formatarReais, nomeEspecialidade } from './comum.jsx';

/**
 * One professional's month. The calendar and the day-by-day table select the
 * same day, and that day (or the whole month) is what the extraction uses.
 */
export default function FichaProfissional({ dados, arquivo, situacao }) {
  const { cpf } = useParams();
  const p = dados.profissionais.find((x) => x.cpf === cpf);
  if (!p) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>Este profissional não tem linhas em {arquivo.arquivo}. <Link to="/faturamento">Voltar ao painel</Link></p>
      </div>
    );
  }
  // Remount on another professional so the selected day starts fresh.
  return <Ficha key={cpf} dados={dados} arquivo={arquivo} situacao={situacao} p={p} />;
}

function Ficha({ dados, arquivo, situacao, p }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [dia, setDia] = useState(() => (p.dias.some((d) => d.data === state?.dia) ? state.dia : ''));
  const [soAlerta, setSoAlerta] = useState(false);

  // Previous / next follow the list the user was looking at in the panel.
  const lista = state?.lista?.length
    ? state.lista
    : dados.profissionais.filter((x) => x.diasAtendidos > 0).sort(ORDENS.alerta.fn).map((x) => x.cpf);
  const pos = lista.indexOf(p.cpf);
  const vizinho = (delta) => {
    const alvo = pos >= 0 ? lista[pos + delta] : null;
    return alvo ? dados.profissionais.find((x) => x.cpf === alvo) : null;
  };
  const anterior = vizinho(-1);
  const proximo = vizinho(1);
  const irPara = (x) => navigate(`/faturamento/profissional/${x.cpf}`, { replace: true, state: { ...state, dia: undefined } });

  const voltar = () => navigate(`/faturamento${state?.voltar ?? ''}`);
  const alternarDia = (d) => setDia((atual) => (atual === d ? '' : d));
  const dias = p.dias.filter((d) => !soAlerta || d.soConsulta);
  const diasAlerta = p.dias.filter((d) => d.soConsulta && (!dia || d.data === dia)).length;

  return (
    <div>
      <div className="ficha-nav">
        <button className="ghost" onClick={voltar}><ArrowLeft size={14} /> Painel do mês</button>
        {lista.length > 1 && pos >= 0 && (
          <div className="ficha-nav-setas">
            <button className="secondary mini-btn" disabled={!anterior} onClick={() => irPara(anterior)} title={anterior ? nomeProprio(anterior.nome) : undefined}><ChevronLeft size={14} /> {anterior ? nomeCurto(anterior.nome) : 'Anterior'}</button>
            <span className="muted">{pos + 1} de {lista.length}</span>
            <button className="secondary mini-btn" disabled={!proximo} onClick={() => irPara(proximo)} title={proximo ? nomeProprio(proximo.nome) : undefined}>{proximo ? nomeCurto(proximo.nome) : 'Próximo'} <ChevronRight size={14} /></button>
          </div>
        )}
      </div>

      <div className="dentista-ficha-head" style={{ marginTop: 4 }}>
        <div>
          <h3 style={{ margin: 0 }}>{nomeProprio(p.nome)}</h3>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
            CPF {formatarCpf(p.cpf)} · {p.especialidades.map((s) => nomeEspecialidade(dados, s)).join(', ') || 'sem especialidade'}
          </div>
        </div>
        <Link className="button secondary" to={`/faturamento/linhas?cpf=${p.cpf}${dia ? `&data=${dia}` : ''}`} title="As linhas deste profissional no layout completo do SISREG">
          <Rows3 size={14} /> Ver linhas do arquivo
        </Link>
      </div>

      <div className="stat-grid compact">
        <div className="stat-tile"><div className="label">Dias só consulta</div><div className={`value ${p.diasSoConsulta ? 'critical' : 'good'}`}>{p.diasSoConsulta}</div><div className="hint">{formatarPct(p.taxaSoConsulta)} dos dias</div></div>
        <div className="stat-tile"><div className="label">Dias atendidos</div><div className="value">{p.diasAtendidos}</div></div>
        <div className="stat-tile"><div className="label">Atendimentos</div><div className="value">{formatarNumero(p.atendimentos)}</div><div className="hint">{formatarNumero(p.pacientes)} pacientes</div></div>
        <div className="stat-tile"><div className="label">Procedimentos</div><div className="value">{formatarNumero(p.procedimentos)}</div><div className="hint">{formatarNumero(p.consultas)} consultas</div></div>
        <div className="stat-tile"><div className="label">Valor SISREG</div><div className="value" style={{ fontSize: 20 }}>{formatarReais(p.valor)}</div></div>
      </div>

      <div className="fat-ficha">
        <div className="card">
          <div className="card-title"><CalendarDays size={15} /> Calendário</div>
          <CalendarioProfissional competencia={arquivo.competencia} dias={p.dias} onDia={alternarDia} diaSelecionado={dia} />
          <div className="mm-legenda" style={{ marginTop: 10 }}>
            <span><i className="mm-alerta" /> Só consulta</span>
            <span><i className="mm-ok" /> Com procedimento</span>
            <span className="muted">Clique num dia para selecioná-lo.</span>
          </div>
        </div>

        <div className="card">
          <div className="dentista-topo" style={{ marginBottom: 8 }}>
            <div className="card-title" style={{ margin: 0 }}>Dia a dia</div>
            <label className="check-inline" style={{ alignSelf: 'center', paddingBottom: 0 }}>
              <input type="checkbox" checked={soAlerta} onChange={(e) => setSoAlerta(e.target.checked)} /> Só dias em alerta
            </label>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Data</th><th className="num">Atend.</th><th className="num">Pacientes</th><th className="num">Consultas</th><th className="num">Proced.</th><th className="num">Valor</th></tr></thead>
              <tbody>
                {dias.length === 0 && <tr><td colSpan={6} className="muted">Nenhum dia.</td></tr>}
                {dias.map((d) => (
                  <tr key={d.data} className={`linha-clicavel${d.soConsulta ? ' linha-alerta' : ''}${d.data === dia ? ' linha-sel' : ''}`}
                    onClick={() => alternarDia(d.data)} aria-selected={d.data === dia} title={d.data === dia ? 'Voltar ao mês inteiro' : 'Selecionar este dia'}>
                    <td className="nowrap">{formatarData(d.data)}<div className="cell-sub">{d.diaSemana}</div></td>
                    <td className="num">{d.atendimentos}</td>
                    <td className="num">{d.pacientes}</td>
                    <td className="num">{d.consultas}</td>
                    <td className="num">{d.soConsulta ? <span className="tag critical">0 · só consulta</span> : d.procedimentos}</td>
                    <td className="num nowrap">{formatarReais(d.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <PainelExtracao arquivo={arquivo} situacao={situacao} cpf={p.cpf} nome={p.nome} data={dia} diasAlerta={diasAlerta} />
      </div>
    </div>
  );
}
