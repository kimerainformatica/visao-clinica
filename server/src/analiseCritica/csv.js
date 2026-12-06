// CSV in the layout of the test base (ferramentas/analise-critica): read in
// memory for the critical analysis and never stored. No database here.
import { parse } from 'csv-parse/sync';
import { decodificar } from '../sisreg/leitor.js';
import { normalizarChave } from '../lib/texto.js';
import { ErroValidacao } from '../lib/erros.js';
import { analisar } from './motor.js';

export const COLUNAS = [
  'id_registro', 'competencia', 'unidade_executante', 'unidade_solicitante', 'turno',
  'profissional_id', 'profissional_nome', 'especialidade_ou_procedimento', 'tipo_atendimento',
  'status_agendamento', 'data_solicitacao', 'data_agendamento', 'data_execucao', 'paciente_id',
  'faixa_etaria', 'municipio_residencia',
];
const OBRIGATORIAS = ['especialidade_ou_procedimento', 'tipo_atendimento', 'status_agendamento'];
const LIMITE_LINHAS = 300000;

/**
 * Reads a CSV in the layout of the test base. Header names are matched
 * ignoring case, accents, spaces and underscores; separator , ; or tab.
 */
export function lerCsv(buffer) {
  if (!buffer?.length) throw new ErroValidacao('Arquivo vazio');
  const { texto } = decodificar(buffer);
  const primeira = texto.split('\n', 1)[0];
  const delimitador = [';', '\t', ','].sort((a, b) => primeira.split(b).length - primeira.split(a).length)[0];
  let linhas;
  try {
    linhas = parse(texto, { delimiter: delimitador, bom: true, skip_empty_lines: true, relax_column_count: true, trim: false });
  } catch (e) {
    throw new ErroValidacao(`Não foi possível ler o CSV: ${e.message}`);
  }
  if (linhas.length < 2) throw new ErroValidacao('O arquivo não tem registros (só o cabeçalho ou nada)');
  if (linhas.length - 1 > LIMITE_LINHAS) throw new ErroValidacao(`O arquivo passa de ${LIMITE_LINHAS.toLocaleString('pt-BR')} registros`);

  const porChave = new Map(COLUNAS.map((c) => [normalizarChave(c), c]));
  const indice = {};
  linhas[0].forEach((titulo, i) => {
    const coluna = porChave.get(normalizarChave(titulo));
    if (coluna && indice[coluna] === undefined) indice[coluna] = i;
  });
  const faltando = OBRIGATORIAS.filter((c) => indice[c] === undefined);
  if (indice.profissional_id === undefined && indice.profissional_nome === undefined) faltando.push('profissional_id ou profissional_nome');
  if (indice.competencia === undefined && indice.data_agendamento === undefined) faltando.push('competencia ou data_agendamento');
  if (faltando.length) {
    throw new ErroValidacao(`Colunas que faltam no CSV: ${faltando.join(', ')}. Use o cabeçalho do modelo: ${COLUNAS.join(', ')}.`);
  }
  const registros = linhas.slice(1).map((l) => Object.fromEntries(COLUNAS.map((c) => [c, indice[c] === undefined ? '' : l[indice[c]] ?? ''])));
  return { registros, colunasReconhecidas: COLUNAS.filter((c) => indice[c] !== undefined) };
}

/** Analysis of an uploaded CSV. */
export function analisarArquivo(buffer, nome) {
  const { registros, colunasReconhecidas } = lerCsv(buffer);
  return {
    fonte: { tipo: 'arquivo', nome, registros: registros.length, colunasReconhecidas, colunasAusentes: COLUNAS.filter((c) => !colunasReconhecidas.includes(c)) },
    ...analisar(registros),
  };
}
