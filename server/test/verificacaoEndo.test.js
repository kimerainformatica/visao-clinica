import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarEpisodios } from '../src/services/verificacaoEndo.js';
import { marcoEndodontia } from '../src/sisreg/classificacao.js';
import { paraDataLocal } from '../src/lib/datas.js';

const paciente = { id: 7 };
let seq = 0;

/** One solicitação as the service reads it. marcos: endo milestones / 'fechamento_dentistica'. */
function ev(dia, especialidade, { status = 'realizado', marcos = [], prof = 1, tipo } = {}) {
  return {
    id: ++seq,
    dia,
    data_hora: `${dia} 08:00:00`,
    especialidade,
    tipo: tipo ?? (status === 'compareceu' || status === 'falta' || status === 'agendado' ? 'agenda' : 'producao'),
    status,
    presente: status === 'realizado' || status === 'compareceu',
    profissional_id: prof,
    profissional_nome: `PROF ${prof}`,
    procedimentos: marcos.map((m) => ({ descricao: m.toUpperCase(), marco: m })),
    marcos,
  };
}
const opcoes = (referencia = '2026-09-30') => ({ prazo: 90, refData: paraDataLocal(referencia) });

test('marcoEndodontia classifica pelos códigos SIGTAP e pela descrição', () => {
  assert.equal(marcoEndodontia('0307020010'), 'abertura');
  assert.equal(marcoEndodontia('0307020029'), 'curativo');
  assert.equal(marcoEndodontia('0307020053'), 'conclusao');
  assert.equal(marcoEndodontia('0307020100'), 'retratamento');
  assert.equal(marcoEndodontia('9999999999', 'TRATAMENTO ENDODÔNTICO DE DENTE DECÍDUO'), 'conclusao');
  assert.equal(marcoEndodontia('0101020104', 'ORIENTAÇÃO DE HIGIENE BUCAL'), null);
});

test('abertura → curativo → fechamento na Endo, depois restauração na Dentística', () => {
  const [e] = montarEpisodios(paciente, [
    ev('2026-06-02', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-06-02', 'endodontia', { status: 'compareceu' }),
    ev('2026-06-20', 'endodontia', { marcos: ['curativo'] }),
    ev('2026-07-02', 'endodontia', { marcos: ['conclusao'], prof: 2 }),
    ev('2026-07-20', 'dentistica', { marcos: ['fechamento_dentistica'], prof: 9 }),
  ], opcoes());
  assert.equal(e.resultado, 'concluido_endo');
  assert.equal(e.diasAteConclusao, 30);
  assert.equal(e.sessoesEndo, 3, 'consulta e procedimento do mesmo dia = 1 sessão');
  assert.equal(e.conclusao.profissional.id, 2);
  assert.equal(e.restauracaoPosEndo.dias, 18);
});

test('sem fechar na Endo, restaura na Dentística dentro do prazo e não volta = alvo', () => {
  const [e] = montarEpisodios(paciente, [
    ev('2026-06-02', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-07-10', 'dentistica', { marcos: ['fechamento_dentistica'], prof: 9 }),
  ], opcoes());
  assert.equal(e.resultado, 'dentistica_no_prazo');
  assert.equal(e.dentistica.diasDesdeAbertura, 38);
  assert.equal(e.dentistica.profissional.id, 9);
});

test('Dentística após o prazo e Dentística com retorno marcado na Endo', () => {
  const [fora] = montarEpisodios(paciente, [
    ev('2026-06-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-09-15', 'dentistica', { marcos: ['fechamento_dentistica'] }),
  ], opcoes());
  assert.equal(fora.resultado, 'dentistica_fora_prazo');

  const [voltou] = montarEpisodios(paciente, [
    ev('2026-06-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-06-20', 'dentistica', { marcos: ['fechamento_dentistica'] }),
    ev('2026-10-05', 'endodontia', { status: 'agendado' }),
  ], opcoes());
  assert.equal(voltou.resultado, 'dentistica_retornou_endo');
  assert.equal(voltou.retornoEndoAposDentistica.agendado, true);
});

test('Dentística no meio e fechamento posterior na Endo', () => {
  const [e] = montarEpisodios(paciente, [
    ev('2026-06-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-06-10', 'dentistica', { marcos: ['fechamento_dentistica'] }),
    ev('2026-06-25', 'endodontia', { marcos: ['conclusao'] }),
  ], opcoes());
  assert.equal(e.resultado, 'dentistica_depois_endo');
});

test('sem fechamento x em andamento conforme a última visita e o retorno marcado', () => {
  const [parado] = montarEpisodios(paciente, [
    ev('2026-06-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-06-15', 'endodontia', { status: 'falta' }),
  ], opcoes());
  assert.equal(parado.resultado, 'sem_fechamento');
  assert.equal(parado.faltasEndo, 1);

  const [andando] = montarEpisodios(paciente, [ev('2026-08-01', 'endodontia', { marcos: ['abertura'] })], opcoes());
  assert.equal(andando.resultado, 'em_andamento');
});

test('nova abertura depois da Dentística abre outro episódio; consulta antes da abertura fica fora', () => {
  const lista = montarEpisodios(paciente, [
    ev('2026-05-25', 'endodontia', { status: 'compareceu' }),
    ev('2026-06-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-06-20', 'dentistica', { marcos: ['fechamento_dentistica'] }),
    ev('2026-07-01', 'endodontia', { marcos: ['abertura'] }),
    ev('2026-07-01', 'endodontia', { marcos: ['conclusao'] }),
  ], opcoes());
  assert.deepEqual(lista.map((e) => e.resultado), ['dentistica_no_prazo', 'concluido_endo']);
  assert.equal(lista[0].inicio, '2026-06-01');
  assert.equal(lista[1].diasAteConclusao, 0);
});

test('episódio sem abertura nos dados começa no primeiro curativo', () => {
  const [e] = montarEpisodios(paciente, [
    ev('2026-06-03', 'endodontia', { marcos: ['curativo'] }),
    ev('2026-06-20', 'endodontia', { marcos: ['conclusao'] }),
  ], opcoes());
  assert.equal(e.inicioPorAbertura, false);
  assert.equal(e.resultado, 'concluido_endo');
});
