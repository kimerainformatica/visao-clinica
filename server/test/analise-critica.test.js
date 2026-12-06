import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analisar, normalizarRegistro } from '../src/analiseCritica/motor.js';
import { lerCsv, analisarArquivo, COLUNAS } from '../src/analiseCritica/csv.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GERADOR = path.join(RAIZ, 'ferramentas', 'analise-critica', 'gerar_base_sisreg_teste.py');

test('registro normalizado: status, tipo, turno e datas em qualquer grafia', () => {
  const r = normalizarRegistro({
    id_registro: ' R1 ', turno: 'manha', status_agendamento: 'FALTOSO', tipo_atendimento: 'consulta inicial',
    data_solicitacao: '2026-09-01', data_agendamento: '2026-09-10', data_execucao: 'ontem', profissional_nome: '  ana  ',
  }, 2);
  assert.equal(r.id, 'R1');
  assert.equal(r.turno, 'Manhã');
  assert.equal(r.status, 'Faltoso');
  assert.equal(r.tipo, 'Consulta Inicial');
  assert.equal(r.dataExecucao, null, 'data inválida vira vazia');
  assert.equal(r.competencia, '2026-09', 'sem competência, vem da data de agendamento');
});

test('saneamento: duplicado fora dos indicadores, datas invertidas fora da espera, nomes unificados', () => {
  const base = { especialidade_ou_procedimento: 'Endo', tipo_atendimento: 'Retorno', competencia: '2026-09', profissional_id: 'P1' };
  const r = analisar([
    { ...base, id_registro: 'A', paciente_id: 'X', status_agendamento: 'Realizado', profissional_nome: 'Ana Lima', data_solicitacao: '2026-09-01', data_agendamento: '2026-09-11', data_execucao: '2026-09-11' },
    { ...base, id_registro: 'B', paciente_id: 'X', status_agendamento: 'Realizado', profissional_nome: 'Ana Lima', data_solicitacao: '2026-09-01', data_agendamento: '2026-09-11', data_execucao: '2026-09-11' },
    { ...base, id_registro: 'C', paciente_id: 'Y', status_agendamento: 'Realizado', profissional_nome: 'ANA LIMA', data_solicitacao: '2026-09-20', data_agendamento: '2026-09-12', data_execucao: '2026-09-12' },
    { ...base, id_registro: 'C', paciente_id: 'Z', status_agendamento: 'Realizado', profissional_nome: '', data_solicitacao: '2026-09-01' },
    { ...base, id_registro: 'E', paciente_id: 'W', status_agendamento: 'Faltoso', profissional_id: '', profissional_nome: ' ana  lima ', data_agendamento: '2026-09-15' },
  ]);
  const ids = (tipo) => r.alertas.find((a) => a.tipo === tipo)?.registros;
  assert.deepEqual(ids('dado_duplicado'), ['B']);
  assert.deepEqual(ids('id_repetido'), ['C']);
  assert.deepEqual(ids('data_invertida'), ['C']);
  assert.deepEqual(ids('realizado_sem_execucao'), ['C']);
  assert.deepEqual(ids('profissional_sem_nome'), ['C']);
  assert.equal(r.resumo.registros, 4, 'o duplicado não entra');
  assert.equal(r.resumo.esperaMediana, 10, 'só o registro A tem espera válida');
  assert.equal(r.profissionais.length, 1, 'sem id, o nome acha o profissional P1');
  assert.equal(r.profissionais[0].nome, 'Ana Lima');
  assert.equal(r.resumo.absenteismo, 1 / 4);
});

test('CSV: separador ; e cabeçalho com acento/maiúscula; colunas que faltam são avisadas', () => {
  const texto = 'ID Registro;Competência;Profissional_Nome;Especialidade ou procedimento;Tipo atendimento;Status agendamento\nR1;2026-10;Ana;Endo;Retorno;Realizado\n';
  const { registros, colunasReconhecidas } = lerCsv(Buffer.from(texto, 'utf8'));
  assert.equal(registros[0].id_registro, 'R1');
  assert.equal(registros[0].competencia, '2026-10');
  assert.ok(colunasReconhecidas.includes('profissional_nome'));
  assert.throws(() => lerCsv(Buffer.from('a,b\n1,2\n')), /Colunas que faltam.*status_agendamento/);
  assert.equal(COLUNAS.length, 16);
});

function python() {
  for (const cmd of ['python', 'python3', 'py']) {
    if (spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0) return cmd;
  }
  return null;
}

const PYTHON = python();

test('base sintética (semente 42): a análise aponta exatamente o gabarito', { skip: !PYTHON && 'Python não encontrado' }, () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'analise-critica-'));
  try {
    const r = spawnSync(PYTHON, [GERADOR, '--saida', pasta], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const gabarito = JSON.parse(fs.readFileSync(path.join(pasta, 'gabarito_base_sisreg_teste.json'), 'utf8'));
    const resultado = analisarArquivo(fs.readFileSync(path.join(pasta, 'base_sisreg_teste.csv')), 'base_sisreg_teste.csv');

    assert.equal(resultado.resumo.linhas, gabarito.total_linhas);
    assert.ok(Math.abs(resultado.resumo.absenteismo - gabarito.absenteismo_geral) < 0.0005);
    const chave = (a) => [a.tipo, a.entidade, a.detalhe ?? '', a.competencia ?? ''].join(' | ');
    assert.deepEqual(resultado.alertas.map(chave).sort(), gabarito.alertas.map(chave).sort(), 'nenhum alerta a mais nem a menos');
    for (const esperado of gabarito.alertas.filter((a) => a.valor !== undefined)) {
      const obtido = resultado.alertas.find((a) => chave(a) === chave(esperado));
      assert.ok(Math.abs(obtido.valor - esperado.valor) < 0.0005, `${chave(esperado)}: ${obtido.valor} ≠ ${esperado.valor}`);
    }
    for (const [tipo, ids] of Object.entries(gabarito.registros)) {
      assert.deepEqual(resultado.alertas.filter((a) => a.tipo === tipo).flatMap((a) => a.registros).sort(), ids, tipo);
    }
    const comAlerta = new Set(resultado.alertas.map((a) => a.entidade));
    for (const prof of gabarito.sem_alerta) assert.ok(!comAlerta.has(prof), `${prof} é linha de base`);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});
