// Positions (cargos) in the unit, chosen when a user profile is created. The
// code is stored on the user; the label is what the screens show. A new
// position joins this list; never change the code of one in use.
// Dentists get one position per specialty, built from the specialty catalogue
// (sisreg/classificacao.js), so a new specialty brings its dentist position.
import { ErroValidacao } from './erros.js';
import { ESPECIALIDADES } from '../sisreg/classificacao.js';

const grupo = (nome, itens) => itens.map(([valor, rotulo]) => ({ valor, rotulo, grupo: nome }));

export const CARGOS = [
  ...grupo('Direção e gerência', [
    ['direcao_tecnica', 'Direção Técnica'],
    ['direcao_clinica', 'Direção Clínica'],
    ['direcao_administrativa', 'Direção Administrativa'],
    ['direcao_a_externas', 'Direção A/Externas'],
    ['gerencia_operacional', 'Gerência Operacional'],
  ]),
  ...grupo('Administrativo', [
    ['analista_operacional', 'Analista Operacional'],
    ['analista_administrativo', 'Analista Administrativo'],
    ['prestacao_contas', 'Prestação de Contas'],
    ['coordenacao_faturamento', 'Coordenação de Faturamento'],
    ['coordenacao_rh', 'Coordenação de RH'],
    ['auxiliar_administrativo', 'Auxiliar Administrativo'],
  ]),
  ...grupo('Tecnologia da informação', [
    ['supervisao_ti', 'Supervisão de T.I'],
    ['coordenacao_ti', 'Coordenação de T.I'],
    ['tecnico_informatica', 'Técnico de Informática'],
  ]),
  ...grupo('Qualidade e enfermagem', [
    ['enfermeira_nep_sciras', 'Enfermeira do NEP/SCIRAS'],
    ['enfermeira_qualidade', 'Enfermeira da Qualidade'],
    ['coordenacao_qualidade', 'Coordenação da Qualidade'],
    ['enfermeira_cme', 'Enfermeira do CME'],
  ]),
  ...grupo('Atendimento', [
    ['supervisao_atendimento', 'Supervisão de Atendimento'],
    ['recepcionista', 'Recepcionista'],
    ['callcenter', 'Call center'],
  ]),
  ...grupo('Assistência odontológica', [
    ['auxiliar_bucal', 'Auxiliar de Saúde Bucal (ASB)'],
    ...[...ESPECIALIDADES]
      .sort((a, b) => a.ordem - b.ordem)
      .map((e) => [`dentista_${e.slug.replace(/-/g, '_')}`, `Dentista – ${e.nome}`]),
  ]),
];

export function rotuloCargo(valor) {
  return CARGOS.find((c) => c.valor === valor)?.rotulo ?? null;
}

/**
 * Position sent by the users screen. undefined = keep the stored one;
 * empty/null = no position; anything off the list is an error.
 */
export function normalizarCargo(bruto, atual = null) {
  if (bruto === undefined) return atual;
  if (bruto === null || bruto === '') return null;
  if (!CARGOS.some((c) => c.valor === bruto)) throw new ErroValidacao('Cargo inválido');
  return bruto;
}
