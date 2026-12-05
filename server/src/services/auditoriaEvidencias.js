// Evidence of an audit: photos (JPEG/PNG, reduced on the device before upload)
// or PDFs attached to a non-conforming item (chave = the item's key) or to the
// audit as a whole (chave NULL: proof the audit was done in the sector).
//   - Added, captioned and removed while the audit is a draft, by whoever may
//     edit it (the same rule as the answers); read by anyone who opens the audit.
//   - The file type comes from its first bytes, never from its name.
//   - Report documents pick up the photos of the period's concluded audits
//     (services/auditoriaRelatorios.js).
import { consultar, primeiro, executar } from '../db.js';
import { obterModelo } from '../auditorias/modelos.js';
import { pontosDoModelo } from '../auditorias/regras.js';
import { exigirModelo, acessoAoModelo, erroHttp } from './auditorias.js';
import { ErroValidacao } from '../lib/erros.js';
import { tipoDoArquivo, dimensoesDaImagem } from '../lib/imagem.js';

export const LIMITES_EVIDENCIA = {
  imagem: 4 * 1024 * 1024,
  pdf: 10 * 1024 * 1024,
  miniatura: 300 * 1024,
  porAuditoria: 30,
  totalAuditoria: 80 * 1024 * 1024,
  legenda: 300,
};

const CAMPOS = `e.id, e.auditoria_id, e.chave, e.legenda, e.nome_arquivo, e.tipo, e.tamanho, e.largura, e.altura,
  e.miniatura IS NOT NULL AS tem_miniatura, e.usuario_id, e.criado_em, COALESCE(u.nome, u.usuario) AS autor`;

const formatar = (e) => ({ ...e, tem_miniatura: Boolean(e.tem_miniatura), imagem: e.tipo.startsWith('image/') });

/** Metadata of an audit's evidence (no file contents). */
export async function listarEvidencias(auditoriaId) {
  const linhas = await consultar(
    `SELECT ${CAMPOS} FROM auditoria_evidencias e LEFT JOIN usuarios u ON u.id = e.usuario_id
     WHERE e.auditoria_id = ? ORDER BY e.criado_em, e.id`,
    [auditoriaId]
  );
  return linhas.map(formatar);
}

/** The audit, if the user may open its template; `editar` also requires a draft. */
async function exigirAuditoria(usuario, auditoriaId, { editar = false } = {}) {
  const a = await primeiro('SELECT id, modelo, status FROM auditorias WHERE id = ?', [auditoriaId]);
  if (!a) throw erroHttp(404, 'Auditoria não encontrada');
  // Consulting (reviewers and directors too) or changing (auditors and the master).
  const modelo = editar ? await exigirModelo(usuario, a.modelo) : (await acessoAoModelo(usuario, a.modelo)).modelo;
  if (editar && a.status !== 'rascunho') {
    throw erroHttp(409, 'Auditoria concluída: as evidências só mudam com a auditoria reaberta pelo master.');
  }
  return { auditoria: a, modelo };
}

/** The list, for anyone who may open the audit. */
export async function evidenciasDaAuditoria(usuario, auditoriaId) {
  await exigirAuditoria(usuario, auditoriaId);
  return listarEvidencias(auditoriaId);
}

function validarChave(modelo, chave) {
  if (chave == null || chave === '') return null;
  const valida = pontosDoModelo(modelo).some((p) => p.chave === chave);
  if (!valida) throw new ErroValidacao('Item da ficha inválido para a evidência');
  return chave;
}

const nomeLimpo = (nome) => String(nome ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 200) || 'evidencia';

/**
 * Adds a file to a draft audit. `arquivo` / `miniatura`: multer files
 * ({ buffer, originalname }); the thumbnail is optional (made by the device).
 */
