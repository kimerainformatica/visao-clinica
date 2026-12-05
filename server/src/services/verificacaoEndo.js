import { consultar, primeiro } from '../db.js';
import { dataReferencia, statusSolicitacao, versaoClinica } from './leituras.js';
import { criarCache } from '../lib/cacheDerivado.js';
import { diffDias, paraDataLocal, idadeEmAnos } from '../lib/datas.js';
import { normalizarTexto, somenteDigitos, compararNomes } from '../lib/texto.js';
import { ErroValidacao } from '../lib/erros.js';
import { marcoEndodontia, PREFIXO_SIGTAP_DENTISTICA, MARCOS_ENDODONTIA } from '../sisreg/classificacao.js';

/*
 * Cross-check Endodontia × Dentística: follows each root-canal "episode" from
 * the opening in Endo to where (and whether) it was closed.
 *
 * SISREG does not record the tooth, so an episode is per PATIENT: it starts at
 * an Endo opening (or at the first Endo treatment session when the opening
 * happened before the imported months) and ends at the first canal closure in
 * Endo. Outcomes:
 *   concluido_endo            closed in Endo, no Dentística restoration in between.
 *   dentistica_depois_endo    restored in Dentística mid-treatment, then closed in Endo.
 *   dentistica_no_prazo       NOT closed in Endo; restored in Dentística within
 *                             `prazo` days of the opening and never returned to Endo. ★
 *   dentistica_fora_prazo     same, but the restoration came after `prazo` days.
 *   dentistica_retornou_endo  restored in Dentística, then came back to (or has a
 *                             future appointment in) Endo, canal not closed yet.
 *   em_andamento              not closed anywhere, last Endo visit < `prazo` days
 *                             before the reference date or a future Endo appointment.
 *   sem_fechamento            not closed anywhere and no sign of continuing.
 */

export const RESULTADOS = [
  'dentistica_no_prazo',
  'dentistica_fora_prazo',
  'dentistica_retornou_endo',
  'sem_fechamento',
  'em_andamento',
  'dentistica_depois_endo',
  'concluido_endo',
];
const ORDEM_RESULTADO = Object.fromEntries(RESULTADOS.map((r, i) => [r, i]));
const PRESENCA = new Set(['compareceu', 'realizado']);
const FAIXAS_DIAS = [
  { rotulo: '0–7 d', ate: 7 },
  { rotulo: '8–30 d', ate: 30 },
  { rotulo: '31–60 d', ate: 60 },
  { rotulo: '61–90 d', ate: 90 },
  { rotulo: '91–120 d', ate: 120 },
  { rotulo: '> 120 d', ate: Infinity },
];

export function validarPrazo(valor) {
  if (valor === undefined || valor === '' || valor === null) return 90;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 7 || n > 365) throw new ErroValidacao('Prazo inválido (use de 7 a 365 dias)');
  return n;
}

const cache = criarCache({ limite: 10 });

/** Cached per deadline until the SISREG data changes (versaoClinica); concurrent callers share one computation. */
export async function verificacaoEndoDentistica(prazo = 90) {
  return cache.obter(prazo, await versaoClinica(), () => calcular(prazo));
}

