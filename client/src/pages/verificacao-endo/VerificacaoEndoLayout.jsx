import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, LayoutDashboard, Stethoscope, Users, X } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import CaminhoEndoDrawer from '../../components/CaminhoEndoDrawer.jsx';
import { formatarData, formatarMes, limitesMes } from '../../components/labels.js';
import VisaoGeral from './VisaoGeral.jsx';
import PorDentista from './PorDentista.jsx';
import PacientesEndo from './PacientesEndo.jsx';

const PRAZOS = [30, 60, 90, 120];

function ComoCalculamos({ prazo, onFechar }) {
  return (
    <div className="card regras-endo">
      <div className="card-title" style={{ justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><BookOpen size={15} /> Como calculamos</span>
        <button className="ghost icon-btn" onClick={onFechar} aria-label="Fechar"><X size={14} /></button>
      </div>
      <ul>
        <li><b>Episódio</b>: o SISREG não informa o dente, então cada <b>abertura na Endo</b> (acesso à polpa e medicação, SIGTAP 03.07.02.001-0, ou pulpotomia, 03.07.02.007-0) inicia um episódio do paciente, que dura até o canal ser fechado. Se o primeiro registro nos dados já é um curativo ou o fechamento (abertura antes dos meses importados ou sessão única), o episódio começa nele e aparece como “sem abertura registrada”.</li>
        <li><b>Canal fechado na Endo</b>: tratamento endodôntico uni, bi ou trirradicular (03.07.02.004-5, 005-3, 006-1) ou retratamento (03.07.02.008-8, 009-6, 010-0) confirmado.</li>
        <li><b>Fechou na Dentística</b>: restauração ou capeamento pulpar (subgrupo SIGTAP 03.07.01) confirmado na Dentística antes de o canal ser fechado na Endo. Ajuste oclusal, orientação de higiene e consultas não contam.</li>
        <li><b>Alvo da verificação</b>: fechou na Dentística <b>até {prazo} dias</b> depois da abertura, sem o canal fechado e <b>sem voltar nem ter retorno marcado na Endo</b>.</li>
        <li><b>Em andamento</b>: sem fechamento, mas com visita na Endo há menos de {prazo} dias da data de referência ou com retorno marcado. <b>Sem fechamento</b>: nenhum dos dois.</li>
        <li><b>Taxas por dentista</b> são calculadas sobre os episódios <b>decididos</b> (todos menos os em andamento), para quem abriu muitos canais recentemente não parecer pior só porque os casos ainda não terminaram. Dentistas com menos de 30 casos decididos aparecem com o aviso “poucos casos”.</li>
        <li><b>Tempo e sessões até fechar</b> contam só episódios com a abertura registrada. <b>Sessões</b> são dias com consulta ou procedimento confirmado na Endo dentro do episódio.</li>
        <li>Só os meses importados são vistos. Um paciente que restaurou nos últimos dias dos dados pode ainda voltar à Endo, e o painel do paciente avisa quando há menos de 30 dias de dados depois da Dentística.</li>
      </ul>
    </div>
  );
}

/**
 * Endo × Dentística cross-check: header, global filters (in the URL so every
 * tab and every shared link keeps them) and three analysis tabs.
 */
export default function VerificacaoEndoLayout() {
  const toast = useToast();
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [regras, setRegras] = useState(false);
  const [paciente, setPaciente] = useState(null);

  const prazo = PRAZOS.includes(Number(sp.get('prazo'))) ? Number(sp.get('prazo')) : 90;
  const mes = sp.get('mes') ?? '';
  const somenteAbertura = sp.get('abertura') === '1';

  const definir = useCallback((mudancas) => {
    setSp((atual) => {
      const novo = new URLSearchParams(atual);
      for (const [k, v] of Object.entries(mudancas)) {
        if (v === '' || v == null || v === false) novo.delete(k);
        else novo.set(k, v === true ? '1' : String(v));
      }
      return novo;
    }, { replace: true });
  }, [setSp]);

  const params = useMemo(() => ({
    prazo,
    ...(mes ? limitesMes(mes) : {}),
    somente_abertura: somenteAbertura ? 'true' : '',
  }), [prazo, mes, somenteAbertura]);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    api.verificacoes.endoPainel(params)
      .then((d) => ativo && setDados(d))
      .catch((e) => toast.error(e.message))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [params]);

  const abas = [
    { to: '', label: 'Visão geral', icon: LayoutDashboard, end: true },
    { to: 'dentistas', label: 'Por dentista', icon: Stethoscope },
    { to: 'pacientes', label: 'Pacientes', icon: Users },
  ];
  // Global filters travel with the tab links; tab-specific ones are dropped.
  const buscaGlobal = (() => {
    const g = new URLSearchParams();
    for (const k of ['prazo', 'mes', 'abertura']) if (sp.get(k)) g.set(k, sp.get(k));
    const s = g.toString();
    return s ? `?${s}` : '';
  })();
  /** Opens another tab keeping the global filters, plus tab-specific ones. */
  const irPara = useCallback((aba, extras = {}) => {
    const q = new URLSearchParams(buscaGlobal);
    for (const [k, v] of Object.entries(extras)) if (v !== '' && v != null) q.set(k, String(v));
    navigate({ pathname: aba, search: q.toString() ? `?${q}` : '' });
    window.scrollTo({ top: 0 });
  }, [buscaGlobal, navigate]);
  const props = { dados, params, prazo, sp, definir, irPara, abrirPaciente: setPaciente, carregando };

  return (
    <div>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Verificação Endodontia × Dentística</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Caminho dos canais da abertura ao fechamento{dados ? ` · SISREG de ${formatarData(dados.dadosDesde)} a ${formatarData(dados.referencia)}` : ''}
          </div>
        </div>
        <button className="secondary" onClick={() => setRegras((v) => !v)} aria-expanded={regras}><BookOpen size={14} /> Como calculamos</button>
      </div>

      {regras && <ComoCalculamos prazo={prazo} onFechar={() => setRegras(false)} />}

      <div className="filtros-endo">
        <div className="filtros-endo-grupo">
          <span className="filtros-endo-rotulo">Prazo p/ Dentística</span>
          <div className="segmented" role="group" aria-label="Prazo em dias">
            {PRAZOS.map((p) => (
              <button key={p} type="button" className={prazo === p ? 'active' : ''} onClick={() => definir({ prazo: p === 90 ? '' : p })}>{p} d</button>
            ))}
          </div>
        </div>
        <div className="filtros-endo-grupo">
          <span className="filtros-endo-rotulo">Mês da abertura</span>
          <div className="segmented" role="group" aria-label="Mês da abertura">
            {dados?.mesesDisponiveis.map((m) => (
              <button key={m} type="button" className={mes === m ? 'active' : ''} onClick={() => definir({ mes: m })}>{formatarMes(m)}</button>
            ))}
            <button type="button" className={!mes ? 'active' : ''} onClick={() => definir({ mes: '' })}>Tudo</button>
          </div>
        </div>
        <label className="check-inline">
          <input type="checkbox" checked={somenteAbertura} onChange={(e) => definir({ abertura: e.target.checked })} />
          Só com abertura registrada
        </label>
        {carregando && dados && <span className="muted" style={{ fontSize: 12 }}>atualizando…</span>}
      </div>

      <nav className="tabs" aria-label="Análises">
        {abas.map((a) => (
          <NavLink key={a.label} to={{ pathname: a.to, search: buscaGlobal }} end={a.end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <a.icon size={14} /> {a.label}
          </NavLink>
        ))}
      </nav>

      {!dados ? <div className="card"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div> : (
        <div style={{ opacity: carregando ? 0.6 : 1, transition: 'opacity 0.15s' }}>
          <Routes>
            <Route index element={<VisaoGeral {...props} />} />
            <Route path="dentistas" element={<PorDentista {...props} />} />
            <Route path="pacientes" element={<PacientesEndo {...props} />} />
            <Route path="*" element={<Navigate to="" replace />} />
          </Routes>
        </div>
      )}

      {paciente && <CaminhoEndoDrawer pacienteId={paciente} prazo={prazo} onFechar={() => setPaciente(null)} />}
    </div>
  );
}
