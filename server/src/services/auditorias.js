// Auditorias module: who answers for each template, and the audits filled.
// The master (admin) sees and edits every template. A team user has a role
// per template (auditoria_responsaveis.funcao), set by the master:
//   auditor — fills its audits and writes (elaborates) its reports;
//   revisor — consults its audits and reviews and signs its reports.
// A director (usuarios.aprova_auditorias) consults every template and
// approves the reports (src/auditorias/assinaturas.js).
import { consultar, primeiro, executar, transacao } from '../db.js';
import { MODELOS, NUCLEOS, ESCALAS, obterModelo } from '../auditorias/modelos.js';
import {
  pontosDoModelo, normalizarRespostas, normalizarCampos, camposIniciais, dataReferencia, resumir, pendencias,
} from '../auditorias/regras.js';
import { intervaloDoPeriodo, consolidarPeriodo } from '../auditorias/relatorio.js';
import { ErroValidacao } from '../lib/erros.js';
import { CARGOS } from '../lib/cargos.js';
import { listarEvidencias } from './auditoriaEvidencias.js';

const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? {});

export function erroHttp(status, mensagem) {
  const e = new Error(mensagem);
  e.status = status;
  return e;
}

/** Today as YYYY-MM-DD in the server's local time zone. */
const hojeLocal = () => new Date().toLocaleDateString('sv-SE');

const ehMaster = (usuario) => usuario.papel === 'admin';

const ESCREVEM = new Set(['master', 'auditor']);

/**
 * The user's role in each template they can open: Map codigo →
 * 'master' | 'auditor' | 'revisor' | 'diretor'.
 */
export async function funcoesDoUsuario(usuario) {
  if (ehMaster(usuario)) return new Map(MODELOS.map((m) => [m.codigo, 'master']));
  const linhas = await consultar('SELECT modelo, funcao FROM auditoria_responsaveis WHERE usuario_id = ?', [usuario.id]);
  const funcoes = new Map();
  for (const m of MODELOS) {
    const f = linhas.find((l) => l.modelo === m.codigo)?.funcao ?? (usuario.aprovaAuditorias ? 'diretor' : null);
    if (f) funcoes.set(m.codigo, f);
  }
  return funcoes;
}

/** Template codes whose audits and reports the user fills and writes (master or auditor). */
export async function codigosPermitidos(usuario) {
  const funcoes = await funcoesDoUsuario(usuario);
  return [...funcoes].filter(([, f]) => ESCREVEM.has(f)).map(([c]) => c);
}

/** Template codes the user can consult (also as reviewer or director). */
export async function codigosVisiveis(usuario) {
  return [...(await funcoesDoUsuario(usuario)).keys()];
}

/** The template and the user's role in it, if they may consult it. */
export async function acessoAoModelo(usuario, codigo) {
  const modelo = obterModelo(codigo);
  if (!modelo) throw erroHttp(404, 'Modelo de auditoria não encontrado');
  const funcao = (await funcoesDoUsuario(usuario)).get(codigo) ?? null;
  if (!funcao) throw erroHttp(403, 'Você não é responsável por esta auditoria. Fale com o master.');
  return { modelo, funcao, escreve: ESCREVEM.has(funcao) };
}

/** The template, if the user may fill its audits and write its reports (master or auditor). */
export async function exigirModelo(usuario, codigo) {
  const { modelo, escreve } = await acessoAoModelo(usuario, codigo);
  if (!escreve) throw erroHttp(403, 'Você revisa ou aprova esta auditoria: pode consultar, mas não preencher nem editar.');
  return modelo;
}

// --- Núcleo by position ------------------------------------------------------
// Each template has a default núcleo (modelos.js), but the núcleo an audit and
// its report are shown and written under comes from the auditor's position
// (cargo): the master points each position to one or more núcleos (SCIRAS,
// NEP, Qualidade, CME). With more than one (Enfermeira do NEP/SCIRAS: NEP or
// SCIRAS), whoever holds it picks the núcleo of each audit and report.

const ORDEM_NUCLEOS = NUCLEOS.map((n) => n.id);
const ordenarNucleos = (lista) => ORDEM_NUCLEOS.filter((id) => lista.includes(id));

