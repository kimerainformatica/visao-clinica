// ---------------------------------------------------------------------------
// BPA corrector: the rules of corretor_bpa.py (the team's Python bot), applied
// field by field on the fixed-width BPA magnético layout, plus new checks.
//
// Layout (SIA, "BPA magnético"): one record per line, CRLF.
//   01 header · 02 BPA consolidado · 03 BPA individualizado (BPA-I)
// The Python bot rewrites only 03 lines; positions below are 1-based and
// match the slices it uses (e.g. CNS 60-74 = linha[59:74]).
//
// Differences from the Python bot, all deliberate:
// - Rules act on their own field of 03 lines. The bot ran plain text
//   replacements over the whole file that also required the 32 characters
//   before the CEP (serviço, classificação, equipe, CNPJ) to be blank and the
//   nationality to be 010, so lines with those filled were never fixed.
// - Number-to-words fixes "DEZEOITO" → DEZOITO, "OITENTOS" → OITOCENTOS and
//   now covers 1000–9999.
// - New rules (each can be switched off): fill the address, sex, IBGE and
//   phone from the patient's SISREG record (by CNS) before falling back to
//   the default address; keep a valid CNS instead of an invalid CPF; recompute
//   the age from birth and attendance dates.
// - New checks that only report: CNS/CPF check digits, professional's CNS,
//   CBO, dates, competência, quantity, indigenous without ethnicity, possible
//   duplicates and the header's line count and control field.
// ---------------------------------------------------------------------------

/** BPA-I (record 03) fields: [start (1-based), length]. */
export const BPAI = {
  tipo: [1, 2],
  cnes: [3, 7],
  competencia: [10, 6],
  cnsProfissional: [16, 15],
  cbo: [31, 6],
  dataAtendimento: [37, 8],
  folha: [45, 3],
  sequencia: [48, 2],
  procedimento: [50, 10],
  cnsPaciente: [60, 15],
  sexo: [75, 1],
  ibge: [76, 6],
  cid: [82, 4],
  idade: [86, 3],
  quantidade: [89, 6],
  carater: [95, 2],
  autorizacao: [97, 13],
  origem: [110, 3],
  nome: [113, 30],
  dataNascimento: [143, 8],
  raca: [151, 2],
  etnia: [153, 4],
  nacionalidade: [157, 3],
  servico: [160, 3],
  classificacao: [163, 3],
  equipeSequencia: [166, 8],
  equipeArea: [174, 4],
  cnpj: [178, 14],
  cep: [192, 8],
  logradouroTipo: [200, 3],
  endereco: [203, 30],
  complemento: [233, 10],
  numero: [243, 5],
  bairro: [248, 30],
  telefone: [278, 11],
  email: [289, 40],
  ine: [329, 10],
  cpf: [339, 11],
  situacaoRua: [350, 1],
};

/** Names shown in the report. */
export const NOME_CAMPO = {
  cnsPaciente: 'CNS do paciente', cpf: 'CPF do paciente', raca: 'Raça/cor', cep: 'CEP', logradouroTipo: 'Tipo de logradouro',
  endereco: 'Logradouro', complemento: 'Complemento', numero: 'Número', bairro: 'Bairro', cid: 'CID', idade: 'Idade',
  sexo: 'Sexo', ibge: 'Município (IBGE)', telefone: 'Telefone', nome: 'Nome', dataNascimento: 'Data de nascimento',
  dataAtendimento: 'Data do atendimento', cnsProfissional: 'CNS do profissional', cbo: 'CBO', quantidade: 'Quantidade',
  procedimento: 'Procedimento', etnia: 'Etnia', nacionalidade: 'Nacionalidade', cabecalho: 'Cabeçalho',
};

/** The bot pads 03 lines to this width before writing (CPF ends at 349). */
const LARGURA_BPAI = 350;

// ---------------------------------------------------------------------------
// Rules and their defaults (the values hard-coded in corretor_bpa.py).
// ---------------------------------------------------------------------------

