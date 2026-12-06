import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CalendarRange, CheckCircle2, Clock, Database, Download, FileSpreadsheet, Info, ListChecks, Loader2,
  Percent, ScanSearch, Undo2, Upload, Users,
} from 'lucide-react';
import { api } from '../api.js';
import StatTile from '../components/StatTile.jsx';
import { formatarMes, formatarNumero, formatarPct } from '../components/labels.js';

// Each alert of the engine (server/src/analiseCritica/motor.js), grouped by the scenarios of the plan.
const TIPOS = {
  absenteismo_elevado: { rotulo: 'Absenteísmo elevado', grupo: 'absenteismo' },
  absenteismo_concentrado: { rotulo: 'Absenteísmo concentrado', grupo: 'absenteismo' },
  espera_outlier: { rotulo: 'Espera atípica', grupo: 'fila' },
  fila_invertida: { rotulo: 'Fila invertida', grupo: 'fila' },
  mix_retorno_alto: { rotulo: 'Retorno excessivo', grupo: 'mix' },
  mix_retorno_baixo: { rotulo: 'Pouco retorno', grupo: 'mix' },
  variacao_unidade: { rotulo: 'Diferença entre unidades', grupo: 'variacao' },
  variacao_turno: { rotulo: 'Diferença entre turnos', grupo: 'variacao' },
  serie_queda: { rotulo: 'Queda de produção', grupo: 'serie' },
  serie_pico: { rotulo: 'Pico de produção', grupo: 'serie' },
  devolucao_alta: { rotulo: 'Devolução alta', grupo: 'devolucao' },
  dado_duplicado: { rotulo: 'Registro duplicado', grupo: 'dados' },
  id_repetido: { rotulo: 'ID repetido', grupo: 'dados' },
  data_invertida: { rotulo: 'Datas invertidas', grupo: 'dados' },
  realizado_sem_execucao: { rotulo: 'Realizado sem data de execução', grupo: 'dados' },
  profissional_sem_nome: { rotulo: 'Profissional sem nome', grupo: 'dados' },
  nome_inconsistente: { rotulo: 'Nome escrito de formas diferentes', grupo: 'dados' },
};
const GRUPOS = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'absenteismo', rotulo: 'Absenteísmo' },
  { id: 'fila', rotulo: 'Fila e espera' },
  { id: 'mix', rotulo: 'Mix de consultas' },
  { id: 'variacao', rotulo: 'Unidade e turno' },
  { id: 'serie', rotulo: 'Série mensal' },
  { id: 'devolucao', rotulo: 'Devolução' },
  { id: 'dados', rotulo: 'Qualidade dos dados' },
];

const EXEMPLO_CSV = 'REG-00001,2026-09,AMB-01 Ambulatório Exemplo,UBS-01 Exemplo,Manha,PROF_01,Nome do Profissional,ESP-01 Endodontia,Consulta Inicial,Realizado,2026-08-20,2026-09-03,2026-09-03,PAC_SYN_0001,18-59,Município Exemplo';

const dias = (v) => (v == null ? '—' : `${Math.round(v)} d`);
const pct1 = (v) => formatarPct(v, 1);

function alvo(a) {
  const partes = [];
  if (a.dimensao === 'profissional') partes.push(a.nome && a.nome !== a.entidade ? `${a.nome} · ${a.entidade}` : a.entidade);
  else if (a.dimensao === 'unidade_solicitante') partes.push(`UBS solicitante: ${a.entidade}`);
  else if (a.dimensao === 'unidade_executante') partes.push(`Unidade executante: ${a.entidade}`);
  else if (a.dimensao === 'turno') partes.push(`Turno: ${a.entidade}`);
  else if (a.dimensao === 'dados') partes.push(a.entidade === 'base' ? 'Base analisada' : `${a.nome} · ${a.entidade}`);
  else partes.push(a.nome ?? a.entidade);
  if (a.detalhe) partes.push(a.detalhe);
  if (a.competencia) partes.push(formatarMes(a.competencia));
  return partes.join(' — ');
}