/** Map cargo → [núcleos], as the master set it. */
export async function nucleosDosCargos() {
  const linhas = await consultar('SELECT cargo, nucleo FROM auditoria_cargo_nucleos');
  const mapa = new Map();
  for (const l of linhas) {
    if (ORDEM_NUCLEOS.includes(l.nucleo)) mapa.set(l.cargo, [...(mapa.get(l.cargo) ?? []), l.nucleo]);
  }
  for (const [cargo, lista] of mapa) mapa.set(cargo, ordenarNucleos(lista));
  return mapa;
}

/** The template with another núcleo (the one its audit or report was created under). */
export const comNucleo = (modelo, nucleo) => (nucleo && nucleo !== modelo.nucleo ? { ...modelo, nucleo } : modelo);

/**
 * Núcleos the template's active auditors act in (from their positions); the
 * template's own while none is set. `responsaveis` rows carry modelo, funcao,
 * ativo and cargo.
 */
function nucleosDosAuditores(modelo, responsaveis, mapa) {
  const lista = responsaveis
    .filter((r) => r.modelo === modelo.codigo && r.funcao === 'auditor' && r.ativo)
    .flatMap((r) => mapa.get(r.cargo) ?? []);
  const ordenada = ordenarNucleos(lista);
  return ordenada.length ? ordenada : [modelo.nucleo];
}

/**
 * Núcleos this user can create audits and reports under on a template: the
 * ones of their position; else (a master with no position, say) the ones of
 * the template's auditors; else the template's own.
 */
function opcoesDeNucleo(usuario, modelo, responsaveis, mapa) {
  return mapa.get(usuario.cargo) ?? nucleosDosAuditores(modelo, responsaveis, mapa);
}

async function responsaveisDoModelo(codigo) {
  return consultar(
    `SELECT r.modelo, r.funcao, u.ativo, u.cargo FROM auditoria_responsaveis r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.modelo = ?`,
    [codigo]
  );
}

/** The núcleos this user may pick on a template (see opcoesDeNucleo). */
export async function nucleosDoAutor(usuario, modelo) {
  const [mapa, responsaveis] = await Promise.all([nucleosDosCargos(), responsaveisDoModelo(modelo.codigo)]);
  return opcoesDeNucleo(usuario, modelo, responsaveis, mapa);
}

/**
 * Núcleo of what this user creates now: the one they picked, if it is one of
 * theirs; with nothing picked, the first of theirs.
 */
export async function nucleoDoAutor(usuario, modelo, escolhido) {
  const opcoes = await nucleosDoAutor(usuario, modelo);
  if (escolhido == null || escolhido === '') return opcoes[0];
  if (!opcoes.includes(escolhido)) {
    throw new ErroValidacao(`Escolha um dos seus núcleos para esta auditoria: ${opcoes.join(', ')}`);
  }
  return escolhido;
}

/** Master's screen: the positions that matter for audits and the núcleo of each. */
export async function listarNucleosDosCargos() {
  const mapa = await nucleosDosCargos();
  const pessoas = await consultar(
    `SELECT cargo, COUNT(*) AS n FROM usuarios
     WHERE ativo = 1 AND cargo IS NOT NULL AND (papel = 'admin' OR acesso_auditorias = 1) GROUP BY cargo`
  );
  const quantas = new Map(pessoas.map((p) => [p.cargo, Number(p.n)]));
  return {
    nucleos: NUCLEOS,
    cargos: CARGOS
      .filter((c) => c.grupo === 'Qualidade e enfermagem' || mapa.has(c.valor) || quantas.has(c.valor))
      .map((c) => ({ valor: c.valor, rotulo: c.rotulo, grupo: c.grupo, nucleos: mapa.get(c.valor) ?? [], pessoas: quantas.get(c.valor) ?? 0 })),
  };
}

/**
 * Sets the núcleos a position acts in (empty = not set: the template's own
 * núcleo is used). Accepts a list or a single id.
 */
