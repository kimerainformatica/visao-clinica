import { parse } from 'csv-parse/sync';
import { consultar, primeiro, transacao, versaoDados, unidadeDoServidor } from '../db.js';
import { criarCache } from '../lib/cacheDerivado.js';
import { COLUNAS_OBRIGATORIAS, decodificar, limpar } from '../sisreg/leitor.js';
import { classificarProcedimento, ESPECIALIDADES } from '../sisreg/classificacao.js';
import { somenteDigitos, compararNomes } from '../lib/texto.js';
import { parseDataFlex } from '../lib/datas.js';
import { ErroValidacao } from '../lib/erros.js';
import { emSegundoPlano } from '../lib/segundoPlano.js';

// Building a month's spreadsheet takes seconds: done in a worker thread (lib/segundoPlano.js).
const PLANILHA = new URL('../lib/planilha.js', import.meta.url);

// ---------------------------------------------------------------------------
// Faturamento Clínico. Works on the same SISREG "agendamentos da unidade
// executante" export as Visão Clínica, but keeps each file as it was sent
// (one per competência) so it can be extracted again in its original layout.
//
// A professional's day is "só consulta" when, among the rows counted (by
// default only CONFIRMADO ones), there is at least one consultation/return
// and no procedure at all — the visit was registered but nothing billable
// beyond the consultation was produced.
// ---------------------------------------------------------------------------

const LOTE = 1000;
const LIMITE_ERROS = 300;
export const SITUACOES_FILTRO = ['confirmados', 'todas'];

const NOME_ESPECIALIDADE = new Map(ESPECIALIDADES.map((e) => [e.slug, e.nome]));
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function diaDaSemana(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return DIAS_SEMANA[new Date(y, m - 1, d).getDay()];
}

function horaValida(hora) {
  const m = limpar(hora).match(/^(\d{1,2}):(\d{2})/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}:00`;
}

/** Most frequent 'YYYY-MM' among the appointment dates. */
function mesPredominante(datas) {
  const contagem = new Map();
  for (const d of datas) contagem.set(d.slice(0, 7), (contagem.get(d.slice(0, 7)) ?? 0) + 1);
  return [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/**
 * Parses an export keeping every valid row with its original text. Throws
 * ErroValidacao when the file is not the agendamentos export.
 */
export function lerArquivoFaturamento(buffer) {
  const { texto, codificacao } = decodificar(buffer);
  const cabecalho = texto.split(/\r?\n/, 1)[0].replace(/^﻿/, '');
  const delimitador = (cabecalho.match(/;/g) || []).length >= (cabecalho.match(/,/g) || []).length ? ';' : ',';

  let registros;
  try {
    registros = parse(texto, {
      delimiter: delimitador,
      columns: (cab) => cab.map((c) => limpar(c).toLowerCase()),
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      bom: true,
      info: true,
      raw: true,
    });
  } catch (e) {
    throw new ErroValidacao(`Não foi possível ler o arquivo: ${e.message}`);
  }
  if (!registros.length) throw new ErroValidacao('O arquivo está vazio');

  const colunas = Object.keys(registros[0].record);
  const faltando = COLUNAS_OBRIGATORIAS.filter((c) => !colunas.includes(c));
  if (faltando.length) {
    throw new ErroValidacao(
      `Este arquivo não parece ser a exportação de agendamentos do SISREG. Colunas ausentes: ${faltando.join(', ')}`
    );
  }

  const linhas = [];
  const erros = [];
  let totalErros = 0;
  const erro = (linha, motivo) => {
    totalErros++;
    if (erros.length < LIMITE_ERROS) erros.push({ linha, motivo });
  };

  for (const { record: r, raw, info } of registros) {
    const numero = info.lines;
    const codigo = limpar(r.codigo_interno).slice(0, 10);
    const cpf = somenteDigitos(r.cpf_proficional_executante);
    const data = parseDataFlex(limpar(r.data_agendamento));
    if (!codigo) { erro(numero, 'Procedimento sem código'); continue; }
    if (!cpf || cpf.length > 11) { erro(numero, 'CPF do profissional executante inválido'); continue; }
    if (!data) { erro(numero, `Data de agendamento inválida (${limpar(r.data_agendamento)})`); continue; }

    const descricao = limpar(r.descricao_procedimento).slice(0, 160);
    const classe = classificarProcedimento(codigo, descricao);
    const solicitacao = somenteDigitos(r.solicitacao);
    const valor = Number.parseFloat(limpar(r.valor_procedimento).replace(',', '.'));
    const cns = somenteDigitos(r.cns);
    linhas.push({
      linha: numero,
      solicitacao: solicitacao && solicitacao.length <= 18 ? solicitacao : null,
      codigo_interno: codigo,
      codigo_unificado: somenteDigitos(r.codigo_unificado).slice(0, 10) || null,
      descricao: descricao || null,
      categoria: classe.categoria,
      especialidade: classe.especialidade,
      cpf_profissional: cpf.padStart(11, '0'),
      nome_profissional: limpar(r.nome_profissional_executante).slice(0, 120) || 'SEM NOME',
      data,
      hora: horaValida(r.hr_agendamento),
      cns: cns.length === 15 ? cns : null,
      paciente: limpar(r.nome).slice(0, 120) || null,
      situacao: limpar(r.situacao).toUpperCase().slice(0, 20) || null,
      valor: Number.isFinite(valor) ? valor : null,
      texto: raw.replace(/[\r\n]+$/, ''),
    });
  }
  if (!linhas.length) throw new ErroValidacao('Nenhuma linha válida no arquivo');

  const datas = linhas.map((l) => l.data).sort();
  return {
    codificacao,
    delimitador,
    cabecalho,
    totalLinhas: registros.length,
    competencia: mesPredominante(datas),
    periodo: { inicio: datas[0], fim: datas[datas.length - 1] },
    linhas,
    erros,
    totalErros,
  };
}

const CAMPOS_LINHA = ['linha', 'solicitacao', 'codigo_interno', 'codigo_unificado', 'descricao', 'categoria', 'especialidade',
  'cpf_profissional', 'nome_profissional', 'data', 'hora', 'cns', 'paciente', 'situacao', 'valor', 'texto'];

/** Stores a parsed file, replacing the one of the same competência. */
export async function salvarArquivo(leitura, { arquivo, usuarioId = null }) {
  return transacao(async (conn) => {
    const q = async (sql, params) => (await conn.query(sql, params))[0];
    const anterior = (await q('SELECT id, arquivo FROM faturamento_arquivos WHERE competencia = ?', [leitura.competencia]))[0];
    if (anterior) await q('DELETE FROM faturamento_arquivos WHERE id = ?', [anterior.id]);

    const r = await q(
      `INSERT INTO faturamento_arquivos (arquivo, competencia, periodo_inicio, periodo_fim, cabecalho, delimitador, codificacao,
         total_linhas, linhas_ignoradas, avisos, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [arquivo.slice(0, 255), leitura.competencia, leitura.periodo.inicio, leitura.periodo.fim, leitura.cabecalho, leitura.delimitador,
        leitura.codificacao, leitura.linhas.length, leitura.totalErros, JSON.stringify({ erros: leitura.erros }), usuarioId]
    );
    const id = r.insertId;
    for (let i = 0; i < leitura.linhas.length; i += LOTE) {
      const lote = leitura.linhas.slice(i, i + LOTE).map((l) => [id, ...CAMPOS_LINHA.map((c) => l[c])]);
      await q(`INSERT INTO faturamento_linhas (arquivo_id, ${CAMPOS_LINHA.join(', ')}) VALUES ?`, [lote]);
    }
    return {
      id,
      arquivo,
      competencia: leitura.competencia,
      periodo: leitura.periodo,
      codificacao: leitura.codificacao,
      totalLinhas: leitura.linhas.length,
      totalErros: leitura.totalErros,
      erros: leitura.erros.slice(0, 50),
      substituiu: anterior ? anterior.arquivo : null,
    };
  });
}

