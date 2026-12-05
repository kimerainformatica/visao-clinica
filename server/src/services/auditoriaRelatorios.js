// Report documents of the Auditorias module (rules in src/auditorias/relatorioModelo.js).
//   - Report template: one per audit template, edited only by the master,
//     with Norma Zero control (código, versão, emissão, próxima revisão) and
//     revision history. Created from the standard the first time it is read.
//   - Report: a copy of the template filled with the concluded audits of a
//     period; a draft the template's auditors edit. Signed electronically
//     (password confirmed) by the author, then the reviewer, then a director
//     (src/auditorias/assinaturas.js); the author's signature gives the number
//     per template and year and locks the text. The reviewer or the director
//     may send it back; only the master reopens it.
//   - Letterhead (timbrado): the unit's header image, printed on every page.
import { consultar, primeiro, executar, transacao, unidadeDoServidor } from '../db.js';
import { MODELOS } from '../auditorias/modelos.js';
import { intervaloLivre, consolidarPeriodo } from '../auditorias/relatorio.js';
import {
  ESTRUTURA, VARIAVEIS, PAPEIS_ASSINATURA, SITUACOES_NC, completarModelo, aplicarEdicaoDoModelo, montarRelatorio,
  aplicarEdicaoDoRelatorio, pendenciasDoRelatorio, naoConformidadesDoPeriodo, resumoDoConsolidado,
  PRAZOS, itensDoModelo, variaveisDoRelatorio, substituir, distribuirFotos, fotosDoRelatorio,
} from '../auditorias/relatorioModelo.js';
import { gerarDocx } from '../auditorias/relatorioDocx.js';
import {
  exigirModelo, codigosPermitidos, acessoAoModelo, funcoesDoUsuario, erroHttp, comNucleo, nucleoDoAutor,
} from './auditorias.js';
import {
  ETAPAS, STATUS_APOS, ACOES_TRAMITE, rotuloDaEtapa, papelParaAssinar, pendenciasDaElaboracao, hashDoConteudo, blocosDeAssinatura,
} from '../auditorias/assinaturas.js';
import { rotuloCargo } from '../lib/cargos.js';
import { registroDoConselho } from '../lib/conselhos.js';
import { verificarSenha } from '../auth.js';
import { minutosBloqueado, registrarFalha, registrarSucesso } from '../lib/limiteSenha.js';
import { fotosDoPeriodo, imagensPorIds } from './auditoriaEvidencias.js';
import { ErroValidacao } from '../lib/erros.js';
import { hojeISO } from '../lib/datas.js';
import { dimensoesDaImagem } from '../lib/imagem.js';

const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? {});
const ehMaster = (usuario) => usuario.papel === 'admin';
const nomeDe = (usuario) => usuario.nome || usuario.usuario;

const resumoAuditoria = (m) => ({ codigo: m.codigo, nucleo: m.nucleo, setor: m.setor, titulo: m.titulo, tipo: m.tipo });

// --- Templates -------------------------------------------------------------

/** The report template of an audit template; stored from the standard on first use. */
async function lerModelo(modeloAud) {
  const linha = await primeiro(
    `SELECT r.conteudo, r.atualizado_em, COALESCE(u.nome, u.usuario) AS atualizado_por_nome
     FROM auditoria_relatorio_modelos r LEFT JOIN usuarios u ON u.id = r.atualizado_por WHERE r.modelo = ?`,
    [modeloAud.codigo]
  );
  if (linha) return { conteudo: completarModelo(json(linha.conteudo), modeloAud, hojeISO()), atualizadoEm: linha.atualizado_em, atualizadoPor: linha.atualizado_por_nome };
  const conteudo = completarModelo(null, modeloAud, hojeISO());
  await executar('INSERT IGNORE INTO auditoria_relatorio_modelos (modelo, conteudo) VALUES (?, ?)', [modeloAud.codigo, JSON.stringify(conteudo)]);
  return { conteudo, atualizadoEm: null, atualizadoPor: null };
}

