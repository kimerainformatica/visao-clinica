import mysql from 'mysql2/promise';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESPECIALIDADES } from './sisreg/classificacao.js';
import { lerUnidadeDoEnv, resolverUnidade } from './lib/unidade.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const arquivoEnv = path.join(__dirname, '..', '.env');
if (fs.existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);

export const CONFIG_BANCO = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'dashboard',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'dashboard_sisreg',
};

// dateStrings keeps DATE/DATETIME as 'YYYY-MM-DD[ HH:MM:SS]' local strings —
// the same shape the lib/datas helpers and the frontend formatters expect,
// with no UTC conversion shifting appointments by a day.
// 20 connections by default (DB_CONEXOES in .env): an import holds one for a
// while and must not make the other users wait for a free connection.
const pool = mysql.createPool({
  ...CONFIG_BANCO,
  connectionLimit: Math.max(5, Number(process.env.DB_CONEXOES) || 20),
  enableKeepAlive: true,
  charset: 'utf8mb4',
  dateStrings: true,
  timezone: 'local',
  decimalNumbers: true,
  supportBigNumbers: true,
});

// ---------------------------------------------------------------------------
// Change tracking for the derived caches (patients' readings, Endo ×
// Dentística, billing panel). Every write that goes through this module bumps
// a counter per table it touches; each cache depends only on the tables it
// reads, so an audit being typed does not throw away the clinical readings.
// Single process: a write from another process (CLI import) is not seen here.
// ---------------------------------------------------------------------------

const versoes = new Map();
let versaoGeral = 0;
const ESCRITA = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|TRUNCATE|ALTER|DROP|CREATE)\b/i;
const ALVOS = /\b(?:INSERT(?:\s+IGNORE)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE(?:\s+[\w,\s]+?)?\s+FROM|TRUNCATE(?:\s+TABLE)?|ALTER\s+TABLE|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+`?(\w+)`?/gi;

/** Tables a statement writes to; null if it only reads. An unrecognized write counts as "every table" ('*'). */
export function tabelasEscritas(sql) {
  const texto = String(sql ?? '');
  if (!ESCRITA.test(texto)) return null;
  const tabelas = new Set([...texto.matchAll(ALVOS)].map((m) => m[1].toLowerCase()));
  return tabelas.size ? [...tabelas] : ['*'];
}

function registrar(chaves) {
  versaoGeral++;
  for (const c of chaves) versoes.set(c, (versoes.get(c) ?? 0) + 1);
}

/** Marks a change by hand: named keys (tables or e.g. "acompanhamentos:3"), or everything with no argument. */
export function marcarAlteracao(...chaves) { registrar(chaves.length ? chaves : ['*']); }

/**
 * Version of the data a cache depends on: with no argument, any write;
 * with table names (or keys given to marcarAlteracao), only those.
 */
export function versaoDados(...dependencias) {
  if (!dependencias.length) return versaoGeral;
  return [versoes.get('*') ?? 0, ...dependencias.map((d) => versoes.get(d) ?? 0)].join('.');
}

async function rodar(sql, params) {
  const [resultado] = await pool.query(sql, params);
  const tabelas = tabelasEscritas(sql);
  if (tabelas) registrar(tabelas);
  return resultado;
}

/** Rows of a SELECT. */
export async function consultar(sql, params = []) {
  return rodar(sql, params);
}

/** First row of a SELECT, or null. */
export async function primeiro(sql, params = []) {
  const linhas = await rodar(sql, params);
  return linhas[0] ?? null;
}

/** INSERT/UPDATE/DELETE — returns { affectedRows, insertId, ... }. */
export async function executar(sql, params = []) {
  return rodar(sql, params);
}

/**
 * Runs `fn(conn)` inside a transaction on a dedicated connection; commits on
 * success, rolls back on any error. The tables written count as changed only
 * after the commit.
 */
export async function transacao(fn) {
  const conn = await pool.getConnection();
  const escritas = [];
  const query = conn.query;
  conn.query = (sql, ...resto) => {
    const tabelas = tabelasEscritas(typeof sql === 'string' ? sql : sql?.sql);
    if (tabelas) escritas.push(...tabelas);
    return query.call(conn, sql, ...resto);
  };
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    if (escritas.length) registrar(new Set(escritas));
    return resultado;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    delete conn.query; // back to the pool's own method
    conn.release();
  }
}