export const REGRAS = [
  { id: 'endereco_sisreg', origem: 'nova', titulo: 'Endereço pelo cadastro do SISREG', descricao: 'Endereço incompleto: completa CEP, tipo, logradouro, bairro, número e complemento com o cadastro do paciente no SISREG (pelo CNS) antes de usar o endereço padrão.' },
  { id: 'cep_antigo', origem: 'bot', titulo: 'CEP geral antigo', descricao: 'Troca o CEP geral antigo de São Luís pelo novo.' },
  { id: 'logradouro_999', origem: 'bot', titulo: 'Tipo de logradouro 999', descricao: 'Tipo 999 com o nome da rua começando por letra vira o tipo padrão (081, rua).' },
  { id: 'cep_vazio_lista', origem: 'bot', titulo: 'CEP vazio com tipo conhecido', descricao: 'CEP em branco, com tipo de logradouro da lista, recebe o CEP padrão.' },
  { id: 'ceps_invalidos', origem: 'bot', titulo: 'CEPs recusados', descricao: 'CEPs da lista (recusados na validação) viram o CEP substituto.' },
  { id: 'cid_procedimento', origem: 'bot', titulo: 'CID por procedimento', descricao: 'Para o procedimento da tabela, troca o CID informado pelo compatível.' },
  { id: 'cpf_cns', origem: 'bot', titulo: 'CPF ou CNS, nunca os dois', descricao: 'Com CPF preenchido, apaga o CNS. CPF digitado no campo do CNS vai para o campo do CPF.' },
  { id: 'cpf_invalido', origem: 'nova', titulo: 'CPF inválido com CNS válido', descricao: 'Se o CPF não passa no dígito verificador e o CNS é válido, mantém o CNS e apaga o CPF (o bot apagava o CNS e a linha seguia recusada).' },
  { id: 'raca', origem: 'bot', titulo: 'Raça/cor padrão', descricao: 'Raça/cor fora de 01 a 05 recebe o valor padrão.' },
  { id: 'cadastro_sisreg', origem: 'nova', titulo: 'Sexo, município e telefone pelo SISREG', descricao: 'Sexo, município (IBGE) e telefone em branco ou inválidos são preenchidos com o cadastro do paciente no SISREG.' },
  { id: 'idade', origem: 'nova', titulo: 'Idade pela data de nascimento', descricao: 'Recalcula a idade em anos na data do atendimento.' },
  { id: 'endereco_padrao', origem: 'bot', titulo: 'Endereço padrão', descricao: 'Sem CEP válido, tipo de logradouro, logradouro ou bairro (mesmo depois do SISREG), grava o endereço padrão completo.' },
  { id: 'rua_numerica', origem: 'bot', titulo: 'Rua só com números', descricao: 'Nome de rua só com números é escrito por extenso (2 → DOIS).' },
  { id: 'numero_vazio', origem: 'bot', titulo: 'Número vazio ou S/N', descricao: 'Número vazio ou S/N recebe o número do cadastro do SISREG, se for a mesma rua, ou o número padrão.' },
];
export const IDS_REGRAS = REGRAS.map((r) => r.id);
const ORIGEM_REGRA = Object.fromEntries(REGRAS.map((r) => [r.id, r.origem]));

export const CONFIG_PADRAO = Object.freeze({
  regras: Object.fromEntries(IDS_REGRAS.map((id) => [id, true])),
  racaPadrao: '03',
  cepAntigo: { de: '65000000', para: '65090000' },
  logradouroPadrao: '081',
  cepVazio: {
    tipos: ['079', '008', '653', '092', '067', '000', '101', '094', '698', '090', '100', '472', '487', '096', '091', '081'],
    cep: '65090000',
  },
  cepsInvalidos: {
    ceps: [
      '65058120', '65058000', '65061850', '65066550', '65047471', '65085000', '65099070', '65058130', '65052000', '65067810',
      '65000000', '65060110', '65071411', '65044130', '65080140', '65052010', '65099080', '65058275', '65099130', '65052100',
      '65062972', '65058230', '65058140', '65047430', '65055260', '65074191', '65058320', '65075000',
    ],
    cep: '65010000',
  },
  cidPorProcedimento: [
    { procedimento: '0404020097', de: 'Z000', para: 'K137' },
    { procedimento: '0201010526', de: 'K10', para: 'K132' },
  ],
  enderecoPadrao: { cep: '65075215', tipo: '081', logradouro: 'AV VITORINO FREIRE', complemento: 'BEIRA MAR', numero: '26B', bairro: 'CENTRO' },
  numeroPadrao: '26B',
  // SISREG "tipo_logradouro" → DNE code used in the BPA. Others fall back to logradouroPadrao.
  tiposLogradouro: { RUA: '081', AVENIDA: '008' },
});

/** Stored config merged over the defaults, so new keys always exist. */
export function completarConfig(salva) {
  const p = CONFIG_PADRAO;
  const s = salva ?? {};
  return {
    regras: { ...p.regras, ...(s.regras ?? {}) },
    racaPadrao: s.racaPadrao ?? p.racaPadrao,
    cepAntigo: { ...p.cepAntigo, ...(s.cepAntigo ?? {}) },
    logradouroPadrao: s.logradouroPadrao ?? p.logradouroPadrao,
    cepVazio: { ...p.cepVazio, ...(s.cepVazio ?? {}) },
    cepsInvalidos: { ...p.cepsInvalidos, ...(s.cepsInvalidos ?? {}) },
    cidPorProcedimento: s.cidPorProcedimento ?? p.cidPorProcedimento,
    enderecoPadrao: { ...p.enderecoPadrao, ...(s.enderecoPadrao ?? {}) },
    numeroPadrao: s.numeroPadrao ?? p.numeroPadrao,
    tiposLogradouro: s.tiposLogradouro ?? p.tiposLogradouro,
  };
}