function baixarModelo(colunas) {
  const blob = new Blob([`﻿${colunas.join(',')}\n${EXEMPLO_CSV}\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: 'modelo_analise_critica.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Visão Clínica → Análise crítica. Production by professional over the
 * imported SISREG data or over a CSV in the layout of the test base, with
 * the alerts of each scenario and the records behind each one.
 */
export default function AnaliseCritica() {
  const [opcoes, setOpcoes] = useState(null);
  const [fonte, setFonte] = useState('sisreg');
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');
  const [arquivo, setArquivo] = useState(null);
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);
  const [grupo, setGrupo] = useState('todos');

  useEffect(() => {
    api.analiseCritica.opcoes().then((o) => {
      setOpcoes(o);
      const meses = o.competencias.map((c) => c.competencia);
      if (!meses.length) { setFonte('arquivo'); return; }
      setFim(meses[meses.length - 1]);
      setInicio(meses[Math.max(0, meses.length - 3)]);
    }).catch((e) => setErro(e.message));
  }, []);

  // SISREG: the analysis follows the chosen months.
  useEffect(() => {
    if (fonte !== 'sisreg' || !inicio || !fim) return undefined;
    let vivo = true;
    setCarregando(true);
    setErro(null);
    api.analiseCritica.sisreg(inicio, fim)
      .then((d) => { if (vivo) { setDados(d); setGrupo('todos'); } })
      .catch((e) => { if (vivo) { setErro(e.message); setDados(null); } })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [fonte, inicio, fim]);

  async function analisarArquivo(e) {
    e.preventDefault();
    if (!arquivo) return;
    setCarregando(true);
    setErro(null);
    try {
      setDados(await api.analiseCritica.arquivo(arquivo));
      setGrupo('todos');
    } catch (err) {
      setErro(err.message);
      setDados(null);
    } finally {
      setCarregando(false);
    }
  }

  function trocarFonte(f) {
    if (f === fonte) return;
    setFonte(f);
    setDados(null);
    setErro(null);
  }

  const meses = opcoes?.competencias.map((c) => c.competencia) ?? [];
  const contagem = useMemo(() => {
    const c = { todos: dados?.alertas.length ?? 0 };
    for (const a of dados?.alertas ?? []) {
      const g = TIPOS[a.tipo]?.grupo ?? 'dados';
      c[g] = (c[g] ?? 0) + 1;
    }
    return c;
  }, [dados]);
  const alertas = (dados?.alertas ?? []).filter((a) => grupo === 'todos' || (TIPOS[a.tipo]?.grupo ?? 'dados') === grupo);
  const r = dados?.resumo;
  const regras = dados?.regras ?? opcoes?.regras;

  return (
    <div className="analise-critica">
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Análise crítica</h2>
          <p className="muted ac-sub">Produção por profissional: absenteísmo, fila e espera, mix de consultas, unidades e turnos, série mensal, devoluções e qualidade dos dados.</p>
        </div>
      </div>

      <div className="card ac-fonte">
        <div className="segmented" role="radiogroup" aria-label="Origem dos dados">
          <button type="button" role="radio" aria-checked={fonte === 'sisreg'} className={fonte === 'sisreg' ? 'active' : ''} onClick={() => trocarFonte('sisreg')} disabled={!meses.length}>
            <Database size={14} /> SISREG importado
          </button>
          <button type="button" role="radio" aria-checked={fonte === 'arquivo'} className={fonte === 'arquivo' ? 'active' : ''} onClick={() => trocarFonte('arquivo')}>
            <FileSpreadsheet size={14} /> Arquivo CSV
          </button>
        </div>

        {fonte === 'sisreg' ? (
          <div className="ac-periodo">
            <label>De
              <select value={inicio} onChange={(e) => { setInicio(e.target.value); if (e.target.value > fim) setFim(e.target.value); }}>
                {meses.map((m) => <option key={m} value={m}>{formatarMes(m)}</option>)}
              </select>
            </label>
            <label>Até
              <select value={fim} onChange={(e) => { setFim(e.target.value); if (e.target.value < inicio) setInicio(e.target.value); }}>
                {meses.map((m) => <option key={m} value={m}>{formatarMes(m)}</option>)}
              </select>
            </label>
            <small className="muted">Até 12 meses. Cancelado e Devolvido não vêm na exportação do SISREG e ficam zerados.</small>
          </div>
        ) : (
          <form className="ac-periodo" onSubmit={analisarArquivo}>
            <input type="file" accept=".csv,text/csv" aria-label="Arquivo CSV" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
            <button type="submit" disabled={!arquivo || carregando}><Upload size={14} /> Analisar arquivo</button>
            {opcoes && <button type="button" className="ghost" onClick={() => baixarModelo(opcoes.colunas)}><Download size={14} /> Modelo do CSV</button>}
            <small className="muted">O arquivo é lido na memória e não fica gravado. Para testar, gere a base sintética com <code>ferramentas/analise-critica/gerar_base_sisreg_teste.py</code>.</small>
          </form>
        )}
      </div>

      {erro && <div className="card ac-erro" role="alert"><AlertTriangle size={16} /> {erro}</div>}
      {carregando && <div className="card ac-carregando" aria-busy="true"><Loader2 size={16} className="girando" /> Analisando…</div>}

      {dados && !carregando && (
        <>
          <p className="muted ac-origem">
            {dados.fonte.nome} · {formatarNumero(r.registros)} registros válidos de {formatarNumero(r.linhas)}
            {dados.fonte.colunasAusentes?.length > 0 && <> · colunas ausentes: {dados.fonte.colunasAusentes.join(', ')}</>}
          </p>
          <div className="stat-grid compact">
            <StatTile label="Realizados" icon={CheckCircle2} value={formatarNumero(r.realizados)} hint={`${pct1(r.taxaRealizacao)} dos registros com desfecho`} />
            <StatTile label="Absenteísmo" icon={Percent} value={pct1(r.absenteismo)} tone={r.absenteismo >= 0.2 ? 'warning' : undefined} hint={`${formatarNumero(r.faltosos)} faltas`} />
            <StatTile label="Devolução" icon={Undo2} value={pct1(r.devolucao)} hint={`${formatarNumero(r.devolvidos)} devolvidos · ${formatarNumero(r.cancelados)} cancelados`} />
            <StatTile label="Espera mediana" icon={Clock} value={dias(r.esperaMediana)} hint={`90% em até ${dias(r.esperaP90)}`} />
            <StatTile label="Profissionais" icon={Users} value={formatarNumero(r.profissionais)} hint={`${dados.competencias.length} competência(s)`} />
            <StatTile label="Alertas" icon={AlertTriangle} value={formatarNumero(r.alertas)} tone={r.alertas ? 'critical' : 'good'} hint={`${r.problemasDados} sobre a qualidade dos dados`} />
          </div>

          <div className="card">
            <div className="card-title"><ScanSearch size={15} /> Alertas</div>
            <div className="segmented segmented-sm ac-grupos" role="tablist" aria-label="Tipo de alerta">
              {GRUPOS.filter((g) => g.id === 'todos' || contagem[g.id]).map((g) => (
                <button key={g.id} type="button" role="tab" aria-selected={grupo === g.id} className={grupo === g.id ? 'active' : ''} onClick={() => setGrupo(g.id)}>
                  {g.rotulo} <span className="ac-qtd">{contagem[g.id] ?? 0}</span>
                </button>
              ))}
            </div>
            {alertas.length === 0
              ? <p className="muted">Nenhum alerta: os indicadores estão dentro das regras.</p>
              : (
                <ul className="ac-alertas">
                  {alertas.map((a, i) => (
                    <li key={`${a.tipo}-${a.entidade}-${a.detalhe}-${a.competencia}-${i}`} className={`ac-alerta ${a.gravidade}`}>
                      <div className="ac-alerta-topo">
                        <span className={`tag ${a.gravidade === 'alta' ? 'critical' : 'aviso'}`}>{a.gravidade === 'alta' ? 'Alta' : 'Média'}</span>
                        <b>{TIPOS[a.tipo]?.rotulo ?? a.tipo}</b>
                        <span className="ac-alvo">{alvo(a)}</span>
                      </div>
                      <p>{a.texto}</p>
                      {a.totalRegistros > 0 && (
                        <details>
                          <summary>
                            {formatarNumero(a.totalRegistros)} registro(s)
                            {a.totalRegistros > a.registros.length ? ` · mostrando os ${a.registros.length} primeiros` : ''}
                          </summary>
                          <div className="ac-ids">{a.registros.map((id, k) => <code key={`${id}-${k}`}>{id}</code>)}</div>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </div>

          <TabelaProfissionais linhas={dados.profissionais} competencias={dados.competencias.map((c) => c.chave)} regras={regras} />

          <div className="two-col">
            <Tabela titulo="Por competência" icone={CalendarRange} linhas={dados.competencias} nomear={formatarMes} regras={regras} />
            <Tabela titulo="Por turno" icone={Clock} linhas={dados.turnos} regras={regras} />
          </div>
          <div className="two-col">
            <Tabela titulo="Por especialidade" icone={ListChecks} linhas={dados.especialidades} regras={regras} />
            <Tabela titulo="Por UBS solicitante" icone={Users} linhas={dados.unidadesSolicitantes} regras={regras} />
          </div>
          {dados.unidadesExecutantes.length > 1 && <Tabela titulo="Por unidade executante" icone={Database} linhas={dados.unidadesExecutantes} regras={regras} />}
        </>
      )}

      {regras && <ComoCalculamos regras={regras} />}
    </div>
  );
}

function Tabela({ titulo, icone: Icone, linhas, nomear = (v) => v, regras }) {
  return (
    <div className="card">
      <div className="card-title"><Icone size={15} /> {titulo}</div>
      <div className="table-wrap ac-tabela">
        <table>
          <thead>
            <tr><th></th><th className="num">Registros</th><th className="num">Realizados</th><th className="num">Absent.</th><th className="num">Devol.</th><th className="num">Espera</th></tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.chave}>
                <td>{nomear(l.nome)}</td>
                <td className="num">{formatarNumero(l.registros)}</td>
                <td className="num">{formatarNumero(l.realizados)}</td>
                <td className={`num${l.absenteismo >= regras?.absenteismoAlerta ? ' ac-ruim' : ''}`}>{pct1(l.absenteismo)}</td>
                <td className={`num${l.devolucao >= regras?.devolucaoAlerta ? ' ac-ruim' : ''}`}>{pct1(l.devolucao)}</td>
                <td className="num">{dias(l.esperaMediana)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ORDENS = {
  registros: (a, b) => b.registros - a.registros,
  absenteismo: (a, b) => (b.absenteismo ?? -1) - (a.absenteismo ?? -1),
  retornoPct: (a, b) => (b.retornoPct ?? -1) - (a.retornoPct ?? -1),
  nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
};

function TabelaProfissionais({ linhas, competencias, regras }) {
  const [ordem, setOrdem] = useState('registros');
  const ordenadas = useMemo(() => [...linhas].sort(ORDENS[ordem]), [linhas, ordem]);
  const cabecalho = (chave, rotulo, classe = 'num') => (
    <th className={`${classe} sortable`} aria-sort={ordem === chave ? 'descending' : 'none'} onClick={() => setOrdem(chave)}>{rotulo}{ordem === chave ? ' ▾' : ''}</th>
  );
  return (
    <div className="card">
      <div className="card-title"><Users size={15} /> Por profissional</div>
      <div className="table-wrap ac-tabela ac-tabela-alta">
        <table>
          <thead>
            <tr>
              {cabecalho('nome', 'Profissional', '')}
              {cabecalho('registros', 'Registros')}
              <th className="num">Realizados</th>
              {cabecalho('absenteismo', 'Absent.')}
              {cabecalho('retornoPct', '% retorno')}
              <th className="num">Espera</th>
              <th>Realizados por mês</th>
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((p) => {
              const serie = competencias.map((c) => p.serie?.[c] ?? 0);
              const maior = Math.max(1, ...serie);
              return (
                <tr key={p.chave}>
                  <td>{p.nome}{p.nome !== p.chave && <div className="cell-sub">{p.chave}</div>}</td>
                  <td className="num">{formatarNumero(p.registros)}</td>
                  <td className="num">{formatarNumero(p.realizados)}</td>
                  <td className={`num${p.absenteismo >= regras?.absenteismoAlerta ? ' ac-ruim' : ''}`}>{pct1(p.absenteismo)}</td>
                  <td className={`num${p.retornoPct >= regras?.mixRetornoAlto || (p.retornoPct != null && p.retornoPct <= regras?.mixRetornoBaixo) ? ' ac-atencao' : ''}`}>{pct1(p.retornoPct)}</td>
                  <td className="num">{dias(p.esperaMediana)}</td>
                  <td>
                    <div className="ac-serie" title={competencias.map((c, i) => `${formatarMes(c)}: ${serie[i]}`).join(' · ')}>
                      {serie.map((v, i) => <span key={competencias[i]} style={{ height: `${Math.max(2, (v / maior) * 22)}px` }} />)}
                      <small>{serie.join(' · ')}</small>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ComoCalculamos({ regras: R }) {
  const p = (v) => formatarPct(v, 0);
  return (
    <details className="card ac-regras">
      <summary><Info size={15} /> Como calculamos</summary>
      <ul>
        <li><b>Absenteísmo</b> = faltosos ÷ (realizados + faltosos). Cancelados, devolvidos e pendentes ficam fora da conta.</li>
        <li><b>Absenteísmo elevado:</b> profissional, especialidade, UBS solicitante, turno ou unidade executante com ao menos {R.volumeMinimo} atendimentos, absenteísmo a partir de {p(R.absenteismoAlerta)} e {p(R.absenteismoAcimaDaMedia)} acima da média geral.</li>
        <li><b>Absenteísmo concentrado:</b> o mesmo profissional numa UBS solicitante ou num turno, com ao menos {R.concentracaoMinimo} atendimentos, {p(R.concentracaoAlerta)} ou mais de faltas, {p(R.concentracaoAcimaDaMedia)} acima da média geral e {p(R.concentracaoAcimaDoProfissional)} acima do próprio profissional. Se a UBS ou o turno já está alto como um todo, vale o alerta do grupo e o recorte de cada profissional não se repete (o mesmo nas diferenças entre unidades e turnos).</li>
        <li><b>Espera</b> = execução − solicitação, só de realizados com datas coerentes. <b>Atípica:</b> acima de {R.esperaMinimaOutlier} dias e de Q3 + {R.esperaIqr} × IQR da especialidade. <b>Fila invertida:</b> solicitado ao menos {R.filaFolgaDias} dias depois de um caso atípico e atendido em até {R.filaRapidaDias} dias, antes dele.</li>
        <li><b>Mix:</b> % de retorno = retornos ÷ (consultas iniciais + retornos) que chegaram à agenda (realizados ou faltosos). Alerta a partir de {p(R.mixRetornoAlto)} ou até {p(R.mixRetornoBaixo)}, com ao menos {R.mixMinimo} consultas e {p(R.mixDiferencaPares)} de diferença dos colegas da mesma especialidade.</li>
        <li><b>Unidade e turno:</b> o mesmo profissional com ao menos {R.variacaoMinimo} atendimentos em cada unidade ou turno e diferença de absenteísmo a partir de {p(R.variacaoPontos)}.</li>
        <li><b>Série mensal:</b> realizados de cada profissional por mês; queda de {p(R.serieQueda)} ou mais, ou alta de {p(R.seriePico)} ou mais, quando o mês anterior teve ao menos {R.serieBaseMinima} realizados.</li>
        <li><b>Devolução</b> = devolvidos ÷ registros com desfecho; alerta a partir de {p(R.devolucaoAlerta)} na especialidade ou UBS com ao menos {R.devolucaoMinimo} registros.</li>
        <li><b>Qualidade dos dados:</b> o registro duplicado (mesmo paciente, especialidade, tipo, data e profissional) sai dos indicadores; datas invertidas e realizado sem data de execução saem do tempo de espera; o profissional é unificado pelo id ou pelo nome sem acento, caixa e espaços extras.</li>
        <li><b>SISREG importado:</b> Realizado = confirmado; Faltoso = consulta pendente depois da data (a mesma regra dos painéis); procedimento não confirmado, agenda futura e mês sem atualização ficam pendentes. Turno pela hora (manhã até 12h, tarde até 18h, depois noite). A espera vem só das consultas: o procedimento é registrado no dia em que é feito.</li>
      </ul>
    </details>
  );
}
