import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerArquivoFaturamento, montarEstrutura, diasDoMes, diaDaSemana } from '../src/services/faturamento.js';
import { arquivo, linha } from './fixtures.js';

const CONSULTA = { codigo_interno: '0598025', codigo_unificado: '0301010153', descricao_procedimento: 'CONSULTA EM ODONTOLOGIA - DENTISTICA' };
const RESTAURACAO = { codigo_interno: '0253010', codigo_unificado: '0307010031', descricao_procedimento: 'RESTAURACAO DE DENTE PERMANENTE' };

test('leitor do faturamento guarda a linha original e a competência predominante', () => {
  const l = lerArquivoFaturamento(arquivo(
    linha({ ...CONSULTA, solicitacao: '1', data_agendamento: '02.09.2026', nome: 'PACIENTE; COM PONTO' }),
    linha({ ...RESTAURACAO, solicitacao: '1', data_agendamento: '02.09.2026' }),
    linha({ ...CONSULTA, solicitacao: '2', data_agendamento: '31.08.2026' }),
    linha({ ...CONSULTA, solicitacao: '3', data_agendamento: '99.99.2026' }),
  ));
  assert.equal(l.competencia, '2026-09');
  assert.deepEqual(l.periodo, { inicio: '2026-08-31', fim: '2026-09-02' });
  assert.equal(l.linhas.length, 3);
  assert.equal(l.totalErros, 1);
  assert.equal(l.linhas[0].categoria, 'consulta');
  assert.equal(l.linhas[1].categoria, 'procedimento');
  assert.ok(l.linhas[0].texto.startsWith('1;0598025;'));
  assert.ok(!/[\r\n]/.test(l.linhas[0].texto));
  assert.ok(l.cabecalho.startsWith('solicitacao;codigo_interno'));
});

test('dia só com consulta vira alerta; dia com procedimento não', () => {
  const l = lerArquivoFaturamento(arquivo(
    // Dia 01: só consultas (2 pacientes) → alerta
    linha({ ...CONSULTA, solicitacao: '10', data_agendamento: '01.09.2026', cns: '700000000000001' }),
    linha({ ...CONSULTA, solicitacao: '11', data_agendamento: '01.09.2026', cns: '700000000000002' }),
    // Dia 02: consulta + restauração → normal
    linha({ ...CONSULTA, solicitacao: '12', data_agendamento: '02.09.2026' }),
    linha({ ...RESTAURACAO, solicitacao: '12', data_agendamento: '02.09.2026' }),
    // Dia 03: o procedimento está pendente → com o filtro padrão conta só a consulta
    linha({ ...CONSULTA, solicitacao: '13', data_agendamento: '03.09.2026' }),
    linha({ ...RESTAURACAO, solicitacao: '14', data_agendamento: '03.09.2026', situacao: 'PENDENTE' }),
    // Outro profissional, só pendentes → nenhum dia atendido
    linha({ ...CONSULTA, solicitacao: '15', cpf_proficional_executante: '99999999999', nome_profissional_executante: 'DR OUTRO', situacao: 'PENDENTE' }),
  ));

  const { resumo, profissionais } = montarEstrutura(l.linhas);
  const p = profissionais.find((x) => x.cpf === '12345678901');
  assert.deepEqual(p.dias.map((d) => [d.data, d.soConsulta]), [['2026-09-01', true], ['2026-09-02', false], ['2026-09-03', true]]);
  assert.equal(p.dias[0].atendimentos, 2);
  assert.equal(p.dias[0].pacientes, 2);
  assert.equal(p.diasSoConsulta, 2);
  assert.equal(p.especialidade, 'dentistica');
  assert.equal(resumo.profissionais, 1);
  assert.equal(resumo.profissionaisComAlerta, 1);
  assert.equal(profissionais.find((x) => x.cpf === '99999999999').diasAtendidos, 0);

  const todas = montarEstrutura(l.linhas, { situacao: 'todas' });
  const p2 = todas.profissionais.find((x) => x.cpf === '12345678901');
  assert.equal(p2.dias.find((d) => d.data === '2026-09-03').soConsulta, false);

  // Reclassificação manual (ex.: o código foi corrigido para procedimento) muda o alerta.
  const corrigido = montarEstrutura(l.linhas, { categoriaDe: (x) => (x.codigo_interno === '0598025' ? 'procedimento' : x.categoria) });
  assert.equal(corrigido.resumo.diasSoConsulta, 0);
});

test('calendário da competência', () => {
  assert.equal(diasDoMes('2026-02').length, 28);
  assert.equal(diasDoMes('2026-09').at(-1), '2026-09-30');
  assert.equal(diaDaSemana('2026-11-15'), 'domingo');
});