/** Throws a list of messages when the config cannot be used; returns it normalized. */
export function validarConfig(entrada) {
  const c = completarConfig(entrada);
  const erros = [];
  const digitos = (v, n) => typeof v === 'string' && new RegExp(`^\\d{${n}}$`).test(v);
  const texto = (v) => normalizarTexto(v ?? '');
  const lista = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/)).map((x) => String(x).trim()).filter(Boolean);

  for (const id of Object.keys(c.regras)) {
    if (!IDS_REGRAS.includes(id)) delete c.regras[id];
    else c.regras[id] = Boolean(c.regras[id]);
  }
  if (!['01', '02', '03', '04', '05'].includes(c.racaPadrao)) erros.push('Raça/cor padrão deve ser de 01 a 05.');
  if (!digitos(c.cepAntigo.de, 8) || !digitos(c.cepAntigo.para, 8)) erros.push('CEP antigo e novo precisam ter 8 dígitos.');
  if (!digitos(c.logradouroPadrao, 3)) erros.push('Tipo de logradouro padrão precisa ter 3 dígitos.');
  c.cepVazio.tipos = [...new Set(lista(c.cepVazio.tipos))];
  if (c.cepVazio.tipos.some((t) => !digitos(t, 3))) erros.push('Os tipos de logradouro da regra de CEP vazio precisam ter 3 dígitos.');
  if (!digitos(c.cepVazio.cep, 8)) erros.push('O CEP para CEP vazio precisa ter 8 dígitos.');
  c.cepsInvalidos.ceps = [...new Set(lista(c.cepsInvalidos.ceps).map((x) => x.replace(/\D/g, '')))];
  if (c.cepsInvalidos.ceps.some((x) => !digitos(x, 8))) erros.push('Cada CEP recusado precisa ter 8 dígitos.');
  if (!digitos(c.cepsInvalidos.cep, 8)) erros.push('O CEP substituto precisa ter 8 dígitos.');

  c.cidPorProcedimento = (Array.isArray(c.cidPorProcedimento) ? c.cidPorProcedimento : []).map((r) => ({
    procedimento: String(r.procedimento ?? '').replace(/\D/g, ''),
    de: String(r.de ?? '').toUpperCase().trim(),
    para: String(r.para ?? '').toUpperCase().trim(),
  })).filter((r) => r.procedimento || r.de || r.para);
  for (const r of c.cidPorProcedimento) {
    if (!digitos(r.procedimento, 10) || !/^[A-Z]\d{2,3}$/.test(r.de) || !/^[A-Z]\d{2,3}$/.test(r.para)) {
      erros.push(`Regra de CID inválida (${r.procedimento || '?'}: ${r.de || '?'} → ${r.para || '?'}): procedimento com 10 dígitos e CID como K137.`);
    }
  }

  const e = c.enderecoPadrao;
  e.logradouro = texto(e.logradouro); e.complemento = texto(e.complemento); e.numero = texto(e.numero); e.bairro = texto(e.bairro);
  if (!digitos(e.cep, 8) || e.cep === '00000000') erros.push('CEP do endereço padrão precisa ter 8 dígitos.');
  if (!digitos(e.tipo, 3) || e.tipo === '000') erros.push('Tipo de logradouro do endereço padrão precisa ter 3 dígitos.');
  if (!e.logradouro || e.logradouro.length > 30) erros.push('Logradouro do endereço padrão: de 1 a 30 caracteres.');
  if (e.complemento.length > 10) erros.push('Complemento do endereço padrão: até 10 caracteres.');
  if (!e.numero || e.numero.length > 5) erros.push('Número do endereço padrão: de 1 a 5 caracteres.');
  if (!e.bairro || e.bairro.length > 30) erros.push('Bairro do endereço padrão: de 1 a 30 caracteres.');
  c.numeroPadrao = texto(c.numeroPadrao);
  if (!c.numeroPadrao || c.numeroPadrao.length > 5) erros.push('Número padrão: de 1 a 5 caracteres.');

  const tipos = {};
  for (const [k, v] of Object.entries(c.tiposLogradouro ?? {})) {
    const chave = texto(k);
    if (!chave) continue;
    if (!digitos(String(v), 3)) erros.push(`Tipo de logradouro "${chave}": o código precisa ter 3 dígitos.`);
    tipos[chave] = String(v);
  }
  c.tiposLogradouro = tipos;

  if (erros.length) {
    const err = new Error(erros.join(' '));
    err.lista = erros;
    throw err;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Validators and helpers.
// ---------------------------------------------------------------------------

export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const d = [...cpf].map(Number);
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += d[i] * (n + 1 - i);
    const dv = ((soma * 10) % 11) % 10;
    if (dv !== d[n]) return false;
  }
  return true;
}

