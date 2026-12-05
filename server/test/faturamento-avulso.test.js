import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { lerArquivoFaturamento, fonteDaLeitura, exportarDe, resumoDaLeitura } from '../src/services/faturamento.js';
import { abrirAvulso, consultarAvulso, descartarAvulso, quantosAbertos } from '../src/services/faturamentoAvulso.js';
import { arquivo, linha } from './fixtures.js';

const CONSULTA = { codigo_interno: '0598025', codigo_unificado: '0301010153', descricao_procedimento: 'CONSULTA EM ODONTOLOGIA - DENTISTICA' };
const RESTAURACAO = { codigo_interno: '0253010', codigo_unificado: '0307010031', descricao_procedimento: 'RESTAURACAO DE DENTE PERMANENTE' };

const leitura = () => lerArquivoFaturamento(arquivo(
  linha({ ...CONSULTA, solicitacao: '1', data_agendamento: '01.09.2026', nome: 'PACIENTE UM' }),
  linha({ ...RESTAURACAO, solicitacao: '1', data_agendamento: '01.09.2026', nome: 'PACIENTE UM' }),
  linha({ ...CONSULTA, solicitacao: '2', data_agendamento: '02.09.2026', nome: 'PACIENTE DOIS' }),
  linha({ ...CONSULTA, solicitacao: '3', data_agendamento: '02.09.2026', cpf_proficional_executante: '99999999999', nome_profissional_executante: 'DRA OUTRA', situacao: 'PENDENTE' }),
));

// Classification as read from the file (the test has no MySQL for the corrections table).
const semCorrecoes = async () => ({ categoriaDe: (l) => l.categoria, especialidadeDe: (l) => l.especialidade });
const fonte = () => fonteDaLeitura(leitura(), { arquivo: 'agendamentos-outra.csv', unidade: { nome: 'UNIDADE VIZINHA' }, classes: semCorrecoes });

test('avulso: resumo do arquivo para os filtros (profissionais e dias), sem gravar nada', () => {
  const r = resumoDaLeitura(leitura());
  assert.equal(r.competencia, '2026-09');
  assert.equal(r.totalLinhas, 4);
  assert.equal(r.confirmadas, 3);
  assert.equal(r.profissionais.length, 2);
  assert.deepEqual(r.profissionais.find((p) => p.cpf === '99999999999'), { cpf: '99999999999', nome: 'DRA OUTRA', linhas: 1 });
  assert.deepEqual(r.dias, [{ data: '2026-09-01', linhas: 2 }, { data: '2026-09-02', linhas: 2 }]);
});

test('avulso: a planilha sai igual à do sistema, com a unidade do arquivo e o aviso de exportação avulsa', async () => {
  const { nome, conteudo, tipo } = await exportarDe(fonte(), { tipo: 'organizado', situacao: 'todas', layout: 'resumido', geradoPor: 'Teste' });
  assert.match(tipo, /spreadsheetml/);
  assert.equal(nome, 'faturamento-2026-09-avulso-unidade-vizinha-organizado-por-profissional.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(conteudo);
  assert.equal(wb.worksheets.length, 3, 'Resumo + uma aba por profissional');
  const textos = [];
  wb.worksheets.forEach((ws) => ws.eachRow((row) => row.eachCell((c) => textos.push(c.text))));
  for (const t of ['Instituto ACQUA · UNIDADE VIZINHA', 'Exportação avulsa (arquivo não salvo no sistema)', 'PACIENTE DOIS', 'DRA OUTRA']) {
    assert.ok(textos.some((x) => x.includes(t)), t);
  }
});

test('avulso: filtros valem como na tela (profissional, situação) e o CSV original também sai', async () => {
  const f = fonte();
  const { conteudo } = await exportarDe(f, { tipo: 'organizado', formato: 'csv', cpf: '99999999999', situacao: 'todas' });
  const linhas = conteudo.replace(/^﻿/, '').split('\r\n');
  assert.equal(linhas.length, 2, 'cabeçalho + a linha da DRA OUTRA');
  assert.ok(linhas[1].includes('DRA OUTRA'));
  // Só confirmados: a linha pendente da DRA OUTRA some.
  const confirmados = await exportarDe(f, { tipo: 'organizado', formato: 'csv', cpf: '99999999999', situacao: 'confirmados' });
  assert.equal(confirmados.conteudo.replace(/^﻿/, '').split('\r\n').length, 1);
  // Resumo por profissional e dias só consulta também funcionam sem banco.
  const resumo = await exportarDe(f, { tipo: 'resumo_profissionais', formato: 'csv', situacao: 'confirmados' });
  assert.match(resumo.conteudo, /2026-09;/);
  const dias = await exportarDe(f, { tipo: 'resumo_dias', situacao: 'confirmados' });
  assert.match(dias.nome, /^faturamento-2026-09-avulso-unidade-vizinha-resumo-dias/);
});

test('avulso em memória: exige a unidade, pertence a quem enviou e some ao descartar', () => {
  assert.throws(() => abrirAvulso(leitura(), { arquivo: 'x.csv', unidade: '  ', usuarioId: 1 }), /unidade/);
  const antes = quantosAbertos();
  const a = abrirAvulso(leitura(), { arquivo: 'x.csv', unidade: ' Unidade   Vizinha ', usuarioId: 1 });
  assert.equal(a.unidade.nome, 'Unidade Vizinha');
  assert.equal(a.totalLinhas, 4);
  assert.equal(quantosAbertos(), antes + 1);
  assert.equal(consultarAvulso(a.token, 1).arquivo, 'x.csv');
  assert.throws(() => consultarAvulso(a.token, 2), (e) => e.status === 403);
  descartarAvulso(a.token, 2); // outro usuário não descarta
  assert.equal(quantosAbertos(), antes + 1);
  descartarAvulso(a.token, 1);
  assert.throws(() => consultarAvulso(a.token, 1), (e) => e.status === 404);
  // Cada usuário guarda no máximo 2: o terceiro derruba o mais antigo.
  const t = [1, 2, 3].map(() => abrirAvulso(leitura(), { arquivo: 'y.csv', unidade: 'U', usuarioId: 7 }).token);
  assert.throws(() => consultarAvulso(t[0], 7), (e) => e.status === 404);
  assert.equal(consultarAvulso(t[2], 7).arquivo, 'y.csv');
  t.forEach((x) => descartarAvulso(x, 7));
});
