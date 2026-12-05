import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARGOS, rotuloCargo, normalizarCargo } from '../src/lib/cargos.js';

test('cargos da unidade selecionáveis no perfil', () => {
  const rotulos = CARGOS.map((c) => c.rotulo);
  for (const r of [
    'Direção Técnica', 'Direção Clínica', 'Direção Administrativa', 'Direção A/Externas', 'Gerência Operacional',
    'Analista Operacional', 'Analista Administrativo', 'Prestação de Contas', 'Coordenação de Faturamento',
    'Coordenação de RH', 'Supervisão de Atendimento', 'Supervisão de T.I', 'Coordenação de T.I', 'Técnico de Informática',
    'Auxiliar Administrativo', 'Enfermeira do NEP/SCIRAS', 'Enfermeira da Qualidade', 'Coordenação da Qualidade',
    'Enfermeira do CME', 'Recepcionista', 'Call center', 'Auxiliar de Saúde Bucal (ASB)',
  ]) assert.ok(rotulos.includes(r), r);
  // Dentista: um cargo por especialidade do catálogo (12 hoje).
  const dentistas = CARGOS.filter((c) => c.valor.startsWith('dentista_'));
  assert.equal(dentistas.length, 12);
  assert.equal(rotuloCargo('dentista_clinica_geral'), 'Dentista – Clínica Geral');
  assert.equal(rotuloCargo('dentista_endodontia'), 'Dentista – Endodontia');
  assert.equal(CARGOS.length, 22 + 12);
  // Códigos únicos e cabem na coluna usuarios.cargo (VARCHAR 40).
  assert.equal(new Set(CARGOS.map((c) => c.valor)).size, CARGOS.length);
  assert.ok(CARGOS.every((c) => c.valor.length <= 40 && c.grupo));
  assert.equal(rotuloCargo('direcao_clinica'), 'Direção Clínica');
  assert.equal(rotuloCargo(null), null);
});

test('cargo enviado pela tela: mantém, limpa ou recusa', () => {
  assert.equal(normalizarCargo(undefined, 'direcao_tecnica'), 'direcao_tecnica');
  assert.equal(normalizarCargo('', 'direcao_tecnica'), null);
  assert.equal(normalizarCargo(null), null);
  assert.equal(normalizarCargo('gerencia_operacional'), 'gerencia_operacional');
  assert.throws(() => normalizarCargo('presidente'), /Cargo inválido/);
});