/** CNS (definitive 1/2, provisional 7/8/9): weighted sum 15..1 divisible by 11. */
export function cnsValido(cns) {
  if (!/^[12789]\d{14}$/.test(cns)) return false;
  let soma = 0;
  for (let i = 0; i < 15; i++) soma += Number(cns[i]) * (15 - i);
  return soma % 11 === 0;
}

/** AAAAMMDD → { a, m, d } when it is a real date. */
export function dataBpa(v) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v ?? '');
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(a, mes - 1, d);
  if (dt.getFullYear() !== a || dt.getMonth() !== mes - 1 || dt.getDate() !== d || a < 1890) return null;
  return { a, m: mes, d };
}

export function idadeEm(nasc, ref) {
  let anos = ref.a - nasc.a;
  if (ref.m < nasc.m || (ref.m === nasc.m && ref.d < nasc.d)) anos--;
  return anos;
}

/** Upper case, no accents, only letters, digits and spaces (what the BPA fields accept). */
export function normalizarTexto(v) {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const UNIDADES = ['ZERO', 'UM', 'DOIS', 'TRES', 'QUATRO', 'CINCO', 'SEIS', 'SETE', 'OITO', 'NOVE', 'DEZ',
  'ONZE', 'DOZE', 'TREZE', 'QUATORZE', 'QUINZE', 'DEZESSEIS', 'DEZESSETE', 'DEZOITO', 'DEZENOVE'];
const DEZENAS = ['', '', 'VINTE', 'TRINTA', 'QUARENTA', 'CINQUENTA', 'SESSENTA', 'SETENTA', 'OITENTA', 'NOVENTA'];
const CENTENAS = ['', 'CENTO', 'DUZENTOS', 'TREZENTOS', 'QUATROCENTOS', 'QUINHENTOS', 'SEISCENTOS', 'SETECENTOS', 'OITOCENTOS', 'NOVECENTOS'];

/** Street names made only of digits, written in words (as the bot does). */
export function numeroPorExtenso(txt) {
  if (!/^\d+$/.test(txt)) return txt;
  const n = Number(txt);
  if (n === 100) return 'CEM';
  if (n < 20) return UNIDADES[n];
  if (n < 100) return n % 10 ? `${DEZENAS[Math.floor(n / 10)]} E ${UNIDADES[n % 10]}` : DEZENAS[n / 10];
  if (n < 1000) return n % 100 ? `${CENTENAS[Math.floor(n / 100)]} E ${numeroPorExtenso(String(n % 100))}` : CENTENAS[n / 100];
  if (n < 10000) {
    const mil = Math.floor(n / 1000) === 1 ? 'MIL' : `${UNIDADES[Math.floor(n / 1000)]} MIL`;
    const resto = n % 1000;
    if (!resto) return mil;
    return `${mil}${resto < 100 || resto % 100 === 0 ? ' E ' : ' '}${numeroPorExtenso(String(resto))}`;
  }
  return txt;
}

const cepValido = (c) => /^\d{8}$/.test(c) && c !== '00000000';
const tipoValido = (t) => /^\d{3}$/.test(t) && t !== '000';

// ---------------------------------------------------------------------------
// Windows-1252, the BPA file encoding (the bot reads and writes cp1252).
// ---------------------------------------------------------------------------

const DECODIFICADOR_1252 = new TextDecoder('windows-1252');
const MAPA_1252 = (() => {
  const m = new Map();
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  [...DECODIFICADOR_1252.decode(bytes)].forEach((ch, i) => { if (!m.has(ch)) m.set(ch, i); });
  return m;
})();

export function decodificarBpa(buffer) {
  return DECODIFICADOR_1252.decode(buffer);
}

export function codificarBpa(texto) {
  const saida = Buffer.alloc(texto.length);
  let i = 0;
  for (const ch of texto) saida[i++] = MAPA_1252.get(ch) ?? 0x3f; // '?' like Python's errors='replace'
  return saida.subarray(0, i);
}

/** Lines as Python's str.splitlines() sees them for this text (no trailing empty line). */
function dividirLinhas(texto) {
  const linhas = texto.split(/\r\n|\r|\n/);
  if (linhas.length && linhas[linhas.length - 1] === '') linhas.pop();
  return linhas;
}

// ---------------------------------------------------------------------------
// One BPA-I record being corrected.
// ---------------------------------------------------------------------------

class Registro {
  constructor(texto, numero) {
    this.numero = numero;
    this.tamanhoOriginal = texto.length;
    this.c = [...texto.padEnd(LARGURA_BPAI, ' ')];
    this.alteracoes = [];
    this.regras = new Set();
  }

  bruto(campo) {
    const [ini, tam] = BPAI[campo];
    return this.c.slice(ini - 1, ini - 1 + tam).join('');
  }

  v(campo) {
    return this.bruto(campo).trim();
  }

  set(campo, valor, regra) {
    const [ini, tam] = BPAI[campo];
    const novo = String(valor).padEnd(tam, ' ').slice(0, tam);
    const antes = this.bruto(campo);
    if (novo === antes) return false;
    for (let i = 0; i < tam; i++) this.c[ini - 1 + i] = novo[i];
    this.alteracoes.push({ campo, de: antes.trim(), para: novo.trim(), regra });
    this.regras.add(regra);
    return true;
  }

  texto() {
    return this.c.join('');
  }
}

function enderecoCompleto(r) {
  return cepValido(r.v('cep').replace(/\D/g, '')) && tipoValido(r.v('logradouroTipo')) && r.v('endereco') !== '' && r.v('bairro') !== '';
}

// ---------------------------------------------------------------------------
// Rules, in the order the bot applies them (its whole-file replacements first,
// then the per-line rules), with the SISREG ones where they help most.
// ---------------------------------------------------------------------------

function aplicarRegras(r, cfg, cadastro) {
  const on = cfg.regras;
  const cad = cadastro.get(r.v('cnsPaciente')) ?? null;

  // New: fill an incomplete address from the patient's SISREG record first.
  if (on.endereco_sisreg && cad && !enderecoCompleto(r)) {
    const R = 'endereco_sisreg';
    const cepCad = (cad.cep ?? '').replace(/\D/g, '');
    if (!cepValido(r.v('cep').replace(/\D/g, '')) && cepValido(cepCad)) r.set('cep', cepCad, R);
    if (!tipoValido(r.v('logradouroTipo'))) {
      const codigo = cfg.tiposLogradouro[normalizarTexto(cad.tipo_logradouro)] ?? ((r.v('endereco') || cad.logradouro) ? cfg.logradouroPadrao : null);
      if (codigo) r.set('logradouroTipo', codigo, R);
    }
    if (!r.v('endereco') && normalizarTexto(cad.logradouro)) r.set('endereco', normalizarTexto(cad.logradouro), R);
    if (!r.v('bairro') && normalizarTexto(cad.bairro)) r.set('bairro', normalizarTexto(cad.bairro), R);
    if (!r.v('complemento') && normalizarTexto(cad.complemento) && mesmaRua(r, cad)) r.set('complemento', normalizarTexto(cad.complemento), R);
  }

  if (on.cep_antigo && r.bruto('cep') === cfg.cepAntigo.de) r.set('cep', cfg.cepAntigo.para, 'cep_antigo');
  if (on.logradouro_999 && r.bruto('logradouroTipo') === '999' && /^[A-Z]/.test(r.bruto('endereco'))) r.set('logradouroTipo', cfg.logradouroPadrao, 'logradouro_999');
  if (on.cep_vazio_lista && r.bruto('cep') === ' '.repeat(8) && cfg.cepVazio.tipos.includes(r.bruto('logradouroTipo'))) r.set('cep', cfg.cepVazio.cep, 'cep_vazio_lista');
  if (on.ceps_invalidos && cfg.cepsInvalidos.ceps.includes(r.bruto('cep'))) r.set('cep', cfg.cepsInvalidos.cep, 'ceps_invalidos');
  if (on.cid_procedimento) {
    for (const regra of cfg.cidPorProcedimento) {
      if (r.bruto('procedimento') === regra.procedimento && r.bruto('cid') === regra.de.padEnd(4, ' ')) {
        r.set('cid', regra.para, 'cid_procedimento');
        break;
      }
    }
  }

  // CPF × CNS. The bot keeps the CPF and erases the CNS; with an invalid CPF
  // and a valid CNS that only trades a good document for a bad one.
  const cns = r.v('cnsPaciente');
  const cpf = r.v('cpf');
  if (/^\d{11}$/.test(cpf)) {
    if (on.cpf_invalido && !cpfValido(cpf) && cnsValido(cns)) r.set('cpf', '', 'cpf_invalido');
    else if (on.cpf_cns && cns !== '') r.set('cnsPaciente', '', 'cpf_cns');
  } else if (on.cpf_cns && /^\d{11}$/.test(cns) && (!cpf || cpf === '00000000000')) {
    r.set('cnsPaciente', '', 'cpf_cns');
    r.set('cpf', cns, 'cpf_cns');
  }

  if (on.raca && !['01', '02', '03', '04', '05'].includes(r.v('raca'))) r.set('raca', cfg.racaPadrao, 'raca');

  if (on.cadastro_sisreg && cad) {
    const R = 'cadastro_sisreg';
    if (!['M', 'F'].includes(r.v('sexo')) && ['M', 'F'].includes(cad.sexo)) r.set('sexo', cad.sexo, R);
    const ibge = (cad.ibge ?? '').replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(r.v('ibge')) && ibge.length === 6) r.set('ibge', ibge, R);
    const tel = (cad.telefone_principal ?? '').replace(/\D/g, '');
    if (!r.v('telefone') && tel.length >= 10 && tel.length <= 11) r.set('telefone', tel, R);
  }

  if (on.idade) {
    const nasc = dataBpa(r.v('dataNascimento'));
    const aten = dataBpa(r.v('dataAtendimento'));
    if (nasc && aten) {
      const anos = idadeEm(nasc, aten);
      if (anos >= 0 && anos <= 130) r.set('idade', String(anos).padStart(3, '0'), 'idade');
    }
  }

  // Address integrity, as in the bot: anything essential missing → the whole
  // default block; otherwise refine the street name and the number.
  if (!enderecoCompleto(r)) {
    if (on.endereco_padrao) {
      const e = cfg.enderecoPadrao;
      r.set('cep', e.cep, 'endereco_padrao');
      r.set('logradouroTipo', e.tipo, 'endereco_padrao');
      r.set('endereco', e.logradouro, 'endereco_padrao');
      r.set('complemento', e.complemento, 'endereco_padrao');
      r.set('numero', e.numero, 'endereco_padrao');
      r.set('bairro', e.bairro, 'endereco_padrao');
    }
  } else {
    const rua = r.v('endereco');
    if (on.rua_numerica && /^\d+$/.test(rua)) r.set('endereco', numeroPorExtenso(rua), 'rua_numerica');
    const num = r.v('numero');
    if (on.numero_vazio && (!num || num === 'S/N')) {
      const doCadastro = normalizarTexto(cad?.numero);
      if (on.endereco_sisreg && cad && mesmaRua(r, cad) && doCadastro && doCadastro !== 'S N' && doCadastro !== 'SN') {
        r.set('numero', doCadastro.slice(0, 5), 'endereco_sisreg');
      } else {
        r.set('numero', cfg.numeroPadrao, 'numero_vazio');
      }
    }
  }
}