export async function listarArquivos() {
  return consultar(
    `SELECT f.id, f.arquivo, f.competencia, DATE_FORMAT(f.periodo_inicio, '%Y-%m-%d') AS periodo_inicio,
            DATE_FORMAT(f.periodo_fim, '%Y-%m-%d') AS periodo_fim, f.codificacao, f.total_linhas, f.linhas_ignoradas,
            f.criado_em, u.usuario
     FROM faturamento_arquivos f LEFT JOIN usuarios u ON u.id = f.usuario_id
     ORDER BY f.competencia DESC`
  );
}

export async function obterArquivo(id) {
  const a = await primeiro(
    `SELECT id, arquivo, competencia, DATE_FORMAT(periodo_inicio, '%Y-%m-%d') AS periodo_inicio,
            DATE_FORMAT(periodo_fim, '%Y-%m-%d') AS periodo_fim, cabecalho, delimitador, codificacao, total_linhas,
            linhas_ignoradas, criado_em
     FROM faturamento_arquivos WHERE id = ?`,
    [id]
  );
  if (!a) {
    const e = new Error('Arquivo de faturamento não encontrado');
    e.status = 404;
    throw e;
  }
  return a;
}

export async function removerArquivo(id) {
  await obterArquivo(id);
  await transacao(async (conn) => { await conn.query('DELETE FROM faturamento_arquivos WHERE id = ?', [id]); });
}

// ---------------------------------------------------------------------------
// Structure by professional and day.
// ---------------------------------------------------------------------------

/**
 * Pure aggregation: rows → professionals with their days. `categoriaDe` and
 * `especialidadeDe` give the effective classification of a row (a manual
 * correction made in Visão Clínica wins over the import rule).
 */
export function montarEstrutura(linhas, { situacao = 'confirmados', categoriaDe = (l) => l.categoria, especialidadeDe = (l) => l.especialidade } = {}) {
  const conta = (l) => situacao === 'todas' || l.situacao === 'CONFIRMADO';
  const profs = new Map();

  for (const l of linhas) {
    let p = profs.get(l.cpf_profissional);
    if (!p) {
      p = { cpf: l.cpf_profissional, nome: l.nome_profissional, dias: new Map(), pacientes: new Set(), especialidades: new Map(), linhasNoArquivo: 0 };
      profs.set(l.cpf_profissional, p);
    }
    p.linhasNoArquivo++;
    if (!conta(l)) continue;

    const categoria = categoriaDe(l);
    let d = p.dias.get(l.data);
    if (!d) {
      d = { data: l.data, solicitacoes: new Set(), pacientes: new Set(), consultas: 0, procedimentos: 0, valor: 0, linhas: 0 };
      p.dias.set(l.data, d);
    }
    d.linhas++;
    if (l.solicitacao) d.solicitacoes.add(String(l.solicitacao));
    if (l.cns) { d.pacientes.add(l.cns); p.pacientes.add(l.cns); }
    if (categoria === 'procedimento') d.procedimentos++;
    else d.consultas++;
    d.valor += Number(l.valor) || 0;

    const esp = especialidadeDe(l);
    if (esp) {
      // Consultations say which schedule the professional works in; weigh them more.
      const peso = categoria === 'procedimento' ? 1 : 3;
      p.especialidades.set(esp, (p.especialidades.get(esp) ?? 0) + peso);
    }
  }

  const arred = (v) => Math.round(v * 100) / 100;
  const profissionais = [...profs.values()].map((p) => {
    const dias = [...p.dias.values()]
      .sort((a, b) => a.data.localeCompare(b.data))
      .map((d) => ({
        data: d.data,
        diaSemana: diaDaSemana(d.data),
        atendimentos: d.solicitacoes.size || d.linhas,
        pacientes: d.pacientes.size,
        consultas: d.consultas,
        procedimentos: d.procedimentos,
        valor: arred(d.valor),
        soConsulta: d.consultas > 0 && d.procedimentos === 0,
      }));
    const soma = (k) => dias.reduce((s, d) => s + d[k], 0);
    const especialidades = [...p.especialidades.entries()].sort((a, b) => b[1] - a[1]).map(([slug]) => slug);
    const diasSoConsulta = dias.filter((d) => d.soConsulta).length;
    return {
      cpf: p.cpf,
      nome: p.nome,
      especialidade: especialidades[0] ?? null,
      especialidades,
      diasAtendidos: dias.length,
      diasSoConsulta,
      taxaSoConsulta: dias.length ? diasSoConsulta / dias.length : null,
      atendimentos: soma('atendimentos'),
      pacientes: p.pacientes.size,
      consultas: soma('consultas'),
      procedimentos: soma('procedimentos'),
      valor: arred(soma('valor')),
      linhasNoArquivo: p.linhasNoArquivo,
      dias,
    };
  }).sort((a, b) => b.diasSoConsulta - a.diasSoConsulta || compararNomes(a.nome, b.nome));

  const soma = (k) => profissionais.reduce((s, p) => s + p[k], 0);
  return {
    resumo: {
      profissionais: profissionais.filter((p) => p.diasAtendidos > 0).length,
      profissionaisComAlerta: profissionais.filter((p) => p.diasSoConsulta > 0).length,
      diasAtendidos: soma('diasAtendidos'),
      diasSoConsulta: soma('diasSoConsulta'),
      atendimentos: soma('atendimentos'),
      consultas: soma('consultas'),
      procedimentos: soma('procedimentos'),
      valor: arred(soma('valor')),
    },
    profissionais,
  };
}

/** Every day of a 'YYYY-MM' month. */
export function diasDoMes(competencia) {
  const [y, m] = competencia.split('-').map(Number);
  const ultimo = new Date(y, m, 0).getDate();
  return Array.from({ length: ultimo }, (_, i) => `${competencia}-${String(i + 1).padStart(2, '0')}`);
}

function classesDoMapa(linhas) {
  const mapa = new Map(linhas.map((l) => [l.codigo_interno, l]));
  return {
    categoriaDe: (l) => mapa.get(l.codigo_interno)?.categoria ?? l.categoria,
    especialidadeDe: (l) => mapa.get(l.codigo_interno)?.slug ?? l.especialidade,
  };
}