export async function listarModelosRelatorio(usuario) {
  const codigos = new Set(await codigosPermitidos(usuario));
  const contagens = await consultar(
    `SELECT modelo, SUM(status = 'rascunho') AS rascunhos, SUM(status = 'emitido') AS emitidos
     FROM auditoria_relatorios GROUP BY modelo`
  );
  const lista = [];
  for (const m of MODELOS.filter((x) => codigos.has(x.codigo))) {
    const { conteudo, atualizadoEm, atualizadoPor } = await lerModelo(m);
    const c = contagens.find((x) => x.modelo === m.codigo);
    lista.push({
      ...resumoAuditoria(m), controle: conteudo.controle, atualizadoEm, atualizadoPor,
      rascunhos: Number(c?.rascunhos ?? 0), emitidos: Number(c?.emitidos ?? 0),
    });
  }
  return lista;
}

export async function obterModeloRelatorio(usuario, codigo) {
  const modeloAud = await exigirModelo(usuario, codigo);
  const { conteudo, atualizadoEm, atualizadoPor } = await lerModelo(modeloAud);
  return {
    modelo: resumoAuditoria(modeloAud), conteudo, atualizadoEm, atualizadoPor,
    estrutura: ESTRUTURA, variaveis: VARIAVEIS, papeis: PAPEIS_ASSINATURA, situacoes: SITUACOES_NC, prazos: PRAZOS,
    itens: itensDoModelo(modeloAud),
    podeEditar: ehMaster(usuario),
  };
}

/** Master only (checked by the route). */
export async function salvarModeloRelatorio(usuario, codigo, { conteudo, novaVersao, alteracoes } = {}) {
  const modeloAud = await exigirModelo(usuario, codigo);
  const atual = (await lerModelo(modeloAud)).conteudo;
  const novo = aplicarEdicaoDoModelo(atual, conteudo, {
    novaVersao: novaVersao === true, alteracoes, usuario: nomeDe(usuario), hoje: hojeISO(),
    chavesValidas: new Set(itensDoModelo(modeloAud).map((i) => i.chave)),
  });
  await executar('UPDATE auditoria_relatorio_modelos SET conteudo = ?, atualizado_por = ? WHERE modelo = ?',
    [JSON.stringify(novo), usuario.id, codigo]);
  return obterModeloRelatorio(usuario, codigo);
}

// --- Data of a period ------------------------------------------------------

/**
 * Concluded audits of a template in [inicio, fim] made under the report's
 * núcleo (modeloAud.nucleo; older audits, with no núcleo, count as the
 * template's own), consolidated, and its auditors.
 */
async function dadosDoPeriodo(modeloAud, inicio, fim) {
  const intervalo = intervaloLivre(inicio, fim);
  const padrao = MODELOS.find((m) => m.codigo === modeloAud.codigo)?.nucleo ?? modeloAud.nucleo;
  const concluidas = await consultar(
    `SELECT a.id, a.data_referencia, a.campos, a.respostas, COALESCE(u.nome, u.usuario) AS autor
     FROM auditorias a LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.modelo = ? AND a.status = 'concluida' AND a.data_referencia BETWEEN ? AND ?
       AND COALESCE(a.nucleo, ?) = ?`,
    [modeloAud.codigo, intervalo.inicio, intervalo.fim, padrao, modeloAud.nucleo]
  );
  const consolidado = consolidarPeriodo(
    modeloAud,
    concluidas.map((a) => ({ ...a, campos: json(a.campos), respostas: json(a.respostas) })),
    intervalo
  );
  const auditores = [...new Set(consolidado.auditorias.map((a) => a.auditor).filter(Boolean))];
  const fotos = await fotosDoPeriodo(modeloAud.codigo, intervalo.inicio, intervalo.fim, modeloAud.nucleo);
  return { intervalo, consolidado, auditores, fotos };
}

/** A report built from a template not saved yet ("Ver exemplo" in the template editor). */
export async function previaModeloRelatorio(usuario, codigo, { conteudo, inicio, fim } = {}) {
  const padrao = await exigirModelo(usuario, codigo);
  const modeloAud = comNucleo(padrao, await nucleoDoAutor(usuario, padrao));
  const atual = (await lerModelo(modeloAud)).conteudo;
  const hoje = hojeISO();
  const modeloRel = conteudo ? aplicarEdicaoDoModelo(atual, conteudo, { hoje }) : atual;
  const dados = await dadosDoPeriodo(modeloAud, inicio || `${hoje.slice(0, 7)}-01`, fim || hoje);
  return { conteudo: montarRelatorio({ modeloRel, modeloAud, unidade: unidadeDoServidor(), ...dados }), status: 'rascunho', numero: null, ano: null };
}