/** The BPA street is the one in the SISREG record (so its number/complement apply). */
function mesmaRua(r, cad) {
  const rua = normalizarTexto(cad.logradouro).slice(0, 30);
  return rua !== '' && normalizarTexto(r.v('endereco')) === rua;
}

// ---------------------------------------------------------------------------
// Checks that only report (what still blocks the file after the corrections).
// ---------------------------------------------------------------------------

function verificar(r, competencia) {
  const p = [];
  // tipo: stable label used to group the report; problema: the line's detail.
  const erro = (campo, tipo, problema = tipo) => p.push({ campo, tipo, problema, gravidade: 'erro' });
  const aviso = (campo, tipo, problema = tipo) => p.push({ campo, tipo, problema, gravidade: 'aviso' });

  const cns = r.v('cnsPaciente');
  const cpf = r.v('cpf');
  if (!cns && !cpf) erro('cnsPaciente', 'Sem CNS e sem CPF do paciente');
  if (cpf && !cpfValido(cpf)) erro('cpf', 'CPF do paciente inválido', `CPF ${cpf} não passa no dígito verificador`);
  if (cns && !cnsValido(cns)) erro('cnsPaciente', 'CNS do paciente inválido', `CNS ${cns} inválido`);
  if (!cnsValido(r.v('cnsProfissional'))) erro('cnsProfissional', 'CNS do profissional inválido', `CNS do profissional inválido (${r.v('cnsProfissional') || 'vazio'})`);
  if (!/^[0-9A-Z]{6}$/.test(r.v('cbo'))) erro('cbo', 'CBO vazio ou inválido');
  if (!/^\d{10}$/.test(r.v('procedimento'))) erro('procedimento', 'Código do procedimento inválido');
  if (!r.v('nome')) erro('nome', 'Paciente sem nome');
  if (!['M', 'F'].includes(r.v('sexo'))) erro('sexo', 'Sexo vazio ou inválido');
  if (!/^\d{6}$/.test(r.v('ibge'))) erro('ibge', 'Município (IBGE) vazio ou inválido');
  if (!(Number(r.v('quantidade')) > 0)) erro('quantidade', 'Quantidade vazia ou zero');

  const aten = dataBpa(r.v('dataAtendimento'));
  const nasc = dataBpa(r.v('dataNascimento'));
  if (!aten) erro('dataAtendimento', 'Data do atendimento inválida');
  if (!nasc) erro('dataNascimento', 'Data de nascimento inválida');
  if (aten && nasc) {
    const anos = idadeEm(nasc, aten);
    if (anos < 0) erro('dataNascimento', 'Nascimento depois do atendimento');
    else if (anos > 130) aviso('dataNascimento', 'Idade acima de 130 anos');
    else if (Number(r.v('idade')) !== anos) aviso('idade', 'Idade diferente da calculada', `Idade informada ${r.v('idade') || 'vazia'}, calculada ${anos}`);
  }
  const cmp = r.v('competencia');
  if (aten && /^\d{6}$/.test(cmp)) {
    const am = aten.a * 100 + aten.m;
    if (am > Number(cmp)) erro('dataAtendimento', 'Atendimento depois da competência');
    else if (am < Number(cmp)) aviso('dataAtendimento', 'Atendimento de competência anterior', `Atendimento de ${String(aten.m).padStart(2, '0')}/${aten.a}`);
  }
  if (competencia && cmp && cmp !== competencia) aviso('competencia', 'Competência da linha diferente do cabeçalho', `Linha em ${cmp}, cabeçalho em ${competencia}`);
  if (r.v('raca') === '05' && !r.v('etnia')) erro('etnia', 'Raça/cor indígena (05) sem etnia');
  if (!r.v('nacionalidade')) aviso('nacionalidade', 'Nacionalidade vazia');
  if (!cepValido(r.v('cep'))) erro('cep', 'CEP inválido');
  if (!tipoValido(r.v('logradouroTipo'))) erro('logradouroTipo', 'Tipo de logradouro inválido');
  if (!r.v('endereco')) erro('endereco', 'Logradouro vazio');
  if (!r.v('bairro')) erro('bairro', 'Bairro vazio');
  if (r.tamanhoOriginal < BPAI.cpf[0] + BPAI.cpf[1] - 1) aviso('linha', 'Linha mais curta que o layout', `Linha com ${r.tamanhoOriginal} caracteres; o layout vai até a posição 349`);
  return p;
}