export async function adicionarEvidencia(usuario, auditoriaId, { arquivo, miniatura, chave, legenda } = {}) {
  const { modelo } = await exigirAuditoria(usuario, auditoriaId, { editar: true });
  if (!arquivo?.buffer?.length) throw new ErroValidacao('Envie a foto ou o PDF da evidência');
  const tipo = tipoDoArquivo(arquivo.buffer);
  if (!tipo) throw new ErroValidacao('A evidência deve ser uma foto (JPG ou PNG) ou um PDF');
  const ehImagem = tipo.tipo !== 'application/pdf';
  const limite = ehImagem ? LIMITES_EVIDENCIA.imagem : LIMITES_EVIDENCIA.pdf;
  if (arquivo.buffer.length > limite) {
    throw new ErroValidacao(ehImagem ? 'A foto deve ter até 4 MB' : 'O PDF deve ter até 10 MB');
  }
  const chaveValida = validarChave(modelo, chave);

  const [{ quantidade, total }] = await consultar(
    'SELECT COUNT(*) AS quantidade, COALESCE(SUM(tamanho), 0) AS total FROM auditoria_evidencias WHERE auditoria_id = ?',
    [auditoriaId]
  );
  if (Number(quantidade) >= LIMITES_EVIDENCIA.porAuditoria) {
    throw new ErroValidacao(`Cada auditoria aceita até ${LIMITES_EVIDENCIA.porAuditoria} evidências`);
  }
  if (Number(total) + arquivo.buffer.length > LIMITES_EVIDENCIA.totalAuditoria) {
    throw new ErroValidacao('As evidências desta auditoria já somam o tamanho máximo (80 MB)');
  }

  // A thumbnail is kept only if it really is a small image.
  const mini = ehImagem && miniatura?.buffer?.length && miniatura.buffer.length <= LIMITES_EVIDENCIA.miniatura
    && dimensoesDaImagem(miniatura.buffer) ? miniatura.buffer : null;

  const r = await executar(
    `INSERT INTO auditoria_evidencias (auditoria_id, chave, legenda, nome_arquivo, tipo, tamanho, largura, altura, conteudo, miniatura, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [auditoriaId, chaveValida, String(legenda ?? '').trim().slice(0, LIMITES_EVIDENCIA.legenda), nomeLimpo(arquivo.originalname),
      tipo.tipo, arquivo.buffer.length, tipo.largura ? Math.min(tipo.largura, 65535) : null, tipo.altura ? Math.min(tipo.altura, 65535) : null,
      arquivo.buffer, mini, usuario.id]
  );
  return (await listarEvidencias(auditoriaId)).find((e) => e.id === r.insertId);
}

async function exigirEvidencia(auditoriaId, evidenciaId) {
  const e = await primeiro('SELECT id FROM auditoria_evidencias WHERE id = ? AND auditoria_id = ?', [evidenciaId, auditoriaId]);
  if (!e) throw erroHttp(404, 'Evidência não encontrada');
}

/** Caption and/or item of an evidence (draft only). */
export async function atualizarEvidencia(usuario, auditoriaId, evidenciaId, corpo = {}) {
  const { modelo } = await exigirAuditoria(usuario, auditoriaId, { editar: true });
  await exigirEvidencia(auditoriaId, evidenciaId);
  const sets = [];
  const params = [];
  if (corpo.legenda !== undefined) { sets.push('legenda = ?'); params.push(String(corpo.legenda ?? '').trim().slice(0, LIMITES_EVIDENCIA.legenda)); }
  if (corpo.chave !== undefined) { sets.push('chave = ?'); params.push(validarChave(modelo, corpo.chave)); }
  if (sets.length) await executar(`UPDATE auditoria_evidencias SET ${sets.join(', ')} WHERE id = ?`, [...params, evidenciaId]);
  return (await listarEvidencias(auditoriaId)).find((e) => e.id === evidenciaId);
}

export async function removerEvidencia(usuario, auditoriaId, evidenciaId) {
  await exigirAuditoria(usuario, auditoriaId, { editar: true });
  await exigirEvidencia(auditoriaId, evidenciaId);
  await executar('DELETE FROM auditoria_evidencias WHERE id = ?', [evidenciaId]);
}

/** The file (or its thumbnail) of an evidence, for anyone who may open the audit. */
export async function arquivoDaEvidencia(usuario, evidenciaId, { miniatura = false } = {}) {
  const e = await primeiro(
    `SELECT e.id, e.auditoria_id, e.nome_arquivo, e.tipo, ${miniatura ? 'COALESCE(e.miniatura, e.conteudo)' : 'e.conteudo'} AS dados,
       e.miniatura IS NOT NULL AS tem_miniatura, a.modelo
     FROM auditoria_evidencias e JOIN auditorias a ON a.id = e.auditoria_id WHERE e.id = ?`,
    [evidenciaId]
  );
  if (!e) throw erroHttp(404, 'Evidência não encontrada');
  await acessoAoModelo(usuario, e.modelo);
  return {
    nome: e.nome_arquivo,
    tipo: miniatura && e.tem_miniatura ? 'image/jpeg' : e.tipo,
    conteudo: Buffer.from(e.dados),
  };
}

/**
 * Photos of the concluded audits of a template in [inicio, fim], for report
 * documents: { id, chave, legenda, data, linhaRotulo }. PDFs stay in the audit.
 */
export async function fotosDoPeriodo(codigoModelo, inicio, fim, nucleo = null) {
  const modelo = obterModelo(codigoModelo);
  // Only the audits of the report's núcleo (older ones, with none, count as the template's).
  const linhas = await consultar(
    `SELECT e.id, e.chave, e.legenda, a.data_referencia AS data
     FROM auditoria_evidencias e JOIN auditorias a ON a.id = e.auditoria_id
     WHERE a.modelo = ? AND a.status = 'concluida' AND a.data_referencia BETWEEN ? AND ?
       AND e.tipo IN ('image/jpeg', 'image/png')
       AND (? IS NULL OR COALESCE(a.nucleo, ?) = ?)
     ORDER BY a.data_referencia, e.criado_em, e.id`,
    [codigoModelo, inicio, fim, nucleo, modelo?.nucleo ?? null, nucleo]
  );
  const rotulos = new Map((modelo?.linhas?.itens ?? []).map((l) => [l.id, l.rotulo]));
  return linhas.map((l) => ({
    id: l.id, chave: l.chave, legenda: l.legenda, data: String(l.data ?? '').slice(0, 10),
    linhaRotulo: modelo?.tipo === 'matriz' && l.chave ? rotulos.get(l.chave.split('.')[0]) ?? null : null,
  }));
}

/** Contents of photos by id (Word export of a report); missing ids are left out. */
export async function imagensPorIds(ids) {
  const unicos = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!unicos.length) return new Map();
  const linhas = await consultar(
    "SELECT id, tipo, conteudo, largura, altura FROM auditoria_evidencias WHERE id IN (?) AND tipo IN ('image/jpeg', 'image/png')",
    [unicos]
  );
  return new Map(linhas.map((l) => [l.id, { tipo: l.tipo, imagem: Buffer.from(l.conteudo), largura: l.largura, altura: l.altura }]));
}