// --- Reports ---------------------------------------------------------------

const CAMPOS = `r.id, r.modelo, r.nucleo, r.status, r.numero, r.ano, r.inicio, r.fim, r.usuario_id, r.revisor_id, r.revisao, r.criado_em, r.atualizado_em,
  r.emitido_em, COALESCE(u.nome, u.usuario) AS autor, COALESCE(e.nome, e.usuario) AS emitido_por_nome,
  COALESCE(v.nome, v.usuario) AS revisor_nome`;
const JUNCOES = `FROM auditoria_relatorios r
  LEFT JOIN usuarios u ON u.id = r.usuario_id
  LEFT JOIN usuarios e ON e.id = r.emitido_por
  LEFT JOIN usuarios v ON v.id = r.revisor_id`;

const ESCREVEM = new Set(['master', 'auditor']);
const CAMPOS_PESSOA = 'u.id, u.usuario, u.nome, u.cargo, u.conselho, u.conselho_numero, u.conselho_uf';

/** How a person comes out in a signature block: name, position and council registration. */
const pessoa = (u) => (u ? { id: u.id, nome: u.nome || u.usuario, cargo: rotuloCargo(u.cargo) ?? '', registro: registroDoConselho(u) ?? '' } : null);
const pessoaDaSessao = (usuario) => ({ id: usuario.id, nome: nomeDe(usuario), cargo: usuario.cargoNome ?? '', registro: usuario.registro ?? '' });

/** Active reviewers of a template (the author picks one for each report). */
async function revisoresDoModelo(codigo) {
  const linhas = await consultar(
    `SELECT ${CAMPOS_PESSOA} FROM auditoria_responsaveis r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.modelo = ? AND r.funcao = 'revisor' AND u.ativo = 1 ORDER BY COALESCE(u.nome, u.usuario)`,
    [codigo]
  );
  return linhas.map(pessoa);
}

/** Active directors (they approve every report). */
async function aprovadoresAtivos() {
  const linhas = await consultar(`SELECT ${CAMPOS_PESSOA} FROM usuarios u WHERE u.aprova_auditorias = 1 AND u.ativo = 1 ORDER BY COALESCE(u.nome, u.usuario)`);
  return linhas.map(pessoa);
}

async function pessoasPorId(ids) {
  const lista = [...new Set(ids.filter(Boolean))];
  if (!lista.length) return new Map();
  const linhas = await consultar(`SELECT ${CAMPOS_PESSOA} FROM usuarios u WHERE u.id IN (?)`, [lista]);
  return new Map(linhas.map((u) => [u.id, pessoa(u)]));
}

const assinaturasDe = (id) => consultar(
  `SELECT papel, usuario_id, nome, cargo, registro, assinado_em, hash_conteudo
   FROM auditoria_relatorio_assinaturas WHERE relatorio_id = ? ORDER BY assinado_em, id`,
  [id]
);

const tramitesDe = (id) => consultar(
  'SELECT acao, nome, motivo, criado_em FROM auditoria_relatorio_tramites WHERE relatorio_id = ? ORDER BY criado_em, id',
  [id]
);

/**
 * Reports the user can see: drafts only to the template's auditors (and the
 * master); reviewers and directors see them once the author signs.
 * `minhaAssinatura` is the review or approval waiting for this user.
 */