/** Header (01): competência, line count and control field. */
export function lerCabecalho(linha) {
  if (!linha?.startsWith('01')) return null;
  const s = (ini, tam) => linha.slice(ini - 1, ini - 1 + tam);
  return {
    marcador: s(3, 5),
    competencia: s(8, 6).trim(),
    linhas: Number(s(14, 6)) || 0,
    folhas: Number(s(20, 6)) || 0,
    controle: s(26, 4).trim(),
    origem: s(30, 30).trim(),
    sigla: s(60, 6).trim(),
    cnpj: s(66, 14).trim(),
    destino: s(80, 40).trim(),
    versao: s(121, 10).trim(),
  };
}

/** SIA control field: (Σ procedure codes + Σ quantities) mod 1111 + 1111. */
export function campoControle(registros) {
  let soma = 0n;
  for (const { procedimento, quantidade } of registros) {
    soma += BigInt(Number(procedimento) || 0) + BigInt(Number(quantidade) || 0);
  }
  return String((soma % 1111n) + 1111n);
}

// ---------------------------------------------------------------------------
// Whole file.
// ---------------------------------------------------------------------------

/** CNS of every BPA-I line, to fetch the SISREG records before correcting. */
export function cnsDoArquivo(texto) {
  const cns = new Set();
  for (const linha of dividirLinhas(texto)) {
    if (!linha.startsWith('03')) continue;
    const v = linha.slice(BPAI.cnsPaciente[0] - 1, BPAI.cnsPaciente[0] - 1 + 15).trim();
    if (/^\d{15}$/.test(v)) cns.add(v);
  }
  return [...cns];
}

