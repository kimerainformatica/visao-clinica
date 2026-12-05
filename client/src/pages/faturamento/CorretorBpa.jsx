import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, History, Info, Loader2, Plus, RotateCcw, Save, Search, Settings2, Trash2, Upload, Wrench, X } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useAuth } from '../../components/AuthContext.jsx';
import { formatarDataHora, formatarMes, formatarNumero } from '../../components/labels.js';
import { normalizar } from './comum.jsx';

const NOME_CAMPO = {
  cnsPaciente: 'CNS do paciente', cpf: 'CPF', raca: 'Raça/cor', cep: 'CEP', logradouroTipo: 'Tipo de logradouro', endereco: 'Logradouro',
  complemento: 'Complemento', numero: 'Número', bairro: 'Bairro', cid: 'CID', idade: 'Idade', sexo: 'Sexo', ibge: 'Município (IBGE)',
  telefone: 'Telefone', nome: 'Nome', dataNascimento: 'Nascimento', dataAtendimento: 'Atendimento', cnsProfissional: 'CNS do profissional',
  cbo: 'CBO', quantidade: 'Quantidade', procedimento: 'Procedimento', etnia: 'Etnia', nacionalidade: 'Nacionalidade', competencia: 'Competência', linha: 'Linha',
};
const RACAS = { '01': '01 · Branca', '02': '02 · Preta', '03': '03 · Parda', '04': '04 · Amarela', '05': '05 · Indígena' };
const LIMITE_LINHAS = 300;
const fmtData = (v) => (/^\d{8}$/.test(v ?? '') ? `${v.slice(6)}/${v.slice(4, 6)}/${v.slice(0, 4)}` : v || '—');

/**
 * Corretor BPA: the team's corretor_bpa.py inside the system. Send the BPA
 * export (PA*.txt), download the corrected file and see what changed and what
 * still needs a person.
 */
