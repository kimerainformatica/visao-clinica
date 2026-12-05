import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, Search, Stethoscope, UserRound, X } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import Pagination from '../../components/Pagination.jsx';
import { formatarData, formatarNumero, nomeProprio } from '../../components/labels.js';
import { BotaoExportar, formatarCpf, formatarReais } from './comum.jsx';

/** Friendlier names for the SISREG columns; unknown ones show as they come. */
const ROTULO = {
  solicitacao: 'Solicitação', codigo_interno: 'Cód. interno', codigo_unificado: 'SIGTAP', descricao_procedimento: 'Procedimento',
  cpf_proficional_executante: 'CPF executante', nome_profissional_executante: 'Profissional executante', data_agendamento: 'Data',
  hr_agendamento: 'Hora', tipo: 'Tipo', cns: 'CNS', nome: 'Paciente', dt_nascimento: 'Nascimento', idade: 'Idade', idade_meses: 'Meses',
  nome_mae: 'Mãe', tipo_logradouro: 'Tipo logr.', logradouro: 'Logradouro', complemento: 'Complemento', numero_logradouro: 'Nº',
  bairro: 'Bairro', cep: 'CEP', telefone: 'Telefone', municipio: 'Município', ibge: 'IBGE', mun_solicitante: 'Mun. solicitante',
  ibge_solicitante: 'IBGE solicitante', cnes_solicitante: 'CNES solicitante', unidade_fantasia: 'Unidade solicitante', sexo: 'Sexo',
  data_solicitacao: 'Data solicitação', operador_solicitante: 'Operador solicitante', data_autorizacao: 'Data autorização',
  operador_autorizador: 'Operador autorizador', valor_procedimento: 'Valor', situacao: 'Situação', cid: 'CID',
  cpf_profissional_solicitante: 'CPF solicitante', nome_profissional_solicitante: 'Profissional solicitante',
};
/** "Resumido": only date, patient, CNS, SIGTAP and procedure (same as the Excel extraction). */
const RESUMIDO = ['data_agendamento', 'nome', 'cns', 'codigo_unificado', 'descricao_procedimento'];
const TIPOS = { consulta: 'Consulta', retorno: 'Retorno', procedimento: 'Procedimento' };
const FILTRO_TIPO = { consulta: 'Consultas e retornos', procedimento: 'Procedimentos' };
const DIVISOES = { profissional: 'Profissional', dia: 'Dia', tipo: 'Tipo de linha' };

/**
 * The month's SISREG file organized by professional, in its full layout:
 * filter, read it here and export exactly what is on screen.
 */
