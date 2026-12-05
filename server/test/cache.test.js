import test from 'node:test';
import assert from 'node:assert/strict';
import { tabelasEscritas, versaoDados, marcarAlteracao } from '../src/db.js';
import { criarCache } from '../src/lib/cacheDerivado.js';

test('gravações identificam as tabelas escritas; leituras não contam', () => {
  assert.equal(tabelasEscritas('SELECT * FROM solicitacoes'), null);
  assert.equal(tabelasEscritas('  select 1'), null);
  assert.deepEqual(tabelasEscritas('INSERT INTO auditorias (a) VALUES (1)'), ['auditorias']);
  assert.deepEqual(tabelasEscritas('INSERT IGNORE INTO especialidades (slug) VALUES (?)'), ['especialidades']);
  assert.deepEqual(tabelasEscritas('UPDATE auditoria_relatorios SET conteudo = ? WHERE id = ?'), ['auditoria_relatorios']);
  assert.deepEqual(tabelasEscritas('DELETE FROM sessoes WHERE token = ?'), ['sessoes']);
  assert.deepEqual(tabelasEscritas('DELETE i FROM solicitacao_itens i JOIN solicitacoes s ON s.id = i.solicitacao_id'), ['solicitacao_itens']);
  const comUpdate = tabelasEscritas('INSERT INTO acompanhamentos (a) VALUES (1) AS novo ON DUPLICATE KEY UPDATE status = novo.status');
  assert.ok(comUpdate.includes('acompanhamentos'));
  assert.deepEqual(tabelasEscritas('SET @x = 1'), null);
});

test('a versão de um cache só muda com as tabelas de que ele depende', () => {
  const antes = versaoDados('solicitacoes', 'pacientes');
  const geral = versaoDados();
  marcarAlteracao('auditorias');
  assert.equal(versaoDados('solicitacoes', 'pacientes'), antes, 'gravar uma auditoria não invalida as leituras clínicas');
  assert.ok(versaoDados() > geral);
  marcarAlteracao('pacientes');
  assert.notEqual(versaoDados('solicitacoes', 'pacientes'), antes);
  const depois = versaoDados('solicitacoes');
  marcarAlteracao();
  assert.notEqual(versaoDados('solicitacoes'), depois, 'sem argumento, invalida tudo');
});

test('cache: quem chega durante o cálculo espera o mesmo resultado; versão nova recalcula', async () => {
  const cache = criarCache({ limite: 2 });
  let calculos = 0;
  const calcular = async () => { calculos++; await new Promise((r) => setTimeout(r, 20)); return calculos; };
  const [a, b, c] = await Promise.all([cache.obter('x', 'v1', calcular), cache.obter('x', 'v1', calcular), cache.obter('x', 'v1', calcular)]);
  assert.deepEqual([a, b, c], [1, 1, 1]);
  assert.equal(calculos, 1, 'três pedidos ao mesmo tempo, um cálculo');
  assert.equal(await cache.obter('x', 'v1', calcular), 1);
  assert.equal(await cache.obter('x', 'v2', calcular), 2);
  await cache.obter('y', 'v1', calcular);
  await cache.obter('z', 'v1', calcular);
  assert.equal(cache.tamanho, 2, 'respeita o limite');
});

test('cache: cálculo que falha não fica guardado', async () => {
  const cache = criarCache();
  await assert.rejects(cache.obter('x', 'v1', async () => { throw new Error('banco fora'); }), /banco fora/);
  assert.equal(await cache.obter('x', 'v1', async () => 'ok'), 'ok');
});
