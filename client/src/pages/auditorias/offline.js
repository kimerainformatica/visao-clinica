// Filling an audit without network. Every change made in the form is also kept
// in this device's browser storage as a "pendente" (only the fields and answers
// changed since the last save that reached the server). When the network comes
// back — or when the audit is opened again — the pendente is laid over the
// server's copy and sent. Keeping only the changed keys means changes made
// meanwhile on another device to *other* items are not overwritten.
//
// Without HTTPS the browser does not allow the app itself to load offline, so
// this covers an audit page already open (and navigation inside the loaded app,
// via the last copies saved here).

const PENDENTE = 'auditoria.pendente.';
const COPIA = 'auditoria.copia.';
const PAINEL = 'auditorias.painel';

export const pendenteVazio = () => ({ campos: {}, respostas: {} });

export function semAlteracoes(p) {
  return !p || (Object.keys(p.campos ?? {}).length === 0 && Object.keys(p.respostas ?? {}).length === 0);
}

export function contarAlteracoes(p) {
  return p ? Object.keys(p.campos ?? {}).length + Object.keys(p.respostas ?? {}).length : 0;
}

/** `b` wins over `a` key by key (b is newer). */
export function mesclarPendentes(a, b) {
  return {
    campos: { ...(a?.campos ?? {}), ...(b?.campos ?? {}) },
    respostas: { ...(a?.respostas ?? {}), ...(b?.respostas ?? {}) },
  };
}

/** The server's form with the device's pending changes on top. */
export function aplicarPendente(form, p) {
  return {
    campos: { ...form.campos, ...(p?.campos ?? {}) },
    respostas: { ...form.respostas, ...(p?.respostas ?? {}) },
  };
}

/** True when the request never reached the server (no network, server off). */
export const ehFalhaDeRede = (e) => e?.semRede === true;

function ler(chave) {
  try {
    const v = localStorage.getItem(chave);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

/** Returns false when the device refused to store (private mode, full storage). */
function gravar(chave, valor) {
  try {
    if (valor == null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
    return true;
  } catch {
    return false;
  }
}

export function lerPendente(id) {
  const p = ler(PENDENTE + id);
  return semAlteracoes(p) ? null : p;
}

export function gravarPendente(id, p) {
  return gravar(PENDENTE + id, semAlteracoes(p) ? null : { ...p, em: Date.now() });
}

export const lerCopia = (id) => ler(COPIA + id);
export const gravarCopia = (id, auditoria) => gravar(COPIA + id, auditoria);

/** Last panel data seen on this device, to show it while offline. */
export const lerPainel = () => ler(PAINEL);
export function gravarPainel(parcial) {
  const atual = ler(PAINEL) ?? { listas: {} };
  return gravar(PAINEL, { ...atual, ...parcial, listas: { ...atual.listas, ...(parcial.listas ?? {}) }, em: Date.now() });
}
