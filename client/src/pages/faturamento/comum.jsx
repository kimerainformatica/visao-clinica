import { BookOpen, Download, FileSpreadsheet, X } from 'lucide-react';
import { api } from '../../api.js';
import { compararNomes, formatarData, formatarMes, formatarNumero, nomeCurto, nomeProprio } from '../../components/labels.js';

/** Professional orderings shared by the map, the table and the next/previous navigation. */
export const ORDENS = {
  alerta: { label: 'Mais dias só consulta', fn: (a, b) => b.diasSoConsulta - a.diasSoConsulta || compararNomes(a.nome, b.nome) },
  taxa: { label: 'Maior % de dias só consulta', fn: (a, b) => (b.taxaSoConsulta ?? -1) - (a.taxaSoConsulta ?? -1) || b.diasSoConsulta - a.diasSoConsulta },
  atendimentos: { label: 'Mais atendimentos', fn: (a, b) => b.atendimentos - a.atendimentos },
  nome: { label: 'Nome', fn: (a, b) => compararNomes(a.nome, b.nome) },
};

export const SEMANA_CURTA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export function diaSemanaIndice(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export function formatarReais(v) {
  return v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatarCpf(cpf) {
  return cpf?.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf ?? '—';
}

/** Lower case without accents, for name search. */
export const normalizar = (t) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const nomeEspecialidade =(dados, slug) => (slug ? dados?.especialidades?.[slug] ?? slug : '—');

/**
 * Download link for one of the server-side extractions: a formatted Excel
 * spreadsheet (logo, unit, filters, one block per professional) unless
 * params.formato is 'csv' (original SISREG layout).
 */
export function BotaoExportar({ arquivoId, params, children, variante = 'secondary', titulo, desabilitado = false }) {
  const Icone = params?.formato === 'csv' ? Download : FileSpreadsheet;
  if (desabilitado) {
    return <a className={`button ${variante}`} aria-disabled="true" title={titulo}><Icone size={14} /> {children}</a>;
  }
  return (
    <a className={`button ${variante}`} href={api.faturamento.urlExportacao(arquivoId, params)} download title={titulo}>
      <Icone size={14} /> {children}
    </a>
  );
}

/**
 * The single place to extract. The scope follows what is selected on the
 * screen: the whole month, one day, one professional or one professional's day.
 */
export function PainelExtracao({ arquivo, situacao, cpf, nome, data, diasAlerta }) {
  const params = { cpf: cpf || undefined, data: data || undefined };
  const escopo = [
    cpf ? nomeProprio(nome) : 'todos os profissionais',
    data ? `dia ${formatarData(data)}` : `mês de ${formatarMes(arquivo.competencia)}`,
  ].join(' · ');
  const semAlerta = !diasAlerta;
  return (
    <div className="extracao">
      <div className="extracao-cab">
        <b><Download size={14} /> Extrair (planilha Excel)</b>
        <span>{escopo}</span>
      </div>
      <div className="extracao-acoes">
        <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'completo', ...params }} titulo="Todas as linhas do recorte, com todas as situações, separadas por profissional">
          Arquivo completo
        </BotaoExportar>
        <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'so_consulta', situacao, ...params }} variante="secondary alerta" desabilitado={semAlerta}
          titulo={semAlerta ? 'Nenhum dia só consulta neste recorte' : 'As linhas só dos dias em alerta, separadas por profissional'}>
          Linhas dos dias só consulta{diasAlerta ? ` (${formatarNumero(diasAlerta)})` : ''}
        </BotaoExportar>
        <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'resumo_dias', situacao, ...params }} desabilitado={semAlerta}
          titulo="Uma linha por profissional e dia só consulta">
          Lista dos dias só consulta
        </BotaoExportar>
        {!cpf && !data && (
          <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'resumo_profissionais', situacao }} titulo="Totais do mês, uma linha por profissional">
            Resumo por profissional
          </BotaoExportar>
        )}
      </div>
    </div>
  );
}

