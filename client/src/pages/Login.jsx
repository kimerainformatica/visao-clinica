import { useState } from 'react';
import { LogIn, AlertTriangle, Eye, EyeOff, BarChart3, CalendarClock, GitMerge } from 'lucide-react';
import { useAuth } from '../components/AuthContext.jsx';
import TemaSeletor from '../components/TemaSeletor.jsx';
import { useUnidade } from '../components/Unidade.jsx';
import logo from '../assets/acqua-logo.svg';

export default function Login() {
  const { login } = useAuth();
  const unidade = useUnidade();
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState(null);
  const [entrando, setEntrando] = useState(false);

  async function aoEnviar(e) {
    e.preventDefault();
    setErro(null);
    setEntrando(true);
    try {
      await login(usuario, senha);
    } catch (e) {
      setErro(e.message);
    } finally {
      setEntrando(false);
    }
  }

  return (
    <div className="login">
      <section className="login-hero">
        <div className="login-instituto">INSTITUTO ACQUA{unidade?.nome ? ` · ${unidade.nome}` : ''}</div>

        <div>
          <img className="login-simbolo" src="/favicon.svg" alt="" />
          <h2>Visão Clínica</h2>
          <p>Os dados do SISREG da clínica: atendimentos, faltas e o caminho de cada paciente por especialidade, num só lugar.</p>
          <ul className="login-pontos">
            <li><BarChart3 size={15} /> Painel por especialidade e por profissional</li>
            <li><CalendarClock size={15} /> Agenda, faltosos e pacientes sem retorno</li>
            <li><GitMerge size={15} /> Verificação Endodontia × Dentística</li>
          </ul>
        </div>

        <span />
        <svg className="login-ondas" viewBox="0 0 770 160" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 40 C 120 0 220 10 300 50 C 400 100 520 10 640 30 C 700 40 740 30 770 20 V160 H0 Z" fill="#14565e" />
          <path d="M0 90 C 140 50 260 70 360 95 C 470 122 600 60 770 75 V160 H0 Z" fill="#1a6b70" />
          <path d="M0 125 C 160 100 300 130 420 118 C 560 104 660 95 770 110 V160 H0 Z" fill="#1f8a85" />
        </svg>
      </section>

      <div className="login-form-lado">
        <div className="login-tema"><TemaSeletor /></div>

        <form className="login-form" onSubmit={aoEnviar}>
          <img className="login-form-logo" src={logo} alt="Instituto ACQUA" />
          <h3>Acesse o Visão Clínica</h3>
          <p className="sub">Entre com o usuário e a senha fornecidos pelo administrador.</p>

          <div className="form-row">
            <label htmlFor="login-usuario">Usuário</label>
            <input
              id="login-usuario"
              autoFocus
              autoComplete="username"
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              placeholder="usuario.login"
            />
          </div>
          <div className="form-row">
            <label htmlFor="login-senha">Senha</label>
            <div style={{ position: 'relative' }}>
              <input
                id="login-senha"
                type={mostrarSenha ? 'text' : 'password'}
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                style={{ width: '100%', paddingRight: 40 }}
              />
              <button
                type="button"
                className="ghost icon-btn"
                onClick={() => setMostrarSenha((v) => !v)}
                style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', padding: 6 }}
                aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {mostrarSenha ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {erro && <p className="error-text"><AlertTriangle size={13} /> {erro}</p>}

          <button type="submit" disabled={entrando || !usuario || !senha}>
            <LogIn size={15} /> {entrando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <div className="login-credito">
          Instituto ACQUA · {unidade?.nome ?? 'Visão Clínica'}
          {unidade?.descricao && <><br />{unidade.descricao}</>}
        </div>
      </div>
    </div>
  );
}
