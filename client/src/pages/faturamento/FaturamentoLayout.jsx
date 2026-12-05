import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarData, formatarMes } from '../../components/labels.js';
import { ComoCalculamos } from './comum.jsx';
import PainelMes from './PainelMes.jsx';
import FichaProfissional from './FichaProfissional.jsx';
import ArquivosFaturamento from './ArquivosFaturamento.jsx';
import CorretorBpa from './CorretorBpa.jsx';
import LinhasArquivo from './LinhasArquivo.jsx';
import ExportacaoAvulsa from './ExportacaoAvulsa.jsx';

const CHAVE_COMPETENCIA = 'faturamento.competencia';
const CHAVE_SITUACAO = 'faturamento.situacao';

function lerPreferencia(chave) {
  try { return localStorage.getItem(chave); } catch { return null; }
}
function gravarPreferencia(chave, valor) {
  try { localStorage.setItem(chave, valor); } catch { /* sem armazenamento: só não lembra */ }
}

const TITULOS = {
  '': ['Painel do mês', 'Atendimentos por profissional e dias só com consulta'],
  profissional: ['Ficha do profissional', 'Dia a dia do profissional na competência'],
  linhas: ['Arquivo por profissional', 'As linhas do arquivo do SISREG no layout completo, organizadas por profissional'],
};

/** Addresses of the former separate pages, now views of the panel. */
function RedirecionarAntigo({ visao }) {
  const [sp] = useSearchParams();
  const cpf = sp.get('cpf');
  if (cpf) return <Navigate to={`/faturamento/profissional/${cpf}`} replace />;
  const destino = new URLSearchParams({ visao });
  if (sp.get('data')) destino.set('data', sp.get('data'));
  return <Navigate to={`/faturamento?${destino}`} replace />;
}

/**
 * Faturamento Clínico: the competência (one stored SISREG file per month) and
 * the situação filter are chosen here and shared by every page of the module.
 */
export default function FaturamentoLayout() {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [arquivos, setArquivos] = useState(null);
  const [competencia, setCompetencia] = useState(() => lerPreferencia(CHAVE_COMPETENCIA));
  const [situacao, setSituacao] = useState(() => (lerPreferencia(CHAVE_SITUACAO) === 'todas' ? 'todas' : 'confirmados'));
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [regras, setRegras] = useState(false);

  const carregarArquivos = useCallback(() => api.faturamento.arquivos()
    .then((lista) => { setArquivos(lista); return lista; })
    .catch((e) => { toast.error(e.message); setArquivos([]); return []; }), [toast]);
  useEffect(() => { carregarArquivos(); }, [carregarArquivos]);

  const arquivo = arquivos?.find((a) => a.competencia === competencia) ?? arquivos?.[0] ?? null;

  useEffect(() => {
    if (!arquivo) { setDados(null); return undefined; }
    let ativo = true;
    setCarregando(true);
    api.faturamento.painel(arquivo.id, { situacao })
      .then((d) => ativo && setDados(d))
      .catch((e) => ativo && toast.error(e.message))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [arquivo?.id, situacao]);

  function escolherCompetencia(c) {
    setCompetencia(c);
    gravarPreferencia(CHAVE_COMPETENCIA, c);
  }
  function escolherSituacao(s) {
    setSituacao(s);
    gravarPreferencia(CHAVE_SITUACAO, s);
  }

  const sub = location.pathname.replace(/^\/faturamento\/?/, '').split('/')[0];
  const ehArquivos = sub === 'arquivos';
  const [titulo, subtitulo] = TITULOS[sub] ?? TITULOS[''];

  const aoEnviar = useCallback(async (resultado) => {
    await carregarArquivos();
    if (resultado?.competencia) escolherCompetencia(resultado.competencia);
  }, [carregarArquivos]);

  // The BPA corrector works on the BPA export, not on a SISREG competência.
  if (sub === 'bpa') {
    return <Routes><Route path="bpa" element={<CorretorBpa />} /></Routes>;
  }
  // Nor does the export-only file: another unit's file, never stored.
  if (sub === 'avulso') {
    return <Routes><Route path="avulso" element={<ExportacaoAvulsa />} /></Routes>;
  }

  if (ehArquivos) {
    return (
      <Routes>
        <Route path="arquivos" element={(
          <ArquivosFaturamento arquivos={arquivos} competenciaAtual={arquivo?.competencia} onEnviado={aoEnviar} onRemovido={carregarArquivos}
            onAbrir={(c) => { escolherCompetencia(c); navigate('/faturamento'); }} />
        )} />
      </Routes>
    );
  }

  const props = { dados, arquivo, situacao, carregando };

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>{titulo}</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {subtitulo}{arquivo ? ` · ${arquivo.arquivo} (${formatarData(arquivo.periodo_inicio)} a ${formatarData(arquivo.periodo_fim)})` : ''}
          </div>
        </div>
        <button className="secondary" onClick={() => setRegras((v) => !v)} aria-expanded={regras}><BookOpen size={14} /> Como calculamos</button>
      </div>

      {regras && <ComoCalculamos onFechar={() => setRegras(false)} />}

      {arquivos && arquivos.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <FileSpreadsheet size={34} />
            <strong>Nenhum arquivo de faturamento enviado</strong>
            <span>Envie a exportação de agendamentos do SISREG do mês para montar os atendimentos por profissional.</span>
            <Link className="button" to="/faturamento/arquivos" style={{ marginTop: 6 }}><Upload size={14} /> Enviar arquivo</Link>
          </div>
        </div>
      ) : (
        <>
          <div className="filtros-endo">
            <div className="filtros-endo-grupo">
              <span className="filtros-endo-rotulo">Competência</span>
              <div className="segmented" role="group" aria-label="Competência">
                {(arquivos ?? []).slice(0, 12).map((a) => (
                  <button key={a.id} type="button" className={arquivo?.id === a.id ? 'active' : ''} onClick={() => escolherCompetencia(a.competencia)}>{formatarMes(a.competencia)}</button>
                ))}
              </div>
            </div>
            <div className="filtros-endo-grupo">
              <span className="filtros-endo-rotulo">Situação</span>
              <div className="segmented" role="group" aria-label="Situação das linhas consideradas">
                <button type="button" className={situacao === 'confirmados' ? 'active' : ''} onClick={() => escolherSituacao('confirmados')}>Só confirmados</button>
                <button type="button" className={situacao === 'todas' ? 'active' : ''} onClick={() => escolherSituacao('todas')}>Todas (com pendentes)</button>
              </div>
            </div>
            {carregando && dados && <span className="muted" style={{ fontSize: 12 }}>atualizando…</span>}
          </div>

          {!dados ? <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div> : (
            <div style={{ opacity: carregando ? 0.6 : 1, transition: 'opacity 0.15s' }}>
              <Routes>
                <Route index element={<PainelMes {...props} />} />
                <Route path="profissional/:cpf" element={<FichaProfissional {...props} />} />
                <Route path="linhas" element={<LinhasArquivo {...props} />} />
                <Route path="profissionais" element={<RedirecionarAntigo visao="profissionais" />} />
                <Route path="so-consulta" element={<RedirecionarAntigo visao="alertas" />} />
                <Route path="*" element={<Navigate to="/faturamento" replace />} />
              </Routes>
            </div>
          )}
        </>
      )}
    </div>
  );
}
