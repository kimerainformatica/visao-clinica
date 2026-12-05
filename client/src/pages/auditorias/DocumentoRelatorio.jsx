import { useState } from 'react';
import { formatarData } from '../../components/labels.js';
import { useUnidade } from '../../components/Unidade.jsx';
import logo from '../../assets/acqua-logo.svg';
import { api } from '../../api.js';
import {
  blocosDoTexto, numerarSecoes, trechos, textoDaRecomendacao, PAPEIS, rotuloSituacao, partesDoCarimbo, dataHoraDaAssinatura,
} from './relatorioTexto.js';
import { formatarConformidade } from './comum.jsx';

function Trechos({ texto }) {
  return trechos(texto).map((t, i) => (t.negrito ? <strong key={i}>{t.texto}</strong> : <span key={i}>{t.texto}</span>));
}

/** Text with the template markup → paragraphs, subtitles and lists. */
export function TextoMarcado({ texto }) {
  const blocos = blocosDoTexto(texto);
  const saida = [];
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    if (b.tipo === 'item') {
      const itens = [];
      while (i < blocos.length && blocos[i].tipo === 'item') itens.push(blocos[i++]);
      i--;
      saida.push(<ul key={`l${i}`}>{itens.map((it, j) => <li key={j}><Trechos texto={it.texto} /></li>)}</ul>);
    } else if (b.tipo === 'titulo') {
      saida.push(<p key={i} className="doc-subtitulo"><Trechos texto={b.texto} /></p>);
    } else {
      saida.push(<p key={i} className="doc-paragrafo"><Trechos texto={b.texto} /></p>);
    }
  }
  return saida;
}

