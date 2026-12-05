import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, KeyRound, UserCog, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../components/AuthContext.jsx';

const VAZIO = {
  usuario: '', senha: '', nome: '', cargo: '', conselho: '', conselho_numero: '', conselho_uf: '',
  papel: 'equipe', acesso_clinica: true, acesso_faturamento: false, acesso_auditorias: false,
};

/** Council registration as printed in signatures: "CRO-SP 12345". */
const registroDe = (u) => (u.conselho && u.conselho_numero ? `${u.conselho}-${u.conselho_uf} ${u.conselho_numero}` : null);
const conselhoDe = (f) => ({ conselho: f.conselho, conselho_numero: f.conselho_numero, conselho_uf: f.conselho_uf });

const PAPEL_LABEL = { admin: 'Master', equipe: 'Equipe' };

const MODULOS = [
  { campo: 'acesso_clinica', label: 'Visão Clínica', desc: 'Especialidades, pacientes, verificações e importação do SISREG' },
  { campo: 'acesso_faturamento', label: 'Faturamento Clínico', desc: 'Atendimentos por profissional, dias só consulta e extrações' },
  { campo: 'acesso_auditorias', label: 'Auditorias', desc: 'Checklists de auditoria por setor; o usuário só vê as auditorias pelas quais é responsável' },
];

const algumModulo = (f) => MODULOS.some((m) => f[m.campo]);
const acessosDe = (f) => Object.fromEntries(MODULOS.map((m) => [m.campo, Boolean(f[m.campo])]));

/** Who is enabled in each module; the master counts in all of them. */
const FILTROS = [
  { id: 'todos', label: 'Todos', aceita: () => true },
  { id: 'master', label: 'Master', aceita: (u) => u.papel === 'admin' },
  ...MODULOS.map((m) => ({ id: m.campo, label: m.label, aceita: (u) => u.papel === 'admin' || Boolean(u[m.campo]) })),
];

function ModulosDoUsuario({ u }) {
  if (u.papel === 'admin') return <span className="tag ativo">Todos (master)</span>;
  const lista = MODULOS.filter((m) => u[m.campo]);
  if (!lista.length) return <span className="tag aviso">Nenhum</span>;
  return <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>{lista.map((m) => <span key={m.campo} className="tag">{m.label}</span>)}</span>;
}

