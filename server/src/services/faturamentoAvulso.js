// Export-only files ("exportação avulsa"): a SISREG agendamentos file — e.g.
// another unit's — read only to extract it with the same filters and layouts
// as a stored competência. Nothing is written to the database or to disk: the
// parsed file stays in this process's memory, tied to the user who sent it,
// and is dropped when they discard it, after a while unused, or on restart.
// It never replaces the unit's own competência.
import { randomUUID } from 'node:crypto';
import { fonteDaLeitura, resumoDaLeitura, exportarDe } from './faturamento.js';
import { ErroValidacao } from '../lib/erros.js';

export const VALIDADE_MS = 30 * 60 * 1000;
/** Files kept at once (each one can hold tens of thousands of rows). */
const MAXIMO = 6;
/** Files kept per user; a new one beyond this drops their oldest. */
const MAXIMO_POR_USUARIO = 2;
const LIMITE_UNIDADE = 120;
const RE_TOKEN = /^[0-9a-f-]{36}$/;

const abertos = new Map(); // token → { usuarioId, fonte, resumo, usadoEm }

function erroHttp(status, mensagem) {
  const e = new Error(mensagem);
  e.status = status;
  return e;
}

function limparVencidos(agora = Date.now()) {
  for (const [token, a] of abertos) if (agora - a.usadoEm > VALIDADE_MS) abertos.delete(token);
}

// Sweep even when nobody comes back to the page.
setInterval(() => limparVencidos(), 5 * 60 * 1000).unref();

function visao(token, a) {
  return {
    token, arquivo: a.fonte.arquivo.arquivo, unidade: a.fonte.unidade,
    expiraEm: new Date(a.usadoEm + VALIDADE_MS).toISOString(), ...a.resumo,
  };
}

const maisAntigoPrimeiro = (x, y) => x[1].usadoEm - y[1].usadoEm;

/**
 * Keeps a parsed file for extraction only. `unidade` is the name typed by the
 * user (the file does not carry the executing unit); it goes on the sheets.
 */
export function abrirAvulso(leitura, { arquivo, unidade, usuarioId }) {
  limparVencidos();
  const nomeUnidade = String(unidade ?? '').trim().replace(/\s+/g, ' ').slice(0, LIMITE_UNIDADE);
  if (!nomeUnidade) throw new ErroValidacao('Informe de qual unidade é o arquivo (sai no cabeçalho da planilha)');

  const meus = [...abertos.entries()].filter(([, a]) => a.usuarioId === usuarioId).sort(maisAntigoPrimeiro);
  while (meus.length >= MAXIMO_POR_USUARIO) abertos.delete(meus.shift()[0]);
  while (abertos.size >= MAXIMO) abertos.delete([...abertos.entries()].sort(maisAntigoPrimeiro)[0][0]);

  const token = randomUUID();
  const a = {
    usuarioId,
    fonte: fonteDaLeitura(leitura, { id: token, arquivo, unidade: { nome: nomeUnidade, descricao: null } }),
    resumo: resumoDaLeitura(leitura),
    usadoEm: Date.now(),
  };
  abertos.set(token, a);
  return visao(token, a);
}

function obter(token, usuarioId) {
  limparVencidos();
  const a = RE_TOKEN.test(String(token)) ? abertos.get(token) : null;
  if (!a) throw erroHttp(404, 'O arquivo avulso não está mais disponível (descartado ou tempo esgotado). Envie o arquivo de novo.');
  if (a.usuarioId !== usuarioId) throw erroHttp(403, 'Este arquivo avulso foi enviado por outro usuário');
  a.usadoEm = Date.now();
  return a;
}

export function consultarAvulso(token, usuarioId) {
  return visao(token, obter(token, usuarioId));
}

export async function exportarAvulso(token, usuarioId, opcoes) {
  return exportarDe(obter(token, usuarioId).fonte, opcoes);
}

/** Drops the file now. Unknown or expired tokens are fine (already gone). */
export function descartarAvulso(token, usuarioId) {
  const a = abertos.get(token);
  if (a && a.usuarioId === usuarioId) abertos.delete(token);
}

/** Tests only: how many files are in memory. */
export const quantosAbertos = () => abertos.size;
