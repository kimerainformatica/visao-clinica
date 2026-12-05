import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, FileOutput, FileSpreadsheet, Info, Loader2, ShieldOff, Trash2, Upload } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarMes, formatarNumero, nomeProprio } from '../../components/labels.js';

const VALIDADE_MIN = 30;

const EXTRACOES = [
  { id: 'organizado', label: 'Arquivo organizado', dica: 'As linhas com os filtros abaixo (profissional, dia, tipo, busca), como na aba “Arquivo por profissional”' },
  { id: 'completo', label: 'Arquivo completo', dica: 'Todas as linhas, com todas as situações (as não confirmadas em amarelo)' },
  { id: 'so_consulta', label: 'Linhas dos dias só consulta', dica: 'Só as linhas dos dias em que o profissional teve consulta/retorno e nenhum procedimento' },
  { id: 'resumo_dias', label: 'Lista dos dias só consulta', dica: 'Uma linha por profissional e dia só consulta' },
  { id: 'resumo_profissionais', label: 'Resumo por profissional', dica: 'Totais do mês, uma linha por profissional' },
];
const COM_LINHAS = ['organizado', 'completo', 'so_consulta'];
const DIVISOES = [['profissional', 'Profissional'], ['dia', 'Dia'], ['tipo', 'Tipo de linha']];
const DIA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (iso) => DIA_SEMANA[new Date(`${iso}T12:00:00`).getDay()];

function Segmentado({ rotulo, valor, opcoes, onChange }) {
  return (
    <div className="filtros-endo-grupo">
      <span className="filtros-endo-rotulo">{rotulo}</span>
      <div className="segmented" role="group" aria-label={rotulo}>
        {opcoes.map(([id, label, dica]) => (
          <button key={id} type="button" title={dica} className={valor === id ? 'active' : ''} onClick={() => onChange(id)}>{label}</button>
        ))}
      </div>
    </div>
  );
}

/** File name sent by the server (Content-Disposition), UTF-8 form first. */
function nomeDoArquivo(cabecalho) {
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(cabecalho ?? '');
  if (utf8) return decodeURIComponent(utf8[1]);
  return /filename="([^"]+)"/i.exec(cabecalho ?? '')?.[1] ?? 'faturamento-avulso.xlsx';
}