export async function definirNucleosDoCargo(cargo, nucleos) {
  if (!CARGOS.some((c) => c.valor === cargo)) throw new ErroValidacao('Cargo inválido');
  const lista = nucleos == null || nucleos === '' ? [] : Array.isArray(nucleos) ? nucleos : [nucleos];
  if (lista.some((n) => !ORDEM_NUCLEOS.includes(n))) {
    throw new ErroValidacao(`Escolha entre os núcleos: ${ORDEM_NUCLEOS.join(', ')}`);
  }
  await transacao(async (conn) => {
    await conn.query('DELETE FROM auditoria_cargo_nucleos WHERE cargo = ?', [cargo]);
    for (const n of new Set(lista)) await conn.query('INSERT INTO auditoria_cargo_nucleos (cargo, nucleo) VALUES (?, ?)', [cargo, n]);
  });
  return listarNucleosDosCargos();
}

/** Card data of a template (no items). */
function resumoModelo(m) {
  return {
    codigo: m.codigo, nucleo: m.nucleo, setor: m.setor, titulo: m.titulo, descricao: m.descricao,
    documento: m.documento, tipo: m.tipo, escala: m.escala, totalItens: pontosDoModelo(m).length,
  };
}

/** Full template, with the scale options spelled out for the form. */
export function detalheModelo(m) {
  return { ...m, totalItens: pontosDoModelo(m).length, opcoes: ESCALAS[m.escala].opcoes, escalaRotulo: ESCALAS[m.escala].rotulo };
}

export async function listarModelos(usuario) {
  const funcoes = await funcoesDoUsuario(usuario);
  const responsaveis = await consultar(
    `SELECT r.modelo, r.funcao, u.id, u.usuario, u.nome, u.ativo, u.cargo
     FROM auditoria_responsaveis r JOIN usuarios u ON u.id = r.usuario_id
     ORDER BY COALESCE(u.nome, u.usuario)`
  );
  // A template's núcleos are the ones its auditors act in (see nucleosDosAuditores).
  const porCargo = await nucleosDosCargos();
  const aprovadores = await consultar(
    `SELECT id, usuario, nome, ativo FROM usuarios WHERE aprova_auditorias = 1 ORDER BY COALESCE(nome, usuario)`
  );
  const contagens = await consultar(
    `SELECT modelo, SUM(status = 'rascunho') AS rascunhos, SUM(status = 'concluida') AS concluidas
     FROM auditorias GROUP BY modelo`
  );
  const concluidas = await consultar(
    `SELECT id, modelo, data_referencia, conformidade, nao_conformes
     FROM auditorias WHERE status = 'concluida'
     ORDER BY data_referencia DESC, concluida_em DESC LIMIT 500`
  );
  return {
    nucleos: NUCLEOS,
    aprovadores: aprovadores.map((u) => ({ id: u.id, usuario: u.usuario, nome: u.nome, ativo: Boolean(u.ativo) })),
    modelos: MODELOS.filter((m) => funcoes.has(m.codigo)).map((m) => {
      const c = contagens.find((x) => x.modelo === m.codigo);
      const nucleos = nucleosDosAuditores(m, responsaveis, porCargo);
      const escreve = ESCREVEM.has(funcoes.get(m.codigo));
      return {
        ...resumoModelo(m),
        nucleo: nucleos.join(' / '),
        nucleos,
        // Núcleos this user picks from when opening an audit or a report here.
        meusNucleos: escreve ? opcoesDeNucleo(usuario, m, responsaveis, porCargo) : [],
        funcao: funcoes.get(m.codigo),
        escreve,
        responsaveis: responsaveis.filter((r) => r.modelo === m.codigo)
          .map((r) => ({ id: r.id, usuario: r.usuario, nome: r.nome, ativo: Boolean(r.ativo), funcao: r.funcao })),
        rascunhos: Number(c?.rascunhos ?? 0),
        concluidas: Number(c?.concluidas ?? 0),
        ultima: concluidas.find((a) => a.modelo === m.codigo) ?? null,
      };
    }),
  };
}

export async function obterModeloDetalhado(usuario, codigo) {
  const { modelo, escreve } = await acessoAoModelo(usuario, codigo);
  const meusNucleos = await nucleosDoAutor(usuario, modelo);
  return { ...detalheModelo(comNucleo(modelo, meusNucleos[0])), meusNucleos: escreve ? meusNucleos : [], podeCriar: escreve };
}