export async function encerrarBanco() {
  await pool.end();
}

// ---------------------------------------------------------------------------
// Schema migrations. MySQL commits DDL implicitly, so each step is a list of
// idempotent-ish statements recorded in schema_migracoes once it finishes.
// ---------------------------------------------------------------------------

const MIGRACOES = [
  // v1 — SISREG mirror for every specialty + internal notes, users, imports.
  [
    `CREATE TABLE IF NOT EXISTS especialidades (
      id SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      slug VARCHAR(40) NOT NULL UNIQUE,
      nome VARCHAR(80) NOT NULL,
      visivel TINYINT(1) NOT NULL DEFAULT 0,
      ordem SMALLINT NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS procedimentos (
      codigo_interno VARCHAR(10) NOT NULL PRIMARY KEY,
      codigo_unificado VARCHAR(10),
      descricao VARCHAR(160) NOT NULL,
      especialidade_id SMALLINT UNSIGNED NULL,
      categoria ENUM('consulta','retorno','procedimento') NOT NULL DEFAULT 'procedimento',
      classificado_manualmente TINYINT(1) NOT NULL DEFAULT 0,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_proc_especialidade (especialidade_id),
      KEY idx_proc_unificado (codigo_unificado),
      CONSTRAINT fk_proc_especialidade FOREIGN KEY (especialidade_id) REFERENCES especialidades(id)
    )`,
    `CREATE TABLE IF NOT EXISTS profissionais (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      cpf CHAR(11) NOT NULL UNIQUE,
      nome VARCHAR(120) NOT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_prof_nome (nome)
    )`,
    `CREATE TABLE IF NOT EXISTS usuarios (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      usuario VARCHAR(60) NOT NULL UNIQUE,
      nome VARCHAR(120),
      senha_hash VARCHAR(200) NOT NULL,
      papel ENUM('admin','equipe') NOT NULL DEFAULT 'equipe',
      ativo TINYINT(1) NOT NULL DEFAULT 1,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS sessoes (
      token CHAR(64) NOT NULL PRIMARY KEY,
      usuario_id INT UNSIGNED NOT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expira_em DATETIME NOT NULL,
      KEY idx_sessoes_usuario (usuario_id),
      CONSTRAINT fk_sessoes_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS importacoes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      arquivo VARCHAR(255) NOT NULL,
      usuario_id INT UNSIGNED NULL,
      exportado_em DATE NOT NULL,
      periodo_inicio DATE NULL,
      periodo_fim DATE NULL,
      codificacao VARCHAR(30),
      total_linhas INT UNSIGNED NOT NULL DEFAULT 0,
      solicitacoes_novas INT UNSIGNED NOT NULL DEFAULT 0,
      solicitacoes_atualizadas INT UNSIGNED NOT NULL DEFAULT 0,
      solicitacoes_ignoradas INT UNSIGNED NOT NULL DEFAULT 0,
      situacoes_alteradas INT UNSIGNED NOT NULL DEFAULT 0,
      pacientes_novos INT UNSIGNED NOT NULL DEFAULT 0,
      procedimentos_novos INT UNSIGNED NOT NULL DEFAULT 0,
      avisos JSON NULL,
      duracao_ms INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_import_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS pacientes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      cns CHAR(15) NOT NULL UNIQUE,
      nome VARCHAR(120) NOT NULL,
      data_nascimento DATE NULL,
      sexo CHAR(1) NULL,
      nome_mae VARCHAR(120) NULL,
      telefones VARCHAR(160) NULL,
      telefone_principal VARCHAR(11) NULL,
      tipo_logradouro VARCHAR(30) NULL,
      logradouro VARCHAR(120) NULL,
      numero VARCHAR(12) NULL,
      complemento VARCHAR(80) NULL,
      bairro VARCHAR(80) NULL,
      cep CHAR(8) NULL,
      municipio VARCHAR(60) NULL,
      ibge CHAR(6) NULL,
      dados_em DATE NOT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_pac_nome (nome),
      KEY idx_pac_telefone (telefone_principal),
      KEY idx_pac_municipio (municipio)
    )`,
    `CREATE TABLE IF NOT EXISTS solicitacoes (
      id BIGINT UNSIGNED NOT NULL PRIMARY KEY COMMENT 'número da solicitação no SISREG',
      paciente_id INT UNSIGNED NOT NULL,
      profissional_id INT UNSIGNED NOT NULL,
      especialidade_id SMALLINT UNSIGNED NULL,
      tipo ENUM('agenda','producao') NOT NULL,
      data_hora DATETIME NOT NULL,
      situacao ENUM('CONFIRMADO','PENDENTE') NOT NULL,
      situacao_em DATE NOT NULL COMMENT 'data da exportação que informou a situação',
      data_solicitacao DATE NULL,
      data_autorizacao DATE NULL,
      cid VARCHAR(5) NULL,
      cnes_solicitante VARCHAR(7) NULL,
      unidade_solicitante VARCHAR(120) NULL,
      municipio_solicitante VARCHAR(60) NULL,
      operador_solicitante VARCHAR(40) NULL,
      operador_autorizador VARCHAR(40) NULL,
      cpf_profissional_solicitante VARCHAR(11) NULL,
      nome_profissional_solicitante VARCHAR(120) NULL,
      importacao_id INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_sol_esp_data (especialidade_id, data_hora),
      KEY idx_sol_paciente_data (paciente_id, data_hora),
      KEY idx_sol_prof_data (profissional_id, data_hora),
      KEY idx_sol_data (data_hora),
      KEY idx_sol_importacao (importacao_id),
      CONSTRAINT fk_sol_paciente FOREIGN KEY (paciente_id) REFERENCES pacientes(id),
      CONSTRAINT fk_sol_profissional FOREIGN KEY (profissional_id) REFERENCES profissionais(id),
      CONSTRAINT fk_sol_especialidade FOREIGN KEY (especialidade_id) REFERENCES especialidades(id),
      CONSTRAINT fk_sol_importacao FOREIGN KEY (importacao_id) REFERENCES importacoes(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS solicitacao_itens (
      solicitacao_id BIGINT UNSIGNED NOT NULL,
      codigo_interno VARCHAR(10) NOT NULL,
      valor DECIMAL(10,2) NULL,
      PRIMARY KEY (solicitacao_id, codigo_interno),
      KEY idx_item_codigo (codigo_interno),
      CONSTRAINT fk_item_solicitacao FOREIGN KEY (solicitacao_id) REFERENCES solicitacoes(id) ON DELETE CASCADE,
      CONSTRAINT fk_item_procedimento FOREIGN KEY (codigo_interno) REFERENCES procedimentos(codigo_interno)
    )`,
    `CREATE TABLE IF NOT EXISTS acompanhamentos (
      paciente_id INT UNSIGNED NOT NULL,
      especialidade_id SMALLINT UNSIGNED NOT NULL,
      status ENUM('em_tratamento','concluido','abandonou','transferido') NULL,
      observacoes TEXT NULL,
      atualizado_por INT UNSIGNED NULL,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (paciente_id, especialidade_id),
      CONSTRAINT fk_acomp_paciente FOREIGN KEY (paciente_id) REFERENCES pacientes(id) ON DELETE CASCADE,
      CONSTRAINT fk_acomp_especialidade FOREIGN KEY (especialidade_id) REFERENCES especialidades(id),
      CONSTRAINT fk_acomp_usuario FOREIGN KEY (atualizado_por) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS configuracoes (
      escopo VARCHAR(40) NOT NULL COMMENT 'global ou slug da especialidade',
      chave VARCHAR(60) NOT NULL,
      valor VARCHAR(255) NOT NULL,
      PRIMARY KEY (escopo, chave)
    )`,
  ],
  // v2 — Faturamento Clínico: each uploaded SISREG file is kept as sent (one
  // per competência), row by row with the original text, so it can be
  // re-extracted in its original layout filtered by professional / day.
  [
    `CREATE TABLE IF NOT EXISTS faturamento_arquivos (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      arquivo VARCHAR(255) NOT NULL,
      competencia CHAR(7) NOT NULL COMMENT 'YYYY-MM predominante nas datas de agendamento',
      periodo_inicio DATE NULL,
      periodo_fim DATE NULL,
      cabecalho TEXT NOT NULL COMMENT 'linha de cabeçalho original',
      delimitador CHAR(1) NOT NULL DEFAULT ';',
      codificacao VARCHAR(30) NULL,
      total_linhas INT UNSIGNED NOT NULL DEFAULT 0,
      linhas_ignoradas INT UNSIGNED NOT NULL DEFAULT 0,
      avisos JSON NULL,
      usuario_id INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fat_competencia (competencia),
      CONSTRAINT fk_fat_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS faturamento_linhas (
      arquivo_id INT UNSIGNED NOT NULL,
      linha INT UNSIGNED NOT NULL COMMENT 'número da linha no arquivo original',
      solicitacao BIGINT UNSIGNED NULL,
      codigo_interno VARCHAR(10) NOT NULL,
      codigo_unificado VARCHAR(10) NULL,
      descricao VARCHAR(160) NULL,
      categoria ENUM('consulta','retorno','procedimento') NOT NULL COMMENT 'pela regra do SISREG no envio',
      especialidade VARCHAR(40) NULL COMMENT 'slug pela regra no envio',
      cpf_profissional CHAR(11) NOT NULL,
      nome_profissional VARCHAR(120) NOT NULL,
      data DATE NOT NULL,
      hora TIME NULL,
      cns CHAR(15) NULL,
      paciente VARCHAR(120) NULL,
      situacao VARCHAR(20) NULL,
      valor DECIMAL(10,2) NULL,
      texto TEXT NOT NULL COMMENT 'linha original, sem quebra',
      PRIMARY KEY (arquivo_id, linha),
      KEY idx_fatl_prof_data (arquivo_id, cpf_profissional, data),
      KEY idx_fatl_codigo (codigo_interno),
      CONSTRAINT fk_fatl_arquivo FOREIGN KEY (arquivo_id) REFERENCES faturamento_arquivos(id) ON DELETE CASCADE
    )`,
  ],
  // v3 — access per module. Existing users keep Visão Clínica (what they had);
  // Faturamento Clínico is granted one by one. Admins (master) always see both.
  [
    `ALTER TABLE usuarios
       ADD COLUMN acesso_clinica TINYINT(1) NOT NULL DEFAULT 1 AFTER papel,
       ADD COLUMN acesso_faturamento TINYINT(1) NOT NULL DEFAULT 0 AFTER acesso_clinica`,
  ],
  // v4 — Corretor BPA (Faturamento Clínico): editable rules and every run,
  // keeping the file sent and the corrected one for download.
  [
    `CREATE TABLE IF NOT EXISTS bpa_config (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      dados JSON NOT NULL,
      usuario_id INT UNSIGNED NULL,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_bpacfg_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS bpa_correcoes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      arquivo VARCHAR(200) NOT NULL,
      competencia CHAR(7) NULL,
      total_linhas INT UNSIGNED NOT NULL,
      linhas_bpai INT UNSIGNED NOT NULL,
      linhas_alteradas INT UNSIGNED NOT NULL,
      pendencias INT UNSIGNED NOT NULL,
      resumo JSON NOT NULL COMMENT 'contagens por regra e por problema, cabeçalho, regras usadas',
      detalhes JSON NOT NULL COMMENT 'linhas com alteração ou pendência',
      original LONGBLOB NOT NULL,
      corrigido LONGBLOB NOT NULL,
      usuario_id INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_bpa_criado (criado_em),
      CONSTRAINT fk_bpa_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
  ],
  // v5 — Auditorias: the templates live in code (src/auditorias/modelos.js);
  // the database keeps who answers for each template and every audit filled.
  [
    `ALTER TABLE usuarios
       ADD COLUMN acesso_auditorias TINYINT(1) NOT NULL DEFAULT 0 AFTER acesso_faturamento`,
    `CREATE TABLE IF NOT EXISTS auditoria_responsaveis (
      modelo VARCHAR(40) NOT NULL,
      usuario_id INT UNSIGNED NOT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (modelo, usuario_id),
      KEY idx_audresp_usuario (usuario_id),
      CONSTRAINT fk_audresp_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS auditorias (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      modelo VARCHAR(40) NOT NULL,
      modelo_versao VARCHAR(10) NOT NULL,
      status ENUM('rascunho','concluida') NOT NULL DEFAULT 'rascunho',
      data_referencia DATE NULL COMMENT 'data da auditoria, ou 1º dia do mês auditado',
      campos JSON NOT NULL COMMENT 'cabeçalho e rodapé do documento (data, turno, avaliador, conclusão…)',
      respostas JSON NOT NULL COMMENT '{ chave do item: { valor, obs } }',
      total_itens SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      respondidos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      nao_conformes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      conformidade DECIMAL(5,1) NULL,
      usuario_id INT UNSIGNED NULL,
      concluida_por INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      concluida_em DATETIME NULL,
      KEY idx_aud_modelo (modelo, status),
      KEY idx_aud_data (data_referencia),
      CONSTRAINT fk_aud_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL,
      CONSTRAINT fk_aud_concluida FOREIGN KEY (concluida_por) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
  ],
  // v6 — position (cargo) of each user in the unit; codes in src/lib/cargos.js.
  [
    `ALTER TABLE usuarios ADD COLUMN cargo VARCHAR(40) NULL AFTER nome`,
  ],
  // v7 — the unit this database belongs to (one row), from UNIDADE_NOME /
  // UNIDADE_DESCRICAO in .env, as in the Planner de Ofícios (src/lib/unidade.js).
  [
    `CREATE TABLE IF NOT EXISTS unidade (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
      nome VARCHAR(120) NOT NULL,
      descricao VARCHAR(255) NULL,
      definida_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT ck_unidade_unica CHECK (id = 1)
    )`,
  ],
  // v8 — every audit template answers C / NC / NA: the CME checklist used
  // Sim / Não. Its stored answers become C (sim) and NC (nao); the rate does
  // not change (Sim already counted as conforming, Não as non-conforming).
  [
    `UPDATE auditorias
       SET respostas = CAST(REPLACE(REPLACE(CAST(respostas AS CHAR),
             '"valor": "sim"', '"valor": "c"'),
             '"valor": "nao"', '"valor": "nc"') AS JSON)
     WHERE modelo = 'cme'`,
  ],
  // v9 — Report documents of the Auditorias module (src/auditorias/relatorioModelo.js):
  // the editable report template of each audit template (Norma Zero control
  // and revision history inside `conteudo`), the reports made from it and
  // the unit's letterhead image printed at the top of every page.
  [
    `CREATE TABLE IF NOT EXISTS auditoria_relatorio_modelos (
      modelo VARCHAR(40) NOT NULL PRIMARY KEY,
      conteudo JSON NOT NULL,
      atualizado_por INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_audrelmod_usuario FOREIGN KEY (atualizado_por) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS auditoria_relatorios (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      modelo VARCHAR(40) NOT NULL,
      status ENUM('rascunho','emitido') NOT NULL DEFAULT 'rascunho',
      numero SMALLINT UNSIGNED NULL COMMENT 'sequência por modelo e ano, dada na emissão',
      ano SMALLINT UNSIGNED NULL,
      inicio DATE NOT NULL,
      fim DATE NOT NULL,
      conteudo JSON NOT NULL COMMENT 'cópia do modelo preenchida e editada (src/auditorias/relatorioModelo.js)',
      usuario_id INT UNSIGNED NULL,
      emitido_por INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      emitido_em DATETIME NULL,
      UNIQUE KEY uq_audrel_numero (modelo, ano, numero),
      KEY idx_audrel_modelo (modelo, status),
      CONSTRAINT fk_audrel_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL,
      CONSTRAINT fk_audrel_emitido FOREIGN KEY (emitido_por) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS auditoria_timbrado (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
      tipo VARCHAR(40) NOT NULL,
      imagem MEDIUMBLOB NOT NULL,
      largura SMALLINT UNSIGNED NOT NULL,
      altura SMALLINT UNSIGNED NOT NULL,
      atualizado_por INT UNSIGNED NULL,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT ck_audtimbrado_unico CHECK (id = 1),
      CONSTRAINT fk_audtimbrado_usuario FOREIGN KEY (atualizado_por) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
  ],
  // v10 — Evidence of an audit (services/auditoriaEvidencias.js): photos or PDFs
  // of a non-conforming item, or of the audit as a whole (chave NULL: proof the
  // audit was done in the sector). Kept here, on the unit's server, like every record.
  [
    `CREATE TABLE IF NOT EXISTS auditoria_evidencias (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      auditoria_id INT UNSIGNED NOT NULL,
      chave VARCHAR(80) NULL COMMENT 'item da ficha; NULL = registro geral da auditoria',
      legenda VARCHAR(300) NOT NULL DEFAULT '',
      nome_arquivo VARCHAR(200) NOT NULL,
      tipo VARCHAR(60) NOT NULL,
      tamanho INT UNSIGNED NOT NULL,
      largura SMALLINT UNSIGNED NULL,
      altura SMALLINT UNSIGNED NULL,
      conteudo MEDIUMBLOB NOT NULL,
      miniatura MEDIUMBLOB NULL,
      usuario_id INT UNSIGNED NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audevid_auditoria (auditoria_id, chave),
      CONSTRAINT fk_audevid_auditoria FOREIGN KEY (auditoria_id) REFERENCES auditorias(id) ON DELETE CASCADE,
      CONSTRAINT fk_audevid_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
  ],
  // v11 — Signatures of report documents (src/auditorias/assinaturas.js), as in
  // the Planner de Ofícios: the council registration of each user (CRO, COREN,
  // CRM…) printed under name and position; who reviews each template (funcao)
  // and who approves (aprova_auditorias, the directors); the reviewer chosen for
  // a report; each electronic signature (password confirmed at the moment, with
  // the content hash) and the report's history (signed, sent back, reopened).
  [
    `ALTER TABLE usuarios
       ADD COLUMN conselho VARCHAR(10) NULL AFTER cargo,
       ADD COLUMN conselho_numero VARCHAR(20) NULL AFTER conselho,
       ADD COLUMN conselho_uf CHAR(2) NULL AFTER conselho_numero,
       ADD COLUMN aprova_auditorias TINYINT(1) NOT NULL DEFAULT 0 AFTER acesso_auditorias`,
    `ALTER TABLE auditoria_responsaveis
       ADD COLUMN funcao ENUM('auditor','revisor') NOT NULL DEFAULT 'auditor' AFTER usuario_id`,
    `ALTER TABLE auditoria_relatorios
       MODIFY status ENUM('rascunho','emitido','revisado','aprovado') NOT NULL DEFAULT 'rascunho'
         COMMENT 'emitido = elaboração assinada, aguardando revisão; revisado = aguardando aprovação',
       ADD COLUMN revisor_id INT UNSIGNED NULL AFTER usuario_id,
       ADD CONSTRAINT fk_audrel_revisor FOREIGN KEY (revisor_id) REFERENCES usuarios(id) ON DELETE SET NULL`,
    `CREATE TABLE IF NOT EXISTS auditoria_relatorio_assinaturas (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      relatorio_id INT UNSIGNED NOT NULL,
      papel ENUM('elaboracao','revisao','aprovacao') NOT NULL,
      usuario_id INT UNSIGNED NULL,
      nome VARCHAR(120) NOT NULL COMMENT 'como saiu no bloco, no momento da assinatura',
      cargo VARCHAR(120) NULL,
      registro VARCHAR(40) NULL COMMENT 'conselho profissional, ex.: CRO-SP 12345',
      assinado_em DATETIME NOT NULL,
      ip VARCHAR(45) NULL,
      hash_conteudo CHAR(64) NOT NULL COMMENT 'SHA-256 do conteúdo assinado',
      UNIQUE KEY uq_audrelass_papel (relatorio_id, papel),
      KEY idx_audrelass_usuario (usuario_id),
      CONSTRAINT fk_audrelass_relatorio FOREIGN KEY (relatorio_id) REFERENCES auditoria_relatorios(id) ON DELETE CASCADE,
      CONSTRAINT fk_audrelass_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
    `CREATE TABLE IF NOT EXISTS auditoria_relatorio_tramites (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      relatorio_id INT UNSIGNED NOT NULL,
      acao VARCHAR(30) NOT NULL COMMENT 'assinou_elaboracao, assinou_revisao, assinou_aprovacao, devolveu, reabriu',
      usuario_id INT UNSIGNED NULL,
      nome VARCHAR(120) NOT NULL,
      motivo VARCHAR(1000) NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audreltram_relatorio (relatorio_id, criado_em),
      CONSTRAINT fk_audreltram_relatorio FOREIGN KEY (relatorio_id) REFERENCES auditoria_relatorios(id) ON DELETE CASCADE,
      CONSTRAINT fk_audreltram_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
    )`,
  ],
  // v12 — Reference date of the data (MAX(data_hora) of the confirmed
  // attendances, asked on every agenda page): without this index it scanned
  // every solicitação (~150 ms each time with 136 thousand rows).
  // Also: a revision counter on report drafts, so two people editing the same
  // draft do not overwrite each other without noticing (optimistic lock).
  [
    `ALTER TABLE solicitacoes ADD INDEX idx_sol_situacao_data (situacao, data_hora)`,
    `ALTER TABLE auditoria_relatorios ADD COLUMN revisao INT UNSIGNED NOT NULL DEFAULT 0 AFTER conteudo`,
  ],
  // v13 — The núcleo (SCIRAS or Qualidade) an audit and its report belong to
  // comes from the auditor's position: the master points each position to a
  // núcleo. Audits and reports keep the núcleo they were created under
  // (NULL in older rows = the template's own núcleo).
  [
    `CREATE TABLE IF NOT EXISTS auditoria_cargo_nucleos (
      cargo VARCHAR(40) NOT NULL PRIMARY KEY,
      nucleo VARCHAR(20) NOT NULL,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
    `INSERT IGNORE INTO auditoria_cargo_nucleos (cargo, nucleo) VALUES
      ('enfermeira_nep_sciras', 'SCIRAS'), ('enfermeira_qualidade', 'QUALIDADE'),
      ('coordenacao_qualidade', 'QUALIDADE'), ('enfermeira_cme', 'QUALIDADE')`,
    `ALTER TABLE auditorias ADD COLUMN nucleo VARCHAR(20) NULL AFTER modelo_versao`,
    `ALTER TABLE auditoria_relatorios ADD COLUMN nucleo VARCHAR(20) NULL AFTER modelo`,
  ],
  // v14 — The CME nurses are their own group: núcleo CME (it was Qualidade).
  [
    `UPDATE auditoria_cargo_nucleos SET nucleo = 'CME' WHERE cargo = 'enfermeira_cme' AND nucleo = 'QUALIDADE'`,
  ],
  // v15 — A position can act in more than one núcleo (Enfermeira do
  // NEP/SCIRAS: NEP or SCIRAS); whoever holds it picks the núcleo of each
  // audit and report.
  [
    `ALTER TABLE auditoria_cargo_nucleos DROP PRIMARY KEY, ADD PRIMARY KEY (cargo, nucleo)`,
    `INSERT IGNORE INTO auditoria_cargo_nucleos (cargo, nucleo) VALUES ('enfermeira_nep_sciras', 'NEP')`,
  ],
];

// ---------------------------------------------------------------------------
// Modules. The master (papel 'admin') opens and edits everything in all of
// them; everyone else only the modules enabled on their user.
// ---------------------------------------------------------------------------

export const MODULOS = ['clinica', 'faturamento', 'auditorias'];

/** Modules a user row (with acesso_* columns) can open. */
export function modulosDoUsuario(u) {
  if (u.papel === 'admin') return [...MODULOS];
  return MODULOS.filter((m) => Number(u[`acesso_${m}`]) === 1);
}

async function migrar(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migracoes (
    versao INT UNSIGNED NOT NULL PRIMARY KEY,
    aplicada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const [[{ atual }]] = await conn.query('SELECT COALESCE(MAX(versao), 0) AS atual FROM schema_migracoes');
  for (let v = atual; v < MIGRACOES.length; v++) {
    for (const sql of MIGRACOES[v]) await conn.query(sql);
    await conn.query('INSERT INTO schema_migracoes (versao) VALUES (?)', [v + 1]);
    console.log(`[db] migração ${v + 1}/${MIGRACOES.length} aplicada`);
  }
}

async function semearEspecialidades(conn) {
  for (const e of ESPECIALIDADES) {
    // Only inserts: the visibility toggle and names edited in the UI survive restarts.
    await conn.query(
      'INSERT IGNORE INTO especialidades (slug, nome, visivel, ordem) VALUES (?, ?, ?, ?)',
      [e.slug, e.nome, e.visivel ? 1 : 0, e.ordem]
    );
  }
}

// Unit in force for this process (set by iniciarBanco).
let unidadeAtual = { nome: null, descricao: null };
export const unidadeDoServidor = () => unidadeAtual;

/** Writes the unit named in .env into the database (on its creation or when .env changes it). */
async function registrarUnidade(conn) {
  const [[gravada]] = await conn.query('SELECT nome, descricao FROM unidade WHERE id = 1');
  const { unidade, gravar } = resolverUnidade(lerUnidadeDoEnv(), gravada ?? null);
  if (gravar) {
    await conn.query(
      'INSERT INTO unidade (id, nome, descricao) VALUES (1, ?, ?) AS novo ON DUPLICATE KEY UPDATE nome = novo.nome, descricao = novo.descricao',
      [unidade.nome, unidade.descricao]
    );
  }
  unidadeAtual = unidade;
  if (!unidade.nome) {
    console.warn('[unidade] nenhuma unidade definida: preencha UNIDADE_NOME e UNIDADE_DESCRICAO em server/.env e reinicie.');
  } else if (gravar) {
    console.log(`[unidade] ${unidade.nome} gravada no banco`);
  }
}

/**
 * Creates the database if needed, applies pending migrations, records the
 * unit and seeds the specialty catalogue. Serialized with a named lock so two processes starting
 * together (server + import script) do not migrate twice.
 */
export async function iniciarBanco() {
  const admin = await mysql.createConnection({ ...CONFIG_BANCO, database: undefined, charset: 'utf8mb4' });
  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${CONFIG_BANCO.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`
    );
  } finally {
    await admin.end();
  }
  const conn = await pool.getConnection();
  try {
    await conn.query('SELECT GET_LOCK(?, 30)', ['dashboard_migracao']);
    await migrar(conn);
    await registrarUnidade(conn);
    await semearEspecialidades(conn);
    await semearConfiguracoes(conn);
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', ['dashboard_migracao']).catch(() => {});
    conn.release();
  }
}

// ---------------------------------------------------------------------------
// Settings. Every threshold lives here with its type/range so the settings
// screen, the API validation and the readings engine agree. Values are stored
// per scope: 'global', overridable per specialty slug.
// ---------------------------------------------------------------------------

export const DEFINICOES_CONFIG = {
  faltas_alerta_criticas: {
    padrao: 2, tipo: 'inteiro', min: 1, max: 20,
    rotulo: 'Faltas seguidas para alerta crítico',
    descricao: 'Quantas faltas seguidas (sem comparecer no meio) colocam o paciente em alerta crítico.',
  },
  dias_sem_retorno_alerta: {
    padrao: 45, tipo: 'inteiro', min: 7, max: 730,
    rotulo: 'Dias sem retorno para alerta',
    descricao: 'Paciente sem consulta futura no SISREG e sem comparecer há mais dias que isso (contando até a data de referência dos dados) entra em "sem retorno".',
  },
  janela_faltas_meses: {
    padrao: 0, tipo: 'inteiro', min: 0, max: 120,
    rotulo: 'Janela para contar faltas (meses)',
    descricao: 'Só faltas dentro desta janela contam para o total de faltas e para o indicador "faltoso". 0 = todo o histórico importado.',
  },
};

async function semearConfiguracoes(conn) {
  for (const [chave, def] of Object.entries(DEFINICOES_CONFIG)) {
    await conn.query('INSERT IGNORE INTO configuracoes (escopo, chave, valor) VALUES (?, ?, ?)', ['global', chave, String(def.padrao)]);
  }
}

function validarValor(def, bruto) {
  const n = Number.parseInt(bruto, 10);
  return Number.isFinite(n) && n >= def.min && n <= def.max ? n : null;
}

/**
 * Effective settings for a scope: defaults ← global ← specialty override.
 * Returns { valores, origem } where origem tells, per key, which layer won.
 */
export async function lerConfiguracoes(escopo = 'global') {
  const linhas = await consultar(
    'SELECT escopo, chave, valor FROM configuracoes WHERE escopo IN (?, ?)',
    ['global', escopo]
  );
  const valores = {};
  const origem = {};
  for (const [chave, def] of Object.entries(DEFINICOES_CONFIG)) {
    valores[chave] = def.padrao;
    origem[chave] = 'padrao';
    for (const camada of ['global', escopo]) {
      const l = linhas.find((x) => x.escopo === camada && x.chave === chave);
      const v = l ? validarValor(def, l.valor) : null;
      if (v != null) { valores[chave] = v; origem[chave] = camada; }
    }
  }
  return { valores, origem };
}