export default function CorretorBpa() {
  const toast = useToast();
  const { usuario } = useAuth();
  const admin = usuario?.papel === 'admin';
  const [historico, setHistorico] = useState(null);
  const [atual, setAtual] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [regrasAbertas, setRegrasAbertas] = useState(false);

  const carregarHistorico = () => api.faturamento.bpa.listar().then(setHistorico).catch((e) => { toast.error(e.message); setHistorico([]); });
  useEffect(() => { carregarHistorico(); }, []);

  async function abrir(id) {
    try {
      setAtual(await api.faturamento.bpa.obter(id));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toast.error(e.message); }
  }

  async function enviar(arquivo) {
    if (!arquivo) return;
    if (!/\.txt$/i.test(arquivo.name)) { toast.error('Envie o arquivo .txt exportado do BPA (PA*.txt).'); return; }
    setEnviando(true);
    try {
      const c = await api.faturamento.bpa.corrigir(arquivo);
      setAtual(c);
      toast.success(`${formatarNumero(c.linhas_alteradas)} linha(s) corrigida(s). Baixe o arquivo corrigido.`);
      carregarHistorico();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setEnviando(false);
    }
  }

  async function corrigirNovamente(c) {
    setEnviando(true);
    try {
      const nova = await api.faturamento.bpa.corrigirNovamente(c.id);
      setAtual(nova);
      toast.success('Arquivo corrigido de novo com as regras atuais.');
      carregarHistorico();
    } catch (e) { toast.error(e.message); } finally { setEnviando(false); }
  }

  async function remover(c) {
    if (!window.confirm(`Remover a correção de "${c.arquivo}" (${formatarDataHora(c.criado_em)})? O arquivo original e o corrigido guardados serão apagados.`)) return;
    try {
      await api.faturamento.bpa.remover(c.id);
      if (atual?.id === c.id) setAtual(null);
      carregarHistorico();
    } catch (e) { toast.error(e.message); }
  }

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Corretor BPA</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Corrige o arquivo do BPA magnético antes de importar no SIA</div>
        </div>
        <button className="secondary" onClick={() => setRegrasAbertas((v) => !v)} aria-expanded={regrasAbertas}><Settings2 size={14} /> Regras do corretor</button>
      </div>

      {regrasAbertas && <RegrasBpa admin={admin} onFechar={() => setRegrasAbertas(false)} />}

      <div className="card">
        <EnvioBpa enviando={enviando} onArquivo={enviar} />
      </div>

      {atual && <Resultado c={atual} enviando={enviando} onCorrigirNovamente={() => corrigirNovamente(atual)} onFechar={() => setAtual(null)} />}

      <div className="card">
        <div className="card-title"><History size={15} /> Correções feitas</div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Quando</th><th>Arquivo</th><th>Competência</th><th className="num">BPA-I</th><th className="num">Corrigidas</th><th className="num">Pendências</th><th /></tr></thead>
            <tbody>
              {historico === null && <tr><td colSpan={7} className="muted">Carregando…</td></tr>}
              {historico?.length === 0 && <tr><td colSpan={7} className="muted">Nenhum arquivo corrigido ainda.</td></tr>}
              {historico?.map((c) => (
                <tr key={c.id} className={`linha-clicavel${atual?.id === c.id ? ' linha-sel' : ''}`} onClick={() => abrir(c.id)}>
                  <td className="nowrap">{formatarDataHora(c.criado_em)}<div className="cell-sub">{c.usuario ?? '—'}</div></td>
                  <td style={{ overflowWrap: 'anywhere' }}>{c.arquivo}</td>
                  <td>{c.competencia ? formatarMes(c.competencia) : '—'}</td>
                  <td className="num">{formatarNumero(c.linhas_bpai)}</td>
                  <td className="num">{formatarNumero(c.linhas_alteradas)}</td>
                  <td className="num">{c.pendencias ? <span className="tag aviso">{formatarNumero(c.pendencias)}</span> : <span className="tag ativo">0</span>}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="acoes-linha">
                      <a className="button secondary mini" href={api.faturamento.bpa.urlArquivo(c.id, 'corrigido')} download title="Baixar o arquivo corrigido"><Download size={12} /> Corrigido</a>
                      {admin && <button className="ghost icon-btn" onClick={() => remover(c)} aria-label="Remover" title="Remover"><Trash2 size={14} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function EnvioBpa({ enviando, onArquivo }) {
  const inputRef = useRef(null);
  const [arrastando, setArrastando] = useState(false);
  return (
    <>
      <div className="info-box">
        <Info size={15} />
        <span>
          Envie o arquivo exportado do BPA (<b>PA*.txt</b>). O corretor aplica as regras do bot <code>corretor_bpa.py</code> e completa endereço,
          sexo e município com o <b>cadastro do paciente no SISREG</b> (pelo CNS) antes de usar o endereço padrão. Depois, baixe o corrigido e
          importe no BPA. O que não dá para corrigir sozinho aparece em <b>Pendências</b>.
        </span>
      </div>
      <div
        className={`dropzone${arrastando ? ' dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); if (!enviando) onArquivo(e.dataTransfer.files[0]); }}
        onClick={() => !enviando && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        aria-busy={enviando}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !enviando && inputRef.current?.click()}
      >
        {enviando ? <Loader2 size={22} className="girando" /> : <Upload size={22} />}
        <div>{enviando ? <strong>Corrigindo…</strong> : <><strong>Arraste o arquivo do BPA (.txt) aqui</strong> ou clique para escolher</>}</div>
        <input ref={inputRef} type="file" accept=".txt" hidden onChange={(e) => { onArquivo(e.target.files[0]); e.target.value = ''; }} />
      </div>
    </>
  );
}

function Resultado({ c, enviando, onCorrigirNovamente, onFechar }) {
  const r = c.resumo;
  const [aba, setAba] = useState('correcoes');
  const [regra, setRegra] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const titulo = useMemo(() => Object.fromEntries((r.regrasInfo ?? []).map((x) => [x.id, x.titulo])), [r]);
  const regrasUsadas = Object.entries(r.porRegra).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const problemas = Object.entries(r.porProblema).sort((a, b) => (a[1].gravidade === b[1].gravidade ? b[1].linhas - a[1].linhas : a[1].gravidade === 'erro' ? -1 : 1));
  const linhasComPendencia = c.detalhes.filter((l) => l.pendencias.length).length;

  const termo = normalizar(busca);
  const casa = (l) => !termo || normalizar(l.paciente).includes(termo) || (l.documento ?? '').includes(busca.trim()) || String(l.linha) === busca.trim();
  const correcoes = useMemo(() => c.detalhes.filter(casa).flatMap((l) => l.alteracoes.filter((a) => !regra || a.regra === regra).map((a, i) => ({ l, a, k: `${l.linha}-${i}` }))), [c, regra, termo]);
  const pendencias = useMemo(() => c.detalhes.filter(casa).flatMap((l) => l.pendencias.filter((p) => !tipo || p.tipo === tipo).map((p, i) => ({ l, p, k: `${l.linha}-${i}` }))), [c, tipo, termo]);

  const filtrarRegra = (id) => { setAba('correcoes'); setRegra(regra === id ? '' : id); };
  const filtrarTipo = (t) => { setAba('pendencias'); setTipo(tipo === t ? '' : t); };

  return (
    <div className="card bpa-resultado">
      <div className="dentista-topo" style={{ marginBottom: 10 }}>
        <div>
          <div className="card-title" style={{ margin: 0 }}><FileText size={15} /> {c.arquivo}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {r.competencia ? `Competência ${formatarMes(r.competencia)} · ` : ''}corrigido em {formatarDataHora(c.criado_em)}{c.usuario ? ` por ${c.usuario}` : ''}
            {' · '}{formatarNumero(r.comCadastroSisreg)} paciente(s) achados no cadastro do SISREG
          </div>
        </div>
        <button className="ghost icon-btn" onClick={onFechar} aria-label="Fechar resultado"><X size={15} /></button>
      </div>

      <div className="acoes-export" style={{ marginTop: 0, marginBottom: 14 }}>
        <a className="button" href={api.faturamento.bpa.urlArquivo(c.id, 'corrigido')} download><Download size={14} /> Baixar arquivo corrigido</a>
        <a className="button secondary" href={api.faturamento.bpa.urlArquivo(c.id, 'relatorio')} download title="Todas as correções e pendências, linha a linha"><Download size={14} /> Relatório (CSV)</a>
        <a className="button secondary" href={api.faturamento.bpa.urlArquivo(c.id, 'original')} download><Download size={14} /> Arquivo original</a>
        <button className="secondary" onClick={onCorrigirNovamente} disabled={enviando} title="Aplica as regras como estão agora ao arquivo original guardado"><RotateCcw size={14} /> Corrigir de novo</button>
      </div>

      <div className="stat-grid compact">
        <div className="stat-tile"><div className="label">Linhas BPA-I</div><div className="value">{formatarNumero(r.bpai)}</div>{r.bpac > 0 && <div className="hint">+ {formatarNumero(r.bpac)} BPA-C</div>}</div>
        <div className="stat-tile"><div className="label">Linhas corrigidas</div><div className="value good">{formatarNumero(r.alteradas)}</div><div className="hint">{formatarNumero(r.totalAlteracoes)} campos alterados</div></div>
        <div className="stat-tile"><div className="label">Linhas com erro</div><div className={`value ${r.linhasComErro ? 'critical' : 'good'}`}>{formatarNumero(r.linhasComErro)}</div><div className="hint">o SIA deve recusar</div></div>
        <div className="stat-tile"><div className="label">Linhas com pendência</div><div className="value">{formatarNumero(linhasComPendencia)}</div><div className="hint">erros e avisos</div></div>
      </div>

      {r.pendenciasArquivo?.length > 0 && (
        <div className="alerta-endo" role="alert" style={{ marginBottom: 14 }}>
          <AlertTriangle size={18} />
          <div>
            <b>Cabeçalho do arquivo</b>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{r.pendenciasArquivo.map((p, i) => <li key={i}>{p.problema}</li>)}</ul>
          </div>
        </div>
      )}

      <div className="two-col">
        <div>
          <div className="secao-titulo bpa-secao"><Wrench size={14} /> Correções por regra</div>
          {regrasUsadas.length === 0 && <p className="muted" style={{ margin: 0 }}>Nenhuma correção foi necessária.</p>}
          <div className="bpa-contagens">
            {regrasUsadas.map(([id, n]) => (
              <button key={id} type="button" className={`bpa-contagem${regra === id && aba === 'correcoes' ? ' active' : ''}`} onClick={() => filtrarRegra(id)}>
                <span>{titulo[id] ?? id} {r.origemRegra?.[id] === 'nova' && <span className="tag ativo bpa-tag">nova</span>}</span>
                <b>{formatarNumero(n)}</b>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="secao-titulo bpa-secao"><AlertTriangle size={14} /> Pendências por tipo</div>
          {problemas.length === 0 && <p style={{ margin: 0 }}><span className="tag ativo"><CheckCircle2 size={11} /> Nenhuma pendência nas linhas.</span></p>}
          <div className="bpa-contagens">
            {problemas.map(([t, x]) => (
              <button key={t} type="button" className={`bpa-contagem${tipo === t && aba === 'pendencias' ? ' active' : ''}`} onClick={() => filtrarTipo(t)}>
                <span><span className={`tag ${x.gravidade === 'erro' ? 'critical' : 'aviso'} bpa-tag`}>{x.gravidade}</span> {t}</span>
                <b>{formatarNumero(x.linhas)}</b>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="fat-barra" style={{ marginTop: 18 }}>
        <div className="segmented" role="tablist" aria-label="Detalhe">
          <button type="button" role="tab" aria-selected={aba === 'correcoes'} className={aba === 'correcoes' ? 'active' : ''} onClick={() => setAba('correcoes')}>Correções ({formatarNumero(correcoes.length)})</button>
          <button type="button" role="tab" aria-selected={aba === 'pendencias'} className={aba === 'pendencias' ? 'active' : ''} onClick={() => setAba('pendencias')}>Pendências ({formatarNumero(pendencias.length)})</button>
        </div>
        <div className="fat-filtros">
          <div className="busca-inline">
            <Search size={14} />
            <input type="search" placeholder="Paciente, CPF/CNS ou nº da linha" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
          </div>
          {(regra || tipo || busca) && <button type="button" className="ghost" onClick={() => { setRegra(''); setTipo(''); setBusca(''); }}><X size={14} /> Limpar</button>}
        </div>
      </div>

      <div className="table-wrap">
        {aba === 'correcoes' ? (
          <table>
            <thead><tr><th className="num">Linha</th><th>Paciente</th><th>Campo</th><th>Antes</th><th>Depois</th><th>Regra</th></tr></thead>
            <tbody>
              {correcoes.length === 0 && <tr><td colSpan={6} className="muted">Nenhuma correção{regra || busca ? ' com estes filtros' : ''}.</td></tr>}
              {correcoes.slice(0, LIMITE_LINHAS).map(({ l, a, k }) => (
                <tr key={k}>
                  <td className="num">{l.linha}</td>
                  <td>{l.paciente || '—'}<div className="cell-sub">{l.documento || 'sem documento'} · {fmtData(l.data)}</div></td>
                  <td className="nowrap">{NOME_CAMPO[a.campo] ?? a.campo}</td>
                  <td className="bpa-valor bpa-antes">{a.de || <span className="muted">vazio</span>}</td>
                  <td className="bpa-valor bpa-depois">{a.para || <span className="muted">vazio</span>}</td>
                  <td>{titulo[a.regra] ?? a.regra}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <thead><tr><th className="num">Linha</th><th>Paciente</th><th>Campo</th><th>Problema</th></tr></thead>
            <tbody>
              {pendencias.length === 0 && <tr><td colSpan={4} className="muted">Nenhuma pendência{tipo || busca ? ' com estes filtros' : ''}.</td></tr>}
              {pendencias.slice(0, LIMITE_LINHAS).map(({ l, p, k }) => (
                <tr key={k} className={p.gravidade === 'erro' ? 'linha-alerta' : ''}>
                  <td className="num">{l.linha}</td>
                  <td>{l.paciente || '—'}<div className="cell-sub">{l.documento || 'sem documento'} · {fmtData(l.data)}</div></td>
                  <td className="nowrap">{NOME_CAMPO[p.campo] ?? p.campo}</td>
                  <td><span className={`tag ${p.gravidade === 'erro' ? 'critical' : 'aviso'} bpa-tag`}>{p.gravidade}</span> {p.problema}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {(aba === 'correcoes' ? correcoes : pendencias).length > LIMITE_LINHAS && (
        <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
          Mostrando {LIMITE_LINHAS} de {formatarNumero((aba === 'correcoes' ? correcoes : pendencias).length)}. Use os filtros ou baixe o relatório para ver tudo.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rules: switch each one on/off and edit the lists the bot had hard-coded.
// ---------------------------------------------------------------------------

const paraTexto = (lista) => (lista ?? []).join(', ');
const tiposParaTexto = (mapa) => Object.entries(mapa ?? {}).map(([k, v]) => `${k}=${v}`).join('\n');
function textoParaTipos(t) {
  const m = {};
  for (const linha of t.split(/\n|;/)) {
    const [k, v] = linha.split('=').map((x) => x?.trim());
    if (k) m[k.toUpperCase()] = v ?? '';
  }
  return m;
}

function paraFormulario(config) {
  return {
    ...config,
    cepVazioTipos: paraTexto(config.cepVazio.tipos),
    cepsInvalidosLista: paraTexto(config.cepsInvalidos.ceps),
    tiposTexto: tiposParaTexto(config.tiposLogradouro),
    cids: config.cidPorProcedimento.map((r) => ({ ...r })),
  };
}

function doFormulario(f) {
  return {
    regras: f.regras,
    racaPadrao: f.racaPadrao,
    cepAntigo: f.cepAntigo,
    logradouroPadrao: f.logradouroPadrao,
    cepVazio: { cep: f.cepVazio.cep, tipos: f.cepVazioTipos },
    cepsInvalidos: { cep: f.cepsInvalidos.cep, ceps: f.cepsInvalidosLista },
    cidPorProcedimento: f.cids,
    enderecoPadrao: f.enderecoPadrao,
    numeroPadrao: f.numeroPadrao,
    tiposLogradouro: textoParaTipos(f.tiposTexto),
  };
}

function RegrasBpa({ admin, onFechar }) {
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [f, setF] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState(null);

  useEffect(() => {
    api.faturamento.bpa.config().then((d) => { setDados(d); setF(paraFormulario(d.config)); }).catch((e) => toast.error(e.message));
  }, []);

  if (!f) return <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div>;

  const ro = !admin;
  const set = (caminho, valor) => setF((atual) => {
    const novo = structuredClone(atual);
    const partes = caminho.split('.');
    let o = novo;
    for (const p of partes.slice(0, -1)) o = o[p];
    o[partes.at(-1)] = valor;
    return novo;
  });
  const campo = (rotulo, caminho, { tam, largura = 110, dica } = {}) => {
    const valor = caminho.split('.').reduce((o, p) => o[p], f);
    return (
      <label className="bpa-campo" style={{ width: largura }}>
        <span>{rotulo}</span>
        <input value={valor ?? ''} maxLength={tam} disabled={ro} onChange={(e) => set(caminho, e.target.value)} title={dica} />
      </label>
    );
  };

  async function salvar() {
    setSalvando(true);
    setErros(null);
    try {
      const d = await api.faturamento.bpa.salvarConfig(doFormulario(f));
      setDados(d);
      setF(paraFormulario(d.config));
      toast.success('Regras salvas. Valem para os próximos arquivos (ou use "Corrigir de novo").');
    } catch (e) {
      setErros(e.detalhes ?? [e.message]);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="card bpa-regras">
      <div className="card-title" style={{ justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Settings2 size={15} /> Regras do corretor</span>
        <button className="ghost icon-btn" onClick={onFechar} aria-label="Fechar"><X size={14} /></button>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: '0 0 12px' }}>
        {ro ? 'Só o master altera as regras. ' : ''}As regras marcadas como <b>do bot</b> vêm do corretor_bpa.py; as <b>novas</b> foram acrescentadas aqui.
        {dados?.atualizadoEm ? ` Última alteração: ${formatarDataHora(dados.atualizadoEm)}${dados.atualizadoPor ? ` por ${dados.atualizadoPor}` : ''}.` : ' Usando os valores do bot.'}
      </p>

      <div className="bpa-lista-regras">
        {dados.regras.map((r) => (
          <label key={r.id} className={`bpa-regra${f.regras[r.id] ? '' : ' desligada'}`}>
            <input type="checkbox" checked={Boolean(f.regras[r.id])} disabled={ro} onChange={(e) => set(`regras.${r.id}`, e.target.checked)} />
            <span>
              <b>{r.titulo}</b> <span className={`tag ${r.origem === 'nova' ? 'ativo' : ''} bpa-tag`}>{r.origem === 'nova' ? 'nova' : 'do bot'}</span>
              <small>{r.descricao}</small>
            </span>
          </label>
        ))}
      </div>

      <div className="bpa-grade">
        <fieldset>
          <legend>Endereço padrão (último recurso)</legend>
          <div className="bpa-linha-campos">
            {campo('CEP', 'enderecoPadrao.cep', { tam: 8, largura: 100 })}
            {campo('Tipo', 'enderecoPadrao.tipo', { tam: 3, largura: 60 })}
            {campo('Logradouro', 'enderecoPadrao.logradouro', { tam: 30, largura: 220 })}
            {campo('Complemento', 'enderecoPadrao.complemento', { tam: 10, largura: 120 })}
            {campo('Número', 'enderecoPadrao.numero', { tam: 5, largura: 70 })}
            {campo('Bairro', 'enderecoPadrao.bairro', { tam: 30, largura: 160 })}
          </div>
        </fieldset>
        <fieldset>
          <legend>Valores padrão</legend>
          <div className="bpa-linha-campos">
            {campo('Número vazio ou S/N', 'numeroPadrao', { tam: 5, largura: 140 })}
            <label className="bpa-campo" style={{ width: 150 }}>
              <span>Raça/cor padrão</span>
              <select value={f.racaPadrao} disabled={ro} onChange={(e) => set('racaPadrao', e.target.value)}>
                {Object.entries(RACAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {campo('Tipo de logradouro padrão', 'logradouroPadrao', { tam: 3, largura: 170 })}
            {campo('CEP antigo', 'cepAntigo.de', { tam: 8, largura: 100 })}
            {campo('vira', 'cepAntigo.para', { tam: 8, largura: 100 })}
          </div>
        </fieldset>
        <fieldset>
          <legend>CEP vazio com tipo de logradouro conhecido</legend>
          <div className="bpa-linha-campos">
            {campo('Recebe o CEP', 'cepVazio.cep', { tam: 8, largura: 110 })}
            <label className="bpa-campo" style={{ flex: 1, minWidth: 220 }}>
              <span>Tipos de logradouro (separados por vírgula)</span>
              <textarea rows={2} value={f.cepVazioTipos} disabled={ro} onChange={(e) => set('cepVazioTipos', e.target.value)} />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>CEPs recusados na validação</legend>
          <div className="bpa-linha-campos">
            {campo('Viram o CEP', 'cepsInvalidos.cep', { tam: 8, largura: 110 })}
            <label className="bpa-campo" style={{ flex: 1, minWidth: 220 }}>
              <span>Lista de CEPs ({f.cepsInvalidosLista.split(/[\s,;]+/).filter(Boolean).length}) — acrescente os novos que o SIA recusar</span>
              <textarea rows={3} value={f.cepsInvalidosLista} disabled={ro} onChange={(e) => set('cepsInvalidosLista', e.target.value)} />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Tipo de logradouro do cadastro do SISREG → código no BPA</legend>
          <label className="bpa-campo" style={{ width: '100%' }}>
            <span>Um por linha, como RUA=081. Tipos fora da lista usam o tipo padrão.</span>
            <textarea rows={3} value={f.tiposTexto} disabled={ro} onChange={(e) => set('tiposTexto', e.target.value)} />
          </label>
        </fieldset>
        <fieldset>
          <legend>CID por procedimento</legend>
          <table className="bpa-cids">
            <thead><tr><th>Procedimento (SIGTAP)</th><th>CID informado</th><th>Troca por</th><th /></tr></thead>
            <tbody>
              {f.cids.map((r, i) => (
                <tr key={i}>
                  <td><input value={r.procedimento} maxLength={10} disabled={ro} onChange={(e) => set(`cids.${i}.procedimento`, e.target.value)} /></td>
                  <td><input value={r.de} maxLength={4} disabled={ro} onChange={(e) => set(`cids.${i}.de`, e.target.value.toUpperCase())} /></td>
                  <td><input value={r.para} maxLength={4} disabled={ro} onChange={(e) => set(`cids.${i}.para`, e.target.value.toUpperCase())} /></td>
                  <td>{!ro && <button className="ghost icon-btn" onClick={() => set('cids', f.cids.filter((_, j) => j !== i))} aria-label="Remover regra de CID"><Trash2 size={13} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ro && <button className="ghost" style={{ marginTop: 6 }} onClick={() => set('cids', [...f.cids, { procedimento: '', de: '', para: '' }])}><Plus size={14} /> Regra de CID</button>}
        </fieldset>
      </div>

      {erros && <div className="error-text" style={{ marginTop: 10 }}>{erros.map((e, i) => <div key={i}>{e}</div>)}</div>}
      {!ro && (
        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button className="ghost" onClick={() => { setF(paraFormulario(dados.padrao)); setErros(null); }} title="Volta aos valores do corretor_bpa.py (salve para aplicar)"><RotateCcw size={14} /> Valores do bot</button>
          <button className="secondary" onClick={() => { setF(paraFormulario(dados.config)); setErros(null); }}>Descartar mudanças</button>
          <button onClick={salvar} disabled={salvando}><Save size={14} /> {salvando ? 'Salvando…' : 'Salvar regras'}</button>
        </div>
      )}
    </div>
  );
}