export async function listarRelatorios(usuario, { modelo } = {}) {
  const funcoes = await funcoesDoUsuario(usuario);
  let codigos = [...funcoes.keys()];
  if (modelo) codigos = codigos.filter((c) => c === modelo);
  if (!codigos.length) return [];
  const linhas = await consultar(
    `SELECT ${CAMPOS}, JSON_UNQUOTE(JSON_EXTRACT(r.conteudo, '$.periodo.texto')) AS periodo_texto,
       JSON_EXTRACT(r.conteudo, '$.resumo.quantidade') AS quantidade,
       JSON_EXTRACT(r.conteudo, '$.resumo.conformidade') AS conformidade
     ${JUNCOES} WHERE r.modelo IN (?) ORDER BY r.fim DESC, r.id DESC LIMIT 300`,
    [codigos]
  );
  const visiveis = linhas.filter((l) => l.status !== 'rascunho' || ESCREVEM.has(funcoes.get(l.modelo)));
  const ids = visiveis.filter((l) => l.status !== 'rascunho').map((l) => l.id);
  const assinaturas = ids.length
    ? await consultar('SELECT relatorio_id, papel, usuario_id FROM auditoria_relatorio_assinaturas WHERE relatorio_id IN (?)', [ids])
    : [];
  const numero = (v) => (v == null || v === 'null' ? null : Number(v));
  return visiveis.map((l) => {
    const papel = papelParaAssinar({
      status: l.status, usuarioId: usuario.id, escreve: ESCREVEM.has(funcoes.get(l.modelo)), aprova: usuario.aprovaAuditorias,
      revisorId: l.revisor_id, assinaturas: assinaturas.filter((a) => a.relatorio_id === l.id),
    });
    return {
      ...l,
      setor: MODELOS.find((x) => x.codigo === l.modelo)?.setor ?? l.modelo,
      nucleo: l.nucleo ?? MODELOS.find((x) => x.codigo === l.modelo)?.nucleo ?? null,
      // Two templates can share a sector (CME: SCIRAS checklist and the daily one): the title tells them apart.
      titulo: MODELOS.find((x) => x.codigo === l.modelo)?.titulo ?? null,
      etapa: rotuloDaEtapa(l.status),
      minhaAssinatura: papel === 'revisao' || papel === 'aprovacao' ? papel : null,
      quantidade: numero(l.quantidade),
      conformidade: numero(l.conformidade),
    };
  });
}

/** How many reports wait for this user's review or approval (menu counter). */
export async function contarParaAssinar(usuario) {
  return (await listarRelatorios(usuario)).filter((r) => r.minhaAssinatura).length;
}

async function linhaDoRelatorio(id) {
  const linha = await primeiro(`SELECT ${CAMPOS}, r.conteudo ${JUNCOES} WHERE r.id = ?`, [id]);
  if (!linha) throw erroHttp(404, 'Relatório não encontrado');
  return { ...linha, conteudo: json(linha.conteudo) };
}

/** The report, the user's role in it and its signature blocks as they print. */
async function contextoDoRelatorio(usuario, id) {
  const linha = await linhaDoRelatorio(id);
  const acesso = await acessoAoModelo(usuario, linha.modelo);
  const { funcao, escreve } = acesso;
  const modeloAud = comNucleo(acesso.modelo, linha.nucleo);
  if (linha.status === 'rascunho' && !escreve) {
    throw erroHttp(403, 'Este relatório ainda está em elaboração: ele aparece para você quando o autor assinar e enviar.');
  }
  const assinaturas = await assinaturasDe(id);
  const papel = papelParaAssinar({
    status: linha.status, usuarioId: usuario.id, escreve, aprova: usuario.aprovaAuditorias, revisorId: linha.revisor_id, assinaturas,
  });
  return { linha, modeloAud, funcao, escreve, assinaturas, papel };
}