async function calcular(prazo) {
  const esp = await consultar(`SELECT id, slug, nome FROM especialidades WHERE slug IN ('endodontia', 'dentistica')`);
  const endo = esp.find((e) => e.slug === 'endodontia');
  const dent = esp.find((e) => e.slug === 'dentistica');
  const referencia = await dataReferencia();
  const refData = paraDataLocal(referencia);

  // Every Endo + Dentística solicitação of the patients who were ever in Endo.
  const sols = await consultar(
    `SELECT s.id, s.paciente_id, s.profissional_id, s.especialidade_id, s.tipo, s.data_hora, s.situacao,
            DATE_FORMAT(s.situacao_em, '%Y-%m-%d') AS situacao_em
     FROM solicitacoes s
     WHERE s.especialidade_id IN (?, ?)
       AND s.paciente_id IN (SELECT paciente_id FROM solicitacoes WHERE especialidade_id = ?)
     ORDER BY s.paciente_id, s.data_hora, s.id`,
    [endo.id, dent.id, endo.id]
  );
  const itens = await consultar(
    `SELECT i.solicitacao_id, i.codigo_interno, p.codigo_unificado, p.descricao, p.categoria
     FROM solicitacao_itens i
     JOIN solicitacoes s ON s.id = i.solicitacao_id
     JOIN procedimentos p ON p.codigo_interno = i.codigo_interno
     WHERE s.especialidade_id IN (?, ?)
       AND s.paciente_id IN (SELECT paciente_id FROM solicitacoes WHERE especialidade_id = ?)`,
    [endo.id, dent.id, endo.id]
  );
  const pacientes = await consultar(
    `SELECT id, cns, nome, DATE_FORMAT(data_nascimento, '%Y-%m-%d') AS data_nascimento, sexo, telefones, municipio, bairro
     FROM pacientes WHERE id IN (SELECT paciente_id FROM solicitacoes WHERE especialidade_id = ?)`,
    [endo.id]
  );
  const profissionais = await consultar(
    `SELECT id, nome FROM profissionais WHERE id IN (SELECT profissional_id FROM solicitacoes WHERE especialidade_id IN (?, ?))`,
    [endo.id, dent.id]
  );
  const nomeProf = new Map(profissionais.map((p) => [p.id, p.nome]));
  const pacientePorId = new Map(pacientes.map((p) => [p.id, p]));

  const itensPorSol = new Map();
  for (const i of itens) {
    if (!itensPorSol.has(i.solicitacao_id)) itensPorSol.set(i.solicitacao_id, []);
    itensPorSol.get(i.solicitacao_id).push(i);
  }

  const eventosPorPaciente = new Map();
  let dadosDesde = null;
  let dadosAte = null;
  for (const s of sols) {
    const especialidade = s.especialidade_id === endo.id ? 'endodontia' : 'dentistica';
    const status = statusSolicitacao(s, referencia);
    const dia = s.data_hora.slice(0, 10);
    if (!dadosDesde || dia < dadosDesde) dadosDesde = dia;
    if (!dadosAte || dia > dadosAte) dadosAte = dia;
    const presente = PRESENCA.has(status);
    const procs = (itensPorSol.get(s.id) ?? []).map((i) => {
      let marco = null;
      if (presente && especialidade === 'endodontia' && i.categoria === 'procedimento') marco = marcoEndodontia(i.codigo_unificado, i.descricao);
      if (presente && especialidade === 'dentistica' && (i.codigo_unificado ?? '').startsWith(PREFIXO_SIGTAP_DENTISTICA)) marco = 'fechamento_dentistica';
      return { codigo: i.codigo_interno, sigtap: i.codigo_unificado, descricao: i.descricao, categoria: i.categoria, marco };
    });
    const ev = {
      id: s.id,
      dia,
      data_hora: s.data_hora,
      especialidade,
      tipo: s.tipo,
      status,
      presente,
      profissional_id: s.profissional_id,
      profissional_nome: nomeProf.get(s.profissional_id) ?? null,
      procedimentos: procs,
      marcos: [...new Set(procs.map((p) => p.marco).filter(Boolean))],
    };
    if (!eventosPorPaciente.has(s.paciente_id)) eventosPorPaciente.set(s.paciente_id, []);
    eventosPorPaciente.get(s.paciente_id).push(ev);
  }

  const episodios = [];
  for (const [pacienteId, eventos] of eventosPorPaciente) {
    episodios.push(...montarEpisodios(pacientePorId.get(pacienteId), eventos, { prazo, referencia, refData }));
  }

  return { referencia, prazo, dadosDesde, dadosAte, episodios, eventosPorPaciente, pacientePorId, nomeProf };
}

const temMarco = (ev, ...marcos) => marcos.some((m) => ev.marcos.includes(m));
const MARCOS_TRATAMENTO = ['abertura', 'curativo', 'conclusao', 'retratamento'];

/**
 * Splits one patient's Endo + Dentística timeline into root-canal episodes.
 * Each DAY in a specialty is one visit (the consultation row and the
 * procedure row of the same day belong together); on a day with both, Endo
 * is read before Dentística.
 */
