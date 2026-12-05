import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  papelParaAssinar, pendenciasDaElaboracao, hashDoConteudo, blocosDeAssinatura, partesDoCarimbo, rotuloDaEtapa, STATUS_APOS,
} from '../src/auditorias/assinaturas.js';
import { normalizarConselho, registroDoConselho, conselhosExigidos, conselhoPendente } from '../src/lib/conselhos.js';
import { minutosBloqueado, registrarFalha, registrarSucesso } from '../src/lib/limiteSenha.js';
import { gerarDocx } from '../src/auditorias/relatorioDocx.js';

const AUTOR = 1;
const REVISOR = 2;
const DIRETOR = 3;

test('cada etapa espera a assinatura de uma pessoa: autor, revisor escolhido, diretor', () => {
  const elab = [{ papel: 'elaboracao', usuario_id: AUTOR }];
  // Draft: whoever writes the template's reports signs the elaboration; a reviewer does not.
  assert.equal(papelParaAssinar({ status: 'rascunho', usuarioId: AUTOR, escreve: true }), 'elaboracao');
  assert.equal(papelParaAssinar({ status: 'rascunho', usuarioId: REVISOR, escreve: false }), null);
  // Sent: only the chosen reviewer.
  assert.equal(papelParaAssinar({ status: 'emitido', usuarioId: REVISOR, revisorId: REVISOR, assinaturas: elab }), 'revisao');
  assert.equal(papelParaAssinar({ status: 'emitido', usuarioId: 9, revisorId: REVISOR, assinaturas: elab }), null);
  assert.equal(papelParaAssinar({ status: 'emitido', usuarioId: DIRETOR, aprova: true, revisorId: REVISOR, assinaturas: elab }), null, 'o diretor espera a revisão');
  // The author never reviews their own report, even if chosen.
  assert.equal(papelParaAssinar({ status: 'emitido', usuarioId: AUTOR, revisorId: AUTOR, assinaturas: elab }), null);
  // Reviewed: any director who did not sign before.
  const rev = [...elab, { papel: 'revisao', usuario_id: REVISOR }];
  assert.equal(papelParaAssinar({ status: 'revisado', usuarioId: DIRETOR, aprova: true, assinaturas: rev }), 'aprovacao');
  assert.equal(papelParaAssinar({ status: 'revisado', usuarioId: REVISOR, aprova: true, assinaturas: rev }), null, 'quem revisou não aprova');
  assert.equal(papelParaAssinar({ status: 'revisado', usuarioId: 9, aprova: false, assinaturas: rev }), null);
  // Approved: nothing left.
  assert.equal(papelParaAssinar({ status: 'aprovado', usuarioId: DIRETOR, aprova: true, assinaturas: rev }), null);
  assert.deepEqual(STATUS_APOS, { elaboracao: 'emitido', revisao: 'revisado', aprovacao: 'aprovado' });
  assert.equal(rotuloDaEtapa('revisado'), 'Aguardando aprovação');
});

test('para assinar a elaboração: texto completo, revisor escolhido (outra pessoa) e cargo cadastrado', () => {
  assert.deepEqual(pendenciasDaElaboracao({ pendencias: [], revisorId: REVISOR, signatario: { id: AUTOR, cargo: 'enfermeira_qualidade' } }), []);
  const faltas = pendenciasDaElaboracao({ pendencias: ['Escreva a conclusão'], revisorId: null, signatario: { id: AUTOR, cargo: null } });
  assert.equal(faltas.length, 3);
  assert.ok(faltas.some((f) => /revisar/.test(f)));
  assert.ok(faltas.some((f) => /cargo/.test(f)));
  assert.ok(pendenciasDaElaboracao({ revisorId: AUTOR, signatario: { id: AUTOR, cargo: 'x' } }).some((f) => /próprio relatório/.test(f)));
});

test('registro no conselho: validado e impresso como CRO-SP 12345', () => {
  assert.deepEqual(normalizarConselho({ conselho: 'cro', conselho_numero: ' 12345 ', conselho_uf: 'sp' }),
    { conselho: 'CRO', conselho_numero: '12345', conselho_uf: 'SP' });
  assert.equal(registroDoConselho({ conselho: 'COREN', conselho_numero: '123.456', conselho_uf: 'SP' }), 'COREN-SP 123.456');
  assert.equal(registroDoConselho({ conselho: null }), null);
  assert.deepEqual(normalizarConselho({ conselho: '' }, { conselho: 'CRM', conselho_numero: '1', conselho_uf: 'RJ' }),
    { conselho: null, conselho_numero: null, conselho_uf: null }, 'conselho vazio limpa o registro');
  assert.deepEqual(normalizarConselho({}, { conselho: 'CRM', conselho_numero: '1', conselho_uf: 'RJ' }),
    { conselho: 'CRM', conselho_numero: '1', conselho_uf: 'RJ' }, 'sem os campos, mantém o gravado');
  assert.throws(() => normalizarConselho({ conselho: 'XYZ', conselho_numero: '1', conselho_uf: 'SP' }), /inválido/);
  assert.throws(() => normalizarConselho({ conselho: 'CRO', conselho_uf: 'SP' }), /número/);
  assert.throws(() => normalizarConselho({ conselho: 'CRO', conselho_numero: '1', conselho_uf: 'XX' }), /UF/);
});

