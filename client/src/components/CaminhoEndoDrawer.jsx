import { useEffect, useState } from 'react';
import { X, Phone, AlertTriangle, CalendarClock, DoorOpen, Pill, CheckCircle2, Sparkles, ArrowRight } from 'lucide-react';
import { api } from '../api.js';
import StatusTag from './StatusTag.jsx';
import ResultadoEndoTag from './ResultadoEndoTag.jsx';
import { resultadoEndo } from './endoLabels.js';
import { formatarData, formatarDataHora, nomeProprio, nomeCurto, listarTelefones } from './labels.js';

const MARCO = {
  abertura: { rotulo: 'Abertura', icon: DoorOpen },
  curativo: { rotulo: 'Curativo', icon: Pill },
  conclusao: { rotulo: 'Canal fechado', icon: CheckCircle2 },
  retratamento: { rotulo: 'Retratamento (fechado)', icon: CheckCircle2 },
  fechamento_dentistica: { rotulo: 'Restauração', icon: Sparkles },
};

function Passo({ titulo, data, quem, detalhe, tom }) {
  return (
    <div className={`passo${tom ? ` ${tom}` : ''}`}>
      <div className="passo-titulo">{titulo}</div>
      <div className="passo-data">{data ? formatarData(data) : '—'}</div>
      {quem && <div className="passo-quem">{nomeCurto(quem)}</div>}
      {detalhe && <div className="passo-detalhe">{detalhe}</div>}
    </div>
  );
}

function CartaoEpisodio({ e, prazo, indice }) {
  const r = resultadoEndo(e.resultado);
  return (
    <div className={`episodio-card${r?.alvo ? ' alvo' : ''}`}>
      <div className="episodio-head">
        <strong>Episódio {indice}</strong>
        <ResultadoEndoTag resultado={e.resultado} />
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>{r?.descricao(prazo)}</p>
      <div className="passos">
        <Passo
          titulo={e.inicioPorAbertura ? 'Abertura na Endo' : 'Início na Endo'}
          data={e.inicio}
          quem={e.profissionalAbertura.nome}
          detalhe={e.inicioPorAbertura ? null : 'sem abertura registrada nos dados'}
        />
        <ArrowRight size={14} className="passo-seta" />
        <Passo
          titulo="Sessões na Endo"
          data={e.ultimaEndo}
          detalhe={`${e.sessoesEndo} sessão(ões) · ${e.curativos} curativo(s)${e.faltasEndo ? ` · ${e.faltasEndo} falta(s)` : ''}`}
        />
        {e.dentistica && !e.conclusao && (
          <>
            <ArrowRight size={14} className="passo-seta" />
            <Passo
              titulo="Fechou na Dentística"
              data={e.dentistica.dia}
              quem={e.dentistica.profissional.nome}
              detalhe={`${e.dentistica.diasDesdeAbertura} d após a abertura · ${e.dentistica.procedimentos.join(' + ').toLowerCase()}`}
              tom={r?.alvo ? 'critico' : 'aviso'}
            />
          </>
        )}
        {e.conclusao && (
          <>
            <ArrowRight size={14} className="passo-seta" />
            <Passo
              titulo="Canal fechado na Endo"
              data={e.conclusao.dia}
              quem={e.conclusao.profissional.nome}
              detalhe={`${e.diasAteConclusao} d · ${(e.conclusao.procedimento ?? '').toLowerCase()}`}
              tom="bom"
            />
          </>
        )}
        {e.retornoEndoAposDentistica && (
          <>
            <ArrowRight size={14} className="passo-seta" />
            <Passo titulo={e.retornoEndoAposDentistica.agendado ? 'Retorno marcado na Endo' : 'Voltou à Endo'} data={e.retornoEndoAposDentistica.dia} />
          </>
        )}
        {e.restauracaoPosEndo && (
          <>
            <ArrowRight size={14} className="passo-seta" />
            <Passo
              titulo="Restaurou na Dentística"
              data={e.restauracaoPosEndo.dia}
              quem={e.restauracaoPosEndo.profissional.nome}
              detalhe={`${e.restauracaoPosEndo.dias} d após fechar o canal`}
            />
          </>
        )}
      </div>
      {e.dentistica && !e.conclusao && e.dentistica.diasObservados < 30 && (
        <p className="aviso-texto"><AlertTriangle size={12} /> Só {e.dentistica.diasObservados} dia(s) de dados depois da Dentística. Importe meses mais novos para confirmar que o paciente não voltou à Endo.</p>
      )}
    </div>
  );
}

/** Side panel: one patient's root-canal path across Endo and Dentística. */
export default function CaminhoEndoDrawer({ pacienteId, prazo, onFechar }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    setD(null);
    setErro(null);
    api.verificacoes.endoPaciente(pacienteId, { prazo }).then(setD).catch((e) => setErro(e.message));
  }, [pacienteId, prazo]);

  useEffect(() => {
    const aoTeclar = (e) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const p = d?.paciente;
  const numeroEpisodio = new Map((d?.episodios ?? []).map((e, i) => [e.id, i + 1]));

  return (
    <>
      <div className="drawer-backdrop" onClick={onFechar} />
      <aside className="drawer drawer-largo" role="dialog" aria-label="Caminho do paciente na Endo e Dentística">
        <div className="drawer-head">
          <div>
            {p ? (
              <>
                <h3 style={{ margin: 0 }}>{nomeProprio(p.nome)}</h3>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  CNS {p.cns}{p.idade != null ? ` · ${p.idade} anos` : ''}{p.municipio ? ` · ${p.municipio}` : ''}
                </div>
                {listarTelefones(p.telefones).length > 0 && (
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {listarTelefones(p.telefones).map((t) => (
                      <a key={t} href={`tel:${t.replace(/\D/g, '')}`} style={{ marginRight: 10 }}><Phone size={11} /> {t}</a>
                    ))}
                  </div>
                )}
              </>
            ) : <h3 style={{ margin: 0 }}>{erro ? 'Erro' : 'Carregando…'}</h3>}
          </div>
          <button className="ghost icon-btn" onClick={onFechar} aria-label="Fechar"><X size={16} /></button>
        </div>

        {erro && <p className="error-text" style={{ padding: '0 20px' }}><AlertTriangle size={13} /> {erro}</p>}

        {d && (
          <div className="drawer-body">
            {d.episodios.map((e, i) => <CartaoEpisodio key={e.id} e={e} prazo={d.prazo} indice={i + 1} />)}

            <div className="card-title" style={{ marginTop: 18 }}><CalendarClock size={15} /> Linha do tempo — Endo e Dentística ({d.eventos.length})</div>
            <div className="timeline">
              {[...d.eventos].reverse().map((ev) => (
                <div key={ev.id} className={`timeline-item ${ev.status}`}>
                  <span className="dot" />
                  <div className="timeline-main">
                    <div>
                      <span className={`esp-chip ${ev.especialidade}`}>{ev.especialidade === 'endodontia' ? 'Endo' : 'Dentística'}</span>{' '}
                      <strong>{formatarDataHora(ev.data_hora)}</strong> <span className="muted">· {nomeProprio(ev.profissional_nome)}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>{ev.procedimentos.map((i) => i.descricao).join(' · ')}</div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                      {ev.marcos.map((m) => {
                        const M = MARCO[m];
                        return M ? <span key={m} className={`tag marco-${m}`}><M.icon size={11} /> {M.rotulo}</span> : null;
                      })}
                      {ev.episodio_id && <span className="cell-sub">Episódio {numeroEpisodio.get(ev.episodio_id)}</span>}
                    </div>
                  </div>
                  <StatusTag status={ev.status} />
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