/** Effective classification of the file's codes: stored (possibly corrected by hand) else the import rule. */
async function classificacoes(arquivoId) {
  return classesDoMapa(await consultar(
    `SELECT p.codigo_interno, p.categoria, e.slug
     FROM procedimentos p LEFT JOIN especialidades e ON e.id = p.especialidade_id
     WHERE p.codigo_interno IN (SELECT DISTINCT codigo_interno FROM faturamento_linhas WHERE arquivo_id = ?)`,
    [arquivoId]
  ));
}

/** The same, for codes of a file that is not stored (only reads the procedures table). */
async function classificacoesDeCodigos(codigos) {
  if (!codigos.length) return classesDoMapa([]);
  return classesDoMapa(await consultar(
    `SELECT p.codigo_interno, p.categoria, e.slug
     FROM procedimentos p LEFT JOIN especialidades e ON e.id = p.especialidade_id
     WHERE p.codigo_interno IN (?)`,
    [codigos]
  ));
}

// ---------------------------------------------------------------------------
// Where the extractions read the file from. A "fonte" gives the file header,
// its rows, the original text of rows and the classification of codes:
//   fonteDoBanco     — a competência stored in faturamento_arquivos;
//   fonteDaLeitura   — a file read only to extract (another unit's file, for
//                      example), kept in memory and never written to the database.
// ---------------------------------------------------------------------------

const COLUNAS_LINHAS = `linha, solicitacao, codigo_interno, codigo_unificado, descricao, categoria, especialidade, cpf_profissional,
  nome_profissional, DATE_FORMAT(data, '%Y-%m-%d') AS data, TIME_FORMAT(hora, '%H:%i') AS hora, cns, paciente, situacao, valor`;

async function fonteDoBanco(arquivoId) {
  const arquivo = await obterArquivo(arquivoId);
  return {
    arquivo,
    unidade: unidadeDoServidor(),
    avulso: false,
    linhas: ({ cpf, comTexto = false } = {}) => consultar(
      `SELECT ${COLUNAS_LINHAS}${comTexto ? ', texto' : ''}
       FROM faturamento_linhas WHERE arquivo_id = ?${cpf ? ' AND cpf_profissional = ?' : ''} ORDER BY linha`,
      cpf ? [arquivoId, cpf] : [arquivoId]
    ),
    textos: (numeros) => textosDasLinhas(arquivoId, numeros),
    classes: () => classificacoes(arquivoId),
  };
}

/**
 * A file read by lerArquivoFaturamento used directly, without storing it.
 * `classes` can be given (tests); by default the codes are classified like a
 * stored file (manual corrections in the procedures table win).
 */
export function fonteDaLeitura(leitura, { id = 'avulso', arquivo, unidade, classes } = {}) {
  const linhas = leitura.linhas.map((l) => ({ ...l, hora: l.hora ? l.hora.slice(0, 5) : null }));
  const textoDe = new Map(linhas.map((l) => [l.linha, l.texto]));
  const codigos = [...new Set(linhas.map((l) => l.codigo_interno))];
  let classesProntas = null;
  return {
    arquivo: {
      id,
      arquivo: arquivo ?? 'arquivo avulso',
      competencia: leitura.competencia,
      periodo_inicio: leitura.periodo.inicio,
      periodo_fim: leitura.periodo.fim,
      cabecalho: leitura.cabecalho,
      delimitador: leitura.delimitador,
      codificacao: leitura.codificacao,
      total_linhas: linhas.length,
      linhas_ignoradas: leitura.totalErros,
    },
    unidade: unidade ?? { nome: null, descricao: null },
    avulso: true,
    linhas: async ({ cpf } = {}) => (cpf ? linhas.filter((l) => l.cpf_profissional === cpf) : linhas),
    textos: async (numeros) => new Map(numeros.map((n) => [n, textoDe.get(n)])),
    classes: async () => {
      classesProntas ??= await (classes ? classes() : classificacoesDeCodigos(codigos));
      return classesProntas;
    },
  };
}

async function linhasDoArquivo(arquivoId, { comTexto = false, cpf } = {}) {
  return consultar(
    `SELECT linha, solicitacao, codigo_interno, categoria, especialidade, cpf_profissional, nome_profissional,
            DATE_FORMAT(data, '%Y-%m-%d') AS data, cns, situacao, valor${comTexto ? ', texto' : ''}
     FROM faturamento_linhas WHERE arquivo_id = ?${cpf ? ' AND cpf_profissional = ?' : ''} ORDER BY linha`,
    cpf ? [arquivoId, cpf] : [arquivoId]
  );
}

// The panel depends only on the billing tables (and the procedure and specialty
// names); concurrent callers share one computation (lib/cacheDerivado.js).
const cache = criarCache({ limite: 20 });
const TABELAS_FATURAMENTO = ['faturamento_arquivos', 'faturamento_linhas', 'procedimentos', 'especialidades', 'usuarios'];

export async function painel(arquivoId, { situacao = 'confirmados' } = {}) {
  if (!SITUACOES_FILTRO.includes(situacao)) throw new ErroValidacao('Filtro de situação inválido');
  return cache.obter(`${arquivoId}:${situacao}`, versaoDados(...TABELAS_FATURAMENTO), () => montarPainel(arquivoId, situacao));
}

async function montarPainel(arquivoId, situacao) {

  const arquivo = await obterArquivo(arquivoId);
  const [linhas, classes] = await Promise.all([linhasDoArquivo(arquivoId), classificacoes(arquivoId)]);
  const estrutura = montarEstrutura(linhas, { situacao, ...classes });
  const { cabecalho: _cab, delimitador: _del, ...dadosArquivo } = arquivo;
  const dados = {
    arquivo: dadosArquivo,
    situacao,
    dias: diasDoMes(arquivo.competencia),
    especialidades: Object.fromEntries(NOME_ESPECIALIDADE),
    ...estrutura,
  };
  return dados;
}

// ---------------------------------------------------------------------------
// The file organized by professional: the original rows (full SISREG layout)
// filtered and sorted, to view in the app or export. One selection feeds both.
// ---------------------------------------------------------------------------

export const ORDENS_LINHAS = ['profissional', 'original'];
// Filter by kind: 'consulta' means consultations and returns (the agenda), as in the panel.
const CATEGORIAS = ['consulta', 'procedimento'];
const semAcento = (t) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function validarFiltrosLinhas({ cpf, data, situacao, categoria, ordem }) {
  if (cpf && !/^\d{11}$/.test(cpf)) throw new ErroValidacao('CPF do profissional inválido');
  if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroValidacao('Data inválida');
  if (!SITUACOES_FILTRO.includes(situacao)) throw new ErroValidacao('Filtro de situação inválido');
  if (categoria && !CATEGORIAS.includes(categoria)) throw new ErroValidacao('Tipo de linha inválido');
  if (!ORDENS_LINHAS.includes(ordem)) throw new ErroValidacao('Ordem inválida');
}

/**
 * Rows of the file under the filters, without the original text (fetched only
 * for what is shown or exported). Also the options of the professional and
 * day filters, counted under the other filters so the numbers match the list.
 */