/** A list of user ids from the request, checked: active users with the Auditorias module (or masters). */
async function idsDeUsuarios(ids, rotulo) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids)) throw new ErroValidacao(`Envie a lista de ${rotulo}`);
  const unicos = [...new Set(ids.map(Number))];
  if (unicos.some((id) => !Number.isInteger(id) || id <= 0)) throw new ErroValidacao('Usuário inválido na lista');
  if (unicos.length) {
    const usuarios = await consultar(
      'SELECT id, usuario, papel, ativo, acesso_auditorias FROM usuarios WHERE id IN (?)', [unicos]
    );
    const invalidos = unicos.filter((id) => {
      const u = usuarios.find((x) => x.id === id);
      return !u || !u.ativo || (u.papel !== 'admin' && !u.acesso_auditorias);
    });
    if (invalidos.length) {
      throw new ErroValidacao(`Só usuários ativos com o módulo Auditorias liberado podem ser ${rotulo}`);
    }
  }
  return unicos;
}

/**
 * Sets who answers for a template: auditors (fill the audits and write the
 * reports) and reviewers (review and sign the reports). One role per person:
 * whoever writes a report does not review it.
 */
export async function definirResponsaveis(codigo, auditores, revisores) {
  if (!obterModelo(codigo)) throw erroHttp(404, 'Modelo de auditoria não encontrado');
  if (!Array.isArray(auditores)) throw new ErroValidacao('Envie a lista de auditores');
  const aud = await idsDeUsuarios(auditores, 'auditores');
  const rev = await idsDeUsuarios(revisores, 'revisores');
  if (aud.some((id) => rev.includes(id))) {
    throw new ErroValidacao('Uma pessoa não pode ser auditora e revisora da mesma auditoria: quem elabora o relatório não o revisa');
  }
  await transacao(async (conn) => {
    await conn.query('DELETE FROM auditoria_responsaveis WHERE modelo = ?', [codigo]);
    for (const [ids, funcao] of [[aud, 'auditor'], [rev, 'revisor']]) {
      for (const id of ids) {
        await conn.query('INSERT INTO auditoria_responsaveis (modelo, usuario_id, funcao) VALUES (?, ?, ?)', [codigo, id, funcao]);
      }
    }
  });
}

/** Sets the directors: they consult every template and approve the reports. */
export async function definirAprovadores(ids) {
  const lista = await idsDeUsuarios(ids, 'diretores (aprovação)');
  await transacao(async (conn) => {
    await conn.query('UPDATE usuarios SET aprova_auditorias = 0 WHERE aprova_auditorias = 1');
    if (lista.length) await conn.query('UPDATE usuarios SET aprova_auditorias = 1 WHERE id IN (?)', [lista]);
  });
}

const CAMPOS_LISTA = `a.id, a.modelo, a.modelo_versao, a.nucleo, a.status, a.data_referencia, a.campos, a.total_itens, a.respondidos,
  a.nao_conformes, a.conformidade, a.criado_em, a.atualizado_em, a.concluida_em,
  a.usuario_id, COALESCE(u.nome, u.usuario) AS autor, COALESCE(c.nome, c.usuario) AS concluida_por_nome`;

export async function listarAuditorias(usuario, { modelo, status } = {}) {
  let codigos = await codigosVisiveis(usuario);
  if (modelo) codigos = codigos.filter((c) => c === modelo);
  if (!codigos.length) return [];
  const filtros = ['a.modelo IN (?)'];
  const params = [codigos];
  if (status === 'rascunho' || status === 'concluida') { filtros.push('a.status = ?'); params.push(status); }
  const linhas = await consultar(
    `SELECT ${CAMPOS_LISTA}
     FROM auditorias a
     LEFT JOIN usuarios u ON u.id = a.usuario_id
     LEFT JOIN usuarios c ON c.id = a.concluida_por
     WHERE ${filtros.join(' AND ')}
     ORDER BY COALESCE(a.data_referencia, DATE(a.criado_em)) DESC, a.id DESC
     LIMIT 300`,
    params
  );
  return linhas.map((l) => {
    const m = obterModelo(l.modelo);
    return { ...l, campos: json(l.campos), setor: m?.setor ?? l.modelo, titulo: m?.titulo ?? l.modelo, nucleo: l.nucleo ?? m?.nucleo ?? null };
  });
}

