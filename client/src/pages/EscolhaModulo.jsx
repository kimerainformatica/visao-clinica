import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, Receipt, ClipboardCheck } from 'lucide-react';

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
    texto: 'Checklists e fichas de auditoria do SCIRAS por setor, com o consolidado de conformidade.',
  },
];

/** Start page for users enabled in more than one module (the master always is). */
export default function EscolhaModulo({ usuario, inicios }) {
  const nome = (usuario.nome || usuario.usuario).split(' ')[0];
  return (
    <div className="escolha-modulo">
      <h2>Olá, {nome}</h2>
      <p className="muted">Escolha o módulo. Você pode trocar a qualquer momento pelo seletor no topo do menu.</p>
      <div className="escolha-grid">
        {CARTOES.filter((c) => usuario.modulos.includes(c.modulo)).map((c) => (
          <Link key={c.modulo} to={inicios[c.modulo]} className="escolha-card">
            <c.icone size={26} />
            <b>{c.nome}</b>
            <span>{c.texto}</span>
            <em>Entrar <ArrowRight size={14} /></em>
          </Link>
        ))}
      </div>
    </div>
  );
}
