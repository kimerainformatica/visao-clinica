import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BPAI, CONFIG_PADRAO, IDS_REGRAS, corrigirBpa, cpfValido, cnsValido, numeroPorExtenso, campoControle,
  codificarBpa, decodificarBpa, validarConfig, cnsDoArquivo,
} from '../src/services/bpa.js';

const BOT_PYTHON = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'corretor_bpa.py');

// --- fixtures -------------------------------------------------------------

function gerarCpf(base9) {
  const d = [...base9].map(Number);
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += d[i] * (n + 1 - i);
    d.push(((s * 10) % 11) % 10);
  }
  return d.join('');
}

/** Provisional CNS (starts with 7) with the check that makes it valid. */
function gerarCns(semente) {
  for (let k = 0; ; k++) {
    const base = `7${String(semente + k).padStart(13, '0')}`;
    let s = 0;
    for (let i = 0; i < 14; i++) s += Number(base[i]) * (15 - i);
    const ult = (11 - (s % 11)) % 11;
    if (ult < 10) return base + ult;
  }
}

const CNS_PROF = gerarCns(424242);
const BASE = {
  tipo: '03', cnes: '1234567', competencia: '202611', cnsProfissional: CNS_PROF, cbo: '223208', dataAtendimento: '20261105',
  folha: '001', sequencia: '01', procedimento: '0301010048', cnsPaciente: gerarCns(1000), sexo: 'F', ibge: '211130',
  cid: '', idade: '030', quantidade: '000001', carater: '01', origem: 'BPA', nome: 'MARIA DA SILVA', dataNascimento: '19960310',
  raca: '03', nacionalidade: '010', cep: '65075215', logradouroTipo: '081', endereco: 'RUA DAS FLORES', numero: '10', bairro: 'CENTRO',
};

/** A 03 line, 349 characters (up to the CPF), like a BPA export. */
function linha03(campos = {}) {
  const c = Array(349).fill(' ');
  for (const [nome, valor] of Object.entries({ ...BASE, ...campos })) {
    const [ini, tam] = BPAI[nome];
    const v = String(valor).padEnd(tam, ' ').slice(0, tam);
    for (let i = 0; i < tam; i++) c[ini - 1 + i] = v[i];
  }
  return c.join('');
}

function cabecalho(linhas) {
  const prod = linhas.filter((l) => l.startsWith('03')).map((l) => ({ procedimento: l.slice(49, 59), quantidade: l.slice(88, 94) }));
  const ctl = campoControle(prod);
  return `01#BPA#202611${String(linhas.length).padStart(6, '0')}${'000001'}${ctl}${'SECRETARIA MUNICIPAL'.padEnd(30)}${'SEMUS'.padEnd(6)}${'12345678000199'}${'SECRETARIA MUNICIPAL DE SAUDE'.padEnd(40)}M${'D04.10'.padEnd(10)}`;
}

function arquivo(...linhas) {
  return [cabecalho(linhas), ...linhas].join('\r\n') + '\r\n';
}

const SO_BOT = { ...CONFIG_PADRAO, regras: Object.fromEntries(IDS_REGRAS.map((id) => [id, !['endereco_sisreg', 'cadastro_sisreg', 'cpf_invalido', 'idade'].includes(id)])) };
const linhasDe = (texto) => texto.split('\r\n').filter(Boolean);
const campo = (linha, nome) => linha.slice(BPAI[nome][0] - 1, BPAI[nome][0] - 1 + BPAI[nome][1]);

// --- unit -----------------------------------------------------------------

test('dígitos verificadores de CPF e CNS', () => {
  assert.equal(cpfValido('52998224725'), true);
  assert.equal(cpfValido('52998224726'), false);
  assert.equal(cpfValido('11111111111'), false);
  assert.equal(cpfValido(gerarCpf('123456789')), true);
  assert.equal(cnsValido(gerarCns(77)), true);
  assert.equal(cnsValido(`${gerarCns(77).slice(0, 14)}${(Number(gerarCns(77)[14]) + 1) % 10}`), false);
  assert.equal(cnsValido('312345678901234'), false, 'CNS não começa com 3');
});

test('rua por extenso corrige DEZOITO e OITOCENTOS e chega a 9999', () => {
  assert.equal(numeroPorExtenso('2'), 'DOIS');
  assert.equal(numeroPorExtenso('18'), 'DEZOITO');
  assert.equal(numeroPorExtenso('125'), 'CENTO E VINTE E CINCO');
  assert.equal(numeroPorExtenso('850'), 'OITOCENTOS E CINQUENTA');
  assert.equal(numeroPorExtenso('100'), 'CEM');
  assert.equal(numeroPorExtenso('1500'), 'MIL E QUINHENTOS');
  assert.equal(numeroPorExtenso('1234'), 'MIL DUZENTOS E TRINTA E QUATRO');
  assert.equal(numeroPorExtenso('2000'), 'DOIS MIL');
});