export function montarEpisodios(paciente, eventos, { prazo, refData }) {
  const lista = [];
  let atual = null;
  let ultimoConcluido = null;

  const visitas = new Map();
  for (const ev of eventos) {
    const chave = `${ev.dia}|${ev.especialidade === 'endodontia' ? 0 : 1}`;
    if (!visitas.has(chave)) visitas.set(chave, []);
    visitas.get(chave).push(ev);
  }
  const ordenadas = [...visitas.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, evs]) => {
    const presentes = evs.filter((e) => e.presente);
    return {
      dia: evs[0].dia,
      especialidade: evs[0].especialidade,
      ids: evs.map((e) => e.id),
      presente: presentes.length > 0,
      falta: presentes.length === 0 && evs.some((e) => e.status === 'falta'),
      agendado: presentes.length === 0 && evs.some((e) => e.status === 'agendado'),
      marcos: [...new Set(presentes.flatMap((e) => e.marcos))],
      eventos: evs,
    };
  });

  const abrir = (v) => {
    const ev = v.eventos.find((e) => temMarco(e, 'abertura')) ?? v.eventos.find((e) => temMarco(e, ...MARCOS_TRATAMENTO)) ?? v.eventos[0];
    atual = {
      id: `${paciente.id}-${lista.length + 1}`,
      paciente_id: paciente.id,
      inicio: v.dia,
      inicioPorAbertura: temMarco(v, 'abertura'),
      profissionalAbertura: { id: ev.profissional_id, nome: ev.profissional_nome },
      aberturas: 0,
      curativos: 0,
      diasEndo: new Set(),
      faltasEndo: 0,
      ultimaEndo: null,
      proximoEndo: null,
      conclusao: null,
      dentistica: null,
      retornoEndoAposDentistica: null,
      restauracaoPosEndo: null,
      eventoIds: [],
    };
  };

  const fechar = () => {
    finalizar(atual, { prazo, refData });
    lista.push(atual);
    if (atual.conclusao) ultimoConcluido = atual;
    atual = null;
  };

  const fechamentoDent = (v) => {
    const ev = v.eventos.find((e) => temMarco(e, 'fechamento_dentistica'));
    return {
      dia: v.dia,
      profissional: { id: ev.profissional_id, nome: ev.profissional_nome },
      procedimentos: ev.procedimentos.filter((p) => p.marco === 'fechamento_dentistica').map((p) => p.descricao),
    };
  };

  for (const v of ordenadas) {
    if (v.especialidade === 'endodontia') {
      const tratamento = v.presente && temMarco(v, ...MARCOS_TRATAMENTO);
      // A new opening after the patient already went to Dentística = a new tooth/episode
      // (coming back for the same tooth needs no new access to the pulp).
      if (atual?.dentistica && !atual.retornoEndoAposDentistica && temMarco(v, 'abertura')) fechar();
      if (!atual && tratamento) abrir(v);
      if (!atual) continue;

      atual.eventoIds.push(...v.ids);
      if (v.presente) {
        atual.diasEndo.add(v.dia);
        atual.ultimaEndo = v.dia;
      } else if (v.falta) atual.faltasEndo++;
      else if (v.agendado && !atual.proximoEndo) atual.proximoEndo = v.dia;
      if (atual.dentistica && !atual.retornoEndoAposDentistica && v.dia > atual.dentistica.dia && (v.presente || v.agendado)) {
        const ev = v.eventos[0];
        atual.retornoEndoAposDentistica = { dia: v.dia, agendado: !v.presente, profissional: ev.profissional_nome };
      }

      if (temMarco(v, 'abertura')) atual.aberturas++;
      if (temMarco(v, 'curativo')) atual.curativos++;
      if (temMarco(v, 'conclusao', 'retratamento')) {
        const ev = v.eventos.find((e) => temMarco(e, 'conclusao', 'retratamento'));
        const proc = ev.procedimentos.find((p) => p.marco === 'conclusao' || p.marco === 'retratamento');
        atual.conclusao = {
          dia: v.dia,
          profissional: { id: ev.profissional_id, nome: ev.profissional_nome },
          procedimento: proc?.descricao ?? null,
          retratamento: proc?.marco === 'retratamento',
        };
        fechar();
      }
    } else if (atual) {
      atual.eventoIds.push(...v.ids);
      if (!atual.dentistica && temMarco(v, 'fechamento_dentistica')) {
        atual.dentistica = {
          ...fechamentoDent(v),
          sessoesEndoAntes: atual.diasEndo.size,
          diasDesdeUltimaEndo: atual.ultimaEndo ? diffDias(atual.ultimaEndo, paraDataLocal(v.dia)) : null,
          diasObservados: diffDias(v.dia, refData),
        };
      }
    } else if (ultimoConcluido && !ultimoConcluido.restauracaoPosEndo && temMarco(v, 'fechamento_dentistica')) {
      // The expected path: canal closed in Endo, then the tooth restored in Dentística.
      ultimoConcluido.restauracaoPosEndo = { ...fechamentoDent(v), dias: diffDias(ultimoConcluido.conclusao.dia, paraDataLocal(v.dia)) };
      ultimoConcluido.eventoIds.push(...v.ids);
    }
  }
  if (atual) fechar();
  return lista;
}