export function ComoCalculamos({ onFechar }) {
  return (
    <div className="card regras-endo">
      <div className="card-title" style={{ justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><BookOpen size={15} /> Como calculamos</span>
        <button className="ghost icon-btn" onClick={onFechar} aria-label="Fechar"><X size={14} /></button>
      </div>
      <ul>
        <li><b>Arquivo</b>: a exportação de <b>agendamentos da unidade executante</b> do SISREG, a mesma usada no Visão Clínica. Cada linha é um procedimento de uma solicitação. Um arquivo por competência (mês); enviar outro arquivo do mesmo mês substitui o anterior.</li>
        <li><b>Profissional</b>: o executante da linha (CPF e nome do profissional executante).</li>
        <li><b>Consulta</b>: códigos de agenda (consulta ou retorno) pela mesma regra do Visão Clínica. Se um código foi reclassificado em Configurações → Procedimentos, vale a correção.</li>
        <li><b>Dia só consulta</b> (alerta vermelho): dia em que o profissional tem ao menos uma consulta/retorno e <b>nenhum procedimento</b> registrado.</li>
        <li><b>Situação</b>: em “Só confirmados”, contam apenas linhas CONFIRMADO. Linhas pendentes são de pacientes que faltaram ou ainda não confirmados. Em “Todas”, entram também as pendentes.</li>
        <li><b>Atendimentos</b> são solicitações distintas no dia. <b>Valor</b> é a soma do valor de cada procedimento informado pelo SISREG.</li>
        <li><b>Extrair</b>: fica no fim do painel e na ficha do profissional. O recorte segue o que está selecionado: mês inteiro, um dia, um profissional ou um dia do profissional. A busca e “Só com alerta” filtram só a tela, não a extração. Cada extração é um arquivo Excel: a aba “Resumo” traz o logo do Instituto, a unidade, os filtros aplicados, os totais e a lista das abas (clique no nome para abrir); depois vem uma aba por profissional (ou por dia, quando um profissional está selecionado), cada uma com cabeçalho fixo, filtro nas colunas e subtotal. Em “Arquivo por profissional” dá para escolher abas por profissional, por dia ou por tipo de linha. “Arquivo completo” traz todas as situações (as não confirmadas em amarelo); “Linhas dos dias só consulta”, só os dias em alerta. O CSV no layout original do SISREG continua na aba “Arquivo por profissional”.</li>
      </ul>
    </div>
  );
}

/**
 * Month map: professionals × days of the month. Red = only consultations that
 * day, green = at least one procedure, blank = no attendance. Clicking a day
 * selects it (and again clears it); the last row counts the red cells per day.
 */
export function MapaMes({ dados, profissionais, onProfissional, onDia, diaSelecionado }) {
  const dias = dados.dias;
  const alertasPorDia = new Map();
  for (const p of profissionais) for (const d of p.dias) if (d.soConsulta) alertasPorDia.set(d.data, (alertasPorDia.get(d.data) ?? 0) + 1);
  const totalAlertas = profissionais.reduce((s, p) => s + p.diasSoConsulta, 0);
  const classeDia = (d) => {
    const s = diaSemanaIndice(d);
    return `${s === 0 || s === 6 ? ' mm-fds' : ''}${diaSelecionado === d ? ' mm-col-sel' : ''}`;
  };
  return (
    <div className="table-wrap mapa-mes-wrap">
      <table className="mapa-mes">
        <thead>
          <tr>
            <th className="mm-nome">Profissional</th>
            {dias.map((d) => (
              <th key={d} className={`mm-dia${classeDia(d)}`}>
                <button type="button" className="link-btn" onClick={() => onDia(d)} aria-pressed={diaSelecionado === d}
                  title={diaSelecionado === d ? 'Voltar ao mês inteiro' : `Selecionar ${formatarData(d)}`}>
                  {Number(d.slice(8))}
                  <small>{SEMANA_CURTA[diaSemanaIndice(d)]}</small>
                </button>
              </th>
            ))}
            <th className="num mm-total" title="Dias só com consulta no mês">Alerta</th>
          </tr>
        </thead>
        <tbody>
          {profissionais.map((p) => {
            const porDia = new Map(p.dias.map((d) => [d.data, d]));
            return (
              <tr key={p.cpf}>
                <td className="mm-nome">
                  <button type="button" className="link-btn" onClick={() => onProfissional(p.cpf)} title={`Abrir a ficha de ${nomeProprio(p.nome)}`}>{nomeCurto(p.nome)}</button>
                  <div className="cell-sub">{nomeEspecialidade(dados, p.especialidade)}</div>
                </td>
                {dias.map((d) => {
                  const x = porDia.get(d);
                  if (!x) return <td key={d} className={`mm-cel${classeDia(d)}`} />;
                  return (
                    <td
                      key={d}
                      className={`mm-cel ${x.soConsulta ? 'mm-alerta' : 'mm-ok'}${classeDia(d)}`}
                      title={`${nomeProprio(p.nome)} · ${formatarData(d)}\n${x.atendimentos} atendimento(s), ${x.consultas} consulta(s), ${x.procedimentos} procedimento(s)${x.soConsulta ? '\nSÓ CONSULTA' : ''}`}
                    >
                      {x.atendimentos}
                    </td>
                  );
                })}
                <td className="num mm-total">{p.diasSoConsulta ? <span className="tag critical">{p.diasSoConsulta}</span> : <span className="muted">0</span>}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="mm-rodape">
            <td className="mm-nome" title="Profissionais só com consulta em cada dia">Em alerta no dia</td>
            {dias.map((d) => <td key={d} className={`mm-cont${classeDia(d)}`}>{alertasPorDia.get(d) || ''}</td>)}
            <td className="num mm-total"><b>{totalAlertas || ''}</b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function LegendaMapa() {
  return (
    <div className="mm-legenda">
      <span><i className="mm-alerta" /> Só consulta no dia</span>
      <span><i className="mm-ok" /> Com procedimento</span>
      <span><i className="mm-vazio" /> Sem atendimento</span>
      <span className="muted">O número é a quantidade de atendimentos no dia.</span>
    </div>
  );
}

/** One professional's month as a calendar (Sunday first). */
export function CalendarioProfissional({ competencia, dias, onDia, diaSelecionado }) {
  const [y, m] = competencia.split('-').map(Number);
  const primeiro = new Date(y, m - 1, 1).getDay();
  const total = new Date(y, m, 0).getDate();
  const porDia = new Map(dias.map((d) => [d.data, d]));
  const celulas = [...Array(primeiro).fill(null), ...Array.from({ length: total }, (_, i) => `${competencia}-${String(i + 1).padStart(2, '0')}`)];
  return (
    <div className="cal-mes">
      {['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((d) => <div key={d} className="cal-cab">{d}</div>)}
      {celulas.map((d, i) => {
        if (!d) return <div key={`v${i}`} />;
        const x = porDia.get(d);
        const classe = x ? (x.soConsulta ? 'alerta' : 'ok') : 'vazio';
        const conteudo = (
          <>
            <span className="cal-num">{Number(d.slice(8))}</span>
            {x && <span className="cal-info">{x.atendimentos} at.{x.soConsulta ? '' : ` · ${x.procedimentos} proc.`}</span>}
          </>
        );
        return x && onDia
          ? <button key={d} type="button" className={`cal-dia ${classe}${diaSelecionado === d ? ' sel' : ''}`} onClick={() => onDia(d)} title={x.soConsulta ? 'Só consulta neste dia' : undefined}>{conteudo}</button>
          : <div key={d} className={`cal-dia ${classe}`}>{conteudo}</div>;
      })}
    </div>
  );
}
