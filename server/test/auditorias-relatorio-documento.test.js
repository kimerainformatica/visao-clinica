import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELOS, obterModelo } from '../src/auditorias/modelos.js';
import { consolidarPeriodo, intervaloLivre, descreverPeriodo } from '../src/auditorias/relatorio.js';
import {
  modeloPadrao, montarRelatorio, aplicarEdicaoDoModelo, aplicarEdicaoDoRelatorio, pendenciasDoRelatorio,
  numerarSecoes, blocosDoTexto, trechos, codigoDoRelatorio, quantasAuditorias, ESTRUTURA,
} from '../src/auditorias/relatorioModelo.js';
import { gerarDocx } from '../src/auditorias/relatorioDocx.js';
import { dimensoesDaImagem } from '../src/services/auditoriaRelatorios.js';

const HOJE = '2026-12-02';

test('período livre: meses inteiros por extenso, outros por data', () => {
  assert.deepEqual(descreverPeriodo('2026-07-01', '2026-09-30'), { texto: 'julho a setembro de 2026', competencia: 'Julho a Setembro', ano: '2026' });
  assert.equal(descreverPeriodo('2026-07-01', '2026-07-31').texto, 'julho de 2026');
  assert.equal(descreverPeriodo('2026-09-07', '2026-09-13').texto, '07/09/2026 a 13/09/2026');
  assert.equal(intervaloLivre('2026-07-15', '2026-09-10').subperiodos.length, 3);
  assert.throws(() => intervaloLivre('2026-09-10', '2026-07-01'), /antes do início/);
  assert.throws(() => intervaloLivre('2025-01-01', '2026-12-31'), /até um ano/);
});

test('modelo padrão: estrutura da Norma Zero e código REL a partir do checklist', () => {
  for (const m of MODELOS) {
    const p = modeloPadrao(m, HOJE);
    assert.equal(p.controle.versao, '01');
    assert.equal(p.controle.proximaRevisao, '2028-12-02');
    assert.match(p.controle.codigo, /\/REL\/\d{3}$/);
    assert.deepEqual(p.secoes.map((s) => s.id), ESTRUTURA.map((s) => s.id));
    assert.equal(p.historico.length, 1);
  }
  assert.equal(codigoDoRelatorio('UEOMSPG/SCIRAS/ASS/CKL/002'), 'UEOMSPG/SCIRAS/ASS/REL/002');
  assert.deepEqual(numerarSecoes(ESTRUTURA).map((s) => s.numero), ['1', '2', '3', '3.1', '3.2', '3.3', '3.4', '4', '5']);
});

test('marcação do texto: # subtítulo, - item, **negrito**', () => {
  assert.deepEqual(blocosDoTexto('# A\n- b\n\nc').map((b) => b.tipo), ['titulo', 'item', 'paragrafo']);
  assert.deepEqual(trechos('a **b** c'), [{ texto: 'a ' }, { texto: 'b', negrito: true }, { texto: ' c' }]);
  assert.equal(quantasAuditorias(3), 'três auditorias');
  assert.equal(quantasAuditorias(1), 'uma auditoria');
});

function periodoDeProtese() {
  const modelo = obterModelo('protese');
  const intervalo = intervaloLivre('2026-07-01', '2026-09-30');
  const auditorias = [
    { id: 1, data_referencia: '2026-07-01', campos: { auditor: 'Auditora A' }, respostas: { 'estrutural-1': { valor: 'nc', obs: 'Sem placa de risco de queimadura' }, 'bio-1': { valor: 'c' } } },
    { id: 2, data_referencia: '2026-08-01', campos: { auditor: 'Auditora A' }, respostas: { 'estrutural-1': { valor: 'nc' }, 'epi-4': { valor: 'nc' } } },
    { id: 3, data_referencia: '2026-09-01', campos: { auditor: 'Auditora B' }, respostas: { 'estrutural-1': { valor: 'c' } } },
  ];
  return { modelo, intervalo, consolidado: consolidarPeriodo(modelo, auditorias, intervalo) };
}

