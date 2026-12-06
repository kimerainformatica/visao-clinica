// Source of the critical analysis from the SISREG data already imported
// (solicitações), converted row by row to the layout of the test base. The
// other source, a CSV sent on screen, is in csv.js.
import { consultar, versaoDados, unidadeDoServidor } from '../db.js';
import { ErroValidacao } from '../lib/erros.js';
import { criarCache } from '../lib/cacheDerivado.js';
import { statusSolicitacao, dataReferencia, TABELAS_CLINICA } from '../services/leituras.js';
import { analisar } from './motor.js';

// ---- SISREG imported -----------------------------------------------------------

const turnoDaHora = (h) => (h < 12 ? 'Manha' : h < 18 ? 'Tarde' : 'Noite');

function faixaEtaria(nascimento, dia) {
  if (!nascimento) return '';
  let idade = Number(dia.slice(0, 4)) - Number(nascimento.slice(0, 4));
  if (dia.slice(5) < nascimento.slice(5)) idade--;
  return idade < 12 ? '0-11' : idade < 18 ? '12-17' : idade < 60 ? '18-59' : '60+';
}

// SISREG status → status of the analysis. A procedure not confirmed is not a
// miss (same rule as the panels); future or not yet updated stays pending.
const STATUS_DA_LEITURA = { compareceu: 'Realizado', realizado: 'Realizado', falta: 'Faltoso' };

const cache = criarCache({ limite: 12 });

/** Months with imported data: [{ competencia, solicitacoes }]. */
export async function competenciasSisreg() {
  return consultar(
    `SELECT DATE_FORMAT(data_hora, '%Y-%m') AS competencia, COUNT(*) AS solicitacoes
     FROM solicitacoes GROUP BY competencia ORDER BY competencia`
  );
}

/**
 * The imported SISREG data of the months [inicio, fim] ('YYYY-MM') in the
 * layout of the analysis. `todas`: every specialty (master); otherwise only
 * the ones released on screen.
 */
export async function registrosSisreg(inicio, fim, { todas = false } = {}) {
  const referencia = await dataReferencia();
  const [ano, mes] = fim.split('-').map(Number);
  const depoisDoFim = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
  const linhas = await consultar(
    `SELECT s.id, s.tipo, s.situacao, DATE_FORMAT(s.situacao_em, '%Y-%m-%d') AS situacao_em,
            DATE_FORMAT(s.data_hora, '%Y-%m-%d %H:%i') AS data_hora, HOUR(s.data_hora) AS hora,
            DATE_FORMAT(s.data_solicitacao, '%Y-%m-%d') AS data_solicitacao,
            s.unidade_solicitante, s.profissional_id, pr.nome AS profissional, e.nome AS especialidade,
            s.paciente_id, DATE_FORMAT(pa.data_nascimento, '%Y-%m-%d') AS nascimento, pa.municipio
     FROM solicitacoes s
     JOIN profissionais pr ON pr.id = s.profissional_id
     JOIN pacientes pa ON pa.id = s.paciente_id
     LEFT JOIN especialidades e ON e.id = s.especialidade_id
     WHERE s.data_hora >= ? AND s.data_hora < ? ${todas ? '' : 'AND e.visivel = 1'}
     ORDER BY s.data_hora, s.id`,
    [`${inicio}-01`, depoisDoFim]
  );
  // Consultation or return: only appointments (agenda) need it.
  const categorias = new Map((await consultar(
    `SELECT i.solicitacao_id AS id, MAX(p.categoria = 'consulta') AS consulta, MAX(p.categoria = 'retorno') AS retorno
     FROM solicitacoes s JOIN solicitacao_itens i ON i.solicitacao_id = s.id
     JOIN procedimentos p ON p.codigo_interno = i.codigo_interno
     WHERE s.tipo = 'agenda' AND s.data_hora >= ? AND s.data_hora < ?
     GROUP BY i.solicitacao_id`,
    [`${inicio}-01`, depoisDoFim]
  )).map((c) => [String(c.id), c]));
  const executante = unidadeDoServidor()?.nome || 'Unidade';
  return linhas.map((s) => {
    const dia = s.data_hora.slice(0, 10);
    const status = STATUS_DA_LEITURA[statusSolicitacao(s, referencia)] ?? 'Pendente';
    const agenda = s.tipo === 'agenda';
    const cat = categorias.get(String(s.id));
    return {
      id_registro: String(s.id),
      competencia: dia.slice(0, 7),
      unidade_executante: executante,
      unidade_solicitante: s.unidade_solicitante ?? '',
      turno: turnoDaHora(s.hora),
      profissional_id: `PROF-${s.profissional_id}`,
      profissional_nome: s.profissional,
      especialidade_ou_procedimento: s.especialidade ?? 'Sem especialidade',
      tipo_atendimento: !agenda ? 'Procedimento' : Number(cat?.retorno) && !Number(cat?.consulta) ? 'Retorno' : 'Consulta Inicial',
      status_agendamento: status,
      // A procedure row is registered on the day it is done: its request date
      // says nothing about the queue, so waiting time comes from appointments only.
      data_solicitacao: agenda ? s.data_solicitacao ?? '' : '',
      data_agendamento: dia,
      data_execucao: status === 'Realizado' ? dia : '',
      paciente_id: String(s.paciente_id),
      faixa_etaria: faixaEtaria(s.nascimento, dia),
      municipio_residencia: s.municipio ?? '',
    };
  });
}

function mesesEntre(inicio, fim) {
  const meses = [];
  let [a, m] = inicio.split('-').map(Number);
  const [af, mf] = fim.split('-').map(Number);
  while (a < af || (a === af && m <= mf)) {
    meses.push(`${a}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; a++; }
  }
  return meses;
}

/**
 * Analysis of the imported SISREG data, cached until the data changes. Each
 * solicitação is unique in the SISREG (its number), and several on the same
 * day for one patient are normal (one per procedure): the duplicate check by
 * content is only for files.
 */
export async function analisarSisreg(inicio, fim, { todas = false } = {}) {
  const meses = mesesEntre(inicio, fim);
  if (!meses.length) throw new ErroValidacao('O mês inicial é depois do final');
  if (meses.length > 12) throw new ErroValidacao('Escolha no máximo 12 meses');
  const chave = `${inicio}|${fim}|${todas ? 'todas' : 'visiveis'}`;
  return cache.obter(chave, versaoDados(...TABELAS_CLINICA), async () => {
    const registros = await registrosSisreg(inicio, fim, { todas });
    return {
      fonte: { tipo: 'sisreg', nome: `SISREG importado · ${inicio === fim ? inicio : `${inicio} a ${fim}`}`, registros: registros.length, inicio, fim },
      ...analisar(registros, { competencias: meses, verificarDuplicados: false }),
    };
  });
}
