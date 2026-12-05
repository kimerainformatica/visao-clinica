import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELOS, ESCALAS, ESCALA_PADRAO, NUCLEOS, obterModelo } from '../src/auditorias/modelos.js';
import { codigoDoRelatorio, modeloPadrao } from '../src/auditorias/relatorioModelo.js';
import {
  pontosDoModelo, condutasDoModelo, normalizarRespostas, normalizarCampos, camposIniciais, dataReferencia, resumir, pendencias,
} from '../src/auditorias/regras.js';

const cme = obterModelo('cme');
const protese = obterModelo('protese');
const bio = obterModelo('biosseguranca');
const cmeDiario = obterModelo('cme-diario');
const detalheOpcoes = (m) => ESCALAS[m.escala].opcoes.map((o) => o.sigla);

test('modelos do SCIRAS mapeados dos documentos da pasta do programa', () => {
  assert.deepEqual(MODELOS.map((m) => m.codigo), ['cme', 'cme-diario', 'protese', 'biosseguranca']);
  assert.ok(MODELOS.filter((m) => m.codigo !== 'cme-diario').every((m) => m.nucleo === 'SCIRAS'));
  assert.ok(MODELOS.every((m) => NUCLEOS.some((n) => n.id === m.nucleo)), 'todo modelo tem o seu núcleo cadastrado');
  // CHECKLIST CME.docx: 7 blocos de itens (a conclusão é texto livre).
  assert.deepEqual(cme.secoes.map((s) => s.itens.length), [6, 3, 6, 9, 7, 5, 4]);
  assert.equal(pontosDoModelo(cme).length, 40);
  // Planilha do laboratório de prótese: 5 tipos, 20 riscos.
  assert.deepEqual(protese.secoes.map((s) => s.itens.length), [5, 4, 5, 3, 3]);
  // Ficha de biossegurança: 17 consultórios × 13 colunas, uma conduta por grupo.
  assert.equal(pontosDoModelo(bio).length, 17 * 13);
  assert.equal(condutasDoModelo(bio).length, 17 * 5);
});

test('as chaves dos itens são únicas em cada modelo (são gravadas nas respostas)', () => {
  for (const m of MODELOS) {
    const chaves = [...pontosDoModelo(m), ...condutasDoModelo(m)].map((p) => p.chave);
    assert.equal(new Set(chaves).size, chaves.length, m.codigo);
  }
});

test('consolidado: conformes ÷ (conformes + não conformes); NA e sem resposta ficam de fora', () => {
  const r = resumir(protese, {
    'estrutural-1': { valor: 'c' },
    'estrutural-2': { valor: 'c' },
    'estrutural-3': { valor: 'nc', obs: 'sem barreira física' },
    'estrutural-4': { valor: 'na' },
  });
  assert.equal(r.total, 20);
  assert.equal(r.respondidos, 4);
  assert.equal(r.conformes, 2);
  assert.equal(r.naoConformes, 1);
  assert.equal(r.naoAplica, 1);
  assert.equal(r.conformidade, 66.7);
  const s = r.secoes.find((x) => x.id === 'seguranca-estrutural');
  assert.equal(s.conformidade, 66.7);
  assert.equal(r.secoes.find((x) => x.id === 'biosseguranca').conformidade, null);
  assert.deepEqual(r.naoConformidades.map((n) => [n.chave, n.obs]), [['estrutural-3', 'sem barreira física']]);
});

test('todas as fichas respondem C / NC / NA (inclusive a do CME)', () => {
  assert.deepEqual(Object.keys(ESCALAS), [ESCALA_PADRAO]);
  for (const m of MODELOS) {
    assert.equal(m.escala, ESCALA_PADRAO, m.codigo);
    assert.deepEqual(detalheOpcoes(m), ['C', 'NC', 'NA'], m.codigo);
  }
  // Rascunho do CME guardado no aparelho antes da mudança (Sim/Não) vira C / NC.
  assert.deepEqual(normalizarRespostas(cme, { 'infra-1': 'sim', 'infra-2': { valor: 'nao', obs: 'piso quebrado' } }), {
    'infra-1': { valor: 'c' }, 'infra-2': { valor: 'nc', obs: 'piso quebrado' },
  });
  const r = resumir(cme, { 'infra-1': { valor: 'c' }, 'infra-2': { valor: 'nc' }, 'infra-3': { valor: 'na' } });
  assert.deepEqual([r.conformes, r.naoConformes, r.naoAplica, r.conformidade], [1, 1, 1, 50]);
});