test('cp1252 vai e volta sem perder acentos', () => {
  const t = 'JOSÉ CONCEIÇÃO º';
  assert.equal(decodificarBpa(codificarBpa(t)), t);
  assert.equal(codificarBpa('漢').toString('latin1'), '?');
});

test('endereço incompleto vem do cadastro do SISREG antes do endereço padrão', () => {
  const cns = gerarCns(5000);
  const texto = arquivo(linha03({ cnsPaciente: cns, cep: '', logradouroTipo: '', endereco: '', numero: '', bairro: '' }));
  const cadastro = new Map([[cns, { cep: '65060-110', tipo_logradouro: 'Avenida', logradouro: 'Avenida São Luís Rei de França', numero: '45', complemento: 'Apto 2', bairro: 'Turu' }]]);
  const { texto: saida, relatorio } = corrigirBpa(texto, { cadastro });
  const l = linhasDe(saida)[1];
  // 65060110 está na lista de CEPs recusados: o cadastro preenche, a regra do bot ainda troca.
  assert.equal(campo(l, 'cep'), '65010000');
  assert.equal(campo(l, 'logradouroTipo'), '008');
  assert.equal(campo(l, 'endereco').trim(), 'AVENIDA SAO LUIS REI DE FRANCA');
  assert.equal(campo(l, 'bairro').trim(), 'TURU');
  assert.equal(campo(l, 'numero').trim(), '45');
  assert.equal(campo(l, 'complemento').trim(), 'APTO 2');
  assert.equal(relatorio.porRegra.endereco_sisreg, 1);
  assert.equal(relatorio.porRegra.endereco_padrao, 0);
  assert.equal(cnsDoArquivo(texto)[0], cns);
});

test('sem cadastro, o endereço incompleto cai no endereço padrão do bot', () => {
  const { texto: saida, relatorio } = corrigirBpa(arquivo(linha03({ bairro: '' })));
  const l = linhasDe(saida)[1];
  assert.equal(campo(l, 'cep'), '65075215');
  assert.equal(campo(l, 'endereco').trim(), 'AV VITORINO FREIRE');
  assert.equal(campo(l, 'bairro').trim(), 'CENTRO');
  assert.equal(relatorio.porRegra.endereco_padrao, 1);
});

test('CPF inválido com CNS válido: mantém o CNS (o bot apagava o CNS)', () => {
  const cns = gerarCns(6000);
  const texto = arquivo(linha03({ cnsPaciente: cns, cpf: '12345678900' }));
  const novo = linhasDe(corrigirBpa(texto).texto)[1];
  assert.equal(campo(novo, 'cnsPaciente'), cns);
  assert.equal(campo(novo, 'cpf').trim(), '');
  const bot = linhasDe(corrigirBpa(texto, { config: SO_BOT }).texto)[1];
  assert.equal(campo(bot, 'cnsPaciente').trim(), '');
  assert.equal(campo(bot, 'cpf'), '12345678900');
});

test('CPF válido continua tirando o CNS; idade é recalculada', () => {
  const cpf = gerarCpf('987654321');
  const { texto, relatorio } = corrigirBpa(arquivo(linha03({ cpf, idade: '099' })));
  const l = linhasDe(texto)[1];
  assert.equal(campo(l, 'cnsPaciente').trim(), '');
  assert.equal(campo(l, 'cpf'), cpf);
  assert.equal(campo(l, 'idade'), '030');
  assert.equal(relatorio.porRegra.idade, 1);
  assert.equal(relatorio.pendencias, 0, JSON.stringify(relatorio.linhas));
});

test('verificações apontam o que não dá para corrigir sozinho', () => {
  const linhas = [
    linha03({ cnsPaciente: '', cpf: '', nome: '' }),
    linha03({ dataAtendimento: '20261205', raca: '05', etnia: '' }),
    linha03({ cnsProfissional: '123', quantidade: '000000' }),
  ];
  const { relatorio } = corrigirBpa(arquivo(...linhas, linhas[1]));
  const tipos = (n) => relatorio.linhas.find((l) => l.linha === n).pendencias.map((p) => p.tipo);
  assert.deepEqual(tipos(2).sort(), ['Paciente sem nome', 'Sem CNS e sem CPF do paciente'].sort());
  assert.ok(tipos(3).includes('Atendimento depois da competência'));
  assert.ok(tipos(3).includes('Raça/cor indígena (05) sem etnia'));
  assert.ok(tipos(4).includes('CNS do profissional inválido'));
  assert.ok(tipos(4).includes('Quantidade vazia ou zero'));
  assert.ok(tipos(5).includes('Possível duplicidade'));
  assert.equal(relatorio.pendenciasArquivo.length, 0, 'cabeçalho certo');
});

