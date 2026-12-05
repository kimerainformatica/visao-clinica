import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, FilePen, ImageUp, Save, Trash2, History, CircleAlert } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarDataHora } from '../../components/labels.js';
import DocumentoRelatorio from './DocumentoRelatorio.jsx';
import { AbasRelatorios } from './comum.jsx';
import { AreaTexto, DicaMarcacao, EscolhaPrazo } from './EditorRelatorio.jsx';
import { hoje, PRAZOS } from './relatorioTexto.js';

const revisaoVencida = (c) => c?.proximaRevisao && c.proximaRevisao < hoje();

/** The unit's letterhead image, printed at the top of every report page. */
function Timbrado() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const entrada = useRef(null);

  useEffect(() => { api.auditorias.timbrado.info().then(setInfo).catch(() => setInfo({ existe: false })); }, []);

  async function enviar(arquivo) {
    if (!arquivo) return;
    setEnviando(true);
    try {
      setInfo(await api.auditorias.timbrado.enviar(arquivo));
      toast.success('Timbrado atualizado.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = '';
    }
  }

  async function remover() {
    if (!window.confirm('Remover o timbrado? Os relatórios passam a sair com o logotipo do Instituto ACQUA e o nome da unidade.')) return;
    try {
      await api.auditorias.timbrado.remover();
      setInfo({ existe: false });
    } catch (e) {
      toast.error(e.message);
    }
  }

  return (
    <div className="card aud-timbrado">
      <h3><ImageUp size={16} /> Timbrado da unidade</h3>
      <p className="muted">
        Imagem do cabeçalho com os logotipos institucionais (Norma Zero, itens 4.1, 6 e 7), a mesma do papel timbrado oficial.
        Sai no alto de todas as páginas dos relatórios, na impressão e no Word. PNG ou JPG, até 2 MB, de preferência na largura da página.
      </p>
      {info?.existe
        ? <img className="aud-timbrado-img" src={api.auditorias.timbrado.url(info.atualizadoEm)} alt="Timbrado atual" />
        : info && <p className="muted"><em>Nenhum timbrado enviado: os relatórios saem com o logotipo do Instituto ACQUA e o nome da unidade.</em></p>}
      <div className="aud-timbrado-acoes">
        <input ref={entrada} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => enviar(e.target.files?.[0])} />
        <button type="button" className="secondary" disabled={enviando} onClick={() => entrada.current?.click()}>
          <ImageUp size={14} /> {enviando ? 'Enviando…' : info?.existe ? 'Trocar imagem' : 'Enviar imagem'}
        </button>
        {info?.existe && <button type="button" className="ghost danger" onClick={remover}><Trash2 size={14} /> Remover</button>}
        {info?.existe && <span className="muted">Atualizado em {formatarDataHora(info.atualizadoEm)}</span>}
      </div>
    </div>
  );
}