test('relatório montado: variáveis preenchidas e não conformidades do período', () => {
  const { modelo, intervalo, consolidado } = periodoDeProtese();
  const r = montarRelatorio({
    modeloRel: modeloPadrao(modelo, HOJE), modeloAud: modelo, unidade: { nome: 'UNIDADE DE TESTE' }, intervalo, consolidado,
    auditores: ['Auditora A', 'Auditora B'],
  });
  const texto = (id) => r.secoes.find((s) => s.id === id).texto;
  assert.match(texto('contextualizacao'), /três auditorias realizadas/);
  assert.match(texto('contextualizacao'), /julho a setembro de 2026/);
  assert.match(texto('contextualizacao'), /Unidade de Teste/);
  assert.doesNotMatch(JSON.stringify(r.secoes), /\{(unidade|periodo|auditorias|nucleo)\}/);
  assert.equal(texto('equipe'), '- Auditora A\n- Auditora B');
  assert.equal(r.identificacao.competencia, 'Julho a Setembro');
  assert.equal(r.analise.ncs[0].chave, 'estrutural-1', 'o mais frequente primeiro');
  assert.match(r.analise.ncs[0].descricao, /2 de 3 auditorias/);
  assert.match(r.analise.ncs[0].descricao, /Sem placa de risco/);
  assert.equal(r.analise.ncs[0].avaliador, 'Enfermeira – SCIRAS');
  assert.equal(r.resumo.quantidade, 3);

  // Editing a draft keeps the control header and the numbers.
  const editado = aplicarEdicaoDoRelatorio(r, { ...r, controle: { codigo: 'OUTRO' }, analise: { ...r.analise, ncs: [{ titulo: 'X', descricao: '', situacao: 'invalida' }] } });
  assert.equal(editado.controle.codigo, r.controle.codigo);
  assert.equal(editado.analise.ncs[0].situacao, 'nc');
  const faltas = pendenciasDoRelatorio(editado);
  assert.ok(faltas.some((f) => /Descreva o item 1/.test(f)));
  assert.ok(!faltas.some((f) => /elaborou/.test(f)), 'quem elabora é quem assina, não um campo de texto');
  assert.deepEqual(editado.assinaturas, r.assinaturas, 'o texto enviado não muda as assinaturas');
});

test('matriz: a mesma coluna em vários consultórios vira um só item', () => {
  const modelo = obterModelo('biosseguranca');
  const intervalo = intervaloLivre('2026-07-01', '2026-07-31');
  const chave = (linha) => {
    const g = modelo.grupos[0];
    return `${linha}.${g.id}.${g.colunas[0].id}`;
  };
  const consolidado = consolidarPeriodo(modelo, [
    { id: 1, data_referencia: '2026-07-02', campos: {}, respostas: { [chave('01')]: { valor: 'nc' }, [chave('03')]: { valor: 'nc' } } },
  ], intervalo);
  const r = montarRelatorio({ modeloRel: modeloPadrao(modelo, HOJE), modeloAud: modelo, unidade: null, intervalo, consolidado });
  assert.equal(r.analise.ncs.length, 1);
  assert.match(r.analise.ncs[0].descricao, /Consultório 01, Consultório 03/);
});

test('nova versão do modelo vai para o histórico (Norma Zero 3.2.3)', () => {
  const atual = modeloPadrao(obterModelo('cme'), '2026-01-10');
  assert.throws(() => aplicarEdicaoDoModelo(atual, atual, { novaVersao: true, alteracoes: '', hoje: HOJE }), /o que mudou/);
  const mesma = aplicarEdicaoDoModelo(atual, { ...atual, controle: { ...atual.controle, versao: '99' } }, { hoje: HOJE });
  assert.equal(mesma.controle.versao, '01', 'versão só muda por nova versão');
  const nova = aplicarEdicaoDoModelo(atual, atual, { novaVersao: true, alteracoes: 'Texto da conclusão', usuario: 'Master', hoje: HOJE });
  assert.equal(nova.controle.versao, '02');
  assert.equal(nova.controle.emissao, HOJE);
  assert.equal(nova.historico.at(-1).alteracoes, 'Texto da conclusão');
  assert.throws(() => aplicarEdicaoDoModelo(atual, { ...atual, controle: { ...atual.controle, codigo: '' } }, { hoje: HOJE }), /código/);
});