export async function obterRelatorio(usuario, id) {
  const { linha, modeloAud, funcao, escreve, assinaturas, papel } = await contextoDoRelatorio(usuario, id);
  const rascunho = linha.status === 'rascunho';
  const [revisores, aprovadores, pessoas, tramites] = await Promise.all([
    rascunho ? revisoresDoModelo(linha.modelo) : [],
    aprovadoresAtivos(),
    pessoasPorId([linha.usuario_id, linha.revisor_id]),
    tramitesDe(id),
  ]);
  const blocos = blocosDeAssinatura({
    assinaturas,
    hash: hashDoConteudo(linha.conteudo),
    previstos: {
      elaboracao: pessoas.get(linha.usuario_id) ?? null,
      revisao: pessoas.get(linha.revisor_id) ?? null,
      aprovacao: aprovadores.length === 1 ? aprovadores[0] : null,
    },
  });
  return {
    ...linha,
    conteudo: { ...linha.conteudo, assinaturas: blocos },
    modelo: resumoAuditoria(modeloAud),
    situacoes: SITUACOES_NC,
    prazos: PRAZOS,
    papeis: PAPEIS_ASSINATURA,
    etapas: ETAPAS,
    etapa: rotuloDaEtapa(linha.status),
    funcao,
    pendencias: rascunho && escreve
      ? pendenciasDaElaboracao({ pendencias: pendenciasDoRelatorio(linha.conteudo), revisorId: linha.revisor_id, signatario: usuario })
      : [],
    revisores,
    aprovadores: aprovadores.map((a) => a.nome),
    tramites: tramites.map((t) => ({ ...t, rotulo: ACOES_TRAMITE[t.acao] ?? t.acao })),
    assinante: papel ? pessoaDaSessao(usuario) : null,
    podeEditar: rascunho && escreve,
    podeAssinar: papel,
    podeDevolver: papel === 'revisao' || papel === 'aprovacao',
    podeReabrir: ehMaster(usuario) && !rascunho,
    podeExcluir: ehMaster(usuario) || (rascunho && escreve && linha.usuario_id === usuario.id),
  };
}

export async function criarRelatorio(usuario, { modelo, inicio, fim, nucleo: escolhido } = {}) {
  const padrao = await exigirModelo(usuario, modelo);
  // Written under the núcleo the author acts in ({nucleo} in the texts), with
  // the audits of that núcleo only.
  const nucleo = await nucleoDoAutor(usuario, padrao, escolhido);
  const modeloAud = comNucleo(padrao, nucleo);
  const { conteudo: modeloRel } = await lerModelo(modeloAud);
  const dados = await dadosDoPeriodo(modeloAud, inicio, fim);
  const conteudo = montarRelatorio({ modeloRel, modeloAud, unidade: unidadeDoServidor(), ...dados });
  // With a single reviewer for the template, they are already chosen.
  const revisores = (await revisoresDoModelo(modeloAud.codigo)).filter((r) => r.id !== usuario.id);
  const r = await executar(
    'INSERT INTO auditoria_relatorios (modelo, nucleo, inicio, fim, conteudo, usuario_id, revisor_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [modeloAud.codigo, nucleo, dados.intervalo.inicio, dados.intervalo.fim, JSON.stringify(conteudo), usuario.id,
      revisores.length === 1 ? revisores[0].id : null]
  );
  return obterRelatorio(usuario, r.insertId);
}

async function exigirRascunho(usuario, id) {
  const linha = await linhaDoRelatorio(id);
  const modeloAud = comNucleo(await exigirModelo(usuario, linha.modelo), linha.nucleo);
  if (linha.status !== 'rascunho') {
    throw erroHttp(409, 'Relatório assinado e enviado: o texto não muda mais. Se precisar corrigir, o revisor ou o diretor devolve, ou o master reabre.');
  }
  return { linha, modeloAud };
}

/**
 * Saves a draft. `revisao` is the revision the screen loaded: if someone else
 * saved in between, nothing is written and the person is told to reload,
 * instead of one silently overwriting the other.
 */
export async function salvarRelatorio(usuario, id, conteudo, revisao) {
  const { linha } = await exigirRascunho(usuario, id);
  const novo = aplicarEdicaoDoRelatorio(linha.conteudo, conteudo);
  const conferir = revisao != null && revisao !== '';
  const r = await executar(
    `UPDATE auditoria_relatorios SET conteudo = ?, revisao = revisao + 1 WHERE id = ? AND status = 'rascunho'${conferir ? ' AND revisao = ?' : ''}`,
    conferir ? [JSON.stringify(novo), id, Number(revisao)] : [JSON.stringify(novo), id]
  );
  if (!r.affectedRows) {
    throw erroHttp(409, 'Outra pessoa salvou este relatório enquanto você editava. Recarregue a página para ver a versão atual (o que você escreveu depois disso não foi salvo).');
  }
  return obterRelatorio(usuario, id);
}

