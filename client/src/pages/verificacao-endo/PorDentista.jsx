import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, AlertOctagon, Clock, Hourglass, Timer, Repeat, UserX, Users, Layers, GitMerge, Download, Stethoscope, Sparkles, Undo2,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import StatTile from '../../components/StatTile.jsx';
import EpisodiosTabela from '../../components/EpisodiosTabela.jsx';
import { Comparativo, DistribuicaoResultados, Histograma, BarrasEmpilhadas, MatrizCruzamento } from '../../components/GraficosEndo.jsx';
import { somarGrupos } from '../../components/endoLabels.js';
import { formatarMes, formatarNumero, formatarPct, nomeProprio } from '../../components/labels.js';
import { fmtDias, fmtDec, POUCOS_CASOS } from './VisaoGeral.jsx';

const pct = (v) => formatarPct(v);
const pct1 = (v) => formatarPct(v, 1);
const num = (v) => formatarNumero(v);
const media = (linhas, chave) => {
  const v = linhas.map((l) => l[chave]).filter((x) => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};

function metricasEndo(prazo) {
  return [
    { chave: 'taxaFechamento', rotulo: 'Taxa de fechamento', fmt: pct, ref: (k) => k.taxaFechamento, maiorMelhor: true, sub: (p) => `${p.fechados}/${p.decididos}`, desc: '% dos casos decididos (todos menos os em andamento) que fecharam o canal na Endo. Maior é melhor.' },
    { chave: 'taxaAlvo', rotulo: `Dentística ≤ ${prazo} d`, fmt: pct1, ref: (k) => k.taxaAlvo, maiorMelhor: false, sub: (p) => `${p.dentistica_no_prazo} caso(s)`, desc: `% dos casos decididos que foram restaurados na Dentística em até ${prazo} dias sem o canal fechado e sem retorno à Endo. Menor é melhor.` },
    { chave: 'taxaSemFechamento', rotulo: 'Sem fechamento', fmt: pct1, ref: (k) => k.taxaSemFechamento, maiorMelhor: false, sub: (p) => `${p.sem_fechamento} caso(s)`, desc: '% dos casos decididos que pararam sem fechar em lugar nenhum. Menor é melhor.' },
    { chave: 'mediaDias', rotulo: 'Dias até fechar', fmt: fmtDias, ref: (k) => k.mediaDiasConclusao, maiorMelhor: false, sub: (p) => `mediana ${fmtDias(p.medianaDias)}`, desc: 'Média de dias entre a abertura e o fechamento do canal (só episódios com abertura registrada). A mediana aparece embaixo: 0 d indica que a maioria fecha no mesmo dia.' },
    { chave: 'mediaSessoes', rotulo: 'Sessões até fechar', fmt: fmtDec, ref: (k) => k.mediaSessoes, maiorMelhor: false, sub: (p) => `${p.fechadosMedidos} medidos`, desc: 'Média de dias com atendimento na Endo entre a abertura e o fechamento.' },
    { chave: 'episodios', rotulo: 'Volume', fmt: num, ref: (_, linhas) => media(linhas, 'episodios'), refRotulo: 'Média', maiorMelhor: true, sub: (p) => `${p.pacientes} pacientes`, desc: 'Episódios de canal iniciados pelo dentista no período.' },
  ];
}
function metricasDentistica(prazo) {
  return [
    { chave: 'taxaSemCanal', rotulo: 'Sem canal fechado', fmt: pct, ref: (k) => k.taxaSemCanalDentistica, maiorMelhor: false, sub: (p) => `${p.semCanal}/${p.total}`, desc: '% das restaurações ligadas a um canal que foram feitas antes de o canal ser fechado na Endo. Menor é melhor.' },
    { chave: 'no_prazo', rotulo: `≤ ${prazo} d sem retorno`, fmt: num, ref: (_, linhas) => media(linhas, 'no_prazo'), refRotulo: 'Média', maiorMelhor: false, sub: (p) => `de ${p.semCanal} sem canal`, desc: `Restaurações feitas em até ${prazo} dias da abertura, sem o canal fechado e sem retorno à Endo.` },
    { chave: 'medianaDiasPosEndo', rotulo: 'Dias após fechar', fmt: fmtDias, ref: (k) => k.medianaDiasRestauracao, maiorMelhor: false, sub: (p) => `${p.posEndo} restaurações`, desc: 'Mediana de dias entre o fechamento do canal na Endo e a restauração (caminho esperado).' },
    { chave: 'total', rotulo: 'Volume', fmt: num, ref: (_, linhas) => media(linhas, 'total'), refRotulo: 'Média', maiorMelhor: true, sub: (p) => `${p.pacientes} pacientes`, desc: 'Restaurações ligadas a um episódio de canal (antes ou depois do fechamento).' },
  ];
}

/** "clínica 88% · 3 p.p. acima" style comparison for a tile hint. */
function comparar(valor, ref, fmt, { maiorMelhor = true, limiar = 0, pontos = false } = {}) {
  if (valor == null || ref == null) return ref == null ? '' : `clínica ${fmt(ref)}`;
  const diff = valor - ref;
  if (Math.abs(diff) <= limiar) return `clínica ${fmt(ref)} · na média`;
  const melhor = maiorMelhor ? diff > 0 : diff < 0;
  const quanto = pontos ? `${Math.abs(diff * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.` : fmt(Math.abs(diff));
  return `clínica ${fmt(ref)} · ${quanto} ${melhor ? 'melhor' : 'pior'}`;
}

function FichaEndo({ p, k, det, dados, params, prazo, irPara, abrirPaciente, selecionarDent }) {
  const destinos = dados.cruzamento.filter((c) => c.endo_id === p.profissional_id);
  return (
    <>
      <div className="stat-grid compact">
        <StatTile label="Taxa de fechamento" value={pct(p.taxaFechamento)} icon={CheckCircle2} hint={comparar(p.taxaFechamento, k.taxaFechamento, pct, { limiar: 0.02, pontos: true })} />
        <StatTile label={`Dentística ≤ ${prazo} d`} value={num(p.dentistica_no_prazo)} tone={p.dentistica_no_prazo ? 'critical' : undefined} icon={AlertOctagon} hint={`${pct1(p.taxaAlvo)} · ${comparar(p.taxaAlvo, k.taxaAlvo, pct1, { maiorMelhor: false, limiar: 0.005, pontos: true })}`} onClick={() => irPara('pacientes', { profissional_id: p.profissional_id, resultado: 'dentistica_no_prazo' })} />
        <StatTile label="Sem fechamento" value={num(p.sem_fechamento)} tone={p.sem_fechamento ? 'serious' : undefined} icon={Clock} hint={`${pct1(p.taxaSemFechamento)} · ${comparar(p.taxaSemFechamento, k.taxaSemFechamento, pct1, { maiorMelhor: false, limiar: 0.01, pontos: true })}`} onClick={() => irPara('pacientes', { profissional_id: p.profissional_id, resultado: 'sem_fechamento' })} />
        <StatTile label="Em andamento" value={num(p.em_andamento)} icon={Hourglass} hint="ainda na Endo" onClick={() => irPara('pacientes', { profissional_id: p.profissional_id, resultado: 'em_andamento' })} />
        <StatTile label="Dias até fechar (média)" value={fmtDias(p.mediaDias)} icon={Timer} hint={`${comparar(p.mediaDias, k.mediaDiasConclusao, fmtDias, { maiorMelhor: false, limiar: 2 })} · mediana ${fmtDias(p.medianaDias)}`} />
        <StatTile label="Sessões até fechar (média)" value={fmtDec(p.mediaSessoes)} icon={Repeat} hint={comparar(p.mediaSessoes, k.mediaSessoes, fmtDec, { maiorMelhor: false, limiar: 0.15 })} />
        <StatTile label="Faltas na Endo" value={num(p.faltas)} icon={UserX} hint={`${fmtDec(p.faltas / Math.max(1, p.episodios))} por episódio`} />
      </div>

      <div className="card">
        <div className="card-title">Para onde foram os casos deste dentista</div>
        <DistribuicaoResultados porResultado={det?.porResultado ?? p} />
      </div>

      {det && (
        <div className="two-col">
          <div className="card">
            <div className="card-title">Resultado por mês da abertura</div>
            <BarrasEmpilhadas rotuloTabela="Mês" linhas={det.serieMensal.map((m) => ({ chave: m.mes, rotulo: formatarMes(m.mes), grupos: somarGrupos(m), extra: [[`Dentística ≤ ${prazo} d`, m.dentistica_no_prazo]] }))} />
          </div>
          <div className="card">
            <div className="card-title">Tempo da abertura ao fechamento</div>
            <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>{formatarNumero(det.kpis.fechadosMedidos)} episódios fechados na Endo com abertura registrada.</p>
            <Histograma dados={det.tempoConclusao} cor="var(--series-blue)" rotuloEixo="dias entre a abertura e o fechamento" />
          </div>
        </div>
      )}

      <div className="two-col">
        <div className="card">
          <div className="card-title">Casos que foram fechar na Dentística</div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>Quem restaurou os dentes que este dentista abriu e não fechou.</p>
          <div className="table-wrap">
            <table className="clickable">
              <thead><tr><th>Dentista da Dentística</th><th className="num">Casos</th><th className="num">≤ {prazo} d sem retorno</th></tr></thead>
              <tbody>
                {destinos.length === 0 && <tr><td colSpan={3} className="muted">Nenhum caso. Todos os canais fechados ficaram na Endo.</td></tr>}
                {destinos.map((c) => (
                  <tr key={c.dentistica_id} onClick={() => selecionarDent(c.dentistica_id)} tabIndex={0}>
                    <td>{nomeProprio(c.dentistica_nome)}</td>
                    <td className="num">{c.total}</td>
                    <td className="num">{c.no_prazo ? <b className="texto-critico">{c.no_prazo}</b> : 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {det && (
          <div className="card">
            <div className="card-title">Sessões até fechar</div>
            <Histograma dados={det.sessoesConclusao.map((s) => ({ ...s, rotulo: `${s.rotulo} sess.` }))} cor="var(--series-blue)" />
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title">Episódios de {nomeProprio(p.nome)}</div>
        <EpisodiosTabela params={{ ...params, profissional_id: p.profissional_id }} contagens={det?.porResultado} prazo={prazo} onAbrir={abrirPaciente} ocultarColunaEndo />
      </div>
    </>
  );
}

function FichaDentistica({ p, k, det, dados, params, prazo, irPara, abrirPaciente, selecionarEndo }) {
  const origens = dados.cruzamento.filter((c) => c.dentistica_id === p.profissional_id);
  const corretos = p.posEndo + p.depois_endo;
  const total = Math.max(1, p.total);
  return (
    <>
      <div className="stat-grid compact">
        <StatTile label="Restaurações ligadas a canais" value={num(p.total)} icon={Layers} hint={`${num(p.pacientes)} pacientes`} />
        <StatTile label="Após o canal fechado" value={num(corretos)} tone="good" icon={CheckCircle2} hint={`${pct(corretos / total)} · mediana ${fmtDias(p.medianaDiasPosEndo)} após fechar`} />
        <StatTile label="Sem canal fechado" value={num(p.semCanal)} tone={p.semCanal ? 'serious' : undefined} icon={Sparkles} hint={comparar(p.taxaSemCanal, k.taxaSemCanalDentistica, pct, { maiorMelhor: false, limiar: 0.02, pontos: true })} />
        <StatTile label={`≤ ${prazo} d, sem retorno`} value={num(p.no_prazo)} tone={p.no_prazo ? 'critical' : undefined} icon={AlertOctagon} hint="alvo da verificação" onClick={() => irPara('pacientes', { dentista_dentistica_id: p.profissional_id, resultado: 'dentistica_no_prazo' })} />
        <StatTile label={`Após ${prazo} d`} value={num(p.fora_prazo)} icon={Clock} />
        <StatTile label="Voltou/agendou Endo" value={num(p.retornou_endo)} icon={Undo2} hint="restaurou e o canal seguiu" />
      </div>

      <div className="card">
        <div className="card-title">Restaurações ligadas a canais</div>
        <div className="fluxo-barra" style={{ margin: '4px 0 10px' }} aria-hidden="true">
          {corretos > 0 && <i style={{ flexGrow: corretos, background: 'var(--series-blue)' }} />}
          {p.semCanal > 0 && <i style={{ flexGrow: p.semCanal, background: 'var(--series-orange)' }} />}
        </div>
        <div className="dist-legenda">
          <span><i style={{ background: 'var(--series-blue)' }} />Depois de o canal ser fechado<b>{num(corretos)}</b><small>{pct(corretos / total)}</small></span>
          <span><i style={{ background: 'var(--series-orange)' }} />Antes de o canal ser fechado<b>{num(p.semCanal)}</b><small>{pct(p.semCanal / total)}</small></span>
        </div>
      </div>

      <div className="card">
        <div className="card-title">De quais dentistas da Endo vieram os casos sem canal fechado</div>
        <div className="table-wrap">
          <table className="clickable">
            <thead><tr><th>Dentista da Endo (abriu)</th><th className="num">Casos</th><th className="num">≤ {prazo} d sem retorno</th></tr></thead>
            <tbody>
              {origens.length === 0 && <tr><td colSpan={3} className="muted">Nenhum caso sem canal fechado.</td></tr>}
              {origens.map((c) => (
                <tr key={c.endo_id} onClick={() => selecionarEndo(c.endo_id)} tabIndex={0}>
                  <td>{nomeProprio(c.endo_nome)}</td>
                  <td className="num">{c.total}</td>
                  <td className="num">{c.no_prazo ? <b className="texto-critico">{c.no_prazo}</b> : 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Episódios com restauração de {nomeProprio(p.nome)}</div>
        <EpisodiosTabela params={{ ...params, dentista_dentistica_id: p.profissional_id }} contagens={det?.porResultado} prazo={prazo} onAbrir={abrirPaciente} />
      </div>
    </>
  );
}

export default function PorDentista({ dados, params, prazo, sp, definir, irPara, abrirPaciente }) {
  const toast = useToast();
  const tipo = sp.get('tipo') === 'dentistica' ? 'dentistica' : 'endo';
  const linhas = tipo === 'endo' ? dados.porProfissional : dados.porProfissionalDentistica;
  const metricas = useMemo(() => (tipo === 'endo' ? metricasEndo(prazo) : metricasDentistica(prazo)), [tipo, prazo]);
  const metrica = metricas.find((m) => m.chave === sp.get('metrica')) ?? metricas[0];
  const d = Number(sp.get('d')) || null;
  const selecionado = linhas.find((l) => l.profissional_id === d) ?? linhas[0] ?? null;
  const [det, setDet] = useState(null);

  const filtroDet = selecionado ? (tipo === 'endo' ? { profissional_id: selecionado.profissional_id } : { dentista_dentistica_id: selecionado.profissional_id }) : null;
  const chaveDet = JSON.stringify([params, filtroDet]);
  useEffect(() => {
    if (!filtroDet) return undefined;
    let ativo = true;
    setDet(null);
    api.verificacoes.endoPainel({ ...params, ...filtroDet })
      .then((r) => ativo && setDet(r))
      .catch((e) => toast.error(e.message));
    return () => { ativo = false; };
  }, [chaveDet]);

  const k = dados.kpis;
  const selecionarEndo = (id) => { definir({ tipo: '', d: id, metrica: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const selecionarDent = (id) => { definir({ tipo: 'dentistica', d: id, metrica: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const poucos = (p) => (tipo === 'endo' ? p.decididos < POUCOS_CASOS : p.total < 10);

  return (
    <>
      <div className="dentista-topo">
        <div className="segmented" role="group" aria-label="Especialidade do dentista">
          <button type="button" className={tipo === 'endo' ? 'active' : ''} onClick={() => definir({ tipo: '', d: '', metrica: '' })}><Stethoscope size={13} /> Endodontia · quem abriu</button>
          <button type="button" className={tipo === 'dentistica' ? 'active' : ''} onClick={() => definir({ tipo: 'dentistica', d: '', metrica: '' })}><Sparkles size={13} /> Dentística · quem restaurou</button>
        </div>
        <span className="muted" style={{ fontSize: 12 }}>{linhas.length} dentista(s) no período</span>
      </div>

      <div className="card">
        <div className="card-title" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span>Comparar dentistas</span>
          <div className="segmented segmented-sm" role="group" aria-label="Métrica">
            {metricas.map((m) => (
              <button key={m.chave} type="button" className={metrica.chave === m.chave ? 'active' : ''} onClick={() => definir({ metrica: m.chave === metricas[0].chave ? '' : m.chave })}>{m.rotulo}</button>
            ))}
          </div>
        </div>
        <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>{metrica.desc} Clique em um dentista para abrir a ficha.</p>
        <Comparativo
          linhas={linhas.map((p) => ({ id: p.profissional_id, nome: p.nome, valor: p[metrica.chave], sub: metrica.sub(p), poucos: poucos(p) }))}
          referencia={metrica.ref(k, linhas)}
          rotuloReferencia={metrica.refRotulo ?? 'Clínica'}
          formatar={metrica.fmt}
          maiorMelhor={metrica.maiorMelhor}
          selecionado={selecionado?.profissional_id}
          onSelecionar={(id) => definir({ d: id })}
        />
      </div>

      {selecionado && (
        <>
          <div className="dentista-ficha-head">
            <div>
              <div className="muted" style={{ fontSize: 12 }}>{tipo === 'endo' ? 'Endodontia · ficha do dentista' : 'Dentística · ficha do dentista'}</div>
              <h3 style={{ margin: '2px 0 0' }}>{nomeProprio(selecionado.nome)}</h3>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                {tipo === 'endo'
                  ? `${num(selecionado.episodios)} episódios · ${num(selecionado.pacientes)} pacientes · ${num(selecionado.decididos)} decididos`
                  : `${num(selecionado.total)} restaurações ligadas a canais · ${num(selecionado.pacientes)} pacientes`}
                {poucos(selecionado) && ' · poucos casos, compare com cautela'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="secondary" onClick={() => irPara('pacientes', tipo === 'endo' ? { profissional_id: selecionado.profissional_id } : { dentista_dentistica_id: selecionado.profissional_id })}><Users size={14} /> Ver pacientes</button>
              <a className="button secondary" href={api.verificacoes.urlExportacaoEndo({ ...params, ...filtroDet })} download><Download size={14} /> CSV dos episódios</a>
            </div>
          </div>
          {tipo === 'endo'
            ? <FichaEndo p={selecionado} k={k} det={det} dados={dados} params={params} prazo={prazo} irPara={irPara} abrirPaciente={abrirPaciente} selecionarDent={selecionarDent} />
            : <FichaDentistica p={selecionado} k={k} det={det} dados={dados} params={params} prazo={prazo} irPara={irPara} abrirPaciente={abrirPaciente} selecionarEndo={selecionarEndo} />}
        </>
      )}

      <div className="card">
        <div className="card-title"><GitMerge size={15} /> Cruzamento Endo × Dentística: casos fechados na Dentística sem o canal fechado</div>
        <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>Cada célula mostra quantos casos que o dentista da linha abriu foram restaurados pelo dentista da coluna. Quanto mais forte a cor, mais casos. Clique em um nome para abrir a ficha.</p>
        <MatrizCruzamento
          cruzamento={dados.cruzamento}
          prazo={prazo}
          destaqueEndo={tipo === 'endo' ? selecionado?.profissional_id : null}
          destaqueDent={tipo === 'dentistica' ? selecionado?.profissional_id : null}
          onSelecionarEndo={selecionarEndo}
          onSelecionarDent={selecionarDent}
        />
      </div>
    </>
  );
}
