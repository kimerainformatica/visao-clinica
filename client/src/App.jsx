import { Component, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Upload, Settings, Menu, Smile, LogOut, UserCog, Stethoscope, GitMerge, LayoutDashboard, FileSpreadsheet, KeyRound, AlertTriangle, Wrench, Rows3, Users, FileBarChart, FileOutput, FileText, FilePen } from 'lucide-react';
import EscolhaModulo from './pages/EscolhaModulo.jsx';
// Each module is downloaded only when opened: someone who uses only the audits
// does not wait for the clinical and billing screens on a slow network.
// A tab opened before a system update asks for files that no longer exist:
// the page reloads once to get the new version.
function carregarModulo(importar) {
  return lazy(() => importar().then((m) => {
    try { sessionStorage.removeItem('recarregouModulo'); } catch { /* private mode */ }
    return m;
  }, (erro) => {
    let jaRecarregou = true;
    try { jaRecarregou = sessionStorage.getItem('recarregouModulo') === '1'; sessionStorage.setItem('recarregouModulo', '1'); } catch { /* private mode */ }
    if (!jaRecarregou) window.location.reload();
    throw erro;
  }));
}
const EspecialidadeLayout = carregarModulo(() => import('./pages/especialidade/EspecialidadeLayout.jsx'));
const VerificacaoEndoLayout = carregarModulo(() => import('./pages/verificacao-endo/VerificacaoEndoLayout.jsx'));
const FaturamentoLayout = carregarModulo(() => import('./pages/faturamento/FaturamentoLayout.jsx'));
const AuditoriasLayout = carregarModulo(() => import('./pages/auditorias/AuditoriasLayout.jsx'));
const Importacao = carregarModulo(() => import('./pages/Importacao.jsx'));
const Configuracoes = carregarModulo(() => import('./pages/Configuracoes.jsx'));
const Usuarios = carregarModulo(() => import('./pages/Usuarios.jsx'));

/**
 * An error while drawing a screen would blank the whole app: the error stays in
 * this screen, with a way back. Changing page clears it.
 */
class ProtecaoDeTela extends Component {
  constructor(props) {
    super(props);
    this.state = { erro: null };
  }

  static getDerivedStateFromError(erro) {
    return { erro };
  }

  componentDidCatch(erro, info) {
    console.error('Erro ao desenhar a tela:', erro, info?.componentStack);
  }

  componentDidUpdate(anteriores) {
    if (this.state.erro && anteriores.chave !== this.props.chave) this.setState({ erro: null });
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div className="card" role="alert">
        <div className="empty-state">
          <AlertTriangle size={30} />
          <strong>Não foi possível abrir esta tela</strong>
          <span>{String(this.state.erro?.message ?? this.state.erro)}</span>
          <button type="button" onClick={() => window.location.reload()}>Recarregar</button>
        </div>
      </div>
    );
  }
}

const CARREGANDO_MODULO = <div className="card" aria-busy="true"><span className="skeleton skeleton-line" style={{ width: '40%' }} /></div>;
import Login from './pages/Login.jsx';
import { useAuth } from './components/AuthContext.jsx';
import TemaSeletor from './components/TemaSeletor.jsx';
import { NomeUnidade } from './components/Unidade.jsx';
import logo from './assets/acqua-logo.svg';
import { api } from './api.js';
import { moduloDaRota, resolverModulo } from './modulos.js';

const ICONE_ESPECIALIDADE = { ortodontia: Smile };

const CHAVE_MODULO = 'kimera.modulo';

function lerModuloSalvo() {
  try { return sessionStorage.getItem(CHAVE_MODULO); } catch { return null; }
}

function iniciais(nome) {
  const partes = String(nome).trim().split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : partes[0]?.[1] ?? '')).toUpperCase();
}