async function selecionarLinhas(fonte, { cpf, data, situacao = 'todas', categoria, busca, ordem = 'profissional' } = {}) {
  validarFiltrosLinhas({ cpf, data, situacao, categoria, ordem });
  const [todas, classes] = await Promise.all([fonte.linhas(), fonte.classes()]);

  const termo = semAcento(busca).trim();
  const casaBusca = (l) => !termo || [l.paciente, l.cns, l.solicitacao, l.codigo_interno, l.codigo_unificado, l.descricao]
    .some((v) => v != null && semAcento(String(v)).includes(termo));
  const base = todas
    .map((l) => ({ ...l, categoria: classes.categoriaDe(l) }))
    .filter((l) => (situacao === 'todas' || l.situacao === 'CONFIRMADO') && (!categoria || (categoria === 'procedimento') === (l.categoria === 'procedimento')) && casaBusca(l));

  const profissionais = new Map();
  const dias = new Map();
  for (const l of base) {
    if (!data || l.data === data) {
      const p = profissionais.get(l.cpf_profissional) ?? { cpf: l.cpf_profissional, nome: l.nome_profissional, linhas: 0 };
      p.linhas++;
      profissionais.set(l.cpf_profissional, p);
    }
    if (!cpf || l.cpf_profissional === cpf) dias.set(l.data, (dias.get(l.data) ?? 0) + 1);
  }

  const selecionadas = base.filter((l) => (!cpf || l.cpf_profissional === cpf) && (!data || l.data === data));
  if (ordem === 'profissional') {
    // CPF, date, time and request number have fixed formats: plain comparison gives the same order, much faster.
    const ordemSimples = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    selecionadas.sort((a, b) => compararNomes(a.nome_profissional, b.nome_profissional)
      || ordemSimples(a.cpf_profissional, b.cpf_profissional)
      || ordemSimples(a.data, b.data)
      || ordemSimples(a.hora ?? '', b.hora ?? '')
      || ordemSimples(String(a.solicitacao ?? ''), String(b.solicitacao ?? ''))
      || a.linha - b.linha);
  }
  return {
    selecionadas,
    profissionais: [...profissionais.values()].sort((a, b) => compararNomes(a.nome, b.nome)),
    dias: [...dias.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, linhas]) => ({ data: d, linhas })),
  };
}

async function textosDasLinhas(arquivoId, numeros) {
  const mapa = new Map();
  for (let i = 0; i < numeros.length; i += LOTE) {
    const parte = numeros.slice(i, i + LOTE);
    const linhas = await consultar('SELECT linha, texto FROM faturamento_linhas WHERE arquivo_id = ? AND linha IN (?)', [arquivoId, parte]);
    for (const l of linhas) mapa.set(l.linha, l.texto);
  }
  return mapa;
}

/** Splits one stored original row into its columns. */
function colunasDaLinha(texto, delimitador) {
  // Rows without quotes split the same way; only quoted ones need the parser.
  if (!texto.includes('"')) return texto.split(delimitador);
  try {
    return parse(texto, { delimiter: delimitador, relax_column_count: true, relax_quotes: true })[0] ?? [];
  } catch {
    return texto.split(delimitador);
  }
}

export async function linhasOrganizadas(arquivoId, { pagina = 1, porPagina = 100, ...filtros } = {}) {
  const fonte = await fonteDoBanco(arquivoId);
  const { arquivo } = fonte;
  const { selecionadas, profissionais, dias } = await selecionarLinhas(fonte, filtros);
  const tamanho = Math.min(Math.max(Number(porPagina) || 100, 10), 500);
  const total = selecionadas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  const atual = Math.min(Math.max(Number(pagina) || 1, 1), totalPaginas);
  const pagina_ = selecionadas.slice((atual - 1) * tamanho, atual * tamanho);
  const textos = await fonte.textos(pagina_.map((l) => l.linha));

  // Lines per professional in the whole selection (for the group headers).
  const porProfissional = {};
  for (const l of selecionadas) porProfissional[l.cpf_profissional] = (porProfissional[l.cpf_profissional] ?? 0) + 1;

  return {
    colunas: colunasDaLinha(arquivo.cabecalho, arquivo.delimitador),
    total,
    pagina: atual,
    porPagina: tamanho,
    totalPaginas,
    resumo: {
      linhas: total,
      solicitacoes: new Set(selecionadas.map((l) => l.solicitacao)).size,
      pacientes: new Set(selecionadas.map((l) => l.cns).filter(Boolean)).size,
      profissionais: Object.keys(porProfissional).length,
      valor: Math.round(selecionadas.reduce((s, l) => s + (Number(l.valor) || 0), 0) * 100) / 100,
    },
    porProfissional,
    profissionais,
    dias,
    linhas: pagina_.map((l) => ({
      linha: l.linha,
      cpf: l.cpf_profissional,
      profissional: l.nome_profissional,
      data: l.data,
      situacao: l.situacao,
      categoria: l.categoria,
      valores: colunasDaLinha(textos.get(l.linha) ?? '', arquivo.delimitador),
    })),
  };
}

// ---------------------------------------------------------------------------
// Extractions (CSV).
// ---------------------------------------------------------------------------

export const TIPOS_EXPORTACAO = ['completo', 'so_consulta', 'resumo_dias', 'resumo_profissionais', 'organizado'];

