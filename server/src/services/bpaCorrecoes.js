import { consultar, executar, primeiro } from '../db.js';
import { ErroValidacao } from '../lib/erros.js';

function naoEncontrada() {
  const e = new Error('Correção não encontrada');
  e.status = 404;
  return e;
}
import {
  CONFIG_PADRAO, NOME_CAMPO, REGRAS, cnsDoArquivo, codificarBpa, completarConfig, corrigirBpa, decodificarBpa, validarConfig,
} from './bpa.js';

// ---------------------------------------------------------------------------
// Corretor BPA in the Faturamento Clínico module: rules stored in the
// database, the SISREG patient records as a source of real data, and the
// history of every run (file sent, corrected file and report).
// ---------------------------------------------------------------------------

export async function obterConfig() {
  const linha = await primeiro('SELECT dados, atualizado_em, usuario_id FROM bpa_config WHERE id = 1');
  const dados = typeof linha?.dados === 'string' ? JSON.parse(linha.dados) : linha?.dados;
  let usuario = null;
  if (linha?.usuario_id) usuario = (await primeiro('SELECT COALESCE(nome, usuario) AS nome FROM usuarios WHERE id = ?', [linha.usuario_id]))?.nome ?? null;
  return {
    config: completarConfig(dados),
    padrao: completarConfig(CONFIG_PADRAO),
    regras: REGRAS,
    atualizadoEm: linha?.atualizado_em ?? null,
    atualizadoPor: usuario,
  };
}

export async function salvarConfig(entrada, usuarioId) {
  let config;
  try {
    config = validarConfig(entrada);
  } catch (e) {
    throw new ErroValidacao(e.lista ?? [e.message]);
  }
  await executar(
    `INSERT INTO bpa_config (id, dados, usuario_id) VALUES (1, ?, ?)
     ON DUPLICATE KEY UPDATE dados = VALUES(dados), usuario_id = VALUES(usuario_id)`,
    [JSON.stringify(config), usuarioId],
  );
  return obterConfig();
}

/** SISREG patient records (Visão Clínica import) for the CNS in the file. */
async function cadastroPorCns(lista) {
  const mapa = new Map();
  for (let i = 0; i < lista.length; i += 1000) {
    const parte = lista.slice(i, i + 1000);
    const linhas = await consultar(
      `SELECT cns, sexo, tipo_logradouro, logradouro, numero, complemento, bairro, cep, ibge, telefone_principal
       FROM pacientes WHERE cns IN (?)`,
      [parte],
    );
    for (const l of linhas) mapa.set(l.cns, l);
  }
  return mapa;
}

function nomeCorrigido(nome) {
  const base = nome.replace(/\.[^.]+$/, '');
  const ext = /\.[^.]+$/.exec(nome)?.[0] ?? '.txt';
  return `${base}_corrigido${ext}`;
}

