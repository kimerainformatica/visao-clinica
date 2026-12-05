import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerUnidadeDoEnv, resolverUnidade, LIMITE_NOME } from '../src/lib/unidade.js';

test('unidade lida do .env (UNIDADE_NOME / UNIDADE_DESCRICAO, como no Planner)', () => {
  assert.deepEqual(
    lerUnidadeDoEnv({ UNIDADE_NOME: '  UNIDADE   EXEMPLO ', UNIDADE_DESCRICAO: 'Unidade de teste' }),
    { nome: 'UNIDADE EXEMPLO', descricao: 'Unidade de teste' }
  );
  assert.deepEqual(lerUnidadeDoEnv({}), { nome: null, descricao: null });
  assert.equal(lerUnidadeDoEnv({ UNIDADE_NOME: 'x'.repeat(300) }).nome.length, LIMITE_NOME);
});

test('banco novo grava a unidade do .env; depois só regrava se o .env mudar', () => {
  const env = { nome: 'UNIDADE EXEMPLO', descricao: 'Unidade de teste' };
  assert.deepEqual(resolverUnidade(env, null), { unidade: env, gravar: true });
  assert.equal(resolverUnidade(env, { ...env }).gravar, false);
  assert.equal(resolverUnidade(env, { ...env, descricao: 'antiga' }).gravar, true);
  assert.equal(resolverUnidade({ ...env, nome: 'OUTRA' }, env).gravar, true);
});

test('sem .env vale a unidade gravada no banco; sem nenhuma, fica vazia', () => {
  const vazio = { nome: null, descricao: null };
  assert.deepEqual(resolverUnidade(vazio, { nome: 'UNIDADE EXEMPLO', descricao: null }), {
    unidade: { nome: 'UNIDADE EXEMPLO', descricao: null }, gravar: false,
  });
  assert.deepEqual(resolverUnidade(vazio, null), { unidade: vazio, gravar: false });
});