/** List of report templates (one per audit template) + letterhead. Master only. */
export function ListaModelosRelatorio({ admin }) {
  const toast = useToast();
  const [lista, setLista] = useState(null);
  useEffect(() => { api.auditorias.modelosRelatorio.listar().then(setLista).catch((e) => { toast.error(e.message); setLista([]); }); }, []);

  return (
    <div className="aud-docs">
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Modelos de relatório</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Um modelo por auditoria, no padrão do relatório de prótese do SCIRAS e da Norma Zero. Mudar um modelo não muda os relatórios já criados.
          </div>
        </div>
      </div>
      <AbasRelatorios admin={admin} />
      <div className="card">
        {!lista ? <span className="skeleton skeleton-line" style={{ width: '40%' }} /> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Setor</th><th>Código</th><th>Versão</th><th>Emissão</th><th>Próxima revisão</th><th className="num">Relatórios</th><th>Atualizado</th><th /></tr>
              </thead>
              <tbody>
                {lista.map((m) => (
                  <tr key={m.codigo}>
                    <td><strong>{m.setor}</strong><br /><small className="muted">{m.controle.titulo}</small></td>
                    <td className="sem-quebra">{m.controle.codigo}</td>
                    <td>{m.controle.versao}</td>
                    <td>{formatarData(m.controle.emissao)}</td>
                    <td>
                      {formatarData(m.controle.proximaRevisao)}
                      {revisaoVencida(m.controle) && <span className="tag status-abandonado" style={{ marginLeft: 6 }}>revisão vencida</span>}
                    </td>
                    <td className="num">{m.emitidos} emitido(s){m.rascunhos ? ` · ${m.rascunhos} rascunho(s)` : ''}</td>
                    <td className="muted">{m.atualizadoEm ? `${formatarDataHora(m.atualizadoEm)}${m.atualizadoPor ? ` · ${m.atualizadoPor}` : ''}` : 'modelo padrão'}</td>
                    <td><Link className="button secondary" to={`/auditorias/modelos-relatorio/${m.codigo}`}><FilePen size={14} /> Editar</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Timbrado />
    </div>
  );
}

const ACHADO_VAZIO = { titulo: '', descricao: '', recomendacao: '', prazo: '' };
const rotuloPrazo = (v) => PRAZOS.find((p) => p.valor === v)?.rotulo;

/**
 * Standard finding of each checklist item: written once here, it opens every
 * report in which the item was non-conforming (the auditor only adjusts).
 */
function AchadosPadrao({ itens, achados, onChange }) {
  const [soPreenchidos, setSoPreenchidos] = useState(false);
  const preenchidos = itens.filter((i) => achados[i.chave]).length;
  const secoes = [];
  for (const item of itens) {
    if (soPreenchidos && !achados[item.chave]) continue;
    let s = secoes.find((x) => x.titulo === item.secao);
    if (!s) { s = { titulo: item.secao, itens: [] }; secoes.push(s); }
    s.itens.push(item);
  }
  const alterar = (item, campo, valor) => {
    const novo = { ...ACHADO_VAZIO, ...(achados[item.chave] ?? {}), [campo]: valor };
    onChange(item.chave, Object.values(novo).some(Boolean) ? novo : null);
  };

  return (
    <section className="card aud-doc-secao">
      <div className="aud-docs-topo">
        <h3>Não conformidades padrão por item</h3>
        <label className="aud-doc-check" style={{ margin: 0 }}>
          <input type="checkbox" checked={soPreenchidos} onChange={(e) => setSoPreenchidos(e.target.checked)} />
          Só os preenchidos ({preenchidos} de {itens.length})
        </label>
      </div>
      <p className="muted">
        Quando o item sai <b>não conforme</b> numa auditoria do período, o relatório já começa com este título, descrição,
        recomendação e prazo. Depois vêm quantas vezes ocorreu e as observações das fichas. Aceita as variáveis entre chaves.
      </p>
      {secoes.map((s) => (
        <div key={s.titulo} className="aud-achados-secao">
          <h4>{s.titulo}</h4>
          {s.itens.map((item) => {
            const a = achados[item.chave];
            return (
              <details key={item.chave} className={`aud-achado${a ? ' preenchido' : ''}`}>
                <summary>
                  <span className="aud-achado-item">{item.texto}</span>
                  {a ? <span className="tag status-concluido">{a.titulo ? 'texto padrão' : 'parcial'}{a.prazo ? ` · ${rotuloPrazo(a.prazo)}` : ''}</span>
                    : <span className="tag">sem texto padrão</span>}
                </summary>
                <div className="aud-achado-corpo">
                  <div className="form-row">
                    <label htmlFor={`ach-t-${item.chave}`}>Título da não conformidade</label>
                    <input id={`ach-t-${item.chave}`} value={a?.titulo ?? ''} maxLength={300} placeholder="Ex.: Ausência de sinalização de segurança"
                      onChange={(e) => alterar(item, 'titulo', e.target.value)} />
                  </div>
                  <div className="form-row">
                    <label htmlFor={`ach-d-${item.chave}`}>Descrição primária</label>
                    <AreaTexto id={`ach-d-${item.chave}`} value={a?.descricao ?? ''} linhasMin={2} onChange={(v) => alterar(item, 'descricao', v)} />
                  </div>
                  <div className="form-row">
                    <label htmlFor={`ach-r-${item.chave}`}>Recomendação de melhoria</label>
                    <AreaTexto id={`ach-r-${item.chave}`} value={a?.recomendacao ?? ''} linhasMin={2} onChange={(v) => alterar(item, 'recomendacao', v)} />
                  </div>
                  <div className="form-row">
                    <span className="aud-rel-rotulo">Prazo de execução</span>
                    <EscolhaPrazo valor={a?.prazo ?? ''} onChange={(v) => alterar(item, 'prazo', v)} />
                  </div>
                  {a && <button type="button" className="ghost danger" onClick={() => onChange(item.chave, null)}><Trash2 size={14} /> Limpar texto padrão</button>}
                </div>
              </details>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** Editor of one report template (master): Norma Zero control, texts with variables, signatures, history. */
export function EditorModeloRelatorio() {
  const { codigo } = useParams();
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [m, setM] = useState(null);
  const [alterado, setAlterado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [novaVersao, setNovaVersao] = useState(false);
  const [alteracoes, setAlteracoes] = useState('');
  const [previa, setPrevia] = useState(null);
  const [timbrado, setTimbrado] = useState(null);

  function receber(d) {
    setDados(d);
    setM(d.conteudo);
    setAlterado(false);
  }

  useEffect(() => {
    api.auditorias.modelosRelatorio.obter(codigo).then(receber).catch((e) => toast.error(e.message));
    api.auditorias.timbrado.info().then(setTimbrado).catch(() => setTimbrado({ existe: false }));
  }, [codigo]);

  useEffect(() => {
    if (!alterado) return undefined;
    const aviso = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [alterado]);

  if (!dados || !m) return <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div>;

  const mudar = (fn) => { setM((c) => fn(structuredClone(c))); setAlterado(true); };
  const tipoDaSecao = (id) => dados.estrutura.find((s) => s.id === id)?.tipo;
  const nivelDaSecao = (id) => dados.estrutura.find((s) => s.id === id)?.nivel;

  async function salvar(e) {
    e.preventDefault();
    if (novaVersao && !alteracoes.trim()) { toast.error('Descreva o que mudou nesta versão.'); return; }
    setSalvando(true);
    try {
      receber(await api.auditorias.modelosRelatorio.salvar(codigo, { conteudo: m, novaVersao, alteracoes }));
      toast.success(novaVersao ? 'Nova versão do modelo registrada.' : 'Modelo salvo.');
      setNovaVersao(false);
      setAlteracoes('');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSalvando(false);
    }
  }

  async function verExemplo() {
    if (previa) { setPrevia(null); return; }
    try {
      setPrevia(await api.auditorias.modelosRelatorio.previa(codigo, { conteudo: m }));
    } catch (e) {
      toast.error(e.message);
    }
  }

  const c = m.controle;
  return (
    <form className="aud-doc-editor" onSubmit={salvar}>
      <div className="toolbar aud-doc-barra">
        <div>
          <Link to="/auditorias/modelos-relatorio" className="aud-voltar"><ArrowLeft size={14} /> Modelos de relatório</Link>
          <h2 style={{ margin: '4px 0 0' }}>Modelo de relatório · {dados.modelo.setor}</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {dados.atualizadoEm ? `Atualizado em ${formatarDataHora(dados.atualizadoEm)}${dados.atualizadoPor ? ` por ${dados.atualizadoPor}` : ''}` : 'Modelo padrão, ainda não editado'}
          </div>
        </div>
        <div className="aud-doc-acoes">
          <button type="button" className="secondary" onClick={verExemplo}>{previa ? <><EyeOff size={14} /> Fechar exemplo</> : <><Eye size={14} /> Ver exemplo</>}</button>
          <button type="submit" disabled={salvando || (!alterado && !novaVersao)}><Save size={14} /> {salvando ? 'Salvando…' : novaVersao ? 'Salvar nova versão' : 'Salvar'}</button>
        </div>
      </div>

      {previa && (
        <div className="aud-doc-previa">
          <p className="muted">Exemplo com as auditorias concluídas neste mês até hoje (não é salvo).</p>
          <DocumentoRelatorio relatorio={previa.conteudo} rascunho timbrado={timbrado} />
        </div>
      )}

      <section className="card aud-doc-secao">
        <h3>Controle do documento (Norma Zero)</h3>
        {revisaoVencida(c) && <p className="aud-aviso"><CircleAlert size={14} /> A data da próxima revisão já passou: revise o modelo e registre uma nova versão.</p>}
        <div className="aud-doc-grade">
          <div className="form-row">
            <label htmlFor="mc-tipo">Tipo de documento</label>
            <input id="mc-tipo" value={c.tipo} maxLength={40} onChange={(e) => mudar((x) => { x.controle.tipo = e.target.value.toUpperCase(); return x; })} />
          </div>
          <div className="form-row aud-doc-largo">
            <label htmlFor="mc-titulo">Título do documento</label>
            <input id="mc-titulo" value={c.titulo} maxLength={200} onChange={(e) => mudar((x) => { x.controle.titulo = e.target.value; return x; })} />
          </div>
          <div className="form-row">
            <label htmlFor="mc-codigo">Código</label>
            <input id="mc-codigo" value={c.codigo} maxLength={60} placeholder="UNIDADE/SETOR/SERVIÇO/TIPO/001"
              onChange={(e) => mudar((x) => { x.controle.codigo = e.target.value.toUpperCase(); return x; })} />
            <small className="muted">Sigla da unidade / setor / serviço / tipo / número (Norma Zero, item 8).</small>
          </div>
          <div className="form-row">
            <span className="aud-rel-rotulo">Versão · emissão</span>
            <span className="aud-doc-fixo">{c.versao} · {formatarData(c.emissao)}</span>
          </div>
          <div className="form-row">
            <label htmlFor="mc-revisao">Próxima revisão</label>
            <input id="mc-revisao" type="date" value={c.proximaRevisao ?? ''} onChange={(e) => mudar((x) => { x.controle.proximaRevisao = e.target.value; return x; })} />
          </div>
        </div>
        <label className="aud-doc-check">
          <input type="checkbox" checked={novaVersao} onChange={(e) => setNovaVersao(e.target.checked)} />
          Registrar como nova versão ({String((Number.parseInt(c.versao, 10) || 0) + 1).padStart(2, '0')}, emissão hoje)
        </label>
        {novaVersao && (
          <div className="form-row">
            <label htmlFor="mc-alteracoes">O que mudou (vai para o histórico de revisões)</label>
            <input id="mc-alteracoes" value={alteracoes} maxLength={500} onChange={(e) => setAlteracoes(e.target.value)} placeholder="Ex.: Revisão do texto da metodologia" />
          </div>
        )}
        <p className="muted aud-docs-dica">Correções sem nova versão não entram no histórico. Pela Norma Zero, mudança de conteúdo pede nova versão.</p>
      </section>

      <section className="card aud-doc-secao">
        <h3>Preenchimento padrão</h3>
        <div className="aud-doc-grade">
          {[['responsavel', 'Profissional responsável pelo setor'], ['direcao', 'Direção vinculada'], ['email', 'E-mail do setor']].map(([campo, rotulo]) => (
            <div className="form-row" key={campo}>
              <label htmlFor={`mi-${campo}`}>{rotulo}</label>
              <input id={`mi-${campo}`} value={m.identificacao[campo]} maxLength={120} onChange={(e) => mudar((x) => { x.identificacao[campo] = e.target.value; return x; })} />
            </div>
          ))}
          <div className="form-row">
            <label htmlFor="mi-avaliador">Avaliador nas não conformidades</label>
            <input id="mi-avaliador" value={m.avaliador} maxLength={200} onChange={(e) => mudar((x) => { x.avaliador = e.target.value; return x; })} />
          </div>
        </div>
        <p className="muted aud-doc-nota-assinaturas">
          Assinaturas: elaboração (o auditor que assina e envia), revisão (o revisor do setor) e aprovação (a direção) são
          dadas no sistema, com a senha de cada um. Nome, cargo e registro no conselho saem do cadastro de Usuários; quem é
          quem fica em Auditorias → <Link to="/auditorias/responsaveis">Responsáveis e assinaturas</Link>.
        </p>
      </section>

      <section className="card aud-doc-secao aud-variaveis">
        <h3>Variáveis</h3>
        <p className="muted">Escritas entre chaves nos textos, são trocadas pelos dados do período quando o relatório é gerado.</p>
        <dl>
          {dados.variaveis.map((v) => <div key={v.nome}><dt><code>{`{${v.nome}}`}</code></dt><dd>{v.descricao}</dd></div>)}
        </dl>
      </section>

      {m.secoes.map((s) => {
        const tipo = tipoDaSecao(s.id);
        return (
          <section key={s.id} className="card aud-doc-secao">
            <div className="aud-doc-secao-titulo">
              <span className="aud-doc-numero">{nivelDaSecao(s.id) === 2 ? '·' : '§'}</span>
              <input aria-label="Título da seção" value={s.titulo} maxLength={200} onChange={(e) => mudar((x) => { x.secoes.find((y) => y.id === s.id).titulo = e.target.value; return x; })} />
            </div>
            {tipo === 'texto' && (
              <>
                <AreaTexto value={s.texto} aria-label={s.titulo} linhasMin={4} onChange={(v) => mudar((x) => { x.secoes.find((y) => y.id === s.id).texto = v; return x; })} />
                <DicaMarcacao />
              </>
            )}
            {tipo === 'dados' && <p className="muted">Quadro de identificação: setor, responsável, direção, e-mail, competência, ano, período e número do relatório.</p>}
            {tipo === 'analise' && (
              <>
                <label className="aud-rel-rotulo" htmlFor="ma-intro">Introdução da análise</label>
                <AreaTexto id="ma-intro" value={m.analise.intro} linhasMin={2} onChange={(v) => mudar((x) => { x.analise.intro = v; return x; })} />
                <label className="aud-doc-check">
                  <input type="checkbox" checked={m.analise.tabelas} onChange={(e) => mudar((x) => { x.analise.tabelas = e.target.checked; return x; })} />
                  Incluir os quadros de conformidade por seção e das auditorias do período
                </label>
                <p className="muted">As não conformidades vêm das auditorias concluídas no período, uma por item, com avaliador, descrição primária e recomendação.</p>
                <label className="aud-rel-rotulo" htmlFor="ma-nota">Nota ao fim da análise</label>
                <AreaTexto id="ma-nota" value={m.analise.nota} linhasMin={1} onChange={(v) => mudar((x) => { x.analise.nota = v; return x; })} />
              </>
            )}
          </section>
        );
      })}

      <AchadosPadrao itens={dados.itens ?? []} achados={m.achados ?? {}}
        onChange={(chave, achado) => mudar((x) => {
          x.achados = { ...(x.achados ?? {}) };
          if (achado) x.achados[chave] = achado; else delete x.achados[chave];
          return x;
        })} />

      <section className="card aud-doc-secao">
        <h3><History size={16} /> Histórico de revisões</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Versão</th><th>Data</th><th>Itens alterados</th><th>Responsável</th></tr></thead>
            <tbody>
              {(m.historico ?? []).map((h, i) => (
                <tr key={i}><td>{h.versao}</td><td>{formatarData(h.data)}</td><td>{h.alteracoes}</td><td>{h.por ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </form>
  );
}