function finalizar(e, { prazo, refData }) {
  const d = (a, b) => diffDias(a, paraDataLocal(b));
  e.sessoesEndo = e.diasEndo.size;
  delete e.diasEndo;
  e.diasAteConclusao = e.conclusao ? d(e.inicio, e.conclusao.dia) : null;
  if (e.dentistica) e.dentistica.diasDesdeAbertura = d(e.inicio, e.dentistica.dia);
  e.diasDesdeUltimaEndo = e.ultimaEndo ? diffDias(e.ultimaEndo, refData) : null;

  if (e.conclusao) e.resultado = e.dentistica ? 'dentistica_depois_endo' : 'concluido_endo';
  else if (e.dentistica) {
    if (e.retornoEndoAposDentistica) e.resultado = 'dentistica_retornou_endo';
    else e.resultado = e.dentistica.diasDesdeAbertura <= prazo ? 'dentistica_no_prazo' : 'dentistica_fora_prazo';
  } else {
    const continua = e.proximoEndo || (e.diasDesdeUltimaEndo != null && e.diasDesdeUltimaEndo < prazo);
    e.resultado = continua ? 'em_andamento' : 'sem_fechamento';
  }
  e.fim = e.conclusao?.dia ?? e.dentistica?.dia ?? e.ultimaEndo ?? e.inicio;
}

// ---------------------------------------------------------------------------
// Overview, episode list and one patient's path.
// ---------------------------------------------------------------------------

function mediana(valores) {
  const v = valores.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}