export default function Usuarios() {
  const toast = useToast();
  const { usuario: eu } = useAuth();
  const [usuarios, setUsuarios] = useState([]);
  const [cargos, setCargos] = useState([]);
  const [conselhos, setConselhos] = useState({ conselhos: [], ufs: [] });
  const [carregando, setCarregando] = useState(true);
  const nomeCargo = (v) => cargos.find((c) => c.valor === v)?.rotulo ?? null;
  // Councils the position requires (CRO, COREN…): missing, the person is asked for it at login.
  const exigidosDoCargo = (v) => cargos.find((c) => c.valor === v)?.conselhos ?? null;
  const registroPendente = (u) => {
    const exigidos = exigidosDoCargo(u.cargo);
    return Boolean(exigidos) && !(exigidos.includes(u.conselho) && u.conselho_numero && u.conselho_uf);
  };
  const [filtro, setFiltro] = useState('todos');
  const filtroAtual = FILTROS.find((f) => f.id === filtro) ?? FILTROS[0];
  const lista = usuarios.filter(filtroAtual.aceita);

  const [modalAberto, setModalAberto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(VAZIO);
  const [erro, setErro] = useState(null);

  const [resetAberto, setResetAberto] = useState(null);
  const [novaSenha, setNovaSenha] = useState('');
  const [erroReset, setErroReset] = useState(null);

  function carregar() {
    setCarregando(true);
    api.usuarios.listar()
      .then(setUsuarios)
      .catch((e) => toast.error(e.message))
      .finally(() => setCarregando(false));
  }

  useEffect(carregar, []);
  useEffect(() => { api.usuarios.cargos().then(setCargos).catch(() => setCargos([])); }, []);
  useEffect(() => { api.usuarios.conselhos().then(setConselhos).catch(() => {}); }, []);

  function abrirNovo() {
    setEditando(null);
    setForm(VAZIO);
    setErro(null);
    setModalAberto(true);
  }

  function abrirEdicao(u) {
    setEditando(u);
    setForm({
      usuario: u.usuario, senha: '', nome: u.nome ?? '', cargo: u.cargo ?? '', papel: u.papel, ...acessosDe(u),
      conselho: u.conselho ?? '', conselho_numero: u.conselho_numero ?? '', conselho_uf: u.conselho_uf ?? '',
    });
    setErro(null);
    setModalAberto(true);
  }

  async function salvar(e) {
    e.preventDefault();
    try {
      if (editando) {
        await api.usuarios.atualizar(editando.id, { nome: form.nome, cargo: form.cargo, papel: form.papel, ...acessosDe(form), ...conselhoDe(form) });
        toast.success('Usuário atualizado.');
      } else {
        await api.usuarios.criar(form);
        toast.success('Usuário criado.');
      }
      setModalAberto(false);
      carregar();
    } catch (e) {
      setErro(e.message);
    }
  }

  async function alternarAtivo(u) {
    try {
      await api.usuarios.atualizar(u.id, { ativo: u.ativo ? 0 : 1 });
      carregar();
    } catch (e) {
      toast.error(e.message);
    }
  }

  async function remover(u) {
    if (!confirm(`Remover o usuário "${u.usuario}"? Essa ação não pode ser desfeita.`)) return;
    try {
      await api.usuarios.remover(u.id);
      toast.success('Usuário removido.');
      carregar();
    } catch (e) {
      toast.error(e.message);
    }
  }

  async function confirmarReset(e) {
    e.preventDefault();
    setErroReset(null);
    if (novaSenha.length < 6) {
      setErroReset('A senha precisa ter ao menos 6 caracteres.');
      return;
    }
    try {
      await api.usuarios.resetarSenha(resetAberto.id, novaSenha);
      toast.success(`Senha de "${resetAberto.usuario}" redefinida.`);
      setResetAberto(null);
      setNovaSenha('');
    } catch (e) {
      setErroReset(e.message);
    }
  }

  return (
    <div>
      <div className="toolbar">
        <h2 style={{ margin: 0 }}>Usuários</h2>
        <button onClick={abrirNovo}><Plus size={14} /> Novo usuário</button>
      </div>

      <div className="card">
        {!carregando && usuarios.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div className="segmented segmented-sm" role="group" aria-label="Filtrar por módulo">
              {FILTROS.map((f) => (
                <button key={f.id} type="button" className={filtro === f.id ? 'active' : ''} aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>
                  {f.label} ({usuarios.filter(f.aceita).length})
                </button>
              ))}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>O master entra em todos os módulos; a equipe, só nos marcados.</span>
          </div>
        )}
        {carregando ? (
          <p className="muted">Carregando…</p>
        ) : usuarios.length === 0 ? (
          <div className="empty-state"><UserCog size={28} /> Nenhum usuário cadastrado.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Nome</th>
                  <th>Cargo</th>
                  <th>Papel</th>
                  <th>Módulos</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lista.length === 0 && <tr><td colSpan={7} className="muted">Nenhum usuário com acesso a este módulo.</td></tr>}
                {lista.map((u) => (
                  <tr key={u.id}>
                    <td>{u.usuario}</td>
                    <td>{u.nome || '—'}</td>
                    <td>
                      {nomeCargo(u.cargo) ?? <span className="muted">—</span>}
                      {registroDe(u) && <div className="cell-sub">{registroDe(u)}</div>}
                      {u.ativo && registroPendente(u) && (
                        <div className="cell-sub registro-exigido" title="Será pedido no próximo login">
                          Falta o registro no {exigidosDoCargo(u.cargo).join(' ou ')}
                        </div>
                      )}
                    </td>
                    <td>{u.papel === 'admin' && <ShieldCheck size={13} style={{ verticalAlign: -2, marginRight: 4, color: 'var(--accent)' }} />}{PAPEL_LABEL[u.papel] ?? u.papel}</td>
                    <td><ModulosDoUsuario u={u} /></td>
                    <td>{u.ativo ? 'Ativo' : 'Inativo'}</td>
                    <td>
                      <div className="col-actions">
                        <button className="secondary icon-btn" onClick={() => abrirEdicao(u)} aria-label="Editar"><Pencil size={14} /></button>
                        <button className="secondary icon-btn" onClick={() => setResetAberto(u)} aria-label="Redefinir senha" title="Redefinir senha"><KeyRound size={14} /></button>
                        <button className="secondary" onClick={() => alternarAtivo(u)} disabled={u.id === eu.id}>{u.ativo ? 'Desativar' : 'Ativar'}</button>
                        <button className="danger icon-btn" onClick={() => remover(u)} aria-label="Excluir" disabled={u.id === eu.id}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalAberto && (
        <div className="modal-backdrop" onClick={() => setModalAberto(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editando ? 'Editar usuário' : 'Novo usuário'}</h3>
            <form onSubmit={salvar}>
              <div className="form-row">
                <label>Usuário (login)</label>
                <input
                  required
                  disabled={!!editando}
                  value={form.usuario}
                  onChange={(e) => setForm({ ...form, usuario: e.target.value })}
                  placeholder="ex: recepcao.clinica"
                />
              </div>
              {!editando && (
                <div className="form-row">
                  <label>Senha inicial</label>
                  <input required type="password" minLength={6} value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} />
                </div>
              )}
              <div className="form-row">
                <label>Nome</label>
                <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="form-row">
                <label htmlFor="usuario-cargo">Cargo na unidade</label>
                <select id="usuario-cargo" value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })}>
                  <option value="">Sem cargo definido</option>
                  {[...new Set(cargos.map((c) => c.grupo ?? ''))].map((g) => (
                    <optgroup key={g} label={g || 'Outros'}>
                      {cargos.filter((c) => (c.grupo ?? '') === g).map((c) => <option key={c.valor} value={c.valor}>{c.rotulo}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <label htmlFor="usuario-conselho">Registro no conselho profissional</label>
                <div className="usuario-conselho">
                  <select id="usuario-conselho" value={form.conselho}
                    onChange={(e) => setForm({ ...form, conselho: e.target.value, ...(e.target.value ? {} : { conselho_numero: '', conselho_uf: '' }) })}>
                    <option value="">Sem registro</option>
                    {conselhos.conselhos.map((c) => <option key={c.valor} value={c.valor}>{c.rotulo}</option>)}
                  </select>
                  {form.conselho && (
                    <>
                      <input aria-label={`Número no ${form.conselho}`} placeholder="Número" required maxLength={20} value={form.conselho_numero}
                        onChange={(e) => setForm({ ...form, conselho_numero: e.target.value })} />
                      <select aria-label="UF do conselho" required value={form.conselho_uf} onChange={(e) => setForm({ ...form, conselho_uf: e.target.value })}>
                        <option value="">UF</option>
                        {conselhos.ufs.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                      </select>
                    </>
                  )}
                </div>
                <small className="muted">Sai com o nome e o cargo nas assinaturas dos relatórios de auditoria (ex.: CRO-SP 12345).</small>
                {registroPendente(form) && (
                  <small className="registro-exigido">
                    Este cargo exige o registro no {exigidosDoCargo(form.cargo).join(' ou ')}. Se ficar em branco, a pessoa informa ao entrar no sistema.
                  </small>
                )}
              </div>
              <div className="form-row">
                <label>Papel</label>
                <select value={form.papel} onChange={(e) => setForm({ ...form, papel: e.target.value })}>
                  <option value="equipe">Equipe (só os módulos liberados abaixo)</option>
                  <option value="admin">Master (vê e edita tudo em todos os módulos)</option>
                </select>
              </div>
              <div className="form-row">
                <label>Módulos liberados</label>
                {form.papel === 'admin' ? (
                  <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>O master tem acesso e edição completos no Visão Clínica, no Faturamento Clínico e em todas as Auditorias, além de Usuários.</p>
                ) : (
                  <div className="modulos-check">
                    {MODULOS.map((m) => (
                      <label key={m.campo} className="modulo-opcao">
                        <input type="checkbox" checked={form[m.campo]} onChange={(e) => setForm({ ...form, [m.campo]: e.target.checked })} />
                        <span><b>{m.label}</b><small>{m.desc}</small></span>
                      </label>
                    ))}
                    {!algumModulo(form) && <p className="error-text" style={{ margin: 0 }}>Marque ao menos um módulo.</p>}
                  </div>
                )}
              </div>
              {erro && <p className="error-text">{erro}</p>}
              <div className="modal-actions">
                <button type="button" className="secondary" onClick={() => setModalAberto(false)}>Cancelar</button>
                <button type="submit" disabled={form.papel !== 'admin' && !algumModulo(form)}>Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetAberto && (
        <div className="modal-backdrop" onClick={() => setResetAberto(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3><KeyRound size={16} /> Redefinir senha de {resetAberto.usuario}</h3>
            <form onSubmit={confirmarReset}>
              <div className="form-row">
                <label>Nova senha</label>
                <input required type="password" minLength={6} autoFocus value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} />
              </div>
              {erroReset && <p className="error-text">{erroReset}</p>}
              <div className="modal-actions">
                <button type="button" className="secondary" onClick={() => setResetAberto(null)}>Cancelar</button>
                <button type="submit">Redefinir</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