/** Corrects a BPA file with the current rules and stores the run. */
export async function corrigirArquivo(buffer, { arquivo, usuarioId }) {
  if (!buffer?.length) throw new ErroValidacao('O arquivo está vazio');
  const texto = decodificarBpa(buffer);
  if (!/^0[123]/m.test(texto.slice(0, 2000))) {
    throw new ErroValidacao('Este arquivo não parece ser do BPA magnético: as linhas devem começar com 01, 02 ou 03.');
  }
  const { config } = await obterConfig();
  const cadastro = await cadastroPorCns(cnsDoArquivo(texto));
  const { texto: corrigido, relatorio } = corrigirBpa(texto, { config, cadastro });
  if (!relatorio.bpai && !relatorio.bpac) {
    throw new ErroValidacao('Nenhuma linha de produção (02 ou 03) encontrada. Envie o arquivo exportado do BPA (PA*.txt).');
  }

  const { linhas, ...resumo } = relatorio;
  resumo.config = config;
  const r = await executar(
    `INSERT INTO bpa_correcoes (arquivo, competencia, total_linhas, linhas_bpai, linhas_alteradas, pendencias, resumo, detalhes, original, corrigido, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [arquivo.slice(0, 200), resumo.competencia, resumo.totalLinhas, resumo.bpai, resumo.alteradas, resumo.pendencias,
      JSON.stringify(resumo), JSON.stringify(linhas), buffer, codificarBpa(corrigido), usuarioId],
  );
  return obterCorrecao(r.insertId);
}

/** Runs the current rules again on a stored original (after editing the rules). */
export async function corrigirNovamente(id, usuarioId) {
  const linha = await primeiro('SELECT arquivo, original FROM bpa_correcoes WHERE id = ?', [id]);
  if (!linha) throw naoEncontrada();
  return corrigirArquivo(linha.original, { arquivo: linha.arquivo, usuarioId });
}

export async function listarCorrecoes() {
  return consultar(
    `SELECT c.id, c.arquivo, c.competencia, c.total_linhas, c.linhas_bpai, c.linhas_alteradas, c.pendencias, c.criado_em,
            COALESCE(u.nome, u.usuario) AS usuario
     FROM bpa_correcoes c LEFT JOIN usuarios u ON u.id = c.usuario_id
     ORDER BY c.id DESC LIMIT 100`,
  );
}

export async function obterCorrecao(id) {
  const c = await primeiro(
    `SELECT c.id, c.arquivo, c.competencia, c.total_linhas, c.linhas_bpai, c.linhas_alteradas, c.pendencias, c.resumo, c.detalhes, c.criado_em,
            COALESCE(u.nome, u.usuario) AS usuario
     FROM bpa_correcoes c LEFT JOIN usuarios u ON u.id = c.usuario_id WHERE c.id = ?`,
    [id],
  );
  if (!c) throw naoEncontrada();
  const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  const resumo = json(c.resumo);
  resumo.regrasInfo = REGRAS.map(({ id, titulo, origem }) => ({ id, titulo, origem }));
  return { ...c, resumo, detalhes: json(c.detalhes) };
}

export async function removerCorrecao(id) {
  const r = await executar('DELETE FROM bpa_correcoes WHERE id = ?', [id]);
  if (!r.affectedRows) throw naoEncontrada();
}

const celula = (v) => {
  const s = String(v ?? '');
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fmtData = (v) => (/^\d{8}$/.test(v ?? '') ? `${v.slice(6)}/${v.slice(4, 6)}/${v.slice(0, 4)}` : v ?? '');

/** File to download: the corrected BPA, the original, or the report (CSV). */
export async function arquivoDaCorrecao(id, tipo) {
  if (tipo === 'relatorio') {
    const c = await obterCorrecao(id);
    const titulo = Object.fromEntries(REGRAS.map((r) => [r.id, r.titulo]));
    const cab = ['Linha', 'Paciente', 'CPF/CNS', 'Procedimento', 'Data', 'Tipo', 'Campo', 'Antes', 'Depois', 'Regra ou problema'];
    const corpo = [];
    for (const p of c.resumo.pendenciasArquivo ?? []) corpo.push(['', '', '', '', '', p.gravidade === 'erro' ? 'Erro' : 'Aviso', 'Cabeçalho', '', '', p.problema]);
    for (const l of c.detalhes) {
      const base = [l.linha, l.paciente, l.documento, l.procedimento, fmtData(l.data)];
      for (const a of l.alteracoes) corpo.push([...base, 'Correção', NOME_CAMPO[a.campo] ?? a.campo, a.de, a.para, titulo[a.regra] ?? a.regra]);
      for (const p of l.pendencias) corpo.push([...base, p.gravidade === 'erro' ? 'Erro' : 'Aviso', NOME_CAMPO[p.campo] ?? p.campo, '', '', p.problema]);
    }
    const conteudo = [cab, ...corpo].map((l) => l.map(celula).join(';')).join('\r\n');
    return { nome: `${c.arquivo.replace(/\.[^.]+$/, '')}_relatorio.csv`, tipo: 'text/csv; charset=utf-8', conteudo: Buffer.from(`﻿${conteudo}`, 'utf8') };
  }
  if (tipo !== 'corrigido' && tipo !== 'original') throw new ErroValidacao('Tipo de arquivo inválido');
  const linha = await primeiro(`SELECT arquivo, ${tipo === 'corrigido' ? 'corrigido' : 'original'} AS conteudo FROM bpa_correcoes WHERE id = ?`, [id]);
  if (!linha) throw naoEncontrada();
  return {
    nome: tipo === 'corrigido' ? nomeCorrigido(linha.arquivo) : linha.arquivo,
    tipo: 'text/plain; charset=windows-1252',
    conteudo: linha.conteudo,
  };
}