test('arquivo Word do relatório', async () => {
  const { modelo, intervalo, consolidado } = periodoDeProtese();
  const r = montarRelatorio({ modeloRel: modeloPadrao(modelo, HOJE), modeloAud: modelo, unidade: { nome: 'Unidade' }, intervalo, consolidado });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  assert.deepEqual(dimensoesDaImagem(png), { tipo: 'image/png', largura: 1, altura: 1 });
  const buf = await gerarDocx({ ...r, numero: '001/2026' }, { timbrado: { tipo: 'image/png', imagem: png, largura: 1, altura: 1 } });
  assert.equal(buf.subarray(0, 2).toString(), 'PK', 'docx é um zip');
  assert.ok(buf.length > 5000);
});

test('achados padrão do modelo preenchem a não conformidade, com prazo', async () => {
  const { modelo, intervalo, consolidado } = periodoDeProtese();
  const { textoDaRecomendacao, itensDoModelo } = await import('../src/auditorias/relatorioModelo.js');
  const modeloRel = modeloPadrao(modelo, HOJE);
  const r = montarRelatorio({ modeloRel, modeloAud: modelo, unidade: null, intervalo, consolidado });
  const nc = r.analise.ncs.find((n) => n.chave === 'estrutural-1');
  assert.equal(nc.titulo, 'Ausência de sinalização de segurança – Risco de queimaduras');
  assert.match(nc.descricao, /^Identificada ausência de sinalização/);
  assert.match(nc.descricao, /2 de 3 auditorias/);
  assert.equal(nc.prazo, '30');
  assert.match(textoDaRecomendacao(nc), /Providenciar a instalação[\s\S]*até 30 dias corridos/);
  // {nucleo} inside a standard finding is filled too.
  const comVariavel = { ...modeloRel, achados: { 'epi-4': { titulo: 'Adornos', recomendacao: 'Orientado pelo {nucleo}.', prazo: 'imediato' } } };
  const r2 = montarRelatorio({ modeloRel: comVariavel, modeloAud: modelo, unidade: null, intervalo, consolidado });
  assert.equal(r2.analise.ncs.find((n) => n.chave === 'epi-4').recomendacao, 'Orientado pelo SCIRAS.');

  // Saving the template keeps only items the checklist has.
  const salvo = aplicarEdicaoDoModelo(modeloRel, { ...modeloRel, achados: { ...modeloRel.achados, inexistente: { titulo: 'x' }, 'bio-1': { titulo: 'Novo', prazo: 'xx' } } },
    { hoje: HOJE, chavesValidas: new Set(itensDoModelo(modelo).map((i) => i.chave)) });
  assert.equal(salvo.achados.inexistente, undefined);
  assert.deepEqual(salvo.achados['bio-1'], { titulo: 'Novo', descricao: '', recomendacao: '', prazo: '' });
  assert.equal(itensDoModelo(obterModelo('biosseguranca'))[0].chave.split('.').length, 2);
});

