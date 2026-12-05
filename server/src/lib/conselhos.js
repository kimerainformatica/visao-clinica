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
