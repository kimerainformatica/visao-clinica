import { AlertOctagon, CheckCircle2, Clock, Hourglass, Layers, GitMerge, Timer, Repeat, UserX, ArrowRight } from 'lucide-react';
import StatTile from '../../components/StatTile.jsx';
import { BarrasEmpilhadas, Histograma, Comparativo } from '../../components/GraficosEndo.jsx';
import { somarGrupos } from '../../components/endoLabels.js';
import { formatarMes, formatarNumero, formatarPct } from '../../components/labels.js';

const FAIXAS_LIMITE = [7, 30, 60, 90, 120, Infinity];
export const fmtDias = (n) => (n == null ? '—' : `${formatarNumero(Math.round(n))} d`);
export const fmtDec = (n) => (n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
export const POUCOS_CASOS = 30;

function Fluxo({ k, pr, prazo, irPara }) {
  const g = somarGrupos(pr);
  const pct = (n) => (k.episodios ? n / k.episodios : null);
  const ver = (resultado) => irPara('pacientes', { resultado });
  return (
    <div className="card">
      <div className="card-title">Caminho dos episódios</div>
      <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>Da abertura na Endo até onde o dente foi fechado. Clique em um quadro para ver os pacientes.</p>
      <div className="fluxo-barra" aria-hidden="true">
        {[['endo', 'var(--series-blue)'], ['dentistica', 'var(--series-orange)'], ['andamento', 'var(--series-aqua)'], ['sem', 'var(--series-violet)']].map(([c, cor]) => g[c] > 0 && <i key={c} style={{ flexGrow: g[c], background: cor }} />)}
      </div>
      <div className="fluxo">
        <div className="fluxo-origem">
          <span className="fluxo-num">{formatarNumero(k.episodios)}</span>
          <span>aberturas / inícios na Endo</span>
        </div>
        <div className="fluxo-destinos">
          <div className="fluxo-col">
            <button className="fluxo-box" onClick={() => ver('concluido_endo,dentistica_depois_endo')}>
              <span className="fluxo-cab"><i style={{ background: 'var(--series-blue)' }} />Fechou na Endo</span>
              <span className="fluxo-num">{formatarNumero(g.endo)} <small>{formatarPct(pct(g.endo))}</small></span>
            </button>
            <button className="fluxo-sub" onClick={() => ver('concluido_endo')}>Direto na Endo <b>{formatarNumero(pr.concluido_endo)}</b></button>
            <button className="fluxo-sub" onClick={() => ver('dentistica_depois_endo')}>Com Dentística no meio <b>{formatarNumero(pr.dentistica_depois_endo)}</b></button>
            <div className="fluxo-sub estatico">↳ Restaurou na Dentística depois <b>{formatarNumero(k.restauradosAposEndo)}</b></div>
          </div>
          <div className="fluxo-col">
            <button className="fluxo-box" onClick={() => ver('dentistica_no_prazo,dentistica_fora_prazo,dentistica_retornou_endo')}>
              <span className="fluxo-cab"><i style={{ background: 'var(--series-orange)' }} />Foi p/ Dentística sem fechar</span>
              <span className="fluxo-num">{formatarNumero(g.dentistica)} <small>{formatarPct(pct(g.dentistica))}</small></span>
            </button>
            <button className="fluxo-sub alvo" onClick={() => ver('dentistica_no_prazo')}><AlertOctagon size={12} /> Até {prazo} d, sem retorno <b>{formatarNumero(pr.dentistica_no_prazo)}</b></button>
            <button className="fluxo-sub" onClick={() => ver('dentistica_fora_prazo')}>Após {prazo} d <b>{formatarNumero(pr.dentistica_fora_prazo)}</b></button>
            <button className="fluxo-sub" onClick={() => ver('dentistica_retornou_endo')}>Voltou/agendou Endo <b>{formatarNumero(pr.dentistica_retornou_endo)}</b></button>
          </div>
          <div className="fluxo-col">
            <button className="fluxo-box" onClick={() => ver('em_andamento')}>
              <span className="fluxo-cab"><i style={{ background: 'var(--series-aqua)' }} />Em andamento</span>
              <span className="fluxo-num">{formatarNumero(g.andamento)} <small>{formatarPct(pct(g.andamento))}</small></span>
            </button>
            <div className="fluxo-sub estatico">Visita na Endo há menos de {prazo} d ou retorno marcado</div>
          </div>
          <div className="fluxo-col">
            <button className="fluxo-box" onClick={() => ver('sem_fechamento')}>
              <span className="fluxo-cab"><i style={{ background: 'var(--series-violet)' }} />Sem fechamento</span>
              <span className="fluxo-num">{formatarNumero(g.sem)} <small>{formatarPct(pct(g.sem))}</small></span>
            </button>
            <div className="fluxo-sub estatico">Sem Endo há {prazo}+ d, sem Dentística e sem retorno marcado</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VisaoGeral({ dados, prazo, irPara }) {
  const k = dados.kpis;
  const pr = dados.porResultado;
  const ver = (resultado) => irPara('pacientes', { resultado });

  return (
    <>
      {k.alvo > 0 && (
        <div className="alerta-endo" role="status">
          <AlertOctagon size={18} />
          <div>
            <strong>{formatarNumero(k.alvo)} episódio(s) fecharam na Dentística sem o canal fechado na Endo</strong>, em até {prazo} dias da abertura e sem retorno à Endo.
            <div className="muted" style={{ fontSize: 12 }}>Mediana de {fmtDias(k.medianaDiasDentistica)} entre a abertura e a restauração (todos os {k.foramDentisticaSemFechar} que foram à Dentística sem fechar).</div>
          </div>
          <button onClick={() => ver('dentistica_no_prazo')}>Ver pacientes</button>
        </div>
      )}

      <div className="stat-grid">
        <StatTile label="Episódios de canal" value={formatarNumero(k.episodios)} icon={Layers} hint={`${formatarNumero(k.pacientes)} pacientes · ${formatarNumero(k.decididos)} decididos`} onClick={() => ver('')} />
        <StatTile label="Taxa de fechamento na Endo" value={formatarPct(k.taxaFechamento)} tone="good" icon={CheckCircle2} hint={`${formatarNumero(k.fechadosEndo)} fechados ÷ casos decididos`} onClick={() => ver('concluido_endo,dentistica_depois_endo')} />
        <StatTile label={`Dentística sem fechar (≤ ${prazo} d)`} value={formatarNumero(k.alvo)} tone={k.alvo ? 'critical' : undefined} icon={AlertOctagon} hint={`${formatarPct(k.taxaAlvo, 1)} dos decididos · sem retorno`} onClick={() => ver('dentistica_no_prazo')} />
        <StatTile label="Sem fechamento" value={formatarNumero(pr.sem_fechamento)} tone={pr.sem_fechamento ? 'serious' : undefined} icon={Clock} hint={`${formatarPct(k.taxaSemFechamento, 1)} dos decididos · parado ${prazo}+ d`} onClick={() => ver('sem_fechamento')} />
        <StatTile label="Em andamento" value={formatarNumero(pr.em_andamento)} icon={Hourglass} hint="ainda na Endo" onClick={() => ver('em_andamento')} />
      </div>
      <div className="stat-grid compact">
        <StatTile label="Abertura → fechamento (mediana)" value={fmtDias(k.medianaDiasConclusao)} icon={Timer} hint={`média ${fmtDias(k.mediaDiasConclusao)}`} />
        <StatTile label="Sessões até fechar (média)" value={fmtDec(k.mediaSessoes)} icon={Repeat} hint={`mediana ${fmtDec(k.medianaSessoes)}`} />
        <StatTile label="Restaurou depois de fechar" value={formatarNumero(k.restauradosAposEndo)} icon={GitMerge} hint={`mediana ${fmtDias(k.medianaDiasRestauracao)} após o fechamento`} />
        <StatTile label="Faltas na Endo" value={formatarNumero(k.faltasEndo)} icon={UserX} hint="dentro dos episódios" />
      </div>

      <Fluxo k={k} pr={pr} prazo={prazo} irPara={irPara} />

      <div className="two-col">
        <div className="card">
          <div className="card-title" style={{ justifyContent: 'space-between' }}>
            <span>Endo · taxa de fechamento por dentista</span>
            <button className="ghost" onClick={() => irPara('dentistas', { tipo: 'endo' })}>Análise completa <ArrowRight size={13} /></button>
          </div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>% dos casos decididos que fecharam o canal na Endo. A linha tracejada é a clínica. Clique em um dentista para ver a ficha.</p>
          <Comparativo
            linhas={dados.porProfissional.map((p) => ({ id: p.profissional_id, nome: p.nome, valor: p.taxaFechamento, sub: `${p.fechados}/${p.decididos}`, poucos: p.decididos < POUCOS_CASOS }))}
            referencia={k.taxaFechamento}
            formatar={(v) => formatarPct(v)}
            onSelecionar={(id) => irPara('dentistas', { tipo: 'endo', d: id })}
          />
        </div>
        <div className="card">
          <div className="card-title" style={{ justifyContent: 'space-between' }}>
            <span>Dentística · restaurações sem canal fechado</span>
            <button className="ghost" onClick={() => irPara('dentistas', { tipo: 'dentistica' })}>Análise completa <ArrowRight size={13} /></button>
          </div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>% das restaurações ligadas a um canal que foram feitas antes de o canal ser fechado. Menor é melhor.</p>
          <Comparativo
            linhas={dados.porProfissionalDentistica.map((p) => ({ id: p.profissional_id, nome: p.nome, valor: p.taxaSemCanal, sub: `${p.semCanal}/${p.total}`, poucos: p.total < 10 }))}
            referencia={k.taxaSemCanalDentistica}
            maiorMelhor={false}
            formatar={(v) => formatarPct(v)}
            onSelecionar={(id) => irPara('dentistas', { tipo: 'dentistica', d: id })}
          />
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-title">Tempo da abertura ao fechamento na Endo</div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>{formatarNumero(k.fechadosMedidos)} episódios fechados na Endo com a abertura registrada (0 d = abertura e fechamento no mesmo dia).</p>
          <Histograma dados={dados.tempoConclusao} cor="var(--series-blue)" rotuloEixo="dias entre a abertura e o fechamento do canal" />
        </div>
        <div className="card">
          <div className="card-title">Tempo da abertura até a Dentística (sem fechar)</div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>{formatarNumero(k.foramDentisticaSemFechar)} episódios. As faixas além de {prazo} dias aparecem esmaecidas.</p>
          <Histograma dados={dados.tempoDentistica} cor="var(--series-orange)" destaque={(i) => FAIXAS_LIMITE[i] <= prazo || (i > 0 && FAIXAS_LIMITE[i - 1] < prazo)} rotuloEixo="dias entre a abertura e a restauração na Dentística" />
        </div>
      </div>

      <div className="card">
        <div className="card-title">Resultado por mês da abertura</div>
        <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>Os meses mais recentes têm mais episódios em andamento porque ainda há pouco tempo de dados depois deles.</p>
        <BarrasEmpilhadas
          rotuloTabela="Mês"
          linhas={dados.serieMensal.map((m) => ({ chave: m.mes, rotulo: formatarMes(m.mes), grupos: somarGrupos(m), extra: [[`Dentística ≤ ${prazo} d sem retorno`, m.dentistica_no_prazo]] }))}
        />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-title">Sessões na Endo até fechar</div>
          <p className="muted" style={{ marginTop: 2, fontSize: 12 }}>Dias com atendimento confirmado na Endo, da abertura ao fechamento.</p>
          <Histograma dados={dados.sessoesConclusao.map((s) => ({ ...s, rotulo: `${s.rotulo} sess.` }))} cor="var(--series-blue)" />
        </div>
        <div className="card">
          <div className="card-title">Procedimentos de fechamento</div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Na Endo (canal fechado)</th><th className="num">Qtde.</th></tr></thead>
              <tbody>
                {dados.procedimentosConclusao.map((p) => <tr key={p.descricao}><td>{p.descricao}</td><td className="num">{formatarNumero(p.quantidade)}</td></tr>)}
              </tbody>
              <thead><tr><th>Na Dentística sem fechar na Endo</th><th className="num">Qtde.</th></tr></thead>
              <tbody>
                {dados.procedimentosDentistica.length === 0 && <tr><td colSpan={2} className="muted">Nenhum.</td></tr>}
                {dados.procedimentosDentistica.map((p) => <tr key={p.descricao}><td>{p.descricao}</td><td className="num">{formatarNumero(p.quantidade)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