/** Who will review a draft: one of the template's active reviewers (null clears it). */
export async function definirRevisor(usuario, id, revisorId) {
  const { linha } = await exigirRascunho(usuario, id);
  let valor = null;
  if (revisorId != null && revisorId !== '') {
    valor = Number(revisorId);
    if (!(await revisoresDoModelo(linha.modelo)).some((r) => r.id === valor)) {
      throw new ErroValidacao('Escolha um dos revisores desta auditoria (o master define quem revisa, em Responsáveis)');
    }
  }
  await executar('UPDATE auditoria_relatorios SET revisor_id = ? WHERE id = ?', [valor, id]);
  return obterRelatorio(usuario, id);
}

/**
 * Brings a draft up to date with audits concluded after it was created:
 * the numbers of the period are recomputed and findings not in the report
 * yet are added at the end. Texts already edited are kept.
 */
export async function atualizarDadosDoRelatorio(usuario, id) {
  const { linha, modeloAud } = await exigirRascunho(usuario, id);
  const dados = await dadosDoPeriodo(modeloAud, linha.inicio, linha.fim);
  const { consolidado } = dados;
  const { conteudo: modeloRel } = await lerModelo(modeloAud);
  const variaveis = variaveisDoRelatorio({ modeloAud, unidade: unidadeDoServidor(), ...dados });
  const conteudo = linha.conteudo;
  const presentes = new Set(conteudo.analise.ncs.map((n) => n.chave).filter(Boolean));
  const novas = naoConformidadesDoPeriodo(modeloAud, consolidado, {
    avaliador: conteudo.avaliador ?? '', achados: modeloRel.achados ?? {}, sub: (t) => substituir(t, variaveis),
  }).filter((n) => !presentes.has(n.chave));
  // New photos go under their finding or to the photographic record; photos
  // taken out of the draft stay out.
  const jaVistas = new Set([...fotosDoRelatorio(conteudo), ...(conteudo.fotosRetiradas ?? [])]);
  const { ncs, registros } = distribuirFotos(modeloAud, [...conteudo.analise.ncs, ...novas], dados.fotos, jaVistas);
  const atualizado = {
    ...conteudo,
    resumo: resumoDoConsolidado(consolidado),
    analise: { ...conteudo.analise, ncs },
    registros: [...(conteudo.registros ?? []), ...registros],
  };
  await executar('UPDATE auditoria_relatorios SET conteudo = ?, revisao = revisao + 1 WHERE id = ?', [JSON.stringify(atualizado), id]);
  const fotosNovas = fotosDoRelatorio(atualizado).length - fotosDoRelatorio(conteudo).length;
  return { ...(await obterRelatorio(usuario, id)), adicionadas: novas.length, fotosNovas };
}

/** The password typed to sign, under the same lockout rules as the login. Never 401: that would end the session. */
async function conferirSenha(usuario, senha) {
  if (!senha) throw new ErroValidacao('Digite sua senha para assinar');
  const minutos = minutosBloqueado(usuario.usuario);
  if (minutos) throw erroHttp(429, `Muitas tentativas de senha. Tente novamente em ${minutos} min.`);
  const u = await primeiro('SELECT senha_hash FROM usuarios WHERE id = ? AND ativo = 1', [usuario.id]);
  if (!u || !(await verificarSenha(String(senha), u.senha_hash))) {
    registrarFalha(usuario.usuario);
    throw erroHttp(400, 'Senha incorreta');
  }
  registrarSucesso(usuario.usuario);
}

/** The row locked for a change of stage; fails if someone moved it meanwhile. */
async function travarEtapa(conn, id, statusEsperado) {
  const [[atual]] = await conn.query('SELECT status, numero, ano, conteudo FROM auditoria_relatorios WHERE id = ? FOR UPDATE', [id]);
  if (!atual || atual.status !== statusEsperado) throw erroHttp(409, 'O relatório mudou de etapa enquanto isso. Abra-o de novo.');
  return atual;
}

const registrarTramite = (conn, id, acao, usuario, motivo = null) => conn.query(
  'INSERT INTO auditoria_relatorio_tramites (relatorio_id, acao, usuario_id, nome, motivo) VALUES (?, ?, ?, ?, ?)',
  [id, acao, usuario.id, nomeDe(usuario).slice(0, 120), motivo]
);