/** Downloads through fetch so an expired file shows a message instead of saving an error page. */
async function baixar(url) {
  const res = await fetch(url);
  if (!res.ok) {
    let msg = `Erro ${res.status}`;
    try { msg = (await res.json()).erro || msg; } catch { /* sem corpo JSON */ }
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  const blob = await res.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = nomeDoArquivo(res.headers.get('Content-Disposition'));
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/**
 * Exportação avulsa: a SISREG agendamentos file (another unit's, for example)
 * read only to extract it with the same models as the stored competências.
 * The server keeps it in memory for a while and never writes it to the
 * database; leaving this page discards it.
 */
export default function ExportacaoAvulsa() {
  const toast = useToast();
  const inputRef = useRef(null);
  const [unidade, setUnidade] = useState('');
  const [escolhido, setEscolhido] = useState(null);
  const [arrastando, setArrastando] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [avulso, setAvulso] = useState(null);
  const [expiraEm, setExpiraEm] = useState(null);
  const [baixando, setBaixando] = useState(null);

  // Filters of the extraction.
  const [tipo, setTipo] = useState('organizado');
  const [cpf, setCpf] = useState('');
  const [data, setData] = useState('');
  const [situacao, setSituacao] = useState('confirmados');
  const [categoria, setCategoria] = useState('');
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState('profissional');
  const [layout, setLayout] = useState('resumido');
  const [dividir, setDividir] = useState('profissional');

  // Leaving the page (or closing the tab) discards the file on the server.
  const tokenRef = useRef(null);
  tokenRef.current = avulso?.token ?? null;
  useEffect(() => {
    const descartarAoSair = () => {
      if (!tokenRef.current) return;
      fetch(`/api/faturamento/avulso/${tokenRef.current}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    };
    window.addEventListener('pagehide', descartarAoSair);
    return () => { window.removeEventListener('pagehide', descartarAoSair); descartarAoSair(); };
  }, []);

  function escolher(lista) {
    const f = [...lista].find((x) => /\.(csv|txt)$/i.test(x.name));
    if (!f) { toast.error('Selecione o arquivo .csv exportado do SISREG.'); return; }
    setEscolhido(f);
  }

  async function ler() {
    if (!unidade.trim()) { toast.error('Informe de qual unidade é o arquivo.'); return; }
    if (!escolhido) { toast.error('Escolha o arquivo .csv do SISREG.'); return; }
    setLendo(true);
    try {
      if (avulso) await api.faturamento.avulso.descartar(avulso.token).catch(() => {});
      const r = await api.faturamento.avulso.ler(escolhido, unidade.trim());
      setAvulso(r);
      setExpiraEm(new Date(r.expiraEm));
      setCpf('');
      setData('');
      setBusca('');
      toast.success(`${formatarNumero(r.totalLinhas)} linhas lidas. Nada foi salvo no banco.`);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLendo(false);
    }
  }

  async function descartar() {
    if (avulso) await api.faturamento.avulso.descartar(avulso.token).catch(() => {});
    setAvulso(null);
    setEscolhido(null);
    toast.success('Arquivo descartado.');
  }

  async function exportar(formato) {
    const params = {
      tipo,
      cpf: cpf || undefined,
      data: data || undefined,
      situacao: tipo === 'completo' ? 'todas' : situacao,
      ...(tipo === 'organizado' ? { categoria: categoria || undefined, busca: busca.trim() || undefined, ordem, layout } : {}),
      ...(COM_LINHAS.includes(tipo) ? { dividir } : {}),
      formato,
    };
    setBaixando(formato);
    try {
      await baixar(api.faturamento.avulso.urlExportacao(avulso.token, params));
      setExpiraEm(new Date(Date.now() + VALIDADE_MIN * 60000));
    } catch (e) {
      toast.error(e.message);
      if (e.status === 404) setAvulso(null);
    } finally {
      setBaixando(null);
    }
  }

  const extracao = EXTRACOES.find((x) => x.id === tipo);
  const profissional = avulso?.profissionais.find((p) => p.cpf === cpf);

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Exportação avulsa</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Extrair o arquivo do SISREG de outra unidade, sem salvar no sistema</div>
        </div>
      </div>

      <div className="card">
        <div className="info-box">
          <ShieldOff size={15} />
          <span>
            O arquivo é lido <strong>só para gerar a planilha</strong>, com os mesmos modelos de extração do Faturamento.
            Ele <strong>não é gravado no banco de dados</strong>, não aparece no painel e não substitui a competência desta unidade.
            Fica na memória do servidor por {VALIDADE_MIN} minutos sem uso e é descartado ao sair desta página ou ao clicar em “Descartar”.
          </span>
        </div>

        <div className="form-row">
          <label htmlFor="avulso-unidade" className="field-required">Unidade do arquivo</label>
          <input id="avulso-unidade" type="text" maxLength={120} placeholder="Nome da unidade (sai no cabeçalho da planilha)"
            value={unidade} onChange={(e) => setUnidade(e.target.value)} />
        </div>
        <div
          className={`dropzone${arrastando ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); escolher(e.dataTransfer.files); }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        >
          <Upload size={22} />
          {escolhido
            ? <div><strong>{escolhido.name}</strong> · {(escolhido.size / 1024 / 1024).toFixed(1)} MB <span className="muted">(clique para trocar)</span></div>
            : <div><strong>Arraste o arquivo .csv aqui</strong> ou clique para escolher</div>}
          <input ref={inputRef} type="file" accept=".csv,.txt" hidden onChange={(e) => { escolher(e.target.files); e.target.value = ''; }} />
        </div>
        <div className="avulso-acoes">
          <button onClick={ler} disabled={lendo || !escolhido || !unidade.trim()}>
            {lendo ? <Loader2 size={14} className="girando" /> : <FileOutput size={14} />} {lendo ? 'Lendo…' : avulso ? 'Ler este arquivo no lugar' : 'Ler arquivo'}
          </button>
          <span className="muted" style={{ fontSize: 12 }}>A mesma exportação de agendamentos da unidade executante usada em “Arquivos do mês”.</span>
        </div>
      </div>

      {avulso && (
        <>
          <div className="card">
            <div className="avulso-topo">
              <div>
                <div className="card-title" style={{ margin: 0 }}><FileSpreadsheet size={15} /> {avulso.unidade.nome}</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2, overflowWrap: 'anywhere' }}>{avulso.arquivo}</div>
              </div>
              <button className="secondary" onClick={descartar}><Trash2 size={14} /> Descartar</button>
            </div>
            <div className="detection-strip" style={{ marginTop: 10, marginBottom: 0 }}>
              <span className="chip">Competência {formatarMes(avulso.competencia)}</span>
              <span className="chip">{formatarData(avulso.periodo.inicio)} a {formatarData(avulso.periodo.fim)}</span>
              <span className="chip">{formatarNumero(avulso.totalLinhas)} linhas ({formatarNumero(avulso.confirmadas)} confirmadas)</span>
              <span className="chip">{formatarNumero(avulso.profissionais.length)} profissionais</span>
              <span className="chip">{formatarNumero(avulso.pacientes)} pacientes</span>
              <span className="chip">{avulso.codificacao}</span>
              {avulso.totalErros > 0 && (
                <span className="tag aviso" title={avulso.erros.map((e) => `Linha ${e.linha}: ${e.motivo}`).join('\n')}>
                  <AlertTriangle size={11} /> {formatarNumero(avulso.totalErros)} linha(s) ignorada(s)
                </span>
              )}
              <span className="tag"><ShieldOff size={11} /> não salvo{expiraEm ? ` · disponível até ${expiraEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} sem uso` : ''}</span>
            </div>
          </div>

          <div className="card">
            <div className="card-title"><Download size={15} /> Extrair</div>

            <div className="avulso-filtros">
              <Segmentado rotulo="O que extrair" valor={tipo} onChange={setTipo} opcoes={EXTRACOES.map((x) => [x.id, x.label, x.dica])} />
            </div>
            <p className="muted avulso-dica">{extracao.dica}.</p>

            <div className="avulso-filtros">
              <div className="filtros-endo-grupo">
                <label className="filtros-endo-rotulo" htmlFor="avulso-prof">Profissional</label>
                <select id="avulso-prof" value={cpf} onChange={(e) => setCpf(e.target.value)}>
                  <option value="">Todos os profissionais ({formatarNumero(avulso.profissionais.length)})</option>
                  {avulso.profissionais.map((p) => <option key={p.cpf} value={p.cpf}>{nomeProprio(p.nome)} · {formatarNumero(p.linhas)} linhas</option>)}
                </select>
              </div>
              <div className="filtros-endo-grupo">
                <label className="filtros-endo-rotulo" htmlFor="avulso-dia">Dia</label>
                <select id="avulso-dia" value={data} onChange={(e) => setData(e.target.value)}>
                  <option value="">Mês inteiro</option>
                  {avulso.dias.map((d) => <option key={d.data} value={d.data}>{formatarData(d.data)} ({diaSemana(d.data)}) · {formatarNumero(d.linhas)} linhas</option>)}
                </select>
              </div>
              {tipo !== 'completo' && (
                <Segmentado rotulo="Situação" valor={situacao} onChange={setSituacao}
                  opcoes={[['confirmados', 'Só confirmados'], ['todas', 'Todas (com pendentes)']]} />
              )}
            </div>

            {tipo === 'organizado' && (
              <div className="avulso-filtros">
                <Segmentado rotulo="Tipo de linha" valor={categoria} onChange={setCategoria}
                  opcoes={[['', 'Todos'], ['consulta', 'Consultas e retornos'], ['procedimento', 'Procedimentos']]} />
                <div className="filtros-endo-grupo">
                  <label className="filtros-endo-rotulo" htmlFor="avulso-busca">Busca</label>
                  <input id="avulso-busca" type="search" placeholder="Paciente, CNS, solicitação, código…" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </div>
                <Segmentado rotulo="Ordem" valor={ordem} onChange={setOrdem} opcoes={[['profissional', 'Por profissional'], ['original', 'Do arquivo']]} />
                <Segmentado rotulo="Colunas" valor={layout} onChange={setLayout}
                  opcoes={[['resumido', 'Resumido', 'Data, paciente, CNS, SIGTAP e procedimento'], ['completo', 'Layout completo', 'Todas as colunas do SISREG']]} />
              </div>
            )}

            {COM_LINHAS.includes(tipo) && (
              <div className="avulso-filtros">
                <Segmentado rotulo="Abas por" valor={dividir} onChange={setDividir} opcoes={DIVISOES} />
              </div>
            )}

            <div className="avulso-acoes">
              <button onClick={() => exportar('xlsx')} disabled={!!baixando}>
                {baixando === 'xlsx' ? <Loader2 size={14} className="girando" /> : <FileSpreadsheet size={14} />} Baixar planilha Excel
              </button>
              <button className="ghost" onClick={() => exportar('csv')} disabled={!!baixando} title="Mesmo recorte, no layout original do SISREG">
                {baixando === 'csv' ? <Loader2 size={14} className="girando" /> : <Download size={14} />} CSV original
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                <Info size={12} style={{ verticalAlign: '-2px' }} /> {profissional ? nomeProprio(profissional.nome) : 'Todos os profissionais'} · {data ? formatarData(data) : `mês de ${formatarMes(avulso.competencia)}`}
                {tipo === 'completo' ? ' · todas as situações' : situacao === 'todas' ? ' · com pendentes' : ' · só confirmados'}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