test('respostas: chave desconhecida é ignorada, valor fora da escala é erro', () => {
  assert.deepEqual(normalizarRespostas(cme, { 'infra-1': 'c', 'nao-existe': { valor: 'c' }, 'infra-2': { valor: '' } }), {
    'infra-1': { valor: 'c' },
  });
  assert.throws(() => normalizarRespostas(cme, { 'infra-1': { valor: 'talvez' } }), /inválida/);
  assert.throws(() => normalizarRespostas(cme, { 'infra-1': { valor: 'toString' } }), /inválida/);
  // Observação sem resposta fica guardada (o auditor anota antes de marcar).
  assert.deepEqual(normalizarRespostas(cme, { 'infra-3': { obs: '  torneira quebrada ' } }), { 'infra-3': { valor: null, obs: 'torneira quebrada' } });
  // Na matriz a conduta aceita só 0 (notificação) ou 1 (orientação).
  assert.deepEqual(normalizarRespostas(bio, { '01.adornos.conduta': '1' }), { '01.adornos.conduta': { valor: '1' } });
  assert.throws(() => normalizarRespostas(bio, { '01.adornos.conduta': '2' }), /inválida/);
});

test('campos do cabeçalho: tipos validados e valores iniciais', () => {
  assert.deepEqual(normalizarCampos(bio, { data: '2026-11-30', turno: 'matutino', avaliador: ' Ana ', extra: 'x' }), {
    data: '2026-11-30', turno: 'matutino', avaliador: 'Ana',
  });
  assert.throws(() => normalizarCampos(bio, { turno: 'noturno' }), /Turno/);
  assert.throws(() => normalizarCampos(protese, { competencia: '2026-13' }), /mês/);
  assert.deepEqual(camposIniciais(protese, { nomeUsuario: 'Bia', hoje: '2026-11-30' }), { competencia: '2026-11', auditor: 'Bia' });
  assert.equal(dataReferencia({ competencia: '2026-11' }), '2026-11-01');
  assert.equal(dataReferencia({ data: '2026-11-30', competencia: '2026-10' }), '2026-11-30');
});

test('matriz: NC num grupo exige código de conduta antes de concluir', () => {
  const respostas = {};
  for (const p of pontosDoModelo(bio)) respostas[p.chave] = { valor: 'c' };
  respostas['03.epis.asb'] = { valor: 'nc' };
  const campos = { data: '2026-11-30', turno: 'vespertino', avaliador: 'Ana' };

  let r = resumir(bio, respostas);
  assert.equal(r.condutasPendentes, 1);
  assert.equal(r.linhas.find((l) => l.id === '03').condutasPendentes, 1);
  assert.deepEqual(pendencias(bio, campos, respostas), ['1 não conformidade sem código de conduta']);

  respostas['03.epis.conduta'] = { valor: '1' };
  r = resumir(bio, respostas);
  assert.equal(r.condutasPendentes, 0);
  assert.equal(r.naoConformidades[0].conduta, '1');
  assert.deepEqual(pendencias(bio, campos, respostas), []);
});

test('pendências: campos obrigatórios e itens sem resposta', () => {
  const p = pendencias(cme, { auditor: 'Ana' }, { 'infra-1': { valor: 'c' } });
  assert.deepEqual(p, ['Preencha "Data da auditoria"', '39 itens sem resposta']);
  const vazio = pendencias(bio, {}, {});
  assert.ok(vazio.some((t) => t.includes('221 pontos sem resposta')));
});

test('checklist diário do CME (Núcleo da Qualidade): áreas, equipamentos um a um e horário', () => {
  assert.equal(cmeDiario.nucleo, 'QUALIDADE');
  assert.equal(cmeDiario.documento.codigo, 'UEOMSPG/CME/ADM/FM/001');
  assert.equal(cmeDiario.escala, ESCALA_PADRAO);
  // Área suja 10, área limpa 21 (3 seladoras, 3 rolos de papel e 4 autoclaves um a um), arsenal 4.
  assert.deepEqual(cmeDiario.secoes.map((s) => s.itens.length), [10, 21, 4]);
  assert.equal(pontosDoModelo(cmeDiario).length, 35);
  assert.ok(cmeDiario.secoes[1].itens.some((i) => i.texto === 'Autoclave 04 em funcionamento?'));
  // Horário validado; responsável no campo "auditor" (lido pelo consolidado e pelo painel).
  assert.deepEqual(normalizarCampos(cmeDiario, { data: '2026-12-05', horario: '07:30', auditor: 'Enf. A' }),
    { data: '2026-12-05', horario: '07:30', auditor: 'Enf. A' });
  assert.throws(() => normalizarCampos(cmeDiario, { horario: '25:00' }), /horário válido/);
  const faltas = pendencias(cmeDiario, { data: '2026-12-05', auditor: 'Enf. A' }, {});
  assert.ok(faltas.some((f) => /Horário/.test(f)), 'o horário é obrigatório, como no papel');
  // Relatório do modelo: código derivado (Norma Zero) e textos com o núcleo da Qualidade.
  assert.equal(codigoDoRelatorio(cmeDiario.documento.codigo), 'UEOMSPG/CME/ADM/REL/001');
  const rel = modeloPadrao(cmeDiario, '2026-12-05');
  assert.equal(rel.controle.codigo, 'UEOMSPG/CME/ADM/REL/001');
});