function media(valores) {
  const v = valores.filter((x) => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}
function faixas(valores) {
  const contagem = FAIXAS_DIAS.map((f) => ({ rotulo: f.rotulo, quantidade: 0 }));
  for (const x of valores) {
    if (x == null) continue;
    contagem[FAIXAS_DIAS.findIndex((f) => x <= f.ate)].quantidade++;
  }
  return contagem;
}
const contarResultados = (lista) => Object.fromEntries(RESULTADOS.map((r) => [r, lista.filter((e) => e.resultado === r).length]));

const ordenarPorNome = (lista) => lista.sort((a, b) => compararNomes(a.nome ?? '', b.nome ?? ''));
const SEM_CANAL = new Set(['dentistica_no_prazo', 'dentistica_fora_prazo', 'dentistica_retornou_endo']);
const FECHADOS = new Set(['concluido_endo', 'dentistica_depois_endo']);
const taxa = (n, d) => (d ? n / d : null);

export function filtrarEpisodios(episodios, f = {}, pacientePorId) {
  const profissional = f.profissional_id ? Number(f.profissional_id) : null;
  const dentistaDent = f.dentista_dentistica_id ? Number(f.dentista_dentistica_id) : null;
  const resultados = f.resultado ? String(f.resultado).split(',') : null;
  if (resultados?.some((r) => !RESULTADOS.includes(r))) throw new ErroValidacao('Resultado inválido');
  const busca = normalizarTexto(f.busca);
  const digitos = somenteDigitos(f.busca);
  return episodios.filter((e) => {
    if (profissional && e.profissionalAbertura.id !== profissional) return false;
    if (dentistaDent && e.dentistica?.profissional.id !== dentistaDent && e.restauracaoPosEndo?.profissional.id !== dentistaDent) return false;
    if (f.inicio && e.inicio < f.inicio) return false;
    if (f.fim && e.inicio > f.fim) return false;
    if (f.somente_abertura === 'true' && !e.inicioPorAbertura) return false;
    if (resultados && !resultados.includes(e.resultado)) return false;
    if (busca) {
      const p = pacientePorId.get(e.paciente_id);
      const porNome = normalizarTexto(p?.nome).includes(busca);
      const porNumero = digitos.length >= 4 && (p?.cns.includes(digitos) || somenteDigitos(p?.telefones).includes(digitos));
      if (!porNome && !porNumero) return false;
    }
    return true;
  });
}

export async function painelVerificacao(f = {}) {
  const prazo = validarPrazo(f.prazo);
  const V = await verificacaoEndoDentistica(prazo);
  const lista = filtrarEpisodios(V.episodios, { ...f, resultado: '', busca: '' }, V.pacientePorId);

  const porResultado = contarResultados(lista);
  const concluidos = lista.filter((e) => e.conclusao);
  // Time/session stats only where the opening is in the data: an episode whose
  // first record is already the closure would read as "0 days" by construction.
  const medidos = concluidos.filter((e) => e.inicioPorAbertura);
  const naDentistica = lista.filter((e) => e.dentistica && !e.conclusao);
  const alvo = lista.filter((e) => e.resultado === 'dentistica_no_prazo');
  const comRestauracao = concluidos.filter((e) => e.restauracaoPosEndo);

  // Per opening professional (Endo). Rates use the DECIDED episodes (everything
  // but "em andamento") so a dentist with many recent openings is not penalised
  // for cases that simply had no time to close yet.
  const porProf = new Map();
  for (const e of lista) {
    const k = e.profissionalAbertura.id;
    const acc = porProf.get(k) ?? {
      profissional_id: k, nome: e.profissionalAbertura.nome, episodios: 0, ...contarResultados([]),
      dias: [], sessoes: [], diasDent: [], pacientes: new Set(), faltas: 0, comAbertura: 0,
    };
    acc.episodios++;
    acc[e.resultado]++;
    acc.pacientes.add(e.paciente_id);
    acc.faltas += e.faltasEndo;
    if (e.inicioPorAbertura) acc.comAbertura++;
    if (e.conclusao && e.inicioPorAbertura) { acc.dias.push(e.diasAteConclusao); acc.sessoes.push(e.sessoesEndo); }
    if (e.dentistica && !e.conclusao) acc.diasDent.push(e.dentistica.diasDesdeAbertura);
    porProf.set(k, acc);
  }
  // Dentística: every restoration tied to an Endo episode — before the canal
  // was closed (the problem) or after it (the expected path).
  const porProfDent = new Map();
  const novoDent = (p) => ({
    profissional_id: p.id, nome: p.nome, total: 0, semCanal: 0, no_prazo: 0, fora_prazo: 0, retornou_endo: 0,
    depois_endo: 0, posEndo: 0, diasPosEndo: [], diasAbertura: [], pacientes: new Set(),
  });
  for (const e of lista) {
    if (e.dentistica) {
      const k = e.dentistica.profissional.id;
      const acc = porProfDent.get(k) ?? novoDent(e.dentistica.profissional);
      acc.total++;
      acc.pacientes.add(e.paciente_id);
      if (e.resultado === 'dentistica_depois_endo') acc.depois_endo++;
      else {
        acc.semCanal++;
        acc.diasAbertura.push(e.dentistica.diasDesdeAbertura);
        if (e.resultado === 'dentistica_no_prazo') acc.no_prazo++;
        else if (e.resultado === 'dentistica_fora_prazo') acc.fora_prazo++;
        else acc.retornou_endo++;
      }
      porProfDent.set(k, acc);
    }
    if (e.restauracaoPosEndo) {
      const k = e.restauracaoPosEndo.profissional.id;
      const acc = porProfDent.get(k) ?? novoDent(e.restauracaoPosEndo.profissional);
      acc.total++;
      acc.posEndo++;
      acc.pacientes.add(e.paciente_id);
      acc.diasPosEndo.push(e.restauracaoPosEndo.dias);
      porProfDent.set(k, acc);
    }
  }
  // Where the "closed in Dentística" cases come from: Endo opener × Dentística restorer.
  const cruz = new Map();
  for (const e of naDentistica) {
    const chave = `${e.profissionalAbertura.id}|${e.dentistica.profissional.id}`;
    const acc = cruz.get(chave) ?? {
      endo_id: e.profissionalAbertura.id, endo_nome: e.profissionalAbertura.nome,
      dentistica_id: e.dentistica.profissional.id, dentistica_nome: e.dentistica.profissional.nome, total: 0, no_prazo: 0,
    };
    acc.total++;
    if (e.resultado === 'dentistica_no_prazo') acc.no_prazo++;
    cruz.set(chave, acc);
  }
  const decididosClinica = lista.length - porResultado.em_andamento;
  // Monthly series by opening month.
  const porMes = new Map();
  for (const e of lista) {
    const m = e.inicio.slice(0, 7);
    const acc = porMes.get(m) ?? { mes: m, total: 0, ...contarResultados([]) };
    acc.total++;
    acc[e.resultado]++;
    porMes.set(m, acc);
  }
  // Procedures that closed the tooth in Dentística (no Endo closure).
  const procsDent = new Map();
  for (const e of naDentistica) for (const d of e.dentistica.procedimentos) procsDent.set(d, (procsDent.get(d) ?? 0) + 1);
  const procsConclusao = new Map();
  for (const e of concluidos) if (e.conclusao.procedimento) procsConclusao.set(e.conclusao.procedimento, (procsConclusao.get(e.conclusao.procedimento) ?? 0) + 1);

  const mesesDisponiveis = [...new Set(V.episodios.map((e) => e.inicio.slice(0, 7)))].sort();

  return {
    referencia: V.referencia,
    prazo,
    dadosDesde: V.dadosDesde,
    dadosAte: V.dadosAte,
    mesesDisponiveis,
    profissionais: ordenarPorNome([...new Map(V.episodios.map((e) => [e.profissionalAbertura.id, e.profissionalAbertura])).values()]),
    profissionaisDentistica: ordenarPorNome([...new Map(V.episodios.flatMap((e) => [e.dentistica?.profissional, e.restauracaoPosEndo?.profissional]).filter(Boolean).map((p) => [p.id, p])).values()]),
    kpis: {
      episodios: lista.length,
      pacientes: new Set(lista.map((e) => e.paciente_id)).size,
      inicioAnterior: lista.filter((e) => !e.inicioPorAbertura).length,
      fechadosEndo: concluidos.length,
      foramDentisticaSemFechar: naDentistica.length,
      alvo: alvo.length,
      fechadosMedidos: medidos.length,
      medianaDiasConclusao: mediana(medidos.map((e) => e.diasAteConclusao)),
      mediaDiasConclusao: media(medidos.map((e) => e.diasAteConclusao)),
      medianaSessoes: mediana(medidos.map((e) => e.sessoesEndo)),
      mediaSessoes: media(medidos.map((e) => e.sessoesEndo)),
      medianaDiasDentistica: mediana(naDentistica.map((e) => e.dentistica.diasDesdeAbertura)),
      restauradosAposEndo: comRestauracao.length,
      medianaDiasRestauracao: mediana(comRestauracao.map((e) => e.restauracaoPosEndo.dias)),
      faltasEndo: lista.reduce((s, e) => s + e.faltasEndo, 0),
      decididos: decididosClinica,
      taxaFechamento: taxa(concluidos.length, decididosClinica),
      taxaAlvo: taxa(alvo.length, decididosClinica),
      taxaSemFechamento: taxa(porResultado.sem_fechamento, decididosClinica),
      taxaSemCanalDentistica: taxa(naDentistica.length, naDentistica.length + comRestauracao.length + porResultado.dentistica_depois_endo),
    },
    porResultado,
    tempoConclusao: faixas(medidos.map((e) => e.diasAteConclusao)),
    tempoDentistica: faixas(naDentistica.map((e) => e.dentistica.diasDesdeAbertura)),
    sessoesConclusao: [1, 2, 3, 4, 5].map((n) => ({
      rotulo: n === 5 ? '5+' : String(n),
      quantidade: medidos.filter((e) => (n === 5 ? e.sessoesEndo >= 5 : e.sessoesEndo === n)).length,
    })),
    serieMensal: [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes)),
    porProfissional: [...porProf.values()]
      .map(({ dias, sessoes, diasDent, pacientes, ...acc }) => {
        const fechados = acc.concluido_endo + acc.dentistica_depois_endo;
        const decididos = acc.episodios - acc.em_andamento;
        const semCanal = acc.dentistica_no_prazo + acc.dentistica_fora_prazo + acc.dentistica_retornou_endo;
        return {
          ...acc,
          pacientes: pacientes.size,
          fechados,
          semCanal,
          decididos,
          taxaFechamento: taxa(fechados, decididos),
          taxaAlvo: taxa(acc.dentistica_no_prazo, decididos),
          taxaSemFechamento: taxa(acc.sem_fechamento, decididos),
          medianaDias: mediana(dias),
          mediaDias: media(dias),
          medianaSessoes: mediana(sessoes),
          mediaSessoes: media(sessoes),
          medianaDiasDentistica: mediana(diasDent),
          fechadosMedidos: dias.length,
        };
      })
      .sort((a, b) => b.episodios - a.episodios),
    porProfissionalDentistica: [...porProfDent.values()]
      .map(({ diasPosEndo, diasAbertura, pacientes, ...acc }) => ({
        ...acc,
        pacientes: pacientes.size,
        taxaSemCanal: taxa(acc.semCanal, acc.total),
        medianaDiasPosEndo: mediana(diasPosEndo),
        medianaDiasAbertura: mediana(diasAbertura),
      }))
      .sort((a, b) => b.total - a.total),
    cruzamento: [...cruz.values()].sort((a, b) => b.total - a.total),
    procedimentosDentistica: [...procsDent.entries()].map(([descricao, quantidade]) => ({ descricao, quantidade })).sort((a, b) => b.quantidade - a.quantidade),
    procedimentosConclusao: [...procsConclusao.entries()].map(([descricao, quantidade]) => ({ descricao, quantidade })).sort((a, b) => b.quantidade - a.quantidade),
    marcos: Object.fromEntries(Object.entries(MARCOS_ENDODONTIA).map(([k, m]) => [k, m])),
  };
}

