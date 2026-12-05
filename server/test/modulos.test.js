import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modulosDoUsuario } from '../src/db.js';
import { moduloDaRota, resolverModulo, normalizarUsuario } from '../../client/src/modulos.js';

test('modulosDoUsuario: master tem todos; equipe só os marcados', () => {
  const todos = ['clinica', 'faturamento', 'auditorias'];
  assert.deepEqual(modulosDoUsuario({ papel: 'admin', acesso_clinica: 1, acesso_faturamento: 0 }), todos);
  assert.deepEqual(modulosDoUsuario({ papel: 'admin', acesso_clinica: 0, acesso_faturamento: 0, acesso_auditorias: 0 }), todos);
  assert.deepEqual(modulosDoUsuario({ papel: 'equipe', acesso_clinica: 1, acesso_faturamento: 0 }), ['clinica']);
  assert.deepEqual(modulosDoUsuario({ papel: 'equipe', acesso_clinica: 0, acesso_faturamento: 1 }), ['faturamento']);
  assert.deepEqual(modulosDoUsuario({ papel: 'equipe', acesso_clinica: 1, acesso_faturamento: 1 }), ['clinica', 'faturamento']);
  assert.deepEqual(modulosDoUsuario({ papel: 'equipe', acesso_clinica: 0, acesso_faturamento: 0, acesso_auditorias: 1 }), ['auditorias']);
  assert.deepEqual(modulosDoUsuario({ papel: 'equipe', acesso_clinica: 0, acesso_faturamento: 0, acesso_auditorias: 0 }), []);
});

test('moduloDaRota: cada caminho pertence a um módulo, ou a nenhum (compartilhado)', () => {
  assert.equal(moduloDaRota('/faturamento'), 'faturamento');
  assert.equal(moduloDaRota('/faturamento/so-consulta'), 'faturamento');
  assert.equal(moduloDaRota('/e/ortodontia/pacientes'), 'clinica');
  assert.equal(moduloDaRota('/verificacoes/endo-dentistica'), 'clinica');
  assert.equal(moduloDaRota('/importar'), 'clinica');
  assert.equal(moduloDaRota('/configuracoes'), 'clinica');
  assert.equal(moduloDaRota('/usuarios'), null);
  assert.equal(moduloDaRota('/conta'), null);
  assert.equal(moduloDaRota('/'), null);
  assert.equal(moduloDaRota('/faturamentoX'), null);
  assert.equal(moduloDaRota('/auditorias'), 'auditorias');
  assert.equal(moduloDaRota('/auditorias/12'), 'auditorias');
  assert.equal(moduloDaRota('/auditoriasX'), null);
});

test('resolverModulo: usuário só com Auditorias nunca cai em outro módulo', () => {
  assert.equal(resolverModulo(['auditorias'], '/', null), 'auditorias');
  assert.equal(resolverModulo(['auditorias'], '/e/ortodontia', null), 'auditorias');
  assert.equal(resolverModulo(['faturamento', 'auditorias'], '/conta', null), 'faturamento');
  assert.equal(resolverModulo(['clinica', 'faturamento', 'auditorias'], '/usuarios', 'auditorias'), 'auditorias');
});

test('resolverModulo: master navega nos dois e as páginas compartilhadas mantêm o módulo', () => {
  const master = ['clinica', 'faturamento'];
  assert.equal(resolverModulo(master, '/e/ortodontia', null), 'clinica');
  assert.equal(resolverModulo(master, '/faturamento', 'clinica'), 'faturamento');
  assert.equal(resolverModulo(master, '/usuarios', 'faturamento'), 'faturamento');
  assert.equal(resolverModulo(master, '/usuarios', 'clinica'), 'clinica');
  assert.equal(resolverModulo(master, '/conta', null), 'clinica');
});

test('resolverModulo: nunca mostra um módulo não liberado', () => {
  assert.equal(resolverModulo(['clinica'], '/faturamento', null), 'clinica');
  assert.equal(resolverModulo(['clinica'], '/usuarios', 'faturamento'), 'clinica');
  assert.equal(resolverModulo(['faturamento'], '/e/ortodontia', null), 'faturamento');
  assert.equal(resolverModulo(['faturamento'], '/conta', 'clinica'), 'faturamento');
});

test('normalizarUsuario: servidor antigo (sem módulos) não joga o master no Faturamento', () => {
  const antigo = normalizarUsuario({ id: 1, usuario: 'master', papel: 'admin' });
  assert.deepEqual(antigo.modulos, ['clinica']);
  assert.equal(antigo.servidorDesatualizado, true);
  assert.equal(resolverModulo(antigo.modulos, '/', null), 'clinica');
  const novo = { id: 1, usuario: 'master', papel: 'admin', modulos: ['clinica', 'faturamento'] };
  assert.equal(normalizarUsuario(novo), novo);
  assert.equal(normalizarUsuario(null), null);
});