function celulaCsv(v) {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const fmtData = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const fmtValor = (v) => (v == null ? '' : Number(v).toFixed(2).replace('.', ','));

function slugArquivo(texto) {
  return (texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40);
}

/** Start of the downloaded file name; an export-only file says so (and names its unit). */
function prefixoArquivo(fonte) {
  const base = `faturamento-${fonte.arquivo.competencia}`;
  if (!fonte.avulso) return base;
  const unidade = slugArquivo(fonte.unidade?.nome);
  return `${base}-avulso${unidade ? `-${unidade}` : ''}`;
}

/**
 * Builds a CSV extraction in the original SISREG layout. Returns { nome, conteudo }.
 *  - completo: original rows (every situação) of the file, optionally of one professional / one day;
 *  - so_consulta: original rows of the "só consulta" days (rows counted under the situação filter);
 *  - resumo_dias: one line per "só consulta" day;
 *  - resumo_profissionais: one line per professional with the month totals.
 */
async function exportarCsv(fonte, { tipo = 'completo', cpf, data, situacao = 'confirmados', categoria, busca, ordem = 'profissional' } = {}) {
  if (!TIPOS_EXPORTACAO.includes(tipo)) throw new ErroValidacao('Tipo de extração inválido');
  if (!SITUACOES_FILTRO.includes(situacao)) throw new ErroValidacao('Filtro de situação inválido');
  if (cpf && !/^\d{11}$/.test(cpf)) throw new ErroValidacao('CPF do profissional inválido');
  if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroValidacao('Data inválida');

  const { arquivo } = fonte;
  const partesNome = [prefixoArquivo(fonte), tipo.replace('_', '-')];

  // Exactly what the "Arquivo por profissional" tab shows, in its order.
  if (tipo === 'organizado') {
    const { selecionadas } = await selecionarLinhas(fonte, { cpf, data, situacao, categoria, busca, ordem });
    const textos = await fonte.textos(selecionadas.map((l) => l.linha));
    if (cpf) partesNome.push(slugArquivo(selecionadas[0]?.nome_profissional ?? cpf));
    if (data) partesNome.push(data);
    if (categoria) partesNome.push(categoria);
    return { nome: `${partesNome.join('-')}.csv`, conteudo: [arquivo.cabecalho, ...selecionadas.map((l) => textos.get(l.linha))].join('\r\n') };
  }
  const conta = (l) => situacao === 'todas' || l.situacao === 'CONFIRMADO';

  const precisaTexto = tipo === 'completo' || tipo === 'so_consulta';
  const linhas = await fonte.linhas({ comTexto: precisaTexto, cpf });
  if (cpf) partesNome.push(slugArquivo(linhas[0]?.nome_profissional ?? cpf));
  if (data) partesNome.push(data);
  const nome = `${partesNome.join('-')}.csv`;

  if (tipo === 'completo') {
    const sel = linhas.filter((l) => !data || l.data === data);
    return { nome, conteudo: [arquivo.cabecalho, ...sel.map((l) => l.texto)].join('\r\n') };
  }

  const classes = await fonte.classes();
  const { profissionais } = montarEstrutura(linhas, { situacao, ...classes });

  if (tipo === 'so_consulta') {
    const alvo = new Set(profissionais.flatMap((p) => p.dias.filter((d) => d.soConsulta && (!data || d.data === data)).map((d) => `${p.cpf}|${d.data}`)));
    const sel = linhas.filter((l) => conta(l) && alvo.has(`${l.cpf_profissional}|${l.data}`));
    return { nome, conteudo: [arquivo.cabecalho, ...sel.map((l) => l.texto)].join('\r\n') };
  }

  const nomeEsp = (slug) => NOME_ESPECIALIDADE.get(slug) ?? slug ?? '';
  if (tipo === 'resumo_dias') {
    const cab = ['Competência', 'Profissional', 'CPF', 'Especialidade', 'Data', 'Dia da semana', 'Atendimentos', 'Pacientes', 'Consultas/retornos', 'Procedimentos', 'Valor (R$)'];
    const corpo = profissionais.flatMap((p) => p.dias
      .filter((d) => d.soConsulta && (!data || d.data === data))
      .map((d) => [arquivo.competencia, p.nome, p.cpf, nomeEsp(p.especialidade), fmtData(d.data), d.diaSemana, d.atendimentos, d.pacientes, d.consultas, d.procedimentos, fmtValor(d.valor)]))
      .sort((a, b) => compararNomes(a[1], b[1]) || a[4].split('/').reverse().join('').localeCompare(b[4].split('/').reverse().join('')));
    return { nome, conteudo: [cab, ...corpo].map((l) => l.map(celulaCsv).join(';')).join('\r\n') };
  }

  const cab = ['Competência', 'Profissional', 'CPF', 'Especialidade', 'Dias atendidos', 'Dias só consulta', '% dias só consulta',
    'Datas só consulta', 'Atendimentos', 'Pacientes', 'Consultas/retornos', 'Procedimentos', 'Valor (R$)'];
  const corpo = profissionais.filter((p) => p.diasAtendidos > 0).map((p) => [
    arquivo.competencia, p.nome, p.cpf, nomeEsp(p.especialidade), p.diasAtendidos, p.diasSoConsulta,
    p.taxaSoConsulta == null ? '' : `${Math.round(p.taxaSoConsulta * 100)}%`,
    p.dias.filter((d) => d.soConsulta).map((d) => fmtData(d.data).slice(0, 5)).join(', '),
    p.atendimentos, p.pacientes, p.consultas, p.procedimentos, fmtValor(p.valor),
  ]);
  return { nome, conteudo: [cab, ...corpo].map((l) => l.map(celulaCsv).join(';')).join('\r\n') };
}

// ---------------------------------------------------------------------------
// Formatted extractions (Excel, the default): institute logo, unit, the
// filters used, a summary, then one separate block per professional with its
// own header and subtotal. formato=csv keeps the original SISREG layout.
// ---------------------------------------------------------------------------

export const FORMATOS_EXPORTACAO = ['xlsx', 'csv'];
export const LAYOUTS_EXPORTACAO = ['resumido', 'completo'];
const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
};