/**
 * Corrects a BPA file. `cadastro`: Map CNS → SISREG patient record.
 * Returns the corrected text (CRLF, as the bot writes it) and the report.
 */
export function corrigirBpa(textoOriginal, { config = CONFIG_PADRAO, cadastro = new Map() } = {}) {
  const cfg = completarConfig(config);
  // The bot first replaces no-break spaces everywhere.
  const linhas = dividirLinhas(textoOriginal.replace(/ /g, ' '));

  const cab = lerCabecalho(linhas[0]);
  const competencia = cab?.competencia || null;
  const saida = [];
  const linhasRelatorio = [];
  const porRegra = Object.fromEntries(IDS_REGRAS.map((id) => [id, 0]));
  const porProblema = {};
  const paraControle = [];
  const vistos = new Map();
  let bpai = 0;
  let bpac = 0;
  let alteradas = 0;

  linhas.forEach((linha, i) => {
    const numero = i + 1;
    if (linha.startsWith('02')) {
      bpac++;
      paraControle.push({ procedimento: linha.slice(26, 36), quantidade: linha.slice(39, 45) });
    }
    if (!linha.startsWith('03')) { saida.push(linha); return; }

    bpai++;
    const r = new Registro(linha, numero);
    aplicarRegras(r, cfg, cadastro);
    saida.push(r.texto());
    paraControle.push({ procedimento: r.v('procedimento'), quantidade: r.v('quantidade') });

    const pendencias = verificar(r, competencia);
    const chave = [r.v('cnes'), r.v('cnsProfissional'), r.v('dataAtendimento'), r.v('procedimento'), r.v('cnsPaciente') || r.v('cpf')].join('|');
    if (vistos.has(chave)) pendencias.push({ campo: 'linha', tipo: 'Possível duplicidade', problema: `Mesmo paciente, profissional, data e procedimento da linha ${vistos.get(chave)}`, gravidade: 'aviso' });
    else vistos.set(chave, numero);

    if (r.alteracoes.length) alteradas++;
    for (const id of r.regras) porRegra[id]++;
    for (const p of pendencias) {
      porProblema[p.tipo] = porProblema[p.tipo] ?? { gravidade: p.gravidade, linhas: 0 };
      porProblema[p.tipo].linhas++;
    }
    if (r.alteracoes.length || pendencias.length) {
      linhasRelatorio.push({
        linha: numero,
        paciente: r.v('nome'),
        documento: r.v('cpf') || r.v('cnsPaciente'),
        procedimento: r.v('procedimento'),
        data: r.v('dataAtendimento'),
        alteracoes: r.alteracoes,
        pendencias,
      });
    }
  });

  // Header checks: what the SIA validates before reading the lines.
  const pendenciasArquivo = [];
  if (!cab) {
    pendenciasArquivo.push({ campo: 'cabecalho', tipo: 'Cabeçalho', problema: 'Arquivo sem a linha de cabeçalho (01)', gravidade: 'erro' });
  } else {
    if (cab.marcador !== '#BPA#') pendenciasArquivo.push({ campo: 'cabecalho', tipo: 'Cabeçalho', problema: `Cabeçalho sem o marcador #BPA# (encontrado "${cab.marcador}")`, gravidade: 'erro' });
    if (cab.linhas !== bpai + bpac) pendenciasArquivo.push({ campo: 'cabecalho', tipo: 'Cabeçalho', problema: `O cabeçalho informa ${cab.linhas} linhas, o arquivo tem ${bpai + bpac}`, gravidade: 'erro' });
    const calculado = campoControle(paraControle);
    if (cab.controle !== calculado) pendenciasArquivo.push({ campo: 'cabecalho', tipo: 'Cabeçalho', problema: `Campo de controle ${cab.controle || 'vazio'} diferente do calculado (${calculado}); confira no BPA`, gravidade: 'aviso' });
  }
  if (!bpai && !bpac) pendenciasArquivo.push({ campo: 'cabecalho', tipo: 'Cabeçalho', problema: 'Nenhuma linha de produção (02 ou 03) no arquivo', gravidade: 'erro' });

  const pendenciasLinhas = linhasRelatorio.reduce((s, l) => s + l.pendencias.length, 0);
  return {
    texto: saida.map((l) => `${l}\r\n`).join(''),
    relatorio: {
      cabecalho: cab,
      competencia: competencia && /^\d{6}$/.test(competencia) ? `${competencia.slice(0, 4)}-${competencia.slice(4)}` : null,
      totalLinhas: linhas.length,
      bpai,
      bpac,
      alteradas,
      totalAlteracoes: linhasRelatorio.reduce((s, l) => s + l.alteracoes.length, 0),
      pendencias: pendenciasLinhas + pendenciasArquivo.length,
      linhasComErro: linhasRelatorio.filter((l) => l.pendencias.some((p) => p.gravidade === 'erro')).length,
      comCadastroSisreg: cadastro.size,
      porRegra,
      origemRegra: ORIGEM_REGRA,
      porProblema,
      pendenciasArquivo,
      linhas: linhasRelatorio,
    },
  };
}
