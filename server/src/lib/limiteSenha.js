// Brute-force guard for passwords, shared by the login and by the password
// confirmed to sign a document (the same rules apply to both, as in the
// Planner de Ofícios). In memory: fine for a single-process LAN app.
const LIMITE_TENTATIVAS = 5;
const BLOQUEIO_MINUTOS = 10;
const tentativas = new Map();

const chaveDe = (login) => String(login ?? '').trim().toLowerCase();

/** Minutes the login is still blocked, or 0. */
export function minutosBloqueado(login, agora = Date.now()) {
  const t = tentativas.get(chaveDe(login));
  return t?.bloqueadoAte && t.bloqueadoAte > agora ? Math.ceil((t.bloqueadoAte - agora) / 60000) : 0;
}

export function registrarFalha(login, agora = Date.now()) {
  const chave = chaveDe(login);
  const atual = tentativas.get(chave) ?? { count: 0 };
  atual.count += 1;
  if (atual.count >= LIMITE_TENTATIVAS) {
    atual.bloqueadoAte = agora + BLOQUEIO_MINUTOS * 60000;
    atual.count = 0;
  }
  tentativas.set(chave, atual);
}

export function registrarSucesso(login) {
  tentativas.delete(chaveDe(login));
}
