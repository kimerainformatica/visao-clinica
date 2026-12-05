import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import router from '../src/routes/faturamento.js';
import { tratarErros } from '../src/middleware/errors.js';
import { arquivo, linha } from './fixtures.js';

// Through the real routes (multipart upload included): the service tests
// alone did not catch a route missing its import.
test('rotas da exportação avulsa: ler, exportar, descartar', async () => {
  const app = express();
  app.use((req, _res, next) => { req.usuario = { id: 1, nome: 'Teste', papel: 'admin' }; next(); });
  app.use('/api/faturamento', router);
  app.use(tratarErros);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/faturamento/avulso`;
  try {
    const csv = arquivo(linha({ codigo_interno: '0598025', codigo_unificado: '0301010153', descricao_procedimento: 'CONSULTA', data_agendamento: '02.09.2026' }));
    const fd = new FormData();
    fd.append('unidade', 'UNIDADE TESTE');
    fd.append('arquivo', new Blob([csv]), 'teste.csv');
    let r = await fetch(base, { method: 'POST', body: fd });
    const a = await r.json();
    assert.equal(r.status, 200, a.erro);
    assert.equal(a.unidade.nome, 'UNIDADE TESTE');
    assert.equal(a.totalLinhas, 1);

    // The 'completo' CSV uses only the in-memory rows (no lookup of procedure corrections).
    r = await fetch(`${base}/${a.token}/exportar?tipo=completo&formato=csv`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /avulso-unidade-teste/);

    r = await fetch(`${base}/${a.token}`, { method: 'DELETE' });
    assert.equal(r.status, 204);
    r = await fetch(`${base}/${a.token}`);
    assert.equal(r.status, 404);

    // Without the unit name the file is refused.
    const semUnidade = new FormData();
    semUnidade.append('arquivo', new Blob([csv]), 'teste.csv');
    r = await fetch(base, { method: 'POST', body: semUnidade });
    assert.equal(r.status, 400);
  } finally {
    srv.close();
  }
});
