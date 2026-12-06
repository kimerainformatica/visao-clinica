// Rules that decide which module (Visão Clínica, Faturamento Clínico or
// Auditorias) the interface shows. Pure functions, kept apart from the
// components so they can be checked without a browser.

export const MODULOS = ['clinica', 'faturamento', 'auditorias'];

const ROTAS_CLINICA = ['/e/', '/verificacoes', '/importar', '/analise-critica', '/configuracoes'];

const dentro = (caminho, base) => caminho === base || caminho.startsWith(`${base}/`);

/** Module a path belongs to; null for the shared pages (Usuários, Minha conta) and the start page. */
export function moduloDaRota(caminho) {
  if (dentro(caminho, '/faturamento')) return 'faturamento';
  if (dentro(caminho, '/auditorias')) return 'auditorias';
  if (ROTAS_CLINICA.some((r) => caminho.startsWith(r))) return 'clinica';
  return null;
}

/**
 * Module to show. The path decides; on a shared page the last module used is
 * kept. Never returns a module the user is not enabled in.
 */
export function resolverModulo(modulos, caminho, ultimo) {
  const preferido = moduloDaRota(caminho) ?? ultimo;
  if (modulos.includes(preferido)) return preferido;
  return MODULOS.find((m) => modulos.includes(m)) ?? 'clinica';
}

/**
 * A server started before the module split answers without `modulos`. Treating
 * that as "no module" sent the master straight to a Faturamento the old server
 * does not have. Fall back to Visão Clínica (the only module the old server
 * has) and flag it so the app can ask for a restart.
 */
export function normalizarUsuario(u) {
  if (!u || Array.isArray(u.modulos)) return u;
  return { ...u, modulos: ['clinica'], servidorDesatualizado: true };
}
