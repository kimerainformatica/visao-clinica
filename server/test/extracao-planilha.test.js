import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { gerarPlanilha, nomeDeAba } from '../src/lib/planilha.js';
import { COLUNAS_RESUMIDAS, descreverFiltros, dividirLinhas, divisaoPadrao } from '../src/services/faturamento.js';

test('extração: filtros descritos em palavras, como na tela', () => {
  const f = Object.fromEntries(descreverFiltros('2026-11', {
    cpf: '12345678901', nomeProfissional: 'FULANO', data: '2026-11-03', situacao: 'todas',
    categoria: 'procedimento', busca: '', ordem: 'profissional', layout: 'completo', totalColunas: 40,
  }));
  assert.equal(f.Profissional, 'FULANO · CPF 123.456.789-01');
  assert.equal(f['Período'], '03/11/2026 (terça)');
  assert.equal(f['Tipo de linha'], 'Somente procedimentos');
  assert.equal(f.Busca, '—');
  assert.match(f['Situação'], /Todas as situações/);
  assert.match(f.Colunas, /40 colunas/);
  // Painel extractions do not list the screen-only filters.
  const painel = Object.fromEntries(descreverFiltros('2026-11', { situacao: 'confirmados' }));
  assert.equal(painel.Profissional, 'Todos os profissionais');
  assert.equal(painel['Período'], 'Mês inteiro (novembro de 2026)');
  assert.ok(!('Busca' in painel) && !('Colunas' in painel));
});

test('layout resumido: só data, paciente, CNS, SIGTAP e procedimento', () => {
  assert.deepEqual(COLUNAS_RESUMIDAS, ['data_agendamento', 'nome', 'cns', 'codigo_unificado', 'descricao_procedimento']);
  const f = Object.fromEntries(descreverFiltros('2026-11', { situacao: 'todas', layout: 'resumido' }));
  assert.equal(f.Colunas, 'Resumido: data, paciente, CNS, SIGTAP e procedimento');
});

test('extração: abas por profissional (nome), por dia (data) ou por tipo', () => {
  const linhas = [
    { cpf_profissional: '2', nome_profissional: 'BRUNO', data: '2026-11-04', categoria: 'procedimento' },
    { cpf_profissional: '1', nome_profissional: 'ANA', data: '2026-11-05', categoria: 'consulta' },
    { cpf_profissional: '2', nome_profissional: 'BRUNO', data: '2026-11-03', categoria: 'retorno' },
  ];
  assert.deepEqual(dividirLinhas(linhas, 'profissional').map((g) => [g.chave, g.linhas.length]), [['1', 1], ['2', 2]]);
  assert.deepEqual(dividirLinhas(linhas, 'dia').map((g) => g.chave), ['2026-11-03', '2026-11-04', '2026-11-05']);
  assert.deepEqual(dividirLinhas(linhas, 'tipo').map((g) => g.chave), ['consulta', 'retorno', 'procedimento']);
  assert.equal(divisaoPadrao('12345678901'), 'dia');
  assert.equal(divisaoPadrao(undefined), 'profissional');
});

test('nome de aba válido e único (31 caracteres, sem []:*?/\\)', () => {
  const usados = new Set(['resumo']);
  assert.equal(nomeDeAba('Resumo', usados), 'Resumo (2)');
  assert.equal(nomeDeAba('A/B: C?', usados), 'A-B- C-');
  const longo = 'MARIA DAS GRACAS FERREIRA DOS SANTOS OLIVEIRA';
  const a = nomeDeAba(longo, usados);
  const b = nomeDeAba(longo, usados);
  assert.ok(a.length <= 31 && b.length <= 31 && a !== b);
});

test('planilha dividida: aba Resumo com índice clicável e uma aba por grupo', async () => {
  const linha = (n) => ({ valores: ['Consulta', '2026-11-03', n] });
  const buffer = await gerarPlanilha({
    titulo: 'Arquivo por profissional', unidade: { nome: 'UNIDADE EXEMPLO' }, filtros: [['Profissional', 'Todos']],
    colunas: [{ titulo: 'Tipo' }, { titulo: 'Data', tipo: 'data' }, { titulo: 'Valor', tipo: 'moeda' }],
    secoes: [
      { titulo: 'ANA', detalhe: 'CPF 1', indice: [1], linhas: [linha(5)], total: ['Subtotal', null, 5] },
      { titulo: 'BRUNO', detalhe: 'CPF 2', indice: [2], linhas: [linha(7), linha(8)], total: ['Subtotal', null, 15] },
    ],
    colunasIndice: [{ titulo: 'Profissional' }, { titulo: 'Linhas', tipo: 'numero' }],
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Resumo', 'ANA', 'BRUNO']);
  const links = [];
  wb.getWorksheet('Resumo').eachRow((row) => row.eachCell((c) => { if (c.value?.hyperlink) links.push(c.value.hyperlink); }));
  assert.deepEqual(links, ["#'ANA'!A1", "#'BRUNO'!A1"]);
  const bruno = wb.getWorksheet('BRUNO');
  assert.equal(bruno.views[0].state, 'frozen', 'cabeçalho congelado');
  assert.ok(bruno.autoFilter, 'filtro do Excel nas colunas');
  const textos = [];
  bruno.eachRow((row) => row.eachCell((c) => textos.push(c.text)));
  assert.ok(textos.some((t) => t.includes('Voltar ao Resumo')));
});

test('planilha: logo, filtros, faixa do profissional, datas e valores do Excel', async () => {
  const buffer = await gerarPlanilha({
    titulo: 'Arquivo por profissional', subtitulo: 'Competência novembro de 2026', unidade: { nome: 'UNIDADE EXEMPLO', descricao: null },
    filtros: [['Profissional', 'Todos os profissionais']], resumo: [['Valor total', 12.5, 'moeda']],
    colunas: [{ titulo: 'Tipo' }, { titulo: 'Data', tipo: 'data' }, { titulo: 'Valor', tipo: 'moeda' }],
    secoes: [{ titulo: 'FULANO', detalhe: 'CPF 123', linhas: [{ valores: ['Consulta', '2026-11-03', 12.5], pendente: true }], total: ['Subtotal: 1 linha', null, 12.5] }],
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  assert.equal(wb.model.media.length, 1, 'logo do Instituto');
  const cada = (fn) => wb.worksheets.forEach((ws) => ws.eachRow((row) => row.eachCell(fn)));
  const textos = [];
  cada((c) => textos.push(c.text));
  for (const t of ['Arquivo por profissional', 'Instituto ACQUA · UNIDADE EXEMPLO', 'FILTROS APLICADOS', 'Todos os profissionais', 'Subtotal: 1 linha']) {
    assert.ok(textos.some((x) => x.includes(t)), t);
  }
  let data = null;
  let valor = null;
  cada((c) => {
    if (c.value instanceof Date) data = c;
    if (c.value === 12.5 && c.numFmt) valor = c;
  });
  assert.equal(data.value.toISOString().slice(0, 10), '2026-11-03');
  assert.equal(data.numFmt, 'dd/mm/yyyy');
  assert.match(valor.numFmt, /R\$/);
});
