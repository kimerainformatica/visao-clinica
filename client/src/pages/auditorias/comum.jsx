import { Link, useLocation } from 'react-router-dom';
import { formatarData } from '../../components/labels.js';

/** Bands of the consolidated rate, the same for every template. */
export function faixaConformidade(v) {
  if (v == null) return 'neutro';
  if (v >= 90) return 'bom';
  if (v >= 75) return 'atencao';
  return 'critico';
}

export function formatarConformidade(v) {
  return v == null ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

/** Consolidated rate as a coloured pill. */
export function Conformidade({ valor, grande = false }) {
  return (
    <span className={`conformidade ${faixaConformidade(valor)}${grande ? ' grande' : ''}`} title="Conformes ÷ (conformes + não conformes); 'não se aplica' fica de fora">
      {formatarConformidade(valor)}
    </span>
  );
}

export function StatusAuditoria({ status }) {
  return status === 'concluida'
    ? <span className="tag status-concluido">Concluída</span>
    : <span className="tag status-aguardando">Rascunho</span>;
}

/** Answered / total as a thin bar plus text. */
export function Progresso({ respondidos, total }) {
  const pct = total ? Math.round((respondidos / total) * 100) : 0;
  return (
    <span className="aud-progresso" title={`${respondidos} de ${total} respondidos`}>
      <i><b style={{ width: `${pct}%` }} /></i>
      <small>{respondidos}/{total}</small>
    </span>
  );
}

/** Code, version and dates of the source document of a template. */
export function InfoDocumento({ documento }) {
  return (
    <dl className="aud-doc">
      <div><dt>Documento</dt><dd>{documento.codigo}</dd></div>
      <div><dt>Versão</dt><dd>{documento.versao}</dd></div>
      <div><dt>Emissão</dt><dd>{formatarData(documento.emissao)}</dd></div>
      <div><dt>Revisão</dt><dd>{formatarData(documento.revisao)}</dd></div>
      {documento.validade && <div><dt>Validade</dt><dd>{formatarData(documento.validade)}</dd></div>}
    </dl>
  );
}

/** Date the audit refers to: day, or month for monthly templates. */
export function referenciaDaAuditoria(a) {
  if (a.campos?.data) return formatarData(a.campos.data);
  if (a.campos?.competencia) {
    const [y, m] = a.campos.competencia.split('-');
    return `${m}/${y}`;
  }
  return formatarData(a.data_referencia);
}

/** "SCIRAS – Serviço de Controle…" (or just "Qualidade" with curto) for a núcleo id. */
export function rotuloNucleo(nucleos, id, curto = false) {
  const sigla = id === 'QUALIDADE' ? 'Qualidade' : id;
  if (curto) return sigla;
  const nome = (nucleos ?? []).find((n) => n.id === id)?.nome;
  return nome ? `${sigla} – ${nome}` : sigla;
}

export const ROTULO_TURNO = { matutino: 'Matutino', vespertino: 'Vespertino' };

/** Tabs of the reports area: the consolidated numbers, the documents and (master) their templates. */
export function AbasRelatorios({ admin }) {
  const { pathname } = useLocation();
  const abas = [
    { to: '/auditorias/relatorios', label: 'Consolidado' },
    { to: '/auditorias/documentos', label: 'Relatórios (documentos)' },
    ...(admin ? [{ to: '/auditorias/modelos-relatorio', label: 'Modelos de relatório' }] : []),
  ];
  return (
    <nav className="segmented aud-abas" aria-label="Relatórios">
      {abas.map((a) => (
        <Link key={a.to} to={a.to} className={pathname.startsWith(a.to) ? 'active' : ''} aria-current={pathname.startsWith(a.to) ? 'page' : undefined}>{a.label}</Link>
      ))}
    </nav>
  );
}
