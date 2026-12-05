import { useState } from 'react';
import { AlertTriangle, BadgeCheck, LogOut } from 'lucide-react';
import { useAuth } from '../components/AuthContext.jsx';
import TemaSeletor from '../components/TemaSeletor.jsx';
import { api } from '../api.js';
import logo from '../assets/acqua-logo.svg';

/**
 * Shown right after login to whoever holds a position that requires a council
 * registration (dentists and ASB: CRO; nurses: COREN; directors: CRO, CRM or
 * COREN) and has not informed it yet. The system opens only after saving.
 */
export default function RegistroConselho() {
  const { usuario, setUsuario, logout } = useAuth();
  const { conselhos, ufs } = usuario.conselhoPendente;
  const [conselho, setConselho] = useState(conselhos.length === 1 ? conselhos[0].valor : '');
  const [numero, setNumero] = useState('');
  const [uf, setUf] = useState('');
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const nome = (usuario.nome || usuario.usuario).split(' ')[0];
  const siglas = conselhos.map((c) => c.valor).join(', ');

  async function aoEnviar(e) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      setUsuario(await api.auth.informarConselho({ conselho, conselho_numero: numero, conselho_uf: uf }));
    } catch (e) {
      setErro(e.message);
      setSalvando(false);
    }
  }

  return (
    <div className="registro-conselho">
      <div className="login-tema"><TemaSeletor /></div>

      <form className="login-form" onSubmit={aoEnviar} aria-labelledby="registro-titulo">
        <img className="login-form-logo" src={logo} alt="Instituto ACQUA" />
        <div className="registro-aviso" role="alert">
          <BadgeCheck size={18} aria-hidden="true" />
          <span>
            {conselhos.length === 1
              ? <>O cargo <b>{usuario.cargoNome}</b> exige o registro no <b>{siglas}</b>.</>
              : <>O cargo <b>{usuario.cargoNome}</b> exige o registro em um conselho profissional ({siglas}).</>}
          </span>
        </div>
        <h3 id="registro-titulo">Olá, {nome}. Informe o seu registro</h3>
        <p className="sub">Para usar o sistema, informe o seu número de inscrição. Ele sai junto com o seu nome e cargo nas assinaturas dos relatórios.</p>

        {conselhos.length > 1 && (
          <div className="form-row">
            <label htmlFor="registro-conselho">Conselho</label>
            <select id="registro-conselho" required value={conselho} onChange={(e) => setConselho(e.target.value)}>
              <option value="">Escolha…</option>
              {conselhos.map((c) => <option key={c.valor} value={c.valor}>{c.rotulo}</option>)}
            </select>
          </div>
        )}

        <div className="registro-campos">
          <div className="form-row">
            <label htmlFor="registro-numero">Número {conselho ? `no ${conselho}` : 'de inscrição'}</label>
            <input id="registro-numero" autoFocus required maxLength={20} autoComplete="off"
              placeholder="Ex.: 12345" value={numero} onChange={(e) => setNumero(e.target.value)} />
          </div>
          <div className="form-row">
            <label htmlFor="registro-uf">UF</label>
            <select id="registro-uf" required value={uf} onChange={(e) => setUf(e.target.value)}>
              <option value="">UF</option>
              {ufs.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>

        {conselho && numero.trim() && uf && (
          <p className="registro-previa">Vai sair nas assinaturas como <b>{conselho}-{uf} {numero.trim().replace(/\s+/g, '')}</b></p>
        )}

        {erro && <p className="error-text"><AlertTriangle size={13} /> {erro}</p>}

        <button type="submit" disabled={salvando || !conselho || !numero.trim() || !uf}>
          <BadgeCheck size={15} /> {salvando ? 'Salvando…' : 'Salvar e entrar'}
        </button>
        <button type="button" className="ghost registro-sair" onClick={logout}>
          <LogOut size={14} /> Sair
        </button>
        <small className="muted registro-nota">Depois de salvo, só o administrador corrige o registro (em Usuários).</small>
      </form>
    </div>
  );
}