/**
 * Electronic signature of the stage the report is in, by the person due to
 * give it, with the password confirmed. The author's signature emits it:
 * next number of the template in the year (kept on a report sent back or
 * reopened) and the text is locked from then on.
 */
export async function assinarRelatorio(usuario, id, { senha } = {}, ip = null) {
  const { linha, papel } = await contextoDoRelatorio(usuario, id);
  if (!papel) throw erroHttp(409, 'Não há assinatura sua pendente neste relatório');
  await conferirSenha(usuario, senha);
  if (papel === 'elaboracao') {
    const faltas = pendenciasDaElaboracao({ pendencias: pendenciasDoRelatorio(linha.conteudo), revisorId: linha.revisor_id, signatario: usuario });
    if (faltas.length) throw new ErroValidacao(faltas);
    if (!(await revisoresDoModelo(linha.modelo)).some((r) => r.id === linha.revisor_id)) {
      throw new ErroValidacao('O revisor escolhido não revisa mais esta auditoria: escolha outro em Assinaturas');
    }
  }
  const eu = pessoaDaSessao(usuario);
  await transacao(async (conn) => {
    const atual = await travarEtapa(conn, id, linha.status);
    let { numero, ano } = atual;
    if (papel === 'elaboracao' && !numero) {
      ano = Number(hojeISO().slice(0, 4));
      const [[{ ultimo }]] = await conn.query(
        'SELECT COALESCE(MAX(numero), 0) AS ultimo FROM auditoria_relatorios WHERE modelo = ? AND ano = ? FOR UPDATE',
        [linha.modelo, ano]
      );
      numero = Number(ultimo) + 1;
    }
    await conn.query(
      `INSERT INTO auditoria_relatorio_assinaturas (relatorio_id, papel, usuario_id, nome, cargo, registro, assinado_em, ip, hash_conteudo)
       VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?)`,
      [id, papel, usuario.id, eu.nome.slice(0, 120), eu.cargo || null, eu.registro || null, ip ? String(ip).slice(0, 45) : null,
        hashDoConteudo(json(atual.conteudo))]
    );
    if (papel === 'elaboracao') {
      await conn.query(
        'UPDATE auditoria_relatorios SET status = ?, numero = ?, ano = ?, emitido_por = ?, emitido_em = NOW() WHERE id = ?',
        [STATUS_APOS[papel], numero, ano, usuario.id, id]
      );
    } else {
      await conn.query('UPDATE auditoria_relatorios SET status = ? WHERE id = ?', [STATUS_APOS[papel], id]);
    }
    await registrarTramite(conn, id, `assinou_${papel}`, usuario);
  });
  return obterRelatorio(usuario, id);
}

/** Back to the draft, signatures dropped and number kept (sent back or reopened). */
async function voltarAoRascunho(usuario, id, statusAtual, acao, motivo) {
  await transacao(async (conn) => {
    await travarEtapa(conn, id, statusAtual);
    await conn.query('DELETE FROM auditoria_relatorio_assinaturas WHERE relatorio_id = ?', [id]);
    await conn.query("UPDATE auditoria_relatorios SET status = 'rascunho', emitido_por = NULL, emitido_em = NULL WHERE id = ?", [id]);
    await registrarTramite(conn, id, acao, usuario, motivo);
  });
}