export default function LinhasArquivo({ arquivo, situacao }) {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const cpf = sp.get('cpf') ?? '';
  const data = sp.get('data') ?? '';
  const categoria = FILTRO_TIPO[sp.get('tipo')] ? sp.get('tipo') : '';
  const busca = sp.get('q') ?? '';
  const ordem = sp.get('ordem') === 'original' ? 'original' : 'profissional';
  const layout = sp.get('layout') === 'resumido' ? 'resumido' : 'completo';
  // Sheets of the Excel file: one per professional, day or type. With one
  // professional selected, "per professional" would be a single sheet: by day.
  const dividir = DIVISOES[sp.get('abas')] ? sp.get('abas') : (cpf ? 'dia' : 'profissional');
  const pagina = Number(sp.get('pag')) || 1;
  const [porPagina, setPorPagina] = useState(100);
  const [resp, setResp] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [textoBusca, setTextoBusca] = useState(busca);
  const topo = useRef(null);

  const definir = (mudancas, { manterPagina = false } = {}) => setSp((atual) => {
    const novo = new URLSearchParams(atual);
    for (const [k, v] of Object.entries(mudancas)) (v ? novo.set(k, v) : novo.delete(k));
    if (!manterPagina) novo.delete('pag');
    return novo;
  }, { replace: true });

  // Search goes to the URL after a short pause, not on every key.
  useEffect(() => {
    if (textoBusca === busca) return undefined;
    const t = setTimeout(() => definir({ q: textoBusca.trim() }), 350);
    return () => clearTimeout(t);
  }, [textoBusca]);

  const filtros = { cpf: cpf || undefined, data: data || undefined, categoria: categoria || undefined, busca: busca || undefined, ordem, situacao };
  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    api.faturamento.linhas(arquivo.id, { ...filtros, pagina, porPagina })
      .then((r) => ativo && setResp(r))
      .catch((e) => ativo && toast.error(e.message))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [arquivo.id, cpf, data, categoria, busca, ordem, situacao, pagina, porPagina]);

  const irPagina = (p) => { definir({ pag: p > 1 ? String(p) : '' }, { manterPagina: true }); topo.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const temFiltro = cpf || data || categoria || busca;
  const profSel = resp?.profissionais.find((p) => p.cpf === cpf);

  // Columns to show (indexes into each row's values): every column of the
  // file in the full layout; the essentials otherwise.
  // The full layout keeps the file's column order; the short one reads in RESUMIDO order.
  const indices = !resp ? [] : layout === 'completo'
    ? resp.colunas.map((c, i) => [c, i])
    : RESUMIDO.map((nome) => [resp.colunas[resp.colunas.findIndex((c) => c.trim().toLowerCase() === nome)], resp.colunas.findIndex((c) => c.trim().toLowerCase() === nome)]).filter(([, i]) => i >= 0);
  // The type of row is an extra column of the full layout only; "#" (row of the file) always shows.
  const comTipo = layout === 'completo';
  const colFixas = comTipo ? 2 : 1;
  const qtd = (n, um, varios) => `${formatarNumero(n)} ${n === 1 ? um : varios}`;
  const agrupar = ordem === 'profissional' && !cpf;

  return (
    <div className="card" ref={topo}>
      <div className="fat-barra">
        <div className="fat-filtros">
          <select value={cpf} onChange={(e) => definir({ cpf: e.target.value })} aria-label="Profissional" className="linhas-prof">
            <option value="">Todos os profissionais ({formatarNumero(resp?.profissionais.reduce((s, p) => s + p.linhas, 0) ?? 0)} linhas)</option>
            {resp?.profissionais.map((p) => <option key={p.cpf} value={p.cpf}>{nomeProprio(p.nome)} ({formatarNumero(p.linhas)})</option>)}
            {cpf && resp && !profSel && <option value={cpf}>{formatarCpf(cpf)} (0)</option>}
          </select>
          <select value={data} onChange={(e) => definir({ data: e.target.value })} aria-label="Dia">
            <option value="">Mês inteiro</option>
            {resp?.dias.map((d) => <option key={d.data} value={d.data}>{formatarData(d.data)} ({formatarNumero(d.linhas)})</option>)}
            {data && resp && !resp.dias.some((d) => d.data === data) && <option value={data}>{formatarData(data)} (0)</option>}
          </select>
          <select value={categoria} onChange={(e) => definir({ tipo: e.target.value })} aria-label="Tipo de linha">
            <option value="">Todos os tipos</option>
            {Object.entries(FILTRO_TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <div className="busca-inline">
            <Search size={14} />
            <input type="search" placeholder="Paciente, CNS, solicitação ou procedimento" value={textoBusca} onChange={(e) => setTextoBusca(e.target.value)} aria-label="Buscar nas linhas" />
          </div>
          {temFiltro && <button type="button" className="ghost" onClick={() => { setTextoBusca(''); definir({ cpf: '', data: '', tipo: '', q: '' }); }}><X size={14} /> Limpar</button>}
        </div>
      </div>

      <div className="fat-barra">
        <div className="fat-filtros">
          <div className="segmented segmented-sm" role="group" aria-label="Ordem">
            <button type="button" className={ordem === 'profissional' ? 'active' : ''} onClick={() => definir({ ordem: '' })}>Por profissional, data e hora</button>
            <button type="button" className={ordem === 'original' ? 'active' : ''} onClick={() => definir({ ordem: 'original' })}>Ordem do arquivo</button>
          </div>
          <div className="segmented segmented-sm" role="group" aria-label="Colunas">
            <button type="button" className={layout === 'completo' ? 'active' : ''} onClick={() => definir({ layout: '' }, { manterPagina: true })}>Layout completo ({resp?.colunas.length ?? '…'} colunas)</button>
            <button type="button" className={layout === 'resumido' ? 'active' : ''} onClick={() => definir({ layout: 'resumido' }, { manterPagina: true })}>Resumido</button>
          </div>
          {carregando && resp && <span className="muted" style={{ fontSize: 12 }}><Loader2 size={12} className="girando" /> atualizando…</span>}
        </div>
        <div className="fat-filtros">
          <div className="segmented segmented-sm" role="group" aria-label="Abas do Excel" title="Como o arquivo Excel é dividido em abas">
            <span className="segmented-rotulo">Abas por</span>
            {Object.entries(DIVISOES).map(([k, v]) => (
              <button key={k} type="button" className={dividir === k ? 'active' : ''} aria-pressed={dividir === k}
                onClick={() => definir({ abas: k }, { manterPagina: true })}>{v}</button>
            ))}
          </div>
          <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'organizado', ...filtros, layout, dividir }} variante="primaria"
            titulo={`Excel com uma aba de resumo (logo, unidade e filtros desta tela) e uma aba por ${DIVISOES[dividir].toLowerCase()}`} desabilitado={!resp?.total}>
            Exportar {resp ? formatarNumero(resp.total) : ''} linha(s) (Excel)
          </BotaoExportar>
          <BotaoExportar arquivoId={arquivo.id} params={{ tipo: 'organizado', ...filtros, formato: 'csv' }} variante="ghost"
            titulo="As mesmas linhas no layout original do arquivo do SISREG" desabilitado={!resp?.total}>
            CSV original
          </BotaoExportar>
        </div>
      </div>

      {resp && (
        <div className="detection-strip linhas-resumo">
          {profSel && (
            <span className="chip"><UserRound size={12} /> <b>{nomeProprio(profSel.nome)}</b> · CPF {formatarCpf(profSel.cpf)}
              <Link to={`/faturamento/profissional/${profSel.cpf}`} className="linhas-ficha">ver ficha</Link></span>
          )}
          <span className="chip">{qtd(resp.resumo.linhas, 'linha', 'linhas')}</span>
          <span className="chip">{qtd(resp.resumo.solicitacoes, 'solicitação', 'solicitações')}</span>
          <span className="chip">{qtd(resp.resumo.pacientes, 'paciente', 'pacientes')}</span>
          {!cpf && <span className="chip">{qtd(resp.resumo.profissionais, 'profissional', 'profissionais')}</span>}
          <span className="chip">{formatarReais(resp.resumo.valor)}</span>
          <span className="chip muted">{situacao === 'confirmados' ? 'só linhas CONFIRMADO' : 'todas as situações'}</span>
        </div>
      )}

      {!resp ? <div style={{ padding: 20 }}><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div> : (
        <div style={{ opacity: carregando ? 0.55 : 1, transition: 'opacity 0.15s' }}>
          <div className="table-wrap tabela-sisreg-wrap">
            <table className={`tabela-sisreg${layout === 'completo' ? ' completa' : ''}`}>
              <thead>
                <tr>
                  <th className="ts-fixa num">#</th>
                  {comTipo && <th className="ts-fixa ts-tipo">Tipo</th>}
                  {indices.map(([c]) => <th key={c} title={c}>{ROTULO[c.trim().toLowerCase()] ?? c}</th>)}
                </tr>
              </thead>
              <tbody>
                {resp.linhas.length === 0 && <tr><td colSpan={indices.length + colFixas} className="muted">Nenhuma linha {temFiltro ? 'com estes filtros' : 'neste arquivo'}.</td></tr>}
                {resp.linhas.map((l, i) => {
                  const novoGrupo = agrupar && (i === 0 || resp.linhas[i - 1].cpf !== l.cpf);
                  return (
                    <Fragment key={l.linha}>
                      {novoGrupo && (
                        <tr className="ts-grupo">
                          <td colSpan={indices.length + colFixas}>
                            <button type="button" className="link-btn" onClick={() => definir({ cpf: l.cpf })} title="Filtrar este profissional">
                              <Stethoscope size={13} /> {nomeProprio(l.profissional)}
                            </button>
                            <span className="muted"> · CPF {formatarCpf(l.cpf)} · {formatarNumero(resp.porProfissional[l.cpf] ?? 0)} linha(s){i === 0 && pagina > 1 && resp.linhas[0].cpf === l.cpf ? ' · continuação' : ''}</span>
                          </td>
                        </tr>
                      )}
                      <tr className={l.situacao !== 'CONFIRMADO' ? 'ts-pendente' : ''}>
                        <td className="ts-fixa num muted">{l.linha}</td>
                        {comTipo && <td className="ts-fixa ts-tipo"><span className={`tag ts-${l.categoria}`}>{TIPOS[l.categoria] ?? l.categoria}</span></td>}
                        {indices.map(([c, idx]) => {
                          const v = l.valores[idx] ?? '';
                          return <td key={c} title={v.length > 28 ? v : undefined}>{v}</td>;
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={resp.pagina} pageSize={resp.porPagina} total={resp.total} totalPages={resp.totalPaginas}
            onPageChange={irPagina} onPageSizeChange={(n) => { setPorPagina(n); definir({}); }} />
        </div>
      )}
    </div>
  );
}
