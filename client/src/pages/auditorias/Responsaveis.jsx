import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Save, UserCog, ShieldCheck, ClipboardPen, SearchCheck, Stamp, Network } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { rotuloNucleo } from './comum.jsx';

const ids = (lista, funcao) => lista.filter((r) => !funcao || r.funcao === funcao).map((r) => r.id);
const mesmo = (a, b) => [...a].sort().join(',') === [...b].sort().join(',');

/** Checkbox chips of the users who can be chosen; `bloqueados` hold the other role in the same template. */
function Escolha({ usuarios, marcados, bloqueados = [], onAlternar, motivoBloqueio }) {
  return (
    <div className="aud-resp-opcoes">
      {usuarios.map((u) => {
        const bloqueado = bloqueados.includes(u.id);
        return (
          <label key={u.id} className={`modulo-opcao aud-resp-opcao${bloqueado ? ' bloqueado' : ''}`} title={bloqueado ? motivoBloqueio : undefined}>
            <input type="checkbox" checked={marcados.includes(u.id)} disabled={bloqueado} onChange={() => onAlternar(u.id)} />
            <span>
              <b>{u.nome || u.usuario}{u.papel === 'admin' && <ShieldCheck size={12} style={{ marginLeft: 4, verticalAlign: -1, color: 'var(--accent)' }} />}</b>
              <small>{u.usuario}{u.registro ? ` · ${u.registro}` : ''}</small>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/**
 * Núcleos of each position: an audit and its report go under the núcleo of
 * the position of whoever writes them. A position in more than one
 * (Enfermeira do NEP/SCIRAS: NEP and SCIRAS) picks it for each audit.
 * Saved on change.
 */
function NucleosDosCargos({ onSalvo }) {
  const toast = useToast();
  const [dados, setDados] = useState(null);
  const [salvando, setSalvando] = useState(null);

  useEffect(() => {
    api.auditorias.cargosNucleos().then(setDados).catch((e) => toast.error(e.message));
  }, []);

  async function alternar(c, id) {
    const lista = c.nucleos.includes(id) ? c.nucleos.filter((x) => x !== id) : [...c.nucleos, id];
    setSalvando(c.valor);
    try {
      setDados(await api.auditorias.definirNucleosDoCargo(c.valor, lista));
      toast.success('Núcleo do cargo salvo.');
      onSalvo?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSalvando(null);
    }
  }

  if (!dados) return null;
  return (
    <div className="card">
      <div className="card-title" style={{ marginBottom: 0 }}><Network size={16} /> Núcleos de cada cargo</div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
        As auditorias e os relatórios saem no núcleo do cargo de quem os faz — no painel, no cabeçalho e nos textos do relatório.
        Marque mais de um quando o cargo atua em mais de um núcleo: a pessoa escolhe, a cada auditoria e relatório, em qual está atuando.
        Os já criados mantêm o núcleo com que foram feitos. O cargo de cada pessoa é definido em Usuários.
      </div>
      <div className="aud-cargo-nucleos">
        {dados.cargos.map((c) => (
          <fieldset key={c.valor} className="aud-cargo-nucleo" disabled={salvando === c.valor}>
            <legend className="sr-only">{c.rotulo}</legend>
            <span>
              <b>{c.rotulo}</b>
              <small>
                {c.pessoas ? `${c.pessoas} pessoa${c.pessoas === 1 ? '' : 's'} com o módulo Auditorias` : 'ninguém com o módulo Auditorias'}
                {c.nucleos.length === 0 ? ' · não definido: usa o núcleo do checklist' : c.nucleos.length > 1 ? ' · escolhe a cada auditoria' : ''}
              </small>
            </span>
            <div className="aud-cargo-nucleo-opcoes">
              {dados.nucleos.map((n) => (
                <label key={n.id} title={n.nome}>
                  <input type="checkbox" checked={c.nucleos.includes(n.id)} onChange={() => alternar(c, n.id)} />
                  {rotuloNucleo(dados.nucleos, n.id, true)}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}

/**
 * Master only: who does what in the Auditorias module.
 *   Per sector: auditors (fill the audits and write and sign the reports)
 *   and reviewers (review and sign the reports). One role per person, so
 *   whoever writes a report never reviews it.
 *   Directors: approve the reports of every sector.
 * Only active users with the Auditorias module (or masters) can be chosen.
 */
export default function Responsaveis() {
  const toast = useToast();
  const [modelos, setModelos] = useState(null);
  const [aprovadores, setAprovadores] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [selecao, setSelecao] = useState({});
  const [diretores, setDiretores] = useState([]);
  const [salvando, setSalvando] = useState(null);

  function aplicar(d) {
    setModelos(d.modelos);
    setAprovadores(d.aprovadores ?? []);
    setDiretores(ids(d.aprovadores ?? []));
    setSelecao(Object.fromEntries(d.modelos.map((m) => [m.codigo, {
      auditores: ids(m.responsaveis, 'auditor'), revisores: ids(m.responsaveis, 'revisor'),
    }])));
  }

  useEffect(() => {
    api.auditorias.modelos().then(aplicar).catch((e) => toast.error(e.message));
    api.usuarios.listar()
      .then((l) => setUsuarios(l.filter((u) => u.ativo && (u.papel === 'admin' || u.acesso_auditorias)).map((u) => ({
        ...u, registro: u.conselho && u.conselho_numero ? `${u.conselho}-${u.conselho_uf} ${u.conselho_numero}` : null,
      }))))
      .catch((e) => toast.error(e.message));
  }, []);

  function alternar(codigo, papel, id) {
    setSelecao((s) => {
      const atual = s[codigo]?.[papel] ?? [];
      return { ...s, [codigo]: { ...s[codigo], [papel]: atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id] } };
    });
  }

  async function salvar(codigo) {
    setSalvando(codigo);
    try {
      const { auditores, revisores } = selecao[codigo];
      aplicar(await api.auditorias.definirResponsaveis(codigo, auditores, revisores));
      toast.success('Responsáveis salvos.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSalvando(null);
    }
  }

  async function salvarDiretores() {
    setSalvando('direcao');
    try {
      aplicar(await api.auditorias.definirAprovadores(diretores));
      toast.success('Direção salva.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSalvando(null);
    }
  }

  const alterado = (m) => {
    const s = selecao[m.codigo] ?? { auditores: [], revisores: [] };
    return !mesmo(ids(m.responsaveis, 'auditor'), s.auditores) || !mesmo(ids(m.responsaveis, 'revisor'), s.revisores);
  };

  return (
    <div>
      <Link to="/auditorias" className="aud-voltar"><ArrowLeft size={14} /> Auditorias</Link>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>Responsáveis e assinaturas</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Quem audita, quem revisa e quem aprova. Nome, cargo e registro no conselho que saem nas assinaturas vêm de Usuários.
          </div>
        </div>
        <Link className="button secondary" to="/usuarios"><UserCog size={14} /> Usuários</Link>
      </div>

      {usuarios.length === 0 && modelos && (
        <div className="info-box">Nenhum usuário com o módulo Auditorias liberado. Libere o módulo em Usuários para poder escolhê-lo aqui.</div>
      )}

      {modelos && (
        <div className="card">
          <div className="aud-resp-topo">
            <div>
              <div className="card-title" style={{ marginBottom: 0 }}><Stamp size={16} /> Direção – aprovação dos relatórios</div>
              <div className="muted" style={{ fontSize: 12 }}>Consulta as auditorias e os relatórios de todos os setores e assina a aprovação, depois da revisão.</div>
            </div>
            <button onClick={salvarDiretores} disabled={mesmo(ids(aprovadores), diretores) || salvando === 'direcao'}>
              <Save size={14} /> {salvando === 'direcao' ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
          <Escolha usuarios={usuarios} marcados={diretores}
            onAlternar={(id) => setDiretores((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))} />
        </div>
      )}

      {modelos && <NucleosDosCargos onSalvo={() => api.auditorias.modelos().then(aplicar).catch(() => {})} />}

      {!modelos ? <div className="card"><span className="skeleton skeleton-line" style={{ width: '50%' }} /></div> : modelos.map((m) => {
        const s = selecao[m.codigo] ?? { auditores: [], revisores: [] };
        return (
          <div key={m.codigo} className="card">
            <div className="aud-resp-topo">
              <div>
                <div className="card-title" style={{ marginBottom: 0 }}>{m.setor}</div>
                <div className="muted" style={{ fontSize: 12 }}>{m.nucleo} · {m.titulo} · {m.documento.codigo}</div>
              </div>
              <button onClick={() => salvar(m.codigo)} disabled={!alterado(m) || salvando === m.codigo}>
                <Save size={14} /> {salvando === m.codigo ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
            <h4 className="aud-resp-papel"><ClipboardPen size={14} /> Auditores <small>preenchem as auditorias, elaboram e assinam o relatório</small></h4>
            <Escolha usuarios={usuarios} marcados={s.auditores} bloqueados={s.revisores} motivoBloqueio="Já é revisor(a) deste setor"
              onAlternar={(id) => alternar(m.codigo, 'auditores', id)} />
            <h4 className="aud-resp-papel"><SearchCheck size={14} /> Revisores <small>consultam as auditorias, revisam e assinam o relatório (ou devolvem ao autor)</small></h4>
            <Escolha usuarios={usuarios} marcados={s.revisores} bloqueados={s.auditores} motivoBloqueio="Já é auditor(a) deste setor: quem elabora não revisa"
              onAlternar={(id) => alternar(m.codigo, 'revisores', id)} />
          </div>
        );
      })}
    </div>
  );
}