/** Letterhead + Norma Zero control header (repeats on every printed page). */
function Cabecalho({ controle, timbrado }) {
  const unidade = useUnidade();
  return (
    <div className="doc-cabecalho">
      {timbrado?.existe ? (
        <img className="doc-timbrado" src={api.auditorias.timbrado.url(timbrado.atualizadoEm)} alt="Timbrado da unidade" />
      ) : (
        <div className="doc-timbrado-padrao">
          <img src={logo} alt="Instituto ACQUA" />
          {unidade?.nome && <strong>{unidade.nome}</strong>}
        </div>
      )}
      <table className="doc-controle">
        <tbody>
          <tr>
            <th scope="row">Tipo de Documento</th>
            <td className="doc-controle-centro">{controle?.tipo || 'RELATÓRIO'}</td>
            <td>Código: {controle?.codigo || '—'}</td>
          </tr>
          <tr>
            <th scope="row">Título do Documento</th>
            <td className="doc-controle-centro">{controle?.titulo}</td>
            <td>
              Versão: {controle?.versao || '—'}<br />
              Emissão: {formatarData(controle?.emissao)}<br />
              Próxima revisão: {formatarData(controle?.proximaRevisao)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** Figure numbers of the report's photos: findings first, then the photographic record. */
function numerarFiguras(r) {
  const numeros = new Map();
  for (const f of [...(r.analise?.ncs ?? []).flatMap((n) => n.evidencias ?? []), ...(r.registros ?? [])]) {
    if (!numeros.has(f.id)) numeros.set(f.id, numeros.size + 1);
  }
  return numeros;
}

/** A photo as a numbered figure (Norma Zero 4.3); a photo no longer available is left out. */
function Figura({ foto, numero }) {
  const [falhou, setFalhou] = useState(false);
  if (falhou) return null;
  const descricao = [foto.legenda, foto.data ? `registro de ${formatarData(foto.data)}` : null].filter(Boolean).join(' – ');
  return (
    <figure className="doc-figura">
      <img src={api.auditorias.evidencias.url(foto.id)} alt={foto.legenda || `Figura ${numero}`} loading="lazy" onError={() => setFalhou(true)} />
      <figcaption><b>FIGURA {numero}</b><span>{descricao || 'Evidência da auditoria'}</span></figcaption>
    </figure>
  );
}

/** Electronic signature stamp, in place of the line for a hand signature (as in the Planner de Ofícios). */
function Carimbo({ bloco }) {
  const c = partesDoCarimbo(bloco);
  return (
    <p className="doc-carimbo">
      {c.antes}<b>{c.nome}</b>{c.depois}
      {bloco.confere === false && <span className="doc-carimbo-alerta"> O conteúdo mudou depois desta assinatura.</span>}
    </p>
  );
}

function DadosGerais({ r, numero }) {
  const id = r.identificacao ?? {};
  const linhas = [
    ['Setor auditado', id.setor],
    ['Profissional responsável', id.responsavel],
    ['Direção vinculada', id.direcao],
    ['E-mail do setor', id.email],
    ['Mês de competência', id.competencia],
    ['Ano', id.ano],
    ['Período', r.periodo?.texto],
    ['Relatório nº', numero || 'rascunho (número dado na emissão)'],
  ];
  return (
    <table className="doc-tabela doc-dados">
      <tbody>
        {linhas.map(([rotulo, valor]) => <tr key={rotulo}><th scope="row">{rotulo}:</th><td>{valor || '—'}</td></tr>)}
      </tbody>
    </table>
  );
}

function Quadro({ numero, titulo, cabecalhos, linhas, fonte }) {
  return (
    <figure className="doc-quadro">
      <figcaption>Quadro {numero} – {titulo}</figcaption>
      <table className="doc-tabela">
        <thead><tr>{cabecalhos.map((c, i) => <th key={c} className={i ? 'num' : undefined}>{c}</th>)}</tr></thead>
        <tbody>
          {linhas.length ? linhas.map((l, i) => (
            <tr key={i}>{l.map((v, j) => <td key={j} className={j ? 'num' : undefined}>{v ?? '—'}</td>)}</tr>
          )) : <tr><td colSpan={cabecalhos.length}>Nenhuma auditoria concluída no período.</td></tr>}
        </tbody>
      </table>
      <p className="doc-fonte">Fonte: {fonte}</p>
    </figure>
  );
}

function Analise({ r, figuras }) {
  const an = r.analise ?? {};
  const resumo = r.resumo ?? {};
  const fonte = `fichas de auditoria do período (${r.periodo?.texto ?? ''}).`;
  const rotulado = (rotulo, texto) => {
    const blocos = blocosDoTexto(texto);
    const [primeiro, ...resto] = blocos;
    return (
      <>
        <p><strong>{rotulo}:</strong> {primeiro ? <Trechos texto={primeiro.texto} /> : '—'}</p>
        {resto.map((b, i) => <p key={i}>{b.tipo === 'item' ? '• ' : ''}<Trechos texto={b.texto} /></p>)}
      </>
    );
  };
  return (
    <>
      {an.intro && <TextoMarcado texto={an.intro} />}
      {an.tabelas && (
        <>
          <Quadro numero={1} titulo="Conformidade por seção" cabecalhos={['Seção', 'C', 'NC', 'Conformidade']} fonte={fonte}
            linhas={(resumo.secoes ?? []).map((s) => [s.titulo, s.conformes, s.naoConformes, formatarConformidade(s.conformidade)])} />
          <Quadro numero={2} titulo="Auditorias concluídas no período" cabecalhos={['Data', 'Auditor(a)', 'NC', 'Conformidade']} fonte={fonte}
            linhas={(resumo.auditorias ?? []).map((a) => [formatarData(a.data), a.auditor || '—', a.naoConformes, formatarConformidade(a.conformidade)])} />
        </>
      )}
      {(an.ncs ?? []).map((nc, i) => (
        <div key={i} className="doc-nc">
          <div className="doc-nc-titulo">{nc.titulo || '(sem título)'} – {rotuloSituacao(nc.situacao)}</div>
          <div>{rotulado('Avaliador', nc.avaliador)}</div>
          <div>{rotulado('Descrição primária', nc.descricao)}</div>
          <div>{rotulado('Recomendação de melhoria e prazo de execução', textoDaRecomendacao(nc))}</div>
          {(nc.evidencias ?? []).length > 0 && (
            <div className="doc-nc-figuras">
              {nc.evidencias.map((f) => <Figura key={f.id} foto={f} numero={figuras.get(f.id)} />)}
            </div>
          )}
        </div>
      ))}
      {!(an.ncs ?? []).length && <p className="doc-paragrafo">Não foram identificadas não conformidades no período.</p>}
      {an.nota && <p className="doc-nota">{an.nota}</p>}
    </>
  );
}

/**
 * A report document as it is printed: letterhead and control header on every
 * page (Norma Zero 4.1), numbered sections, findings as boxes and the
 * elaboração / revisão / aprovação signatures (4.5).
 */
export default function DocumentoRelatorio({ relatorio, numero, rascunho, timbrado }) {
  const r = relatorio ?? {};
  const figuras = numerarFiguras(r);
  return (
    <article className="doc-folha">
      <table className="doc-moldura">
        <thead><tr><td><Cabecalho controle={r.controle} timbrado={timbrado} /></td></tr></thead>
        <tbody>
          <tr>
            <td>
              {rascunho && <p className="doc-rascunho">RASCUNHO – DOCUMENTO AINDA NÃO EMITIDO</p>}
              {numerarSecoes(r.secoes ?? []).map((s) => (
                <section key={s.id} className={`doc-secao nivel-${s.nivel}`} data-secao={s.id}>
                  <h3 className={`doc-titulo nivel-${s.nivel}`}>{s.numero} {s.nivel === 1 ? s.titulo.toUpperCase() : s.titulo}</h3>
                  {s.tipo === 'dados' && <DadosGerais r={r} numero={numero} />}
                  {s.tipo === 'analise' && <Analise r={r} figuras={figuras} />}
                  {s.tipo === 'texto' && <TextoMarcado texto={s.texto} />}
                </section>
              ))}
              <section className="doc-assinaturas" data-secao="assinaturas">
                <h3 className="doc-titulo nivel-1">ASSINATURAS</h3>
                <div className="doc-assinaturas-grade">
                  {(r.assinaturas ?? []).map((a) => (
                    <div key={a.papel} className={`doc-assinatura${a.assinadoEm ? ' assinada' : ''}`}>
                      <b>{(PAPEIS[a.papel] ?? a.papel).toUpperCase()}</b>
                      {a.assinadoEm ? <Carimbo bloco={a} /> : <span className="doc-linha-assinatura" />}
                      <strong>{a.nome || 'Nome'}</strong>
                      <small>{a.cargo || 'Cargo'}</small>
                      {a.registro && <small>{a.registro}</small>}
                      <small>DATA: {a.assinadoEm ? dataHoraDaAssinatura(a.assinadoEm).data : '____/____/____'}</small>
                    </div>
                  ))}
                </div>
              </section>
              {(r.registros ?? []).length > 0 && (
                <section className="doc-apendice" data-secao="registros">
                  <h3 className="doc-titulo nivel-1">APÊNDICE A – REGISTRO FOTOGRÁFICO DA AUDITORIA</h3>
                  <div className="doc-apendice-figuras">
                    {r.registros.map((f) => <Figura key={f.id} foto={f} numero={figuras.get(f.id)} />)}
                  </div>
                </section>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </article>
  );
}