const ORDENACOES = {
  resultado: (a, b) => ORDEM_RESULTADO[a.resultado] - ORDEM_RESULTADO[b.resultado] || b.inicio.localeCompare(a.inicio),
  inicio: (a, b) => b.inicio.localeCompare(a.inicio),
  dias: (a, b) => ((b.diasAteConclusao ?? b.dentistica?.diasDesdeAbertura ?? -1) - (a.diasAteConclusao ?? a.dentistica?.diasDesdeAbertura ?? -1)),
  sessoes: (a, b) => b.sessoesEndo - a.sessoesEndo,
};

function linhaEpisodio(e, V) {
  const p = V.pacientePorId.get(e.paciente_id);
  const { eventoIds, ...resto } = e;
  return {
    ...resto,
    paciente: { id: p.id, nome: p.nome, cns: p.cns, telefones: p.telefones, idade: idadeEmAnos(p.data_nascimento, paraDataLocal(V.referencia)), municipio: p.municipio },
  };
}

export async function listarEpisodios(f = {}) {
  const prazo = validarPrazo(f.prazo);
  const V = await verificacaoEndoDentistica(prazo);
  const cmp = ORDENACOES[f.ordenar_por] ?? ORDENACOES.resultado;
  const lista = filtrarEpisodios(V.episodios, f, V.pacientePorId).sort(cmp);
  return { V, lista: lista.map((e) => linhaEpisodio(e, V)) };
}

