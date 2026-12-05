import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obterModelo } from '../src/auditorias/modelos.js';
import { pontosDoModelo } from '../src/auditorias/regras.js';
import { intervaloDoPeriodo, consolidarPeriodo, inicioDaSemana } from '../src/auditorias/relatorio.js';

const cme = obterModelo('cme');
const bio = obterModelo('biosseguranca');

test('relatório semanal: segunda a domingo da semana escolhida', () => {
  assert.equal(inicioDaSemana('2026-11-04'), '2026-11-02'); // quarta → segunda
  assert.equal(inicioDaSemana('2026-11-08'), '2026-11-02'); // domingo fica na mesma semana
  const s = intervaloDoPeriodo('semanal', '2026-11-04');
  assert.deepEqual([s.inicio, s.fim, s.anterior, s.proximo], ['2026-11-02', '2026-11-08', '2026-10-26', '2026-11-09']);
  assert.equal(s.rotulo, 'Semana de 02/11/2026 a 08/11/2026');
  assert.deepEqual(s.subperiodos.map((d) => d.rotulo), ['seg 02/11', 'ter 03/11', 'qua 04/11', 'qui 05/11', 'sex 06/11', 'sáb 07/11', 'dom 08/11']);
  // Semana que atravessa a virada do ano.
  const virada = intervaloDoPeriodo('semanal', '2027-01-01');
  assert.deepEqual([virada.inicio, virada.fim], ['2026-12-28', '2027-01-03']);
});

test('relatório mensal: o mês inteiro, dividido em semanas cortadas nas bordas', () => {
  const m = intervaloDoPeriodo('mensal', '2026-11');
  assert.deepEqual([m.inicio, m.fim, m.anterior, m.proximo, m.rotulo], ['2026-11-01', '2026-11-30', '2026-10', '2026-12', 'Novembro de 2026']);
  assert.deepEqual(m.subperiodos.map((s) => [s.inicio, s.fim]), [
    ['2026-11-01', '2026-11-01'], ['2026-11-02', '2026-11-08'], ['2026-11-09', '2026-11-15'],
    ['2026-11-16', '2026-11-22'], ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-11-30'],
  ]);
  assert.equal(intervaloDoPeriodo('mensal', '2026-12-15').inicio, '2026-12-01');
  assert.deepEqual([intervaloDoPeriodo('mensal', '2026-12').proximo, intervaloDoPeriodo('mensal', '2026-01').anterior], ['2027-01', '2025-12']);
  assert.equal(intervaloDoPeriodo('mensal', '2028-02').fim, '2028-02-29');
});

test('relatório: período e referência inválidos são recusados', () => {
  assert.throws(() => intervaloDoPeriodo('anual', '2026'), /semanal ou mensal/);
  assert.throws(() => intervaloDoPeriodo('semanal', '2026-11'), /data válida/);
  assert.throws(() => intervaloDoPeriodo('mensal', '2026-13'), /mês válido/);
});

test('consolidado do período: soma os pontos de todas as auditorias concluídas', () => {
  const periodo = intervaloDoPeriodo('mensal', '2026-11');
  const r = consolidarPeriodo(cme, [
    // Fora de ordem de propósito: a lista sai por data.
    { id: 2, data_referencia: '2026-11-10', campos: { auditor: 'Bia' }, respostas: { 'infra-1': { valor: 'nc', obs: 'sem barreira' }, 'infra-2': { valor: 'c' } } },
    { id: 1, data_referencia: '2026-11-03', campos: { auditor: 'Ana' }, respostas: { 'infra-1': { valor: 'nc' }, 'infra-2': { valor: 'c' }, 'maos-1': { valor: 'c' }, 'maos-2': { valor: 'na' } } },
  ], periodo);

  assert.equal(r.quantidade, 2);
  assert.deepEqual(r.auditorias.map((a) => [a.id, a.auditor, a.conformidade]), [[1, 'Ana', 66.7], [2, 'Bia', 50]]);
  // 3 C e 2 NC no período (o NA fica de fora): 3 ÷ 5 = 60%.
  assert.deepEqual([r.conformes, r.naoConformes, r.naoAplica, r.conformidade], [3, 2, 1, 60]);
  assert.equal(r.total, 2 * pontosDoModelo(cme).length);
  // Por semana do mês.
  assert.deepEqual(r.subperiodos.map((s) => [s.auditorias, s.conformidade]), [[0, null], [1, 66.7], [1, 50], [0, null], [0, null], [0, null]]);
  // Todas as seções aparecem, mesmo sem resposta.
  assert.equal(r.secoes.length, cme.secoes.length);
  assert.equal(r.secoes.find((s) => s.id === 'infraestrutura').conformidade, 50);
  assert.equal(r.secoes.find((s) => s.id === 'documentacao').conformidade, null);
  // Item mais vezes não conforme primeiro, com as observações.
  assert.deepEqual(r.itensNaoConformes.map((i) => [i.chave, i.ocorrencias]), [['infra-1', 2]]);
  assert.deepEqual(r.itensNaoConformes[0].observacoes, [{ data: '2026-11-10', obs: 'sem barreira', auditoria: 2 }]);
  assert.deepEqual(r.linhas, []);
});

test('consolidado do período na matriz: por consultório e contagem das condutas', () => {
  const semana = intervaloDoPeriodo('semanal', '2026-11-30');
  const respostas = { '01.adornos.dentista': { valor: 'nc' }, '01.adornos.conduta': { valor: '1' }, '02.epis.asb': { valor: 'c' } };
  const r = consolidarPeriodo(bio, [{ id: 7, data_referencia: '2026-11-30', campos: { avaliador: 'Enf. Carla', turno: 'matutino' }, respostas }], semana);
  assert.equal(r.linhas.length, 17);
  assert.equal(r.linhas.find((l) => l.id === '01').conformidade, 0);
  assert.equal(r.linhas.find((l) => l.id === '02').conformidade, 100);
  assert.deepEqual(r.condutas.map((c) => [c.valor, c.quantidade]), [['0', 0], ['1', 1]]);
  assert.deepEqual([r.auditorias[0].turno, r.auditorias[0].auditor], ['matutino', 'Enf. Carla']);
  assert.equal(r.subperiodos[0].auditorias, 1);
  // Sem auditorias no período: tudo zerado, taxa "—".
  const vazio = consolidarPeriodo(bio, [], semana);
  assert.deepEqual([vazio.quantidade, vazio.conformidade, vazio.itensNaoConformes.length], [0, null, 0]);
});
