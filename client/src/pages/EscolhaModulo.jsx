import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, ClipboardList, Receipt, ClipboardCheck } from 'lucide-react';

const CARTOES = [
  {
    modulo: 'clinica', icone: ClipboardList, nome: 'Visão Clínica',
    texto: 'Pacientes por especialidade, faltas, sem retorno, verificações e importação do SISREG.',
  },
  {
    modulo: 'faturamento', icone: Receipt, nome: 'Faturamento Clínico',
    texto: 'Atendimentos por profissional no mês, dias só com consulta em alerta e extrações do arquivo.',
  },
  {
    modulo: 'auditorias', icone: ClipboardCheck, nome: 'Auditorias',
    texto: 'Checklists de auditoria por setor, consolidado de conformidade e relatórios com assinatura.',
  },
];

/**
 * Start page for users enabled in more than one module (the master always is).
 * Each card lists the module's functions this person can open, the same as the
 * menu, so the way in is visible before choosing.
 */
export default function EscolhaModulo({ usuario, inicios, atalhos = {} }) {
  const nome = (usuario.nome || usuario.usuario).split(' ')[0];
  return (
    <div className="escolha-modulo">
      <h2>Olá, {nome}</h2>
      <p className="muted">Escolha por onde começar. Para trocar de módulo depois, use os botões no topo do menu.</p>
      <div className="escolha-grid">
        {CARTOES.filter((c) => usuario.modulos.includes(c.modulo)).map((c) => {
          const lista = atalhos[c.modulo] ?? [];
          return (
            <section key={c.modulo} className="escolha-card" aria-labelledby={`escolha-${c.modulo}`}>
              <div className="escolha-topo">
                <span className="escolha-icone" aria-hidden="true"><c.icone size={22} /></span>
                <div>
                  <b id={`escolha-${c.modulo}`}>{c.nome}</b>
                  <span>{c.texto}</span>
                </div>
              </div>
              {lista.length > 0 && (
                <ul className="escolha-atalhos" aria-label={`Funções de ${c.nome}`}>
                  {lista.map((a) => (
                    <li key={a.to}>
                      <Link to={a.to} title={a.desc}>
                        <a.icon size={15} aria-hidden="true" />
                        <span>{a.label}</span>
                        {a.contador > 0 && <span className="nav-contador" aria-label={`${a.contador} ${a.dica}`}>{a.contador}</span>}
                        <ChevronRight size={14} className="escolha-seta" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to={inicios[c.modulo]} className="escolha-entrar">Entrar em {c.nome} <ArrowRight size={14} /></Link>
            </section>
          );
        })}
      </div>
    </div>
  );
}
