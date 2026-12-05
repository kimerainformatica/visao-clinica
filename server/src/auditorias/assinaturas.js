// Electronic signatures of a report document, as in the Planner de Ofícios:
// each person confirms their password at the moment of signing and the block
// prints a stamp ("Documento assinado eletronicamente por…") in place of the
// line for a hand signature. Who signs what is set by the master:
//   elaboração — an auditor of the template (or the master) who wrote it;
//   revisão    — the reviewer the author chose among the template's reviewers;
//   aprovação  — any director (users marked to approve audit reports).
// Flow (the status column of auditoria_relatorios):
//   rascunho --author signs--> emitido (number given; content locked)
//   emitido  --reviewer signs--> revisado
//   revisado --director signs--> aprovado
// The reviewer or the director may send it back to the author with a reason
// (back to draft, signatures dropped, number kept); only the master reopens.
// The same person never signs two roles of one report.
import crypto from 'node:crypto';
import { PAPEIS_ASSINATURA } from './relatorioModelo.js';

export const ETAPAS = [
  { status: 'rascunho', rotulo: 'Rascunho', aguarda: 'elaboracao' },
  { status: 'emitido', rotulo: 'Aguardando revisão', aguarda: 'revisao' },
  { status: 'revisado', rotulo: 'Aguardando aprovação', aguarda: 'aprovacao' },
  { status: 'aprovado', rotulo: 'Aprovado', aguarda: null },
];

/** Status a report goes to once each signature is given. */
export const STATUS_APOS = { elaboracao: 'emitido', revisao: 'revisado', aprovacao: 'aprovado' };

export const ACOES_TRAMITE = {
  assinou_elaboracao: 'Assinou a elaboração e enviou para revisão',
  assinou_revisao: 'Assinou a revisão e enviou para aprovação',
  assinou_aprovacao: 'Assinou a aprovação',
  devolveu: 'Devolveu ao autor para correção',
  reabriu: 'Reabriu o relatório (master)',
};

const etapa = (status) => ETAPAS.find((e) => e.status === status) ?? ETAPAS[0];
export const rotuloDaEtapa = (status) => etapa(status).rotulo;
export const papelAguardado = (status) => etapa(status).aguarda;

/**
 * The signature this user may give now, or null.
 * escreve: auditor of the template or master; aprova: director;
 * assinaturas: rows already given ({ papel, usuario_id }).
 */
export function papelParaAssinar({ status, usuarioId, escreve = false, aprova = false, revisorId = null, assinaturas = [] }) {
  const de = (papel) => assinaturas.find((a) => a.papel === papel)?.usuario_id ?? null;
  switch (papelAguardado(status)) {
    case 'elaboracao':
      return escreve ? 'elaboracao' : null;
    case 'revisao':
      return revisorId != null && usuarioId === revisorId && de('elaboracao') !== usuarioId ? 'revisao' : null;
    case 'aprovacao':
      return aprova && de('elaboracao') !== usuarioId && de('revisao') !== usuarioId ? 'aprovacao' : null;
    default:
      return null;
  }
}

/** What is missing for `signatario` ({ id, cargo }) to sign the elaboration of a draft. */
export function pendenciasDaElaboracao({ pendencias = [], revisorId = null, signatario = null }) {
  const faltas = [...pendencias];
  if (!revisorId) faltas.push('Escolha quem vai revisar o relatório (em Assinaturas)');
  else if (signatario && revisorId === signatario.id) faltas.push('Quem elabora não revisa o próprio relatório: escolha outro revisor');
  if (signatario && !signatario.cargo) faltas.push('Seu cargo não está cadastrado: peça ao master para incluí-lo em Usuários (ele sai no bloco de assinatura)');
  return faltas;
}

/** JSON with sorted keys, so the same content always gives the same hash. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** SHA-256 of a report's content, kept with each signature to show it was not changed afterwards. */
export function hashDoConteudo(conteudo) {
  return crypto.createHash('sha256').update(canonico(conteudo)).digest('hex');
}

/**
 * The three blocks printed at the end of the document. A signed block
 * carries the signer as recorded at signing (name, position, council
 * registration, date); an unsigned one shows who is expected to sign.
 * previstos: { elaboracao, revisao, aprovacao } → { nome, cargo, registro } | null.
 */
export function blocosDeAssinatura({ assinaturas = [], previstos = {}, hash = null }) {
  return PAPEIS_ASSINATURA.map((p) => {
    const a = assinaturas.find((x) => x.papel === p.id);
    if (a) {
      return {
        papel: p.id, nome: a.nome, cargo: a.cargo ?? '', registro: a.registro ?? '', assinadoEm: a.assinado_em,
        confere: !hash || !a.hash_conteudo || a.hash_conteudo === hash,
      };
    }
    const q = previstos[p.id];
    return { papel: p.id, nome: q?.nome ?? '', cargo: q?.cargo ?? '', registro: q?.registro ?? '', assinadoEm: null };
  });
}

/** "dd/mm/aaaa" and "hh:mm" of a DATETIME string ("2026-12-03 14:05:00"). */
export function dataHoraDaAssinatura(valor) {
  const [data = '', hora = ''] = String(valor ?? '').split(/[ T]/);
  const [a, m, d] = data.split('-');
  return { data: d && m && a ? `${d}/${m}/${a}` : '', hora: hora.slice(0, 5) };
}

/** The stamp of a signed block, split so the name can be bold. */
export function partesDoCarimbo(bloco) {
  const { data, hora } = dataHoraDaAssinatura(bloco.assinadoEm);
  const quem = [bloco.cargo, bloco.registro].filter(Boolean).map((x) => `, ${x}`).join('');
  return {
    antes: 'Documento assinado eletronicamente por ',
    nome: bloco.nome,
    depois: `${quem}, em ${data}, às ${hora}.`,
  };
}