export default function App() {
  const { usuario, carregando, logout } = useAuth();
  const [menuAberto, setMenuAberto] = useState(false);
  const [especialidades, setEspecialidades] = useState(null);
  const location = useLocation();

  useEffect(() => setMenuAberto(false), [location.pathname]);

  const temClinica = Boolean(usuario?.modulos?.includes('clinica'));
  const temFaturamento = Boolean(usuario?.modulos?.includes('faturamento'));
  const temAuditorias = Boolean(usuario?.modulos?.includes('auditorias'));

  // Shared pages (Usuários, Minha conta) keep the module the user came from.
  const daRota = moduloDaRota(location.pathname);
  const [ultimoModulo, setUltimoModulo] = useState(() => lerModuloSalvo());
  useEffect(() => {
    if (!daRota) return;
    setUltimoModulo(daRota);
    try { sessionStorage.setItem(CHAVE_MODULO, daRota); } catch { /* private mode */ }
  }, [daRota]);

  // Specialties belong to Visão Clínica: a billing-only user never asks for them.
  const carregarEspecialidades = useCallback(() => {
    if (!temClinica) { setEspecialidades([]); return; }
    api.especialidades.listar().then(setEspecialidades).catch(() => setEspecialidades([]));
  }, [temClinica]);
  useEffect(() => { if (usuario) carregarEspecialidades(); }, [usuario, carregarEspecialidades]);

  // Audit reports waiting for this user's review or approval (menu counter, as in the Planner de Ofícios).
  const [paraAssinar, setParaAssinar] = useState(0);
  useEffect(() => {
    if (!temAuditorias || !location.pathname.startsWith('/auditorias')) return undefined;
    const contar = () => api.auditorias.documentos.paraAssinar().then((d) => setParaAssinar(d.total)).catch(() => {});
    contar();
    // The report editor announces a signature or a return, so the counter does not wait for the next page.
    window.addEventListener('auditorias:assinaturas', contar);
    return () => window.removeEventListener('auditorias:assinaturas', contar);
  }, [temAuditorias, location.pathname]);

  if (carregando) return <div style={{ minHeight: '100vh', background: 'var(--page)' }} />;
  if (!usuario) return <Login />;

  const visiveis = (especialidades ?? []).filter((e) => e.visivel);
  const admin = usuario.papel === 'admin';
  // Separate modules: Visão Clínica (patients' follow-up), Faturamento Clínico
  // (billing check of each month's file) and Auditorias (sector checklists).
  // Each user is enabled per module; the master (admin) has all of them. Only
  // users and "Minha conta" are shared.
  const variosModulos = (usuario.modulos?.length ?? 0) > 1;
  const modulo = resolverModulo(usuario.modulos, location.pathname, ultimoModulo);
  const noInicio = location.pathname === '/' && variosModulos;
  const inicioClinica = visiveis[0] ? `/e/${visiveis[0].slug}` : '/importar';
  const INICIO = { clinica: inicioClinica, faturamento: '/faturamento', auditorias: '/auditorias' };
  const NOME = { clinica: 'Visão Clínica', faturamento: 'Faturamento Clínico', auditorias: 'Auditorias' };
  const CURTO = { clinica: 'Clínica', faturamento: 'Faturamento', auditorias: 'Auditorias' };
  const inicioModulo = variosModulos ? '/' : INICIO[modulo];
  const linkUsuarios = admin ? [{ to: '/usuarios', label: 'Usuários', icon: UserCog }] : [];
  const links = modulo === 'clinica'
    ? [{ to: '/importar', label: 'Importar SISREG', icon: Upload }, ...linkUsuarios, { to: '/configuracoes', label: 'Configurações', icon: Settings }]
    : [...linkUsuarios, { to: '/conta', label: 'Minha conta', icon: KeyRound }];
  const linksAuditorias = [
    // The form of an audit opens from the panel, so it keeps "Painel" highlighted.
    { to: '/auditorias', label: 'Painel', icon: LayoutDashboard, end: ['/auditorias/responsaveis', '/auditorias/relatorios', '/auditorias/documentos', '/auditorias/modelos-relatorio'].some((p) => location.pathname.startsWith(p)) },
    { to: '/auditorias/relatorios', label: 'Relatórios', icon: FileBarChart },
    { to: '/auditorias/documentos', label: 'Relatórios de auditoria', icon: FileText, contador: paraAssinar, dica: 'aguardando a sua assinatura' },
    ...(admin ? [
      { to: '/auditorias/modelos-relatorio', label: 'Modelos de relatório', icon: FilePen },
      { to: '/auditorias/responsaveis', label: 'Responsáveis e assinaturas', icon: Users },
    ] : []),
  ];
  // Cross-specialty checks follow the same access rule as the specialties they read.
  const verificacoes = admin || visiveis.some((e) => e.slug === 'endodontia')
    ? [{ to: '/verificacoes/endo-dentistica', label: 'Endo × Dentística', icon: GitMerge }]
    : [];
  const linksFaturamento = [
    // Map, professionals and alert days are views of the panel; a professional's
    // page opens from there, so it keeps "Painel do mês" highlighted.
    { to: '/faturamento', label: 'Painel do mês', icon: LayoutDashboard, end: !location.pathname.startsWith('/faturamento/profissional/') },
    { to: '/faturamento/linhas', label: 'Arquivo por profissional', icon: Rows3 },
    { to: '/faturamento/arquivos', label: 'Arquivos do mês', icon: FileSpreadsheet },
    { to: '/faturamento/avulso', label: 'Exportação avulsa', icon: FileOutput },
    { to: '/faturamento/bpa', label: 'Corretor BPA', icon: Wrench },
  ];
  const nomeModulo = noInicio ? 'Início' : NOME[modulo];
  const paginaAtual = noInicio ? null : modulo === 'faturamento'
    ? [...linksFaturamento].reverse().find((l) => location.pathname.startsWith(l.to)) ?? links.find((l) => location.pathname.startsWith(l.to))
    : modulo === 'auditorias'
      ? [...linksAuditorias].reverse().find((l) => location.pathname.startsWith(l.to)) ?? links.find((l) => location.pathname.startsWith(l.to))
      : [...visiveis.map((e) => ({ to: `/e/${e.slug}`, label: e.nome })), ...verificacoes, ...links].find((l) => location.pathname.startsWith(l.to));
  const navLink = ({ isActive }) => 'nav-link' + (isActive ? ' active' : '');

  return (
    <div className="app-shell">
      <div className={`sidebar-backdrop${menuAberto ? ' open' : ''}`} onClick={() => setMenuAberto(false)} />

      <aside className={`sidebar${menuAberto ? ' open' : ''}`}>
        <NavLink to={inicioModulo} className="brand" aria-label={`${nomeModulo} · Instituto ACQUA, ir para o início`}>
          <img src={logo} alt="Instituto ACQUA" className="brand-logo" />
          <span className="brand-sistema">{nomeModulo}</span>
          <NomeUnidade className="brand-unidade" />
        </NavLink>
        {variosModulos && <div className="modulo-switch" role="group" aria-label="Módulo">
          {usuario.modulos.map((m) => {
            const ativo = !noInicio && modulo === m;
            return <Link key={m} to={INICIO[m]} className={ativo ? 'active' : ''} aria-current={ativo ? 'page' : undefined} title={NOME[m]}>{CURTO[m]}</Link>;
          })}
        </div>}
        <nav>
          {!noInicio && modulo === 'auditorias' && (
            <>
              <div className="nav-grupo">Auditorias</div>
              {linksAuditorias.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} className={navLink}>
                  <l.icon size={16} /> {l.label}
                  {l.contador > 0 && <span className="nav-contador" title={`${l.contador} ${l.dica}`} aria-label={`${l.contador} ${l.dica}`}>{l.contador}</span>}
                </NavLink>
              ))}
            </>
          )}
          {!noInicio && modulo === 'faturamento' && (
            <>
              <div className="nav-grupo">Faturamento Clínico</div>
              {linksFaturamento.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} className={navLink}>
                  <l.icon size={16} /> {l.label}
                </NavLink>
              ))}
            </>
          )}
          {!noInicio && modulo === 'clinica' && <>
          <div className="nav-grupo">Especialidades</div>
          {especialidades && visiveis.length === 0 && <div className="nav-vazio">Nenhuma liberada{admin ? ' — veja Configurações' : ''}</div>}
          {visiveis.map((e) => {
            const Icone = ICONE_ESPECIALIDADE[e.slug] ?? Stethoscope;
            return (
              <NavLink key={e.slug} to={`/e/${e.slug}`} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
                <Icone size={16} /> {e.nome}
              </NavLink>
            );
          })}
          {verificacoes.length > 0 && <div className="nav-grupo">Verificações</div>}
          {verificacoes.map((l) => (
            <NavLink key={l.to} to={l.to} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              <l.icon size={16} /> {l.label}
            </NavLink>
          ))}
          </>}
          {!noInicio && <>
            <div className="nav-grupo">Sistema</div>
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} className={navLink}>
                <l.icon size={16} /> {l.label}
              </NavLink>
            ))}
          </>}
          {noInicio && <>
            <div className="nav-grupo">Sistema</div>
            {[...linkUsuarios, { to: '/conta', label: 'Minha conta', icon: KeyRound }].map((l) => (
              <NavLink key={l.to} to={l.to} className={navLink}>
                <l.icon size={16} /> {l.label}
              </NavLink>
            ))}
          </>}
        </nav>
        <div className="sidebar-footer">
          <TemaSeletor />
          <div className="usuario-box">
            <div className="avatar" aria-hidden="true">{iniciais(usuario.nome || usuario.usuario)}</div>
            <div className="usuario-info" title={usuario.usuario}>
              <b>{usuario.nome || usuario.usuario}</b>
              <small title={usuario.cargoNome ?? undefined}>
                {usuario.cargoNome ?? (admin ? 'Master · todos os módulos' : variosModulos ? `Equipe · ${usuario.modulos.length} módulos` : `Equipe · ${NOME[usuario.modulos[0]] ?? ''}`)}
              </small>
            </div>
            <button className="ghost icon-btn" onClick={logout} aria-label="Sair" title="Sair">
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div className="topbar">
          <button className="icon-btn ghost" onClick={() => setMenuAberto(true)} aria-label="Abrir menu">
            <Menu size={18} />
          </button>
          <div className="brand-mark" aria-hidden="true"><img src="/favicon.svg" alt="" /></div>
          <strong>{paginaAtual?.label ?? nomeModulo}</strong>
        </div>

        <main className="main">
          {usuario.servidorDesatualizado && (
            <div className="alerta-endo" role="alert" style={{ marginBottom: 16 }}>
              <AlertTriangle size={18} />
              <div>
                <b>O servidor está rodando uma versão anterior.</b> Feche a janela do sistema e abra de novo
                (<code>ferramentas\iniciar-sistema.bat</code>) para liberar o Faturamento Clínico e o acesso por módulo.
              </div>
            </div>
          )}
          {especialidades && (
            <ProtecaoDeTela chave={location.pathname}>
            <Suspense fallback={CARREGANDO_MODULO}>
            <Routes>
              {temClinica && <Route path="/e/:slug/*" element={<EspecialidadeLayout />} />}
              {temClinica && verificacoes.length > 0 && <Route path="/verificacoes/endo-dentistica/*" element={<VerificacaoEndoLayout />} />}
              {temClinica && <Route path="/importar" element={<Importacao />} />}
              {temClinica && <Route path="/configuracoes" element={<Configuracoes onEspecialidadesAlteradas={carregarEspecialidades} />} />}
              {temFaturamento && <Route path="/faturamento/*" element={<FaturamentoLayout />} />}
              {temAuditorias && <Route path="/auditorias/*" element={<AuditoriasLayout admin={admin} />} />}
              {admin && <Route path="/usuarios" element={<Usuarios />} />}
              <Route path="/conta" element={<Configuracoes apenasConta />} />
              <Route path="/" element={variosModulos ? <EscolhaModulo usuario={usuario} inicios={INICIO} /> : <Navigate to={INICIO[modulo]} replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </ProtecaoDeTela>
          )}
        </main>
      </div>
    </div>
  );
}
