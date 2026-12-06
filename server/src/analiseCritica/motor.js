// Critical analysis of professional production (Visão Clínica → Análise
// crítica). One engine over records in the layout of the test base
// (docs/ANALISE_CRITICA.md): the SISREG data already imported is converted
// to it (fontes.js), and an uploaded CSV in that layout is read as is.
//
// It cleans the records (duplicates, inverted dates, names written in
// different ways), computes the indicators and raises the alerts of the
// eight scenarios of the plan. Pure: no database, no clock.
import { normalizarTexto } from '../lib/texto.js';

/** Thresholds of the alerts. Shown on screen ("Como calculamos") and in the gabarito. */
export const REGRAS = {
  volumeMinimo: 20, // atendimentos com desfecho (realizado ou faltoso) para avaliar um profissional ou especialidade
  absenteismoAlerta: 0.35, // absenteísmo elevado: a partir de 35%…
  absenteismoAcimaDaMedia: 0.15, // …e ao menos 15 pontos acima da média geral
  concentracaoMinimo: 10, // atendimentos com desfecho no recorte profissional × UBS ou × turno
  concentracaoAlerta: 0.5, // absenteísmo concentrado: 50% ou mais no recorte…
  concentracaoAcimaDaMedia: 0.25, // …25 pontos acima da média geral…
  concentracaoAcimaDoProfissional: 0.20, // …e 20 pontos acima do próprio profissional (não é o perfil dele em tudo)
  esperaMinimaOutlier: 90, // espera atípica: no mínimo 90 dias…
  esperaIqr: 3, // …e acima de Q3 + 3 × IQR da especialidade
  filaFolgaDias: 30, // fila invertida: solicitado ao menos 30 dias depois de um caso de espera atípica…
  filaRapidaDias: 7, // …atendido em até 7 dias e antes dele
  mixMinimo: 20, // consultas iniciais + retornos para avaliar o mix
  mixRetornoAlto: 0.85, // retornos a partir de 85% das consultas
  mixRetornoBaixo: 0.10, // retornos até 10% das consultas
  mixDiferencaPares: 0.20, // e 20 pontos de diferença dos colegas da mesma especialidade
  variacaoMinimo: 15, // atendimentos com desfecho em cada unidade/turno comparado
  variacaoPontos: 0.25, // diferença de absenteísmo entre unidades/turnos do mesmo profissional
  serieBaseMinima: 15, // realizados no mês anterior para avaliar a série
  serieQueda: 0.5, // queda de 50% ou mais de um mês para o outro
  seriePico: 1.0, // alta de 100% ou mais
  devolucaoMinimo: 20, // registros com desfecho para avaliar devolução
  devolucaoAlerta: 0.20, // devolução a partir de 20%
  idsPorAlerta: 200, // registros listados em cada alerta
};

export const STATUS = ['Realizado', 'Faltoso', 'Cancelado', 'Devolvido', 'Pendente'];
export const TIPOS = ['Consulta Inicial', 'Retorno', 'Exame', 'Procedimento'];
export const TURNOS = ['Manhã', 'Tarde', 'Noite'];

const MAPA_STATUS = {
  realizado: 'Realizado', compareceu: 'Realizado', confirmado: 'Realizado', executado: 'Realizado',
  faltoso: 'Faltoso', falta: 'Faltoso', faltou: 'Faltoso', ausente: 'Faltoso',
  cancelado: 'Cancelado', devolvido: 'Devolvido', pendente: 'Pendente', agendado: 'Pendente',
};
const MAPA_TIPO = {
  'consulta inicial': 'Consulta Inicial', 'primeira consulta': 'Consulta Inicial', consulta: 'Consulta Inicial',
  retorno: 'Retorno', exame: 'Exame', procedimento: 'Procedimento',
};
const MAPA_TURNO = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };

const limpo = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const MS_DIA = 86400000;
const numeroDoDia = (d) => (d ? Math.round(Date.parse(`${d}T00:00:00Z`) / MS_DIA) : null);
const taxa = (parte, total) => (total > 0 ? parte / total : null);