async function linhaDaAuditoria(id) {
  const linha = await primeiro(
    `SELECT ${CAMPOS_LISTA}, a.respostas
     FROM auditorias a
     LEFT JOIN usuarios u ON u.id = a.usuario_id
     LEFT JOIN usuarios c ON c.id = a.concluida_por
     WHERE a.id = ?`,
    [id]
  );
  if (!linha) throw erroHttp(404, 'Auditoria não encontrada');
  return linha;
}

export async function obterAuditoria(usuario, id) {
  const linha = await linhaDaAuditoria(id);
  const { modelo, escreve } = await acessoAoModelo(usuario, linha.modelo);
  const campos = json(linha.campos);
  const respostas = json(linha.respostas);
  return {
    ...linha,
    campos,
    respostas,
    modelo: detalheModelo(comNucleo(modelo, linha.nucleo)),
    resumo: resumir(modelo, respostas),
    pendencias: pendencias(modelo, campos, respostas),
    evidencias: await listarEvidencias(id),
    versaoDiferente: linha.modelo_versao !== modelo.documento.versao,
    // Reviewers and directors consult; the master alone reopens a concluded audit.
    podeEditar: linha.status === 'rascunho' && escreve,
    somenteConsulta: !escreve,
    podeExcluir: ehMaster(usuario) || (escreve && linha.status === 'rascunho' && linha.usuario_id === usuario.id),
  };
}

function colunasDoResumo(modelo, campos, respostas) {
  const r = resumir(modelo, respostas);
  return {
    data_referencia: dataReferencia(campos),
    total_itens: r.total,
    respondidos: r.respondidos,
    nao_conformes: r.naoConformes,
    conformidade: r.conformidade,
  };
}