test('conselho exigido pelo cargo: pedido no login até ser informado', () => {
  assert.deepEqual(conselhosExigidos('dentista_endodontia'), ['CRO']);
  assert.deepEqual(conselhosExigidos('auxiliar_bucal'), ['CRO']);
  assert.deepEqual(conselhosExigidos('enfermeira_cme'), ['COREN']);
  assert.deepEqual(conselhosExigidos('coordenacao_qualidade'), ['COREN'], 'a coordenação da qualidade é de enfermagem');
  assert.deepEqual(conselhosExigidos('direcao_clinica'), ['CRO', 'CRM', 'COREN']);
  assert.equal(conselhosExigidos('recepcionista'), null);
  assert.equal(conselhosExigidos(null), null);

  const pendente = conselhoPendente({ cargo: 'enfermeira_nep_sciras' });
  assert.deepEqual(pendente.conselhos.map((c) => c.valor), ['COREN']);
  assert.ok(pendente.ufs.includes('SP'));
  assert.equal(conselhoPendente({ cargo: 'enfermeira_nep_sciras', conselho: 'COREN', conselho_numero: '123', conselho_uf: 'SP' }), null);
  assert.ok(conselhoPendente({ cargo: 'dentista_endodontia', conselho: 'COREN', conselho_numero: '123', conselho_uf: 'SP' }),
    'conselho que não é o do cargo continua pendente');
  assert.equal(conselhoPendente({ cargo: 'analista_operacional' }), null);
  assert.equal(conselhoPendente({ cargo: null }), null);
});

test('hash do conteúdo não depende da ordem das chaves e muda com o texto', () => {
  const a = { b: 1, a: { y: [1, 2], x: 't' } };
  const b = { a: { x: 't', y: [1, 2] }, b: 1 };
  assert.equal(hashDoConteudo(a), hashDoConteudo(b));
  assert.notEqual(hashDoConteudo(a), hashDoConteudo({ ...a, b: 2 }));
  assert.match(hashDoConteudo(a), /^[0-9a-f]{64}$/);
});

test('blocos de assinatura: assinado guarda o que saiu; pendente mostra quem deve assinar', () => {
  const hash = hashDoConteudo({ t: 1 });
  const blocos = blocosDeAssinatura({
    hash,
    assinaturas: [{ papel: 'elaboracao', usuario_id: AUTOR, nome: 'Autora A', cargo: 'Enfermeira da Qualidade', registro: 'COREN-SP 1', assinado_em: '2026-12-03 14:05:00', hash_conteudo: hash }],
    previstos: { revisao: { nome: 'Revisor B', cargo: 'Coordenação da Qualidade', registro: '' }, aprovacao: null },
  });
  assert.deepEqual(blocos.map((b) => b.papel), ['elaboracao', 'revisao', 'aprovacao']);
  assert.equal(blocos[0].assinadoEm, '2026-12-03 14:05:00');
  assert.equal(blocos[0].confere, true);
  assert.equal(blocos[1].nome, 'Revisor B');
  assert.equal(blocos[1].assinadoEm, null);
  assert.equal(blocos[2].nome, '');
  const outro = blocosDeAssinatura({ hash: 'x'.repeat(64), assinaturas: [{ papel: 'revisao', nome: 'R', assinado_em: '2026-12-03 10:00:00', hash_conteudo: hash }] });
  assert.equal(outro[1].confere, false, 'conteúdo diferente do assinado');
  const c = partesDoCarimbo(blocos[0]);
  assert.equal(`${c.antes}${c.nome}${c.depois}`,
    'Documento assinado eletronicamente por Autora A, Enfermeira da Qualidade, COREN-SP 1, em 03/12/2026, às 14:05.');
});

test('senha errada repetida bloqueia, como no login', () => {
  const login = `teste-${Date.now()}`;
  for (let i = 0; i < 4; i++) registrarFalha(login);
  assert.equal(minutosBloqueado(login), 0);
  registrarFalha(login);
  assert.ok(minutosBloqueado(login) > 0);
  registrarSucesso(login);
  assert.equal(minutosBloqueado(login), 0);
});

test('Word: bloco assinado sai com o carimbo eletrônico, cargo e registro', async () => {
  const buffer = await gerarDocx({
    controle: { tipo: 'RELATÓRIO', titulo: 'Relatório de auditoria', codigo: 'X/REL/001', versao: '01', emissao: '2026-12-01', proximaRevisao: '2028-12-01' },
    identificacao: { setor: 'Setor' }, periodo: { texto: 'dezembro de 2026' }, secoes: [], analise: { ncs: [] },
    assinaturas: [
      { papel: 'elaboracao', nome: 'Autora A', cargo: 'Enfermeira da Qualidade', registro: 'COREN-SP 1', assinadoEm: '2026-12-03 14:05:00' },
      { papel: 'revisao', nome: 'Revisor B', cargo: 'Coordenação da Qualidade', registro: 'CRO-SP 2', assinadoEm: null },
      { papel: 'aprovacao', nome: '', cargo: '', registro: '', assinadoEm: null },
    ],
    numero: '001/2026',
  });
  const xml = await (await JSZip.loadAsync(buffer)).file('word/document.xml').async('string');
  const texto = xml.replace(/<[^>]+>/g, '');
  assert.match(texto, /Documento assinado eletronicamente por Autora A, Enfermeira da Qualidade, COREN-SP 1, em 03\/12\/2026, às 14:05\./);
  assert.match(texto, /DATA: 03\/12\/2026/);
  assert.match(texto, /CRO-SP 2/);
  assert.match(texto, /DATA: ____\/____\/____/, 'quem ainda não assinou fica com a data em branco');
});