/*
 * One row per PATIENT (a patient can have several episodes = several teeth).
 * The row's "situação" is its most serious episode; filters on outcome keep a
 * patient when ANY of its episodes matches.
 */
const ORDENACOES_PACIENTE = {
  gravidade: (a, b) => ORDEM_RESULTADO[a.pior] - ORDEM_RESULTADO[b.pior] || (b.diasSemEndo ?? -1) - (a.diasSemEndo ?? -1),
  nome: (a, b) => compararNomes(a.paciente.nome, b.paciente.nome),
  ultima_endo: (a, b) => (b.ultimaEndo ?? '').localeCompare(a.ultimaEndo ?? ''),
  dias_sem_endo: (a, b) => (b.diasSemEndo ?? -1) - (a.diasSemEndo ?? -1),
  episodios: (a, b) => b.episodios.length - a.episodios.length,
};
export const CHAVES_ORDENACAO_PACIENTE = Object.keys(ORDENACOES_PACIENTE);

export async function listarPacientesEndo(f = {}) {
  const prazo = validarPrazo(f.prazo);
  const V = await verificacaoEndoDentistica(prazo);
  const resultados = f.resultado ? String(f.resultado).split(',') : null;
  if (resultados?.some((r) => !RESULTADOS.includes(r))) throw new ErroValidacao('Resultado inválido');
  const doFiltro = filtrarEpisodios(V.episodios, { ...f, resultado: '' }, V.pacientePorId);

  const porPaciente = new Map();
  for (const e of doFiltro) {
    if (!porPaciente.has(e.paciente_id)) porPaciente.set(e.paciente_id, []);
    porPaciente.get(e.paciente_id).push(e);
  }
  const refData = paraDataLocal(V.referencia);
  const contagem = Object.fromEntries(RESULTADOS.map((r) => [r, 0]));
  let linhas = [];
  for (const [id, eps] of porPaciente) {
    const p = V.pacientePorId.get(id);
    const pior = eps.reduce((m, e) => (ORDEM_RESULTADO[e.resultado] < ORDEM_RESULTADO[m] ? e.resultado : m), eps[0].resultado);
    for (const r of new Set(eps.map((e) => e.resultado))) contagem[r]++;
    if (resultados && !eps.some((e) => resultados.includes(e.resultado))) continue;
    const ultimaEndo = eps.map((e) => e.ultimaEndo).filter(Boolean).sort().pop() ?? null;
    const proximoEndo = eps.map((e) => e.proximoEndo).filter(Boolean).sort()[0] ?? null;
    const dent = eps.map((e) => e.dentistica).filter(Boolean).sort((a, b) => b.dia.localeCompare(a.dia))[0] ?? null;
    linhas.push({
      paciente: { id: p.id, nome: p.nome, cns: p.cns, telefones: p.telefones, idade: idadeEmAnos(p.data_nascimento, refData), municipio: p.municipio, bairro: p.bairro },
      pior,
      episodios: eps.map((e) => ({ id: e.id, resultado: e.resultado, inicio: e.inicio })),
      inicio: eps[0].inicio,
      ultimaEndo,
      proximoEndo,
      diasSemEndo: ultimaEndo ? diffDias(ultimaEndo, refData) : null,
      sessoesEndo: eps.reduce((s, e) => s + e.sessoesEndo, 0),
      faltasEndo: eps.reduce((s, e) => s + e.faltasEndo, 0),
      fechadosEndo: eps.filter((e) => FECHADOS.has(e.resultado)).length,
      semCanalDentistica: eps.filter((e) => SEM_CANAL.has(e.resultado)).length,
      dentistasEndo: [...new Set(eps.map((e) => e.profissionalAbertura.nome))],
      dentistica: dent ? { dia: dent.dia, profissional: dent.profissional.nome, diasDesdeAbertura: dent.diasDesdeAbertura } : null,
    });
  }
  linhas = linhas.sort(ORDENACOES_PACIENTE[f.ordenar_por] ?? ORDENACOES_PACIENTE.gravidade);
  return { V, linhas, contagem, totalPacientes: porPaciente.size };
}

export async function caminhoPaciente(pacienteId, prazoBruto) {
  const prazo = validarPrazo(prazoBruto);
  const V = await verificacaoEndoDentistica(prazo);
  const p = V.pacientePorId.get(pacienteId);
  if (!p) {
    const err = new Error('Paciente sem histórico em Endodontia');
    err.status = 404;
    throw err;
  }
  const episodios = V.episodios.filter((e) => e.paciente_id === pacienteId);
  const episodioDoEvento = new Map();
  for (const e of episodios) for (const id of e.eventoIds) episodioDoEvento.set(id, e.id);
  const cadastro = await primeiro('SELECT nome_mae, DATE_FORMAT(dados_em, \'%Y-%m-%d\') AS dados_em FROM pacientes WHERE id = ?', [pacienteId]);
  return {
    referencia: V.referencia,
    prazo,
    paciente: { ...p, ...cadastro, idade: idadeEmAnos(p.data_nascimento, paraDataLocal(V.referencia)) },
    episodios: episodios.map((e) => linhaEpisodio(e, V)),
    eventos: (V.eventosPorPaciente.get(pacienteId) ?? []).map((ev) => ({ ...ev, episodio_id: episodioDoEvento.get(ev.id) ?? null })),
  };
}