/** `nucleo`: the núcleo the author acts in for this audit (one of theirs; default the first). */
export async function criarAuditoria(usuario, codigo, nucleoEscolhido) {
  const modelo = await exigirModelo(usuario, codigo);
  const campos = camposIniciais(modelo, { nomeUsuario: usuario.nome || usuario.usuario, hoje: hojeLocal() });
  const c = colunasDoResumo(modelo, campos, {});
  const nucleo = await nucleoDoAutor(usuario, modelo, nucleoEscolhido);
  const r = await executar(
    `INSERT INTO auditorias (modelo, modelo_versao, nucleo, data_referencia, campos, respostas, total_itens, respondidos,
       nao_conformes, conformidade, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [modelo.codigo, modelo.documento.versao, nucleo, c.data_referencia, JSON.stringify(campos), '{}', c.total_itens,
      c.respondidos, c.nao_conformes, c.conformidade, usuario.id]
  );
  return obterAuditoria(usuario, r.insertId);
}

/**
 * Saves a draft. With `alteracoes` ({ campos, respostas } changed on the
 * device) only those are applied over what is stored, inside a locked row:
 * two people filling the same audit on two tablets keep each other's answers.
 * Without it (older clients), `campos`/`respostas` replace the whole form.
 */
export async function salvarAuditoria(usuario, id, corpo = {}) {
  const linha = await linhaDaAuditoria(id);
  const modelo = await exigirModelo(usuario, linha.modelo);
  await transacao(async (conn) => {
    const [[atual]] = await conn.query('SELECT status, campos, respostas FROM auditorias WHERE id = ? FOR UPDATE', [id]);
    if (!atual) throw erroHttp(404, 'Auditoria não encontrada');
    if (atual.status !== 'rascunho') throw erroHttp(409, 'Auditoria concluída. Peça ao master para reabrir antes de editar.');
    let campos;
    let respostas;
    if (corpo.alteracoes && typeof corpo.alteracoes === 'object') {
      const alt = corpo.alteracoes;
      campos = normalizarCampos(modelo, { ...json(atual.campos), ...(alt.campos ?? {}) });
      respostas = normalizarRespostas(modelo, { ...json(atual.respostas), ...(alt.respostas ?? {}) });
    } else {
      campos = corpo.campos === undefined ? json(atual.campos) : normalizarCampos(modelo, corpo.campos);
      respostas = corpo.respostas === undefined ? json(atual.respostas) : normalizarRespostas(modelo, corpo.respostas);
    }
    const c = colunasDoResumo(modelo, campos, respostas);
    await conn.query(
      `UPDATE auditorias SET campos = ?, respostas = ?, data_referencia = ?, total_itens = ?, respondidos = ?,
         nao_conformes = ?, conformidade = ? WHERE id = ?`,
      [JSON.stringify(campos), JSON.stringify(respostas), c.data_referencia, c.total_itens, c.respondidos,
        c.nao_conformes, c.conformidade, id]
    );
  });
  return obterAuditoria(usuario, id);
}

export async function concluirAuditoria(usuario, id) {
  const linha = await linhaDaAuditoria(id);
  const modelo = await exigirModelo(usuario, linha.modelo);
  if (linha.status !== 'rascunho') throw erroHttp(409, 'Esta auditoria já foi concluída');
  const faltando = pendencias(modelo, json(linha.campos), json(linha.respostas));
  if (faltando.length) throw new ErroValidacao(faltando);
  await executar(
    "UPDATE auditorias SET status = 'concluida', concluida_por = ?, concluida_em = NOW() WHERE id = ?",
    [usuario.id, id]
  );
  return obterAuditoria(usuario, id);
}

/** Master only (checked by the route): sends a concluded audit back to draft. */
export async function reabrirAuditoria(usuario, id) {
  const linha = await linhaDaAuditoria(id);
  if (linha.status !== 'concluida') throw erroHttp(409, 'Esta auditoria ainda está em rascunho');
  await executar("UPDATE auditorias SET status = 'rascunho', concluida_por = NULL, concluida_em = NULL WHERE id = ?", [id]);
  return obterAuditoria(usuario, id);
}

/**
 * Weekly or monthly report of one template: the concluded audits whose
 * reference date falls in the period, consolidated (src/auditorias/relatorio.js).
 * Drafts of the period are only counted, to warn they are not in it yet.
 */
export async function relatorioAuditorias(usuario, { modelo: codigo, periodo, referencia } = {}) {
  const { modelo } = await acessoAoModelo(usuario, codigo);
  const intervalo = intervaloDoPeriodo(periodo, referencia);
  const faixa = [modelo.codigo, intervalo.inicio, intervalo.fim];
  const concluidas = await consultar(
    `SELECT a.id, a.data_referencia, a.campos, a.respostas, COALESCE(u.nome, u.usuario) AS autor
     FROM auditorias a LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.modelo = ? AND a.status = 'concluida' AND a.data_referencia BETWEEN ? AND ?`,
    faixa
  );
  const [{ rascunhos }] = await consultar(
    `SELECT COUNT(*) AS rascunhos FROM auditorias
     WHERE modelo = ? AND status = 'rascunho' AND data_referencia BETWEEN ? AND ?`,
    faixa
  );
  const consolidado = consolidarPeriodo(
    modelo,
    concluidas.map((a) => ({ ...a, campos: json(a.campos), respostas: json(a.respostas) })),
    intervalo
  );
  return {
    modelo: { ...resumoModelo(modelo), linhasRotulo: modelo.linhas?.rotulo ?? null, conduta: modelo.conduta ?? null },
    intervalo,
    rascunhos: Number(rascunhos),
    geradoEm: new Date().toISOString(),
    ...consolidado,
  };
}

export async function removerAuditoria(usuario, id) {
  const a = await obterAuditoria(usuario, id);
  if (!a.podeExcluir) {
    throw erroHttp(403, a.status === 'concluida'
      ? 'Auditoria concluída: só o master pode excluir'
      : 'Só quem criou o rascunho (ou o master) pode excluí-lo');
  }
  await executar('DELETE FROM auditorias WHERE id = ?', [id]);
}