const motivoDe = (bruto, obrigatorio) => {
  const motivo = String(bruto ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (obrigatorio && motivo.length < 5) throw new ErroValidacao('Escreva o motivo da devolução (o que o autor precisa corrigir)');
  return motivo || null;
};

/** The reviewer (or the director) sends the report back to the author, with the reason. */
export async function devolverRelatorio(usuario, id, { motivo } = {}) {
  const { linha, papel } = await contextoDoRelatorio(usuario, id);
  if (papel !== 'revisao' && papel !== 'aprovacao') throw erroHttp(409, 'Só quem deve revisar ou aprovar este relatório agora pode devolvê-lo');
  await voltarAoRascunho(usuario, id, linha.status, 'devolveu', motivoDe(motivo, true));
  // Back to draft, the report is only seen by its authors again: no full report for whoever sent it back.
  return { id, status: 'rascunho', devolvido: true };
}

/** Master only (checked by the route): back to draft, keeping its number; the signatures are dropped. */
export async function reabrirRelatorio(usuario, id, { motivo } = {}) {
  const linha = await linhaDoRelatorio(id);
  await acessoAoModelo(usuario, linha.modelo);
  if (linha.status === 'rascunho') throw erroHttp(409, 'Este relatório ainda está em rascunho');
  await voltarAoRascunho(usuario, id, linha.status, 'reabriu', motivoDe(motivo, false));
  return obterRelatorio(usuario, id);
}

export async function removerRelatorio(usuario, id) {
  const r = await obterRelatorio(usuario, id);
  if (!r.podeExcluir) {
    throw erroHttp(403, r.status !== 'rascunho'
      ? 'Relatório assinado: só o master pode excluir'
      : 'Só quem criou o rascunho (ou o master) pode excluí-lo');
  }
  await executar('DELETE FROM auditoria_relatorios WHERE id = ?', [id]);
}

const numeroDoRelatorio = (r) => (r.numero ? `${String(r.numero).padStart(3, '0')}/${r.ano}` : null);

/** The report as a Word file (editable, as the Norma Zero asks documents to be sent to the Quality sector). */
export async function docxDoRelatorio(usuario, id) {
  const r = await obterRelatorio(usuario, id);
  const timbrado = await lerTimbrado();
  const imagens = await imagensPorIds(fotosDoRelatorio(r.conteudo));
  const conteudo = await gerarDocx({ ...r.conteudo, numero: numeroDoRelatorio(r), rascunho: r.status === 'rascunho' }, { timbrado, imagens });
  // The template code, not the sector name: two templates of the same sector must not give files with the same name.
  const setor = r.modelo.codigo;
  const sufixo = r.numero ? `${String(r.numero).padStart(3, '0')}-${r.ano}` : `rascunho-${r.id}`;
  return {
    nome: `relatorio-auditoria-${setor}-${sufixo}.docx`,
    tipo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    conteudo,
  };
}

// --- Letterhead ------------------------------------------------------------

export { dimensoesDaImagem } from '../lib/imagem.js';

export const LIMITE_TIMBRADO = 2 * 1024 * 1024;

async function lerTimbrado() {
  const t = await primeiro('SELECT tipo, imagem, largura, altura, atualizado_em FROM auditoria_timbrado WHERE id = 1');
  return t ? { ...t, imagem: Buffer.from(t.imagem) } : null;
}

export async function obterTimbrado() {
  const t = await lerTimbrado();
  if (!t) throw erroHttp(404, 'Nenhum timbrado cadastrado');
  return t;
}

export async function infoTimbrado() {
  const t = await primeiro('SELECT largura, altura, atualizado_em FROM auditoria_timbrado WHERE id = 1');
  return t ? { existe: true, largura: t.largura, altura: t.altura, atualizadoEm: t.atualizado_em } : { existe: false };
}

/** Master only (checked by the route). */
export async function salvarTimbrado(usuario, arquivo) {
  if (!arquivo?.buffer?.length) throw new ErroValidacao('Envie a imagem do timbrado (PNG ou JPG)');
  if (arquivo.buffer.length > LIMITE_TIMBRADO) throw new ErroValidacao('A imagem do timbrado deve ter até 2 MB');
  const d = dimensoesDaImagem(arquivo.buffer);
  if (!d || !d.largura || !d.altura) throw new ErroValidacao('O timbrado deve ser uma imagem PNG ou JPG');
  await executar(
    `INSERT INTO auditoria_timbrado (id, tipo, imagem, largura, altura, atualizado_por) VALUES (1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE tipo = VALUES(tipo), imagem = VALUES(imagem), largura = VALUES(largura),
       altura = VALUES(altura), atualizado_por = VALUES(atualizado_por)`,
    [d.tipo, arquivo.buffer, Math.min(d.largura, 65535), Math.min(d.altura, 65535), usuario.id]
  );
  return infoTimbrado();
}

export async function removerTimbrado() {
  await executar('DELETE FROM auditoria_timbrado WHERE id = 1');
}