function quantil(ordenados, q) {
  if (!ordenados.length) return null;
  const pos = (ordenados.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  return ordenados[base + 1] === undefined ? ordenados[base] : ordenados[base] + resto * (ordenados[base + 1] - ordenados[base]);
}

/**
 * One raw record → normalized record, keeping the original values that the
 * cleaning reports on. Dates are 'YYYY-MM-DD' or null.
 */
export function normalizarRegistro(bruto, linha) {
  const status = MAPA_STATUS[normalizarTexto(bruto.status_agendamento)] ?? 'Pendente';
  const tipo = MAPA_TIPO[normalizarTexto(bruto.tipo_atendimento)] ?? 'Procedimento';
  const turno = MAPA_TURNO[normalizarTexto(bruto.turno)] ?? 'Não informado';
  const data = (v) => (ehData(limpo(v)) ? limpo(v) : null);
  const dataAgendamento = data(bruto.data_agendamento);
  const competenciaInformada = limpo(bruto.competencia);
  const competencia = /^\d{4}-\d{2}$/.test(competenciaInformada)
    ? competenciaInformada
    : (dataAgendamento ?? data(bruto.data_execucao) ?? data(bruto.data_solicitacao) ?? '').slice(0, 7) || 'sem competência';
  const dataSolicitacao = data(bruto.data_solicitacao);
  const dataExecucao = data(bruto.data_execucao);
  return {
    linha,
    id: limpo(bruto.id_registro) || `linha ${linha}`,
    competencia,
    unidadeExecutante: limpo(bruto.unidade_executante) || 'Não informada',
    unidadeSolicitante: limpo(bruto.unidade_solicitante) || 'Não informada',
    turno,
    profissionalId: limpo(bruto.profissional_id),
    nomeBruto: bruto.profissional_nome == null ? '' : String(bruto.profissional_nome),
    especialidade: limpo(bruto.especialidade_ou_procedimento) || 'Não informada',
    tipo,
    status,
    dataSolicitacao,
    dataAgendamento,
    dataExecucao,
    nSolicitacao: numeroDoDia(dataSolicitacao), // dates as day numbers: compared many times
    nExecucao: numeroDoDia(dataExecucao),
    pacienteId: limpo(bruto.paciente_id),
    faixaEtaria: limpo(bruto.faixa_etaria) || 'Não informada',
    municipio: limpo(bruto.municipio_residencia) || 'Não informado',
  };
}

const misto = (t) => (t !== t.toUpperCase() && t !== t.toLowerCase() ? 1 : 0);

/**
 * The professional of each record: by id when there is one; without id, by
 * the name (accents, case and spaces ignored), matched to the id that name
 * has elsewhere. The name shown is the most frequent spelling.
 */
function resolverProfissionais(registros) {
  const idDoNome = new Map();
  for (const r of registros) {
    const chave = normalizarTexto(r.nomeBruto);
    if (r.profissionalId && chave && !idDoNome.has(chave)) idDoNome.set(chave, r.profissionalId);
  }
  const grafias = new Map(); // profissional → Map(grafia limpa → vezes)
  const brutas = new Map(); // profissional → Set(grafia como veio)
  for (const r of registros) {
    const chaveNome = normalizarTexto(r.nomeBruto);
    r.profissional = r.profissionalId || idDoNome.get(chaveNome) || (chaveNome ? `nome:${chaveNome}` : 'sem profissional');
    if (!chaveNome) continue;
    const g = grafias.get(r.profissional) ?? new Map();
    g.set(limpo(r.nomeBruto), (g.get(limpo(r.nomeBruto)) ?? 0) + 1);
    grafias.set(r.profissional, g);
    const b = brutas.get(r.profissional) ?? new Set();
    b.add(r.nomeBruto);
    brutas.set(r.profissional, b);
  }
  const nomes = new Map();
  for (const [prof, g] of grafias) {
    // The most frequent spelling; on a tie, the one in mixed case (as typed in a register).
    const [nome] = [...g.entries()].sort((a, b) => b[1] - a[1] || misto(b[0]) - misto(a[0]) || a[0].localeCompare(b[0]))[0];
    nomes.set(prof, nome);
  }
  return { nomes, brutas };
}

/** Indicators of a group of (clean) records. */
export function indicadores(lista) {
  const c = { registros: lista.length, realizados: 0, faltosos: 0, cancelados: 0, devolvidos: 0, pendentes: 0, iniciais: 0, retornos: 0 };
  const esperas = [];
  for (const r of lista) {
    if (r.status === 'Realizado') c.realizados++;
    else if (r.status === 'Faltoso') c.faltosos++;
    else if (r.status === 'Cancelado') c.cancelados++;
    else if (r.status === 'Devolvido') c.devolvidos++;
    else c.pendentes++;
    // Care mix of the professional's agenda: only what reached it (realized or missed).
    if (r.status === 'Realizado' || r.status === 'Faltoso') {
      if (r.tipo === 'Consulta Inicial') c.iniciais++;
      else if (r.tipo === 'Retorno') c.retornos++;
    }
    if (r.espera != null) esperas.push(r.espera);
  }
  esperas.sort((a, b) => a - b);
  const desfecho = c.realizados + c.faltosos;
  const comDesfecho = c.registros - c.pendentes;
  return {
    ...c,
    desfecho,
    absenteismo: taxa(c.faltosos, desfecho),
    taxaRealizacao: taxa(c.realizados, comDesfecho),
    devolucao: taxa(c.devolvidos, comDesfecho),
    retornoPct: taxa(c.retornos, c.iniciais + c.retornos),
    esperaMediana: quantil(esperas, 0.5),
    esperaP90: quantil(esperas, 0.9),
    esperaMedia: esperas.length ? esperas.reduce((s, v) => s + v, 0) / esperas.length : null,
    comEspera: esperas.length,
  };
}

function agrupar(lista, chave) {
  const grupos = new Map();
  for (const r of lista) {
    const k = chave(r);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(r);
  }
  return grupos;
}

const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')}%`);
const pontos = (v) => `${(v * 100).toFixed(1).replace('.', ',')} p.p.`;

/**
 * Runs the analysis. `brutos`: records in the layout of the test base (raw
 * strings). `opcoes.competencias`: months in the period (the series counts a
 * month with no record as zero). `opcoes.verificarDuplicados` (default true):
 * false where each id is unique by construction (SISREG solicitação number).
 */
export function analisar(brutos, opcoes = {}) {
  const R = { ...REGRAS, ...(opcoes.regras ?? {}) };
  const todos = brutos.map((b, i) => normalizarRegistro(b, i + 2)); // line 1 of a file is the header
  const { nomes, brutas } = resolverProfissionais(todos);
  const nomeDe = (prof) => nomes.get(prof) ?? (prof === 'sem profissional' ? 'Sem profissional' : prof);

  // ---- Data cleaning -------------------------------------------------------
  const vistosId = new Set();
  const idsRepetidos = new Set();
  const vistosConteudo = new Set();
  const duplicados = [];
  const datasInvertidas = [];
  const realizadoSemExecucao = [];
  const semNome = [];
  for (const r of todos) {
    if (vistosId.has(r.id)) idsRepetidos.add(r.id);
    else vistosId.add(r.id);
    // Same patient, specialty, type, date and professional: the same appointment twice.
    if (opcoes.verificarDuplicados !== false && r.pacienteId && (r.dataAgendamento || r.dataSolicitacao)) {
      const chave = [r.pacienteId, normalizarTexto(r.especialidade), r.tipo, r.dataAgendamento ?? `s${r.dataSolicitacao}`, r.profissional].join('|');
      if (vistosConteudo.has(chave)) { r.duplicado = true; duplicados.push(r.id); } else vistosConteudo.add(chave);
    }
    r.datasInvertidas = Boolean(r.dataSolicitacao && (
      (r.dataExecucao && r.dataExecucao < r.dataSolicitacao) || (r.dataAgendamento && r.dataAgendamento < r.dataSolicitacao)));
    if (r.datasInvertidas) datasInvertidas.push(r.id);
    if (r.status === 'Realizado' && !r.dataExecucao) realizadoSemExecucao.push(r.id);
    if (!limpo(r.nomeBruto)) semNome.push(r.id);
    // Waiting time: only realized, dated and coherent records.
    r.espera = r.status === 'Realizado' && r.dataSolicitacao && r.dataExecucao && !r.datasInvertidas
      ? r.nExecucao - r.nSolicitacao : null;
  }
  const nomesInconsistentes = [];
  for (const [prof, variantes] of brutas) {
    const canonico = nomes.get(prof);
    const fora = [...variantes].filter((v) => v !== canonico);
    if (!fora.length) continue;
    const ids = todos.filter((r) => r.profissional === prof && limpo(r.nomeBruto) && r.nomeBruto !== canonico).map((r) => r.id);
    nomesInconsistentes.push({ profissional: prof, nome: canonico, variantes: fora, ids });
  }

  const validos = todos.filter((r) => !r.duplicado);
  const geral = indicadores(validos);
  const alertas = [];
  const alerta = (a) => alertas.push({
    gravidade: 'media', detalhe: null, competencia: null, ...a,
    registros: (a.registros ?? []).slice(0, R.idsPorAlerta), totalRegistros: (a.registros ?? []).length,
  });
  const entidadeProf = (prof) => ({ dimensao: 'profissional', entidade: prof, nome: nomeDe(prof) });
  const faltososDe = (lista) => lista.filter((r) => r.status === 'Faltoso').map((r) => r.id);

  // ---- Groups --------------------------------------------------------------
  const porProf = agrupar(validos, (r) => r.profissional);
  const porEsp = agrupar(validos, (r) => r.especialidade);
  const porSolicitante = agrupar(validos, (r) => r.unidadeSolicitante);
  const porExecutante = agrupar(validos, (r) => r.unidadeExecutante);
  const porTurno = agrupar(validos, (r) => r.turno);
  const porCompetencia = agrupar(validos, (r) => r.competencia);
  const competencias = [...new Set([...(opcoes.competencias ?? []), ...porCompetencia.keys()])].filter((c) => c !== 'sem competência').sort();

  // 2. Absenteeism: high by professional, specialty, requesting unit, shift
  // and executing unit; concentrated in one UBS or shift of a professional.
  // A UBS, shift or unit high as a whole is one alert: the professionals'
  // cuts that fall in it are not repeated (the group explains them).
  const limiteAbs = Math.max(R.absenteismoAlerta, (geral.absenteismo ?? 0) + R.absenteismoAcimaDaMedia);
  const elevados = { unidadeSolicitante: new Set(), turno: new Set(), unidadeExecutante: new Set() };
  for (const [dimensao, grupos, campo] of [
    ['profissional', porProf], ['especialidade', porEsp], ['unidade_solicitante', porSolicitante, 'unidadeSolicitante'],
    ['turno', porTurno, 'turno'], ['unidade_executante', porExecutante, 'unidadeExecutante'],
  ]) {
    for (const [chave, lista] of grupos) {
      const i = indicadores(lista);
      if (i.desfecho < R.volumeMinimo || i.absenteismo < limiteAbs) continue;
      if (campo) elevados[campo].add(chave);
      alerta({
        tipo: 'absenteismo_elevado', gravidade: i.absenteismo >= 0.5 ? 'alta' : 'media', dimensao, entidade: chave,
        nome: dimensao === 'profissional' ? nomeDe(chave) : chave, valor: i.absenteismo, referencia: geral.absenteismo,
        texto: `Absenteísmo de ${pct(i.absenteismo)} (${i.faltosos} faltas em ${i.desfecho} atendimentos), contra ${pct(geral.absenteismo)} no geral.`,
        registros: faltososDe(lista),
      });
    }
  }
  const limiteConc = Math.max(R.concentracaoAlerta, (geral.absenteismo ?? 0) + R.concentracaoAcimaDaMedia);
  for (const [prof, lista] of porProf) {
    const doProfissional = indicadores(lista).absenteismo;
    for (const [campo, rotulo, recorteNome] of [['unidadeSolicitante', 'UBS solicitante', 'unidade_solicitante'], ['turno', 'turno', 'turno']]) {
      for (const [valor, recorte] of agrupar(lista, (r) => r[campo])) {
        if (elevados[campo].has(valor)) continue;
        const i = indicadores(recorte);
        if (i.desfecho < R.concentracaoMinimo || i.absenteismo < limiteConc) continue;
        if (i.absenteismo - doProfissional < R.concentracaoAcimaDoProfissional) continue;
        alerta({
          tipo: 'absenteismo_concentrado', gravidade: 'alta', ...entidadeProf(prof), detalhe: valor, recorte: recorteNome,
          valor: i.absenteismo, referencia: geral.absenteismo,
          texto: `${pct(i.absenteismo)} de faltas no ${rotulo} ${valor} (${i.faltosos} de ${i.desfecho}), contra ${pct(doProfissional)} do profissional no total e ${pct(geral.absenteismo)} no geral.`,
          registros: faltososDe(recorte),
        });
      }
    }
  }

  // 3. Queue: atypical waits per specialty, and quick cases served ahead of them.
  for (const [esp, lista] of porEsp) {
    const esperas = lista.filter((r) => r.espera != null).map((r) => r.espera).sort((a, b) => a - b);
    if (esperas.length < 4) continue;
    const q1 = quantil(esperas, 0.25);
    const q3 = quantil(esperas, 0.75);
    const mediana = quantil(esperas, 0.5);
    const limite = Math.max(R.esperaMinimaOutlier, q3 + R.esperaIqr * (q3 - q1));
    const atipicos = lista.filter((r) => r.espera != null && r.espera > limite).sort((a, b) => b.espera - a.espera);
    if (!atipicos.length) continue;
    alerta({
      tipo: 'espera_outlier', gravidade: atipicos[0].espera >= 2 * limite ? 'alta' : 'media', dimensao: 'especialidade', entidade: esp, nome: esp,
      valor: atipicos[0].espera, referencia: mediana,
      texto: `${atipicos.length} atendimento(s) com espera acima de ${Math.round(limite)} dias entre a solicitação e a execução (maior: ${atipicos[0].espera} dias; mediana da especialidade: ${Math.round(mediana)} dias).`,
      registros: atipicos.map((r) => r.id),
    });
    // B passed ahead of an atypical case A when it was requested at least
    // filaFolgaDias after A, served quickly, and before A. Atypical cases by
    // request date with the running latest execution: one binary search per B.
    const porSolicitacao = atipicos.map((a) => [a.nSolicitacao, a.nExecucao]).sort((x, y) => x[0] - y[0]);
    const execucaoMaisTarde = [];
    for (const [, e] of porSolicitacao) execucaoMaisTarde.push(Math.max(e, execucaoMaisTarde[execucaoMaisTarde.length - 1] ?? -Infinity));
    const aFrente = lista.filter((b) => {
      if (b.espera == null || b.espera > R.filaRapidaDias) return false;
      const limiteSolicitacao = b.nSolicitacao - R.filaFolgaDias;
      let inicio = 0, fim = porSolicitacao.length - 1, ultimo = -1;
      while (inicio <= fim) {
        const meio = (inicio + fim) >> 1;
        if (porSolicitacao[meio][0] <= limiteSolicitacao) { ultimo = meio; inicio = meio + 1; } else fim = meio - 1;
      }
      return ultimo >= 0 && execucaoMaisTarde[ultimo] > b.nExecucao;
    });
    if (aFrente.length) {
      alerta({
        tipo: 'fila_invertida', dimensao: 'especialidade', entidade: esp, nome: esp, valor: aFrente.length,
        texto: `${aFrente.length} atendimento(s) solicitados ao menos ${R.filaFolgaDias} dias depois e atendidos em até ${R.filaRapidaDias} dias, antes dos casos de espera atípica.`,
        registros: aFrente.map((r) => r.id),
      });
    }
  }

  // 4. Care mix: returns versus first consultations, compared with the
  // colleagues of the same specialty (some specialties barely use returns).
  const mixDaEspecialidade = new Map([...porEsp].map(([esp, lista]) => [esp, indicadores(lista)]));
  for (const [prof, lista] of porProf) {
    const i = indicadores(lista);
    if (i.iniciais + i.retornos < R.mixMinimo) continue;
    const alto = i.retornoPct >= R.mixRetornoAlto;
    if (!alto && i.retornoPct > R.mixRetornoBaixo) continue;
    // Colleagues: the professional's main specialty without the professional.
    const [esp] = [...agrupar(lista, (r) => r.especialidade)].sort((a, b) => b[1].length - a[1].length)[0];
    const doEsp = mixDaEspecialidade.get(esp);
    const proprio = indicadores(lista.filter((r) => r.especialidade === esp));
    const paresConsultas = doEsp.iniciais + doEsp.retornos - proprio.iniciais - proprio.retornos;
    const pares = paresConsultas >= R.mixMinimo ? (doEsp.retornos - proprio.retornos) / paresConsultas : geral.retornoPct;
    if (pares == null || Math.abs(i.retornoPct - pares) < R.mixDiferencaPares) continue;
    alerta({
      tipo: alto ? 'mix_retorno_alto' : 'mix_retorno_baixo', ...entidadeProf(prof), valor: i.retornoPct, referencia: pares,
      texto: alto
        ? `${pct(i.retornoPct)} das consultas são retorno (${i.retornos} retornos, ${i.iniciais} iniciais), contra ${pct(pares)} dos colegas de ${esp}: pouca entrada de casos novos; avaliar resolutividade e alta.`
        : `Só ${pct(i.retornoPct)} das consultas são retorno (${i.retornos} retornos, ${i.iniciais} iniciais), contra ${pct(pares)} dos colegas de ${esp}: avaliar o seguimento dos casos.`,
      registros: lista.filter((r) => r.tipo === (alto ? 'Retorno' : 'Consulta Inicial')).map((r) => r.id),
    });
  }

  // 5. Same professional in two units or shifts with very different absenteeism.
  for (const [prof, lista] of porProf) {
    for (const [campo, tipo, rotulo] of [['unidadeExecutante', 'variacao_unidade', 'unidade'], ['turno', 'variacao_turno', 'turno']]) {
      const grupos = [...agrupar(lista, (r) => r[campo])]
        .map(([valor, recorte]) => ({ valor, recorte, i: indicadores(recorte) }))
        .filter((g) => g.i.desfecho >= R.variacaoMinimo)
        .sort((a, b) => a.i.absenteismo - b.i.absenteismo);
      if (grupos.length < 2) continue;
      const menor = grupos[0];
      const maior = grupos[grupos.length - 1];
      const diferenca = maior.i.absenteismo - menor.i.absenteismo;
      if (diferenca < R.variacaoPontos || elevados[campo].has(maior.valor)) continue;
      alerta({
        tipo, ...entidadeProf(prof), detalhe: `${maior.valor} × ${menor.valor}`, valor: diferenca,
        texto: `Absenteísmo de ${pct(maior.i.absenteismo)} no ${rotulo} ${maior.valor} e de ${pct(menor.i.absenteismo)} no ${rotulo} ${menor.valor} (${pontos(diferenca)}); realizados: ${maior.i.realizados} × ${menor.i.realizados}.`,
        registros: faltososDe(maior.recorte),
      });
    }
  }

  // 6. Month-to-month series of realized care per professional.
  const series = new Map();
  for (const [prof, lista] of porProf) {
    const porMes = Object.fromEntries(competencias.map((c) => [c, 0]));
    for (const r of lista) if (r.status === 'Realizado' && r.competencia in porMes) porMes[r.competencia]++;
    series.set(prof, porMes);
    for (let k = 1; k < competencias.length; k++) {
      const antes = porMes[competencias[k - 1]];
      const agora = porMes[competencias[k]];
      if (antes < R.serieBaseMinima) continue;
      const variacao = (agora - antes) / antes;
      const queda = variacao <= -R.serieQueda;
      if (!queda && variacao < R.seriePico) continue;
      alerta({
        tipo: queda ? 'serie_queda' : 'serie_pico', gravidade: Math.abs(variacao) >= 0.75 ? 'alta' : 'media', ...entidadeProf(prof),
        competencia: competencias[k], valor: variacao,
        texto: `${queda ? 'Queda' : 'Alta'} de ${pct(Math.abs(variacao))} nos realizados: ${antes} em ${competencias[k - 1]} → ${agora} em ${competencias[k]}. ${queda ? 'Conferir férias, afastamento, bloqueio de agenda ou mudança de carga horária.' : 'Conferir mutirão, mudança de agenda ou lançamento acumulado.'}`,
        registros: lista.filter((r) => r.competencia === competencias[k] && r.status === 'Realizado').map((r) => r.id),
      });
    }
  }

  // 7. Returned requests by specialty and requesting unit.
  for (const [dimensao, grupos] of [['especialidade', porEsp], ['unidade_solicitante', porSolicitante]]) {
    for (const [chave, lista] of grupos) {
      const i = indicadores(lista);
      if (i.registros - i.pendentes < R.devolucaoMinimo || i.devolucao < R.devolucaoAlerta) continue;
      alerta({
        tipo: 'devolucao_alta', gravidade: i.devolucao >= 0.35 ? 'alta' : 'media', dimensao, entidade: chave, nome: chave,
        valor: i.devolucao, referencia: geral.devolucao,
        texto: `${pct(i.devolucao)} devolvidos (${i.devolvidos} de ${i.registros - i.pendentes}), contra ${pct(geral.devolucao)} no geral: revisar a qualidade dos encaminhamentos e a regulação.`,
        registros: lista.filter((r) => r.status === 'Devolvido').map((r) => r.id),
      });
    }
  }

  // 8. Data cleaning.
  const saneamento = (tipo, ids, texto) => {
    if (ids.length) alerta({ tipo, dimensao: 'dados', entidade: 'base', nome: 'Saneamento da base', valor: ids.length, texto, registros: ids });
  };
  saneamento('dado_duplicado', duplicados, `${duplicados.length} registro(s) repetem paciente, especialidade, tipo, data e profissional de outro: ficam fora dos indicadores.`);
  saneamento('id_repetido', [...idsRepetidos], `${idsRepetidos.size} id_registro aparece(m) em mais de uma linha.`);
  saneamento('data_invertida', datasInvertidas, `${datasInvertidas.length} registro(s) com execução ou agendamento antes da solicitação: ficam fora do tempo de espera.`);
  saneamento('realizado_sem_execucao', realizadoSemExecucao, `${realizadoSemExecucao.length} registro(s) "Realizado" sem data de execução: contam como realizados, mas ficam fora do tempo de espera.`);
  saneamento('profissional_sem_nome', semNome, `${semNome.length} registro(s) sem nome do profissional (identificados pelo profissional_id quando há).`);
  for (const n of nomesInconsistentes) {
    alerta({
      tipo: 'nome_inconsistente', dimensao: 'dados', entidade: n.profissional, nome: n.nome, valor: n.ids.length,
      texto: `Nome escrito de ${n.variantes.length + 1} formas (${n.variantes.map((v) => `"${v}"`).join(', ')}); unificado como "${n.nome}".`,
      registros: n.ids,
    });
  }

  const ORDEM = { alta: 0, media: 1 };
  alertas.sort((a, b) => (a.dimensao === 'dados') - (b.dimensao === 'dados') || ORDEM[a.gravidade] - ORDEM[b.gravidade]);

  const tabela = (grupos, nomear = (k) => k) => [...grupos]
    .map(([chave, lista]) => ({ chave, nome: nomear(chave), ...indicadores(lista) }))
    .sort((a, b) => b.registros - a.registros);

  return {
    regras: R,
    resumo: {
      ...geral, linhas: todos.length, profissionais: porProf.size,
      alertas: alertas.filter((a) => a.dimensao !== 'dados').length,
      problemasDados: alertas.filter((a) => a.dimensao === 'dados').length,
    },
    competencias: competencias.map((c) => ({ chave: c, nome: c, ...indicadores(porCompetencia.get(c) ?? []) })),
    profissionais: tabela(porProf, nomeDe).map((p) => ({ ...p, serie: series.get(p.chave) })),
    especialidades: tabela(porEsp),
    unidadesSolicitantes: tabela(porSolicitante),
    unidadesExecutantes: tabela(porExecutante),
    turnos: tabela(porTurno),
    alertas,
    saneamento: {
      duplicados: duplicados.length, idsRepetidos: idsRepetidos.size, datasInvertidas: datasInvertidas.length,
      realizadoSemExecucao: realizadoSemExecucao.length, semNome: semNome.length,
      nomesNormalizados: nomesInconsistentes.map(({ profissional, nome, variantes, ids }) => ({ profissional, nome, variantes, registros: ids.length })),
    },
  };
}