/** Friendlier names for the SISREG columns (the same as the "Arquivo por profissional" screen). */
const ROTULO_SISREG = {
  solicitacao: 'Solicitação', codigo_interno: 'Cód. interno', codigo_unificado: 'SIGTAP', descricao_procedimento: 'Procedimento',
  cpf_proficional_executante: 'CPF executante', nome_profissional_executante: 'Profissional executante', data_agendamento: 'Data',
  hr_agendamento: 'Hora', tipo: 'Tipo SISREG', cns: 'CNS', nome: 'Paciente', dt_nascimento: 'Nascimento', idade: 'Idade', idade_meses: 'Meses',
  nome_mae: 'Mãe', tipo_logradouro: 'Tipo logr.', logradouro: 'Logradouro', complemento: 'Complemento', numero_logradouro: 'Nº',
  bairro: 'Bairro', cep: 'CEP', telefone: 'Telefone', municipio: 'Município', ibge: 'IBGE', mun_solicitante: 'Mun. solicitante',
  ibge_solicitante: 'IBGE solicitante', cnes_solicitante: 'CNES solicitante', unidade_fantasia: 'Unidade solicitante', sexo: 'Sexo',
  data_solicitacao: 'Data solicitação', operador_solicitante: 'Operador solicitante', data_autorizacao: 'Data autorização',
  operador_autorizador: 'Operador autorizador', valor_procedimento: 'Valor', situacao: 'Situação', cid: 'CID',
  cpf_profissional_solicitante: 'CPF solicitante', nome_profissional_solicitante: 'Profissional solicitante',
};
/** "Resumido" layout: only date, patient, CNS, SIGTAP and procedure. */
export const COLUNAS_RESUMIDAS = ['data_agendamento', 'nome', 'cns', 'codigo_unificado', 'descricao_procedimento'];
const COLUNAS_EXECUTANTE = ['cpf_proficional_executante', 'nome_profissional_executante'];
const LARGURA_SISREG = {
  data_agendamento: 11, hr_agendamento: 7, solicitacao: 13, nome: 34, cns: 17, codigo_unificado: 12, descricao_procedimento: 44,
  cid: 7, situacao: 13, valor_procedimento: 12, nome_profissional_executante: 32, cpf_proficional_executante: 14, nome_mae: 30,
  logradouro: 28, unidade_fantasia: 30, nome_profissional_solicitante: 30, operador_solicitante: 20, operador_autorizador: 20,
};
const ROTULO_CATEGORIA = { consulta: 'Consulta', retorno: 'Retorno', procedimento: 'Procedimento' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const nomeCompetencia = (c) => { const [y, m] = c.split('-').map(Number); return `${MESES[m - 1]} de ${y}`; };
const formatarCpf = (cpf) => (cpf?.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf ?? '');
const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const somaValor = (ls) => Math.round(ls.reduce((s, l) => s + (Number(l.valor) || 0), 0) * 100) / 100;
const pacientesDe = (ls) => new Set(ls.map((l) => l.cns).filter(Boolean)).size;
const nomeEsp = (slug) => NOME_ESPECIALIDADE.get(slug) ?? slug ?? '';

/** How the workbook is split into sheets: one per professional, per day or per type of row. */
export const DIVISOES_EXPORTACAO = ['profissional', 'dia', 'tipo'];
const ORDEM_TIPO = ['consulta', 'retorno', 'procedimento'];
const TIPO_PLURAL = { consulta: 'Consultas', retorno: 'Retornos', procedimento: 'Procedimentos' };
const ROTULO_DIVISAO = { profissional: 'Uma aba por profissional', dia: 'Uma aba por dia', tipo: 'Uma aba por tipo de linha' };

/** With one professional selected, splitting by professional would give one sheet: split by day. */
export const divisaoPadrao = (cpf) => (cpf ? 'dia' : 'profissional');

/**
 * Rows grouped for the sheets, in reading order (professional name, date,
 * consultation → return → procedure); rows keep their order inside a group.
 */
export function dividirLinhas(linhas, dividir) {
  const chave = dividir === 'dia' ? (l) => l.data : dividir === 'tipo' ? (l) => l.categoria ?? '' : (l) => l.cpf_profissional;
  const grupos = new Map();
  for (const l of linhas) {
    const k = chave(l);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const lista = [...grupos.entries()];
  if (dividir === 'dia') lista.sort((a, b) => a[0].localeCompare(b[0]));
  else if (dividir === 'tipo') lista.sort((a, b) => ORDEM_TIPO.indexOf(a[0]) - ORDEM_TIPO.indexOf(b[0]));
  else lista.sort((a, b) => compararNomes(a[1][0].nome_profissional, b[1][0].nome_profissional) || a[0].localeCompare(b[0]));
  return lista.map(([chaveGrupo, ls]) => ({ chave: chaveGrupo, linhas: ls }));
}

/** The "Filtros aplicados" block: what produced this extraction, in words. */
export function descreverFiltros(competencia, { cpf, nomeProfissional, data, situacao, categoria, busca, ordem, layout, totalColunas, recorte, dividir }) {
  const filtros = [
    ['Profissional', cpf ? `${nomeProfissional ? `${nomeProfissional} · ` : ''}CPF ${formatarCpf(cpf)}` : 'Todos os profissionais'],
    ['Período', data ? `${fmtData(data)} (${diaDaSemana(data)})` : `Mês inteiro (${nomeCompetencia(competencia)})`],
  ];
  if (recorte) filtros.push(['Recorte', recorte]);
  if (categoria !== undefined) {
    filtros.push(['Tipo de linha', categoria === 'procedimento' ? 'Somente procedimentos' : categoria === 'consulta' ? 'Somente consultas e retornos' : 'Todos os tipos']);
  }
  if (busca !== undefined) filtros.push(['Busca', busca || '—']);
  filtros.push(['Situação', situacao === 'todas' ? 'Todas as situações (confirmadas e não confirmadas)' : 'Somente linhas CONFIRMADO']);
  if (ordem) filtros.push(['Ordem', ordem === 'original' ? 'Ordem do arquivo do SISREG' : 'Por profissional, data e hora']);
  if (layout) filtros.push(['Colunas', layout === 'completo' ? `Layout completo do SISREG (${totalColunas} colunas)` : 'Resumido: data, paciente, CNS, SIGTAP e procedimento']);
  if (dividir) filtros.push(['Abas', ROTULO_DIVISAO[dividir]]);
  return filtros;
}

/** Rows of the file as a document: one sheet per professional, day or type of row. */
async function documentoDeLinhas(fonte, selecionadas, { layout, dividir }) {
  const { arquivo } = fonte;
  const textos = await fonte.textos(selecionadas.map((l) => l.linha));
  const cab = colunasDaLinha(arquivo.cabecalho, arquivo.delimitador).map((c) => c.trim().toLowerCase());
  const indice = new Map(cab.map((c, i) => [c, i]));
  let nomes = layout === 'completo' ? cab : COLUNAS_RESUMIDAS.filter((c) => indice.has(c));
  // A professional's sheet names them in its band.
  if (dividir === 'profissional') nomes = nomes.filter((c) => !COLUNAS_EXECUTANTE.includes(c));
  // The type of row (consultation/procedure) is an extra column of the full layout only.
  const comTipo = layout === 'completo';

  const colunas = [
    ...(comTipo ? [{ titulo: 'Tipo', largura: 13 }] : []),
    ...nomes.map((c) => ({
      titulo: ROTULO_SISREG[c] ?? c,
      largura: LARGURA_SISREG[c] ?? 14,
      tipo: c === 'data_agendamento' ? 'data' : c === 'valor_procedimento' ? 'moeda' : undefined,
    })),
  ];
  const iValor = nomes.includes('valor_procedimento') ? nomes.indexOf('valor_procedimento') + (comTipo ? 1 : 0) : -1;
  const valoresDe = (l) => {
    const v = colunasDaLinha(textos.get(l.linha) ?? '', arquivo.delimitador);
    return [...(comTipo ? [ROTULO_CATEGORIA[l.categoria] ?? l.categoria ?? ''] : []), ...nomes.map((c) => {
      if (c === 'data_agendamento') return l.data;
      if (c === 'hr_agendamento') return l.hora ?? (v[indice.get(c)] ?? '').trim();
      if (c === 'valor_procedimento') return l.valor == null ? null : Number(l.valor);
      return (v[indice.get(c)] ?? '').trim();
    })];
  };
  const total = (ls, rotulo) => {
    const t = Array(colunas.length).fill(null);
    t[0] = `${rotulo}: ${plural(ls.length, 'linha', 'linhas')}`;
    if (iValor >= 0) t[iValor] = somaValor(ls);
    return t;
  };

  const profissionaisDe = (ls) => new Set(ls.map((l) => l.cpf_profissional)).size;
  const porProfissional = dividir === 'profissional';
  const secoes = dividirLinhas(selecionadas, dividir).map(({ chave, linhas: ls }) => {
    const numeros = [plural(ls.length, 'linha', 'linhas'), plural(pacientesDe(ls), 'paciente', 'pacientes'), reais(somaValor(ls))];
    let titulo;
    let aba;
    let detalhe;
    if (porProfissional) {
      titulo = ls[0].nome_profissional;
      aba = titulo;
      detalhe = [`CPF ${formatarCpf(chave)}`, ...numeros];
    } else {
      titulo = dividir === 'dia' ? `${fmtData(chave)} · ${diaDaSemana(chave)}` : TIPO_PLURAL[chave] ?? (chave || 'Sem tipo');
      aba = dividir === 'dia' ? `${fmtData(chave).slice(0, 5).replace('/', '-')} ${diaDaSemana(chave)}` : titulo;
      detalhe = [plural(profissionaisDe(ls), 'profissional', 'profissionais'), ...numeros];
    }
    return {
      titulo,
      aba,
      detalhe: detalhe.join('   ·   '),
      indice: [porProfissional ? formatarCpf(chave) : profissionaisDe(ls), ls.length, pacientesDe(ls), somaValor(ls)],
      linhas: ls.map((l) => ({ valores: valoresDe(l), pendente: l.situacao !== 'CONFIRMADO' })),
      total: total(ls, 'Subtotal'),
    };
  });
  const pendentes = selecionadas.filter((l) => l.situacao !== 'CONFIRMADO').length;
  return {
    colunas,
    secoes,
    colunasIndice: [
      { titulo: porProfissional ? 'Profissional' : dividir === 'dia' ? 'Dia' : 'Tipo de linha', largura: 40 },
      porProfissional ? { titulo: 'CPF', largura: 16 } : { titulo: 'Profissionais', largura: 13, tipo: 'numero' },
      { titulo: 'Linhas', largura: 10, tipo: 'numero' },
      { titulo: 'Pacientes', largura: 11, tipo: 'numero' },
      { titulo: 'Valor', largura: 15, tipo: 'moeda' },
    ],
    totalIndice: [`Total: ${plural(secoes.length, 'aba', 'abas')}`, porProfissional ? null : profissionaisDe(selecionadas),
      selecionadas.length, pacientesDe(selecionadas), somaValor(selecionadas)],
    totalColunas: cab.length,
    resumo: [
      ['Linhas', selecionadas.length, 'numero'],
      ['Solicitações', new Set(selecionadas.map((l) => l.solicitacao)).size, 'numero'],
      ['Pacientes', pacientesDe(selecionadas), 'numero'],
      ['Profissionais', new Set(selecionadas.map((l) => l.cpf_profissional)).size, 'numero'],
      ...(pendentes ? [['Linhas não confirmadas', pendentes, 'numero']] : []),
      ['Valor total', somaValor(selecionadas), 'moeda'],
    ],
    legenda: pendentes ? 'Linhas em amarelo: situação diferente de CONFIRMADO (paciente faltou ou ainda não confirmado).' : null,
  };
}

async function profissionaisDoMes(fonte, { cpf, situacao }) {
  const [linhas, classes] = await Promise.all([fonte.linhas({ cpf }), fonte.classes()]);
  return montarEstrutura(linhas, { situacao, ...classes }).profissionais;
}

const TITULO_EXPORTACAO = {
  organizado: 'Arquivo por profissional',
  completo: 'Arquivo completo',
  so_consulta: 'Linhas dos dias só consulta',
  resumo_dias: 'Dias só consulta',
  resumo_profissionais: 'Resumo por profissional',
};

async function exportarPlanilha(fonte, { tipo, cpf, data, situacao, categoria, busca, ordem, layout, dividir, geradoPor }) {
  const { arquivo } = fonte;
  let doc;
  let nomeProfissional = null;

  if (tipo === 'organizado' || tipo === 'completo' || tipo === 'so_consulta') {
    const situacaoLinhas = tipo === 'completo' ? 'todas' : situacao;
    let { selecionadas } = await selecionarLinhas(fonte, tipo === 'organizado'
      ? { cpf, data, situacao, categoria, busca, ordem }
      : { cpf, data, situacao: situacaoLinhas });
    if (tipo === 'so_consulta') {
      const profissionais = await profissionaisDoMes(fonte, { cpf, situacao });
      const alvo = new Set(profissionais.flatMap((p) => p.dias.filter((d) => d.soConsulta).map((d) => `${p.cpf}|${d.data}`)));
      selecionadas = selecionadas.filter((l) => alvo.has(`${l.cpf_profissional}|${l.data}`));
    }
    nomeProfissional = cpf ? selecionadas[0]?.nome_profissional ?? null : null;
    const daTela = tipo === 'organizado';
    const corpo = await documentoDeLinhas(fonte, selecionadas, { layout: daTela ? layout : 'resumido', dividir });
    doc = {
      ...corpo,
      filtros: descreverFiltros(arquivo.competencia, {
        cpf, nomeProfissional, data, situacao: situacaoLinhas,
        categoria: daTela ? categoria ?? '' : undefined,
        busca: daTela ? busca ?? '' : undefined,
        ordem: daTela ? ordem : undefined,
        layout: daTela ? layout : undefined,
        totalColunas: corpo.totalColunas,
        recorte: tipo === 'so_consulta' ? 'Somente os dias só consulta (consulta ou retorno sem nenhum procedimento)' : null,
        dividir,
      }),
    };
  } else {
    const profissionais = (await profissionaisDoMes(fonte, { cpf, situacao }))
      .slice().sort((a, b) => compararNomes(a.nome, b.nome));
    nomeProfissional = cpf ? profissionais.find((p) => p.cpf === cpf)?.nome ?? null : null;
    const filtros = descreverFiltros(arquivo.competencia, { cpf, nomeProfissional, data, situacao });

    if (tipo === 'resumo_dias') {
      const comAlerta = profissionais
        .map((p) => ({ p, dias: p.dias.filter((d) => d.soConsulta && (!data || d.data === data)) }))
        .filter((x) => x.dias.length);
      const soma = (dias, k) => dias.reduce((s, d) => s + d[k], 0);
      const totalDias = comAlerta.reduce((s, x) => s + x.dias.length, 0);
      doc = {
        filtros: [...filtros, ['Recorte', 'Uma linha por profissional e dia só consulta (consulta ou retorno sem nenhum procedimento)'],
          ['Abas', ROTULO_DIVISAO.profissional]],
        colunasIndice: [
          { titulo: 'Profissional', largura: 40 },
          { titulo: 'CPF', largura: 16 },
          { titulo: 'Especialidade', largura: 22 },
          { titulo: 'Dias só consulta', largura: 12, tipo: 'numero' },
          { titulo: 'Atendimentos', largura: 13, tipo: 'numero' },
          { titulo: 'Valor', largura: 15, tipo: 'moeda' },
        ],
        totalIndice: [`Total: ${plural(comAlerta.length, 'aba', 'abas')}`, null, null, totalDias,
          comAlerta.reduce((s, x) => s + soma(x.dias, 'atendimentos'), 0), Math.round(comAlerta.reduce((s, x) => s + soma(x.dias, 'valor'), 0) * 100) / 100],
        resumo: [
          ['Profissionais com dia só consulta', comAlerta.length, 'numero'],
          ['Dias só consulta', totalDias, 'numero'],
          ['Atendimentos nesses dias', comAlerta.reduce((s, x) => s + soma(x.dias, 'atendimentos'), 0), 'numero'],
          ['Valor nesses dias', comAlerta.reduce((s, x) => s + soma(x.dias, 'valor'), 0), 'moeda'],
        ],
        colunas: [
          { titulo: 'Data', largura: 12, tipo: 'data' },
          { titulo: 'Dia da semana', largura: 15 },
          { titulo: 'Atendimentos', largura: 13, tipo: 'numero' },
          { titulo: 'Pacientes', largura: 11, tipo: 'numero' },
          { titulo: 'Consultas/ retornos', largura: 13, tipo: 'numero' },
          { titulo: 'Procedimentos', largura: 15, tipo: 'numero' },
          { titulo: 'Valor', largura: 13, tipo: 'moeda' },
        ],
        secoes: comAlerta.map(({ p, dias }) => ({
          titulo: p.nome,
          detalhe: [`CPF ${formatarCpf(p.cpf)}`, nomeEsp(p.especialidade), plural(dias.length, 'dia só consulta', 'dias só consulta')].filter(Boolean).join('   ·   '),
          indice: [formatarCpf(p.cpf), nomeEsp(p.especialidade), dias.length, soma(dias, 'atendimentos'), Math.round(soma(dias, 'valor') * 100) / 100],
          linhas: dias.map((d) => ({ valores: [d.data, d.diaSemana, d.atendimentos, d.pacientes, d.consultas, d.procedimentos, d.valor] })),
          total: [`Subtotal: ${plural(dias.length, 'dia', 'dias')}`, null, soma(dias, 'atendimentos'), null, soma(dias, 'consultas'), soma(dias, 'procedimentos'), Math.round(soma(dias, 'valor') * 100) / 100],
        })),
      };
    } else {
      const ps = profissionais.filter((p) => p.diasAtendidos > 0);
      const soma = (k) => ps.reduce((s, p) => s + p[k], 0);
      doc = {
        filtros,
        resumo: [
          ['Profissionais', ps.length, 'numero'],
          ['Com dia só consulta', ps.filter((p) => p.diasSoConsulta > 0).length, 'numero'],
          ['Dias atendidos', soma('diasAtendidos'), 'numero'],
          ['Dias só consulta', soma('diasSoConsulta'), 'numero'],
          ['Valor total', Math.round(soma('valor') * 100) / 100, 'moeda'],
        ],
        colunas: [
          { titulo: 'Profissional', largura: 34 },
          { titulo: 'CPF', largura: 15 },
          { titulo: 'Especialidade', largura: 20 },
          { titulo: 'Dias atendidos', largura: 10, tipo: 'numero' },
          { titulo: 'Dias só consulta', largura: 10, tipo: 'numero' },
          { titulo: '% dias só consulta', largura: 11, tipo: 'percentual' },
          { titulo: 'Datas só consulta', largura: 30 },
          { titulo: 'Atendimentos', largura: 12, tipo: 'numero' },
          { titulo: 'Pacientes', largura: 10, tipo: 'numero' },
          { titulo: 'Consultas/ retornos', largura: 12, tipo: 'numero' },
          { titulo: 'Procedimentos', largura: 15, tipo: 'numero' },
          { titulo: 'Valor', largura: 13, tipo: 'moeda' },
        ],
        secoes: [{
          linhas: ps.map((p) => ({
            alerta: p.diasSoConsulta > 0,
            valores: [
              p.nome, formatarCpf(p.cpf), nomeEsp(p.especialidade), p.diasAtendidos, p.diasSoConsulta, p.taxaSoConsulta,
              p.dias.filter((d) => d.soConsulta).map((d) => fmtData(d.data).slice(0, 5)).join(', '),
              p.atendimentos, p.pacientes, p.consultas, p.procedimentos, p.valor,
            ],
          })),
          total: [`Total: ${plural(ps.length, 'profissional', 'profissionais')}`, null, null, soma('diasAtendidos'), soma('diasSoConsulta'), null, null,
            soma('atendimentos'), null, soma('consultas'), soma('procedimentos'), Math.round(soma('valor') * 100) / 100],
        }],
        legenda: 'Linhas em vermelho: profissionais com ao menos um dia só consulta (consulta ou retorno sem nenhum procedimento).',
      };
    }
  }

  const partesNome = [prefixoArquivo(fonte), tipo.replace('_', '-')];
  if (cpf) partesNome.push(slugArquivo(nomeProfissional ?? cpf));
  if (data) partesNome.push(data);
  if (tipo === 'organizado' && categoria) partesNome.push(categoria);
  if (['organizado', 'completo', 'so_consulta'].includes(tipo)) partesNome.push(`por-${dividir}`);

  const conteudo = await emSegundoPlano(PLANILHA, 'gerarPlanilha', {
    ...doc,
    titulo: TITULO_EXPORTACAO[tipo],
    subtitulo: fonte.avulso
      ? `Exportação avulsa (arquivo não salvo no sistema) · Competência ${nomeCompetencia(arquivo.competencia)} · Arquivo ${arquivo.arquivo}`
      : `Faturamento Clínico · Competência ${nomeCompetencia(arquivo.competencia)} · Arquivo ${arquivo.arquivo}`,
    unidade: fonte.unidade,
    geradoPor,
  });
  return { nome: `${partesNome.join('-')}.xlsx`, conteudo };
}

/**
 * Extraction from any fonte (stored competência or export-only file).
 * Returns { nome, conteudo, tipo (MIME) }.
 * formato 'xlsx' (default): formatted spreadsheet; 'csv': original SISREG layout.
 */
export async function exportarDe(fonte, {
  tipo = 'completo', cpf, data, situacao = 'confirmados', categoria, busca, ordem = 'profissional',
  formato = 'xlsx', layout = 'resumido', dividir, geradoPor = null,
} = {}) {
  if (!FORMATOS_EXPORTACAO.includes(formato)) throw new ErroValidacao('Formato de extração inválido');
  if (!LAYOUTS_EXPORTACAO.includes(layout)) throw new ErroValidacao('Layout de extração inválido');
  dividir ??= divisaoPadrao(cpf);
  if (!DIVISOES_EXPORTACAO.includes(dividir)) throw new ErroValidacao('Divisão das abas inválida');
  if (formato === 'csv') {
    const { nome, conteudo } = await exportarCsv(fonte, { tipo, cpf, data, situacao, categoria, busca, ordem });
    return { nome, conteudo: '﻿' + conteudo, tipo: MIME.csv };
  }
  if (!TIPOS_EXPORTACAO.includes(tipo)) throw new ErroValidacao('Tipo de extração inválido');
  if (!SITUACOES_FILTRO.includes(situacao)) throw new ErroValidacao('Filtro de situação inválido');
  if (cpf && !/^\d{11}$/.test(cpf)) throw new ErroValidacao('CPF do profissional inválido');
  if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroValidacao('Data inválida');
  const { nome, conteudo } = await exportarPlanilha(fonte, { tipo, cpf, data, situacao, categoria, busca, ordem, layout, dividir, geradoPor });
  return { nome, conteudo, tipo: MIME.xlsx };
}

/** Extraction of a stored month file (see exportarDe). */
export async function exportar(arquivoId, opcoes = {}) {
  return exportarDe(await fonteDoBanco(arquivoId), opcoes);
}

/**
 * What an export-only file holds, for the screen's filters: professionals
 * and days with their row counts (all situações), without storing anything.
 */
export function resumoDaLeitura(leitura) {
  const profissionais = new Map();
  const dias = new Map();
  for (const l of leitura.linhas) {
    const p = profissionais.get(l.cpf_profissional) ?? { cpf: l.cpf_profissional, nome: l.nome_profissional, linhas: 0 };
    p.linhas++;
    profissionais.set(l.cpf_profissional, p);
    dias.set(l.data, (dias.get(l.data) ?? 0) + 1);
  }
  return {
    competencia: leitura.competencia,
    periodo: leitura.periodo,
    codificacao: leitura.codificacao,
    totalLinhas: leitura.linhas.length,
    confirmadas: leitura.linhas.filter((l) => l.situacao === 'CONFIRMADO').length,
    totalErros: leitura.totalErros,
    erros: leitura.erros.slice(0, 20),
    pacientes: new Set(leitura.linhas.map((l) => l.cns).filter(Boolean)).size,
    profissionais: [...profissionais.values()].sort((a, b) => compararNomes(a.nome, b.nome)),
    dias: [...dias.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, n]) => ({ data: d, linhas: n })),
  };
}
