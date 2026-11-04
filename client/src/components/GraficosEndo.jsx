import { useState } from 'react';
import { Table2, BarChart3, AlertTriangle } from 'lucide-react';
import { GRUPOS_ENDO, somarGrupos } from './endoLabels.js';
import { formatarNumero, formatarPct, nomeProprio, nomeCurto } from './labels.js';

/**
 * Ranking of dentists on ONE metric, with the clinic reference as a dashed
 * line across every row. The selected dentist is solid, the rest recede.
 * linhas: [{ id, nome, valor, sub?, poucos? }]
 */
export function Comparativo({ linhas, referencia, formatar, selecionado, onSelecionar, maiorMelhor = true, rotuloReferencia = 'Clínica' }) {
  const comValor = linhas.filter((l) => l.valor != null);
  const semValor = linhas.filter((l) => l.valor == null);
  const ordenadas = [...comValor.sort((a, b) => (maiorMelhor ? b.valor - a.valor : a.valor - b.valor)), ...semValor];
  const max = Math.max(1e-9, referencia ?? 0, ...comValor.map((l) => l.valor)) * 1.08;
  const posRef = referencia != null ? (referencia / max) * 100 : null;
  return (
    <div className="cmp" role="list">
      {posRef != null && (
        <div className="cmp-linha cmp-cabecalho" aria-hidden="true">
          <span />
          <span className="cmp-trilho"><span className="cmp-ref-rotulo" style={{ left: `${posRef}%` }}>{rotuloReferencia} {formatar(referencia)}</span></span>
          <span />
        </div>
      )}
      {ordenadas.map((l, i) => (
        <button
          key={l.id}
          type="button"
          role="listitem"
          className={`cmp-linha${selecionado === l.id ? ' ativo' : ''}${selecionado != null && selecionado !== l.id ? ' recuado' : ''}`}
          onClick={() => onSelecionar?.(l.id)}
          aria-pressed={selecionado === l.id}
          aria-label={`${nomeProprio(l.nome)}: ${l.valor == null ? 'sem dados' : formatar(l.valor)}`}
        >
          <span className="cmp-nome">
            <span className="cmp-pos">{l.valor == null ? '–' : i + 1}</span>
            <span className="cmp-nome-texto" title={nomeProprio(l.nome)}>{nomeCurto(l.nome)}</span>
          </span>
          <span className="cmp-trilho">
            {l.valor != null && <i className="cmp-barra" style={{ width: `${(l.valor / max) * 100}%` }} />}
            {posRef != null && <span className="cmp-ref" style={{ left: `${posRef}%` }} />}
          </span>
          <span className="cmp-valor">
            <b>{l.valor == null ? '—' : formatar(l.valor)}</b>
            {l.sub && <small>{l.sub}</small>}
            {l.poucos && <small className="cmp-poucos" title="Poucos casos decididos: compare com cautela"><AlertTriangle size={10} /> poucos casos</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** One full-width stacked bar of the 4 outcome groups + a legend that carries every count. */
export function DistribuicaoResultados({ porResultado }) {
  const g = somarGrupos(porResultado);
  const total = GRUPOS_ENDO.reduce((s, x) => s + g[x.chave], 0);
  return (
    <div className="dist">
      <div className="fluxo-barra" style={{ margin: '4px 0 10px' }} aria-hidden="true">
        {GRUPOS_ENDO.map((x) => g[x.chave] > 0 && <i key={x.chave} style={{ flexGrow: g[x.chave], background: x.cor }} />)}
      </div>
      <div className="dist-legenda">
        {GRUPOS_ENDO.map((x) => (
          <span key={x.chave}>
            <i style={{ background: x.cor }} />
            {x.rotulo}
            <b>{formatarNumero(g[x.chave])}</b>
            <small>{formatarPct(total ? g[x.chave] / total : null)}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Endo opener (rows) × Dentística restorer (columns) for the episodes closed in
 * Dentística without the canal closed. Single-hue shading by count; the count
 * is printed in every cell, the "≤ prazo, sem retorno" share under it.
 */
export function MatrizCruzamento({ cruzamento, prazo, destaqueEndo, destaqueDent, onSelecionarEndo, onSelecionarDent }) {
  if (!cruzamento?.length) return <div className="empty-state">Nenhum caso fechado na Dentística sem o canal fechado.</div>;
  const endos = [...new Map(cruzamento.map((c) => [c.endo_id, c.endo_nome])).entries()];
  const dents = [...new Map(cruzamento.map((c) => [c.dentistica_id, c.dentistica_nome])).entries()];
  const celula = new Map(cruzamento.map((c) => [`${c.endo_id}|${c.dentistica_id}`, c]));
  const somaEndo = (id) => cruzamento.filter((c) => c.endo_id === id).reduce((s, c) => s + c.total, 0);
  const somaDent = (id) => cruzamento.filter((c) => c.dentistica_id === id).reduce((s, c) => s + c.total, 0);
  endos.sort((a, b) => somaEndo(b[0]) - somaEndo(a[0]));
  dents.sort((a, b) => somaDent(b[0]) - somaDent(a[0]));
  const max = Math.max(...cruzamento.map((c) => c.total));
  return (
    <div className="table-wrap">
      <table className="matriz">
        <thead>
          <tr>
            <th>Endo (abriu) ↓ · Dentística (restaurou) →</th>
            {dents.map(([id, nome]) => (
              <th key={id} className={`num${destaqueDent === id ? ' destaque' : ''}`}>
                <button type="button" className="link-btn" onClick={() => onSelecionarDent?.(id)} title={nomeProprio(nome)}>{nomeCurto(nome)}</button>
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {endos.map(([eid, enome]) => (
            <tr key={eid} className={destaqueEndo === eid ? 'destaque' : ''}>
              <td><button type="button" className="link-btn" onClick={() => onSelecionarEndo?.(eid)}>{nomeProprio(enome)}</button></td>
              {dents.map(([did]) => {
                const c = celula.get(`${eid}|${did}`);
                return (
                  <td
                    key={did}
                    className={`num matriz-celula${destaqueDent === did ? ' destaque' : ''}`}
                    style={c ? { background: `rgba(235, 104, 52, ${0.08 + 0.5 * (c.total / max)})` } : undefined}
                    title={c ? `${c.total} caso(s), ${c.no_prazo} em até ${prazo} dias sem retorno à Endo` : 'nenhum caso'}
                  >
                    {c ? <><b>{c.total}</b>{c.no_prazo > 0 && <small>{c.no_prazo} ≤{prazo}d</small>}</> : <span className="muted">·</span>}
                  </td>
                );
              })}
              <td className="num"><b>{somaEndo(eid)}</b></td>
            </tr>
          ))}
          <tr className="matriz-total">
            <td>Total</td>
            {dents.map(([did]) => <td key={did} className="num"><b>{somaDent(did)}</b></td>)}
            <td className="num"><b>{cruzamento.reduce((s, c) => s + c.total, 0)}</b></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Legenda({ grupos = GRUPOS_ENDO }) {
  return (
    <div className="viz-legend">
      {grupos.map((g) => <span key={g.chave}><i style={{ background: g.cor }} />{g.rotulo}</span>)}
    </div>
  );
}

/**
 * Horizontal stacked bars, one row per entity (month, professional), the 4
 * outcome groups in fixed order. Bar length = episode count; the row total is
 * printed at the end and the hover tooltip carries every segment.
 * linhas: [{ chave, rotulo, sub?, grupos: {endo, dentistica, andamento, sem}, extra?: [[rótulo, valor]] }]
 */
export function BarrasEmpilhadas({ linhas, onSelecionar, rotuloTabela = 'Linha' }) {
  const [hover, setHover] = useState(null);
  const [tabela, setTabela] = useState(false);
  if (!linhas?.length) return <div className="empty-state">Sem episódios para o gráfico.</div>;
  const total = (l) => GRUPOS_ENDO.reduce((s, g) => s + (l.grupos[g.chave] ?? 0), 0);
  const max = Math.max(1, ...linhas.map(total));

  return (
    <div className="viz">
      <div className="viz-head">
        <Legenda />
        <button className="ghost" onClick={() => setTabela((v) => !v)} aria-pressed={tabela}>
          {tabela ? <><BarChart3 size={14} /> Gráfico</> : <><Table2 size={14} /> Tabela</>}
        </button>
      </div>
      {tabela ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{rotuloTabela}</th>
                <th className="num">Episódios</th>
                {GRUPOS_ENDO.map((g) => <th key={g.chave} className="num">{g.rotulo}</th>)}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.chave}>
                  <td>{l.rotulo}</td>
                  <td className="num">{formatarNumero(total(l))}</td>
                  {GRUPOS_ENDO.map((g) => <td key={g.chave} className="num">{formatarNumero(l.grupos[g.chave])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="hbarras">
          {linhas.map((l) => {
            const t = total(l);
            return (
              <button
                key={l.chave}
                type="button"
                className={`hbarra${hover === l.chave ? ' hover' : ''}${onSelecionar ? '' : ' estatica'}`}
                onMouseEnter={() => setHover(l.chave)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(l.chave)}
                onBlur={() => setHover(null)}
                onClick={() => onSelecionar?.(l.chave)}
                aria-label={`${l.rotulo}: ${t} episódios — ${GRUPOS_ENDO.map((g) => `${g.rotulo} ${l.grupos[g.chave]}`).join(', ')}`}
              >
                <span className="hbarra-rotulo">{l.rotulo}{l.sub && <small>{l.sub}</small>}</span>
                <span className="hbarra-trilho">
                  <span className="hbarra-pilha" style={{ width: `${(t / max) * 100}%` }}>
                    {GRUPOS_ENDO.map((g) => l.grupos[g.chave] > 0 && (
                      <i key={g.chave} style={{ flexGrow: l.grupos[g.chave], background: g.cor }} />
                    ))}
                  </span>
                  <b>{formatarNumero(t)}</b>
                </span>
                {hover === l.chave && (
                  <span className="viz-tooltip hbarra-tooltip" role="tooltip">
                    <strong>{l.rotulo}</strong>
                    {GRUPOS_ENDO.map((g) => (
                      <span key={g.chave}><i style={{ background: g.cor }} />{g.rotulo} <b>{formatarNumero(l.grupos[g.chave])} · {formatarPct(t ? l.grupos[g.chave] / t : null)}</b></span>
                    ))}
                    {l.extra?.map(([r, v]) => <span key={r} className="muted">{r} <b>{v}</b></span>)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Single-series vertical columns over day ranges; the value is printed on every column (≤ 6 bins). */
export function Histograma({ dados, cor = 'var(--series-blue)', destaque, unidade = 'episódios', rotuloEixo }) {
  const [hover, setHover] = useState(null);
  const total = dados.reduce((s, d) => s + d.quantidade, 0);
  if (!total) return <div className="empty-state">Nenhum episódio nesta faixa.</div>;
  const max = Math.max(1, ...dados.map((d) => d.quantidade));
  return (
    <div className="histo" role="img" aria-label={dados.map((d) => `${d.rotulo}: ${d.quantidade}`).join(', ')}>
      <div className="histo-area">
        {dados.map((d, i) => (
          <div
            key={d.rotulo}
            className={`histo-col${hover === i ? ' hover' : ''}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="coluna-valor">{formatarNumero(d.quantidade)}</span>
            <span className="histo-barra" style={{ height: `${(d.quantidade / max) * 100}%`, background: cor, opacity: destaque && !destaque(i) ? 0.45 : 1 }} />
            {hover === i && (
              <span className="viz-tooltip" role="tooltip">
                <strong>{d.rotulo}</strong>
                <span>{formatarNumero(d.quantidade)} {unidade} <b>{formatarPct(d.quantidade / total)}</b></span>
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="histo-rotulos">{dados.map((d) => <span key={d.rotulo}>{d.rotulo}</span>)}</div>
      {rotuloEixo && <div className="histo-eixo muted">{rotuloEixo}</div>}
    </div>
  );
}
