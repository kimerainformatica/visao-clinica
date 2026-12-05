// Professional council registration of a user (CRO, COREN, CRM…), printed
// under the name and position in the signature blocks of documents. Set by
// the master on the users screen; optional (administrative staff has none).
import { ErroValidacao } from './erros.js';

export const CONSELHOS = [
  { valor: 'CRO', rotulo: 'CRO – Odontologia' },
  { valor: 'COREN', rotulo: 'COREN – Enfermagem' },
  { valor: 'CRM', rotulo: 'CRM – Medicina' },
  { valor: 'CRF', rotulo: 'CRF – Farmácia' },
  { valor: 'CRBM', rotulo: 'CRBM – Biomedicina' },
  { valor: 'CRN', rotulo: 'CRN – Nutrição' },
  { valor: 'CRP', rotulo: 'CRP – Psicologia' },
  { valor: 'CREFITO', rotulo: 'CREFITO – Fisioterapia' },
  { valor: 'CRESS', rotulo: 'CRESS – Serviço Social' },
];

export const UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR',
  'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
];

/**
 * Councils a position requires: whoever holds it informs the registration
 * at login before using the system. Dentists and ASB register in the CRO,
 * nurses in the COREN (the quality coordination is held by a nurse too);
 * the technical and clinical directors pick theirs. Positions left out
 * (administrative, IT, front desk…) do not need one.
 */
export function conselhosExigidos(cargo) {
  if (!cargo) return null;
  if (cargo.startsWith('dentista_') || cargo === 'auxiliar_bucal') return ['CRO'];
  if (cargo.startsWith('enfermeira_') || cargo === 'coordenacao_qualidade') return ['COREN'];
  if (cargo === 'direcao_tecnica' || cargo === 'direcao_clinica') return ['CRO', 'CRM', 'COREN'];
  return null;
}

/**
 * What the login asks of a user whose position requires a council and who
 * has no valid registration in one of them yet; null when nothing is missing.
 */
export function conselhoPendente(u) {
  const exigidos = conselhosExigidos(u?.cargo);
  if (!exigidos) return null;
  if (u.conselho_numero && u.conselho_uf && exigidos.includes(u.conselho)) return null;
  return { conselhos: CONSELHOS.filter((c) => exigidos.includes(c.valor)), ufs: UFS };
}

/** "CRO-SP 12345", or null when the user has no registration. */
export function registroDoConselho(u) {
  if (!u?.conselho || !u?.conselho_numero) return null;
  return `${u.conselho}${u.conselho_uf ? `-${u.conselho_uf}` : ''} ${u.conselho_numero}`;
}

/**
 * Registration sent by the users screen: { conselho, conselho_numero,
 * conselho_uf }. A field left undefined keeps the stored one; an empty
 * council clears all three.
 */
export function normalizarConselho(corpo = {}, atual = {}) {
  const valor = (campo) => (corpo[campo] === undefined ? atual[campo] ?? null : corpo[campo]);
  const conselho = String(valor('conselho') ?? '').trim().toUpperCase();
  if (!conselho) return { conselho: null, conselho_numero: null, conselho_uf: null };
  if (!CONSELHOS.some((c) => c.valor === conselho)) throw new ErroValidacao('Conselho profissional inválido');
  const numero = String(valor('conselho_numero') ?? '').trim().replace(/\s+/g, '');
  if (!numero) throw new ErroValidacao(`Informe o número de inscrição no ${conselho}`);
  if (!/^[0-9A-Za-z.\-/]{1,20}$/.test(numero)) throw new ErroValidacao('Número de inscrição inválido (até 20 letras e números)');
  const uf = String(valor('conselho_uf') ?? '').trim().toUpperCase();
  if (!UFS.includes(uf)) throw new ErroValidacao(`Informe a UF do ${conselho}`);
  return { conselho, conselho_numero: numero, conselho_uf: uf };
}
