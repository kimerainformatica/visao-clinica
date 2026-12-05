import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pendenteVazio, semAlteracoes, contarAlteracoes, mesclarPendentes, aplicarPendente, ehFalhaDeRede, lerPendente,
} from '../../client/src/pages/auditorias/offline.js';

test('sem rede: marcações novas vencem as antigas, chave a chave', () => {
  const antes = { campos: { turno: 'matutino' }, respostas: { '01.adornos.asb': { valor: 'c' }, '01.epis.asb': { valor: 'c' } } };
  const depois = { campos: {}, respostas: { '01.adornos.asb': { valor: 'nc' } } };
  const m = mesclarPendentes(antes, depois);
  assert.deepEqual(m.respostas['01.adornos.asb'], { valor: 'nc' });
  assert.deepEqual(m.respostas['01.epis.asb'], { valor: 'c' });
  assert.equal(m.campos.turno, 'matutino');
  assert.equal(contarAlteracoes(m), 3);
});

test('ao reabrir, só o que foi mexido no aparelho cobre a cópia do servidor', () => {
  // Outro aparelho respondeu infra-2 enquanto este estava sem rede: não pode ser apagado.
  const servidor = { campos: { data: '2026-11-30', auditor: 'Ana' }, respostas: { 'infra-1': { valor: 'sim' }, 'infra-2': { valor: 'nao' } } };
  const guardado = { campos: { auditor: 'Ana Souza' }, respostas: { 'infra-1': { valor: 'nao', obs: 'rachadura' }, 'infra-3': { valor: 'sim' } } };
  assert.deepEqual(aplicarPendente(servidor, guardado), {
    campos: { data: '2026-11-30', auditor: 'Ana Souza' },
    respostas: { 'infra-1': { valor: 'nao', obs: 'rachadura' }, 'infra-2': { valor: 'nao' }, 'infra-3': { valor: 'sim' } },
  });
});

test('pendente vazio e falha de rede', () => {
  assert.ok(semAlteracoes(pendenteVazio()));
  assert.ok(semAlteracoes(null));
  assert.ok(!semAlteracoes({ campos: {}, respostas: { x: { valor: null } } }));
  assert.equal(ehFalhaDeRede({ semRede: true }), true);
  assert.equal(ehFalhaDeRede(Object.assign(new Error('x'), { status: 500 })), false);
  // Sem armazenamento no aparelho (aqui, no Node) a leitura não quebra.
  assert.equal(lerPendente(1), null);
});