test('cabeçalho: número de linhas e campo de controle', () => {
  const l = linha03();
  const ruim = arquivo(l).replace(/^01#BPA#202611000001/, '01#BPA#202611000009');
  const { relatorio } = corrigirBpa(ruim);
  assert.ok(relatorio.pendenciasArquivo.some((p) => p.problema.includes('informa 9 linhas')));
  assert.equal(campoControle([{ procedimento: '0301010048', quantidade: '000001' }]), String((301010048 + 1) % 1111 + 1111));
});

test('validarConfig recusa CEP e CID mal formados e normaliza listas', () => {
  assert.throws(() => validarConfig({ cepsInvalidos: { ceps: ['6500'], cep: '65010000' } }), /8 dígitos/);
  assert.throws(() => validarConfig({ cidPorProcedimento: [{ procedimento: '123', de: 'Z000', para: 'K137' }] }), /CID inválida/);
  const c = validarConfig({ cepsInvalidos: { ceps: '65058-120, 65058000\n65058000', cep: '65010000' }, enderecoPadrao: { logradouro: 'Av. Vitorino Freire' } });
  assert.deepEqual(c.cepsInvalidos.ceps, ['65058120', '65058000']);
  assert.equal(c.enderecoPadrao.logradouro, 'AV VITORINO FREIRE');
});

// --- parity with corretor_bpa.py ------------------------------------------

function pythonDisponivel() {
  const r = spawnSync('python', ['--version'], { encoding: 'utf8' });
  return r.status === 0 && /Python 3/.test(r.stdout + r.stderr);
}

/** Runs the team's Python bot on `bytes` in a temp folder; returns bpa_corrigido.txt. */
function rodarBotPython(bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpa-'));
  try {
    fs.copyFileSync(BOT_PYTHON, path.join(dir, 'corretor_bpa.py'));
    fs.writeFileSync(path.join(dir, 'PA_TESTE.txt'), bytes);
    const r = spawnSync('python', ['corretor_bpa.py'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    assert.equal(r.status, 0, r.stderr);
    return fs.readFileSync(path.join(dir, 'bpa_corrigido.txt'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const temPython = fs.existsSync(BOT_PYTHON) && pythonDisponivel();

test('com só as regras do bot, a saída é igual byte a byte à do corretor_bpa.py', { skip: !temPython && 'Python ou corretor_bpa.py indisponível' }, () => {
  const cpf = gerarCpf('111444777');
  const linhas = [
    linha03(), // nada a corrigir
    linha03({ cpf, cnsPaciente: gerarCns(2001) }), // CPF tira o CNS
    linha03({ cnsPaciente: gerarCpf('222555888'), cpf: '' }), // CPF no campo do CNS
    linha03({ raca: '99' }),
    linha03({ raca: '' }),
    linha03({ cep: '65000000' }),
    linha03({ logradouroTipo: '999', endereco: 'RUA NOVA' }),
    linha03({ cep: '', logradouroTipo: '081' }),
    linha03({ cep: '65058120' }),
    linha03({ procedimento: '0404020097', cid: 'Z000' }),
    linha03({ procedimento: '0201010526', cid: 'K10' }),
    linha03({ cep: '', logradouroTipo: '555' }), // CEP vazio, tipo fora da lista → endereço padrão
    linha03({ bairro: '' }),
    linha03({ endereco: '2' }),
    linha03({ endereco: '125' }),
    linha03({ numero: '' }),
    linha03({ numero: 'S/N' }),
    linha03({ nome: 'JOSÉ CONCEIÇÃO FILHO' }),
  ];
  const bytes = codificarBpa(arquivo(...linhas));
  const brutoPython = rodarBotPython(bytes);
  // On Windows the bot writes "\r\n" in text mode, which saves "\r\r\n": an
  // extra CR on every line. The new corrector writes plain CRLF.
  if (process.platform === 'win32') assert.ok(brutoPython.toString('latin1').includes('\r\r\n'));
  const python = Buffer.from(brutoPython.toString('latin1').replace(/\r\r\n/g, '\r\n'), 'latin1');
  const node = codificarBpa(corrigirBpa(decodificarBpa(bytes), { config: SO_BOT }).texto);
  const lp = python.toString('latin1').split('\r\n');
  const ln = node.toString('latin1').split('\r\n');
  for (let i = 0; i < Math.max(lp.length, ln.length); i++) assert.equal(ln[i], lp[i], `linha ${i + 1} diferente`);
  assert.ok(node.equals(python));
});

test('o bot Python corrompe CNS terminado em 999 antes do sexo; o novo não', { skip: !temPython && 'Python ou corretor_bpa.py indisponível' }, () => {
  let cns = null;
  for (let s = 99; !cns; s += 100) { const c = gerarCns(s); if (c.endsWith('999')) cns = c; }
  const bytes = codificarBpa(arquivo(linha03({ cnsPaciente: cns, sexo: 'M' })));
  const python = linhasDe(rodarBotPython(bytes).toString('latin1').replace(/\r\r\n/g, '\r\n'))[1];
  const node = linhasDe(corrigirBpa(decodificarBpa(bytes), { config: SO_BOT }).texto)[1];
  assert.equal(campo(python, 'cnsPaciente'), `${cns.slice(0, 12)}081`, 'o bot troca 999M por 081M');
  assert.equal(campo(node, 'cnsPaciente'), cns);
});