test('evidências: fotos vão para a não conformidade do item ou para o registro fotográfico', async () => {
  const { distribuirFotos, fotosDoRelatorio } = await import('../src/auditorias/relatorioModelo.js');
  const { modelo, intervalo, consolidado } = periodoDeProtese();
  const fotos = [
    { id: 10, chave: 'estrutural-1', legenda: 'Área das chamas', data: '2026-07-01' },
    { id: 11, chave: null, legenda: 'Equipe no setor', data: '2026-07-01' },
    { id: 12, chave: 'bio-1', legenda: 'Bancada (conforme)', data: '2026-07-01' },
  ];
  const r = montarRelatorio({ modeloRel: modeloPadrao(modelo, HOJE), modeloAud: modelo, unidade: null, intervalo, consolidado, fotos });
  assert.deepEqual(r.analise.ncs.find((n) => n.chave === 'estrutural-1').evidencias.map((e) => e.id), [10]);
  assert.deepEqual(r.registros.map((e) => e.id), [11, 12], 'geral e item sem NC vão para o registro');
  assert.deepEqual(fotosDoRelatorio(r).sort(), [10, 11, 12]);

  // The draft may drop a photo or change its caption, never bring one from elsewhere.
  const editado = aplicarEdicaoDoRelatorio(r, {
    ...r,
    analise: { ...r.analise, ncs: r.analise.ncs.map((n) => (n.chave === 'estrutural-1' ? { ...n, evidencias: [{ id: 10, legenda: 'Nova legenda' }, { id: 999 }] } : n)) },
    registros: [{ id: 11, legenda: 'Equipe' }],
  });
  assert.deepEqual(editado.analise.ncs.find((n) => n.chave === 'estrutural-1').evidencias, [{ id: 10, legenda: 'Nova legenda', data: '2026-07-01' }]);
  assert.deepEqual(editado.registros.map((e) => e.id), [11]);
  assert.deepEqual(editado.fotosRetiradas, [12]);

  // Topping up skips photos already in the report or taken out.
  const presentes = new Set([...fotosDoRelatorio(editado), ...editado.fotosRetiradas]);
  const extra = distribuirFotos(modelo, editado.analise.ncs, [...fotos, { id: 13, chave: 'estrutural-1', legenda: '', data: '2026-08-01' }], presentes);
  assert.deepEqual(extra.registros, []);
  assert.deepEqual(extra.ncs.find((n) => n.chave === 'estrutural-1').evidencias.map((e) => e.id), [10, 13]);
});

test('evidências na matriz: a foto do consultório vai para o item agrupado, com o consultório na legenda', async () => {
  const { distribuirFotos } = await import('../src/auditorias/relatorioModelo.js');
  const modelo = obterModelo('biosseguranca');
  const g = modelo.grupos[0];
  const ncs = [{ chave: `${g.id}.${g.colunas[0].id}`, evidencias: [] }];
  const { ncs: saida } = distribuirFotos(modelo, ncs, [{ id: 1, chave: `03.${g.id}.${g.colunas[0].id}`, legenda: 'Sem luva', data: '2026-07-02', linhaRotulo: 'Consultório 03' }]);
  assert.deepEqual(saida[0].evidencias, [{ id: 1, legenda: 'Consultório 03 – Sem luva', data: '2026-07-02' }]);
});

test('tipo do arquivo pelos primeiros bytes e Word com figuras', async () => {
  const { tipoDoArquivo } = await import('../src/lib/imagem.js');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  assert.equal(tipoDoArquivo(png).tipo, 'image/png');
  assert.equal(tipoDoArquivo(Buffer.from('%PDF-1.7\n...')).tipo, 'application/pdf');
  assert.equal(tipoDoArquivo(Buffer.from('<script>alert(1)</script>')), null);

  const { modelo, intervalo, consolidado } = periodoDeProtese();
  const r = montarRelatorio({ modeloRel: modeloPadrao(modelo, HOJE), modeloAud: modelo, unidade: null, intervalo, consolidado,
    fotos: [{ id: 1, chave: 'estrutural-1', legenda: 'A', data: '2026-07-01' }, { id: 2, chave: null, legenda: 'B', data: '2026-07-01' }] });
  const img = { tipo: 'image/png', imagem: png, largura: 1, altura: 1 };
  const comFotos = await gerarDocx(r, { imagens: new Map([[1, img], [2, img]]) });
  const semFotos = await gerarDocx(r, { imagens: new Map() });
  assert.ok(comFotos.length > semFotos.length, 'as fotos entram no Word');
});
