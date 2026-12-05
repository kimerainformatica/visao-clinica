import crypto from 'node:crypto';
import { promisify } from 'node:util';

const KEYLEN = 64;
// Asynchronous scrypt runs in libuv's thread pool: a login or a signature
// does not stop the server from answering everyone else meanwhile.
const scrypt = promisify(crypto.scrypt);

export async function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(String(senha), salt, KEYLEN)).toString('hex');
  return `${salt}:${hash}`;
}

// Compared against when the login does not exist, so the answer takes the same time.
const HASH_FICTICIO = `${'0'.repeat(32)}:${'0'.repeat(KEYLEN * 2)}`;

export async function verificarSenha(senha, senhaHashArmazenada) {
  const [salt, hashArmazenado] = (senhaHashArmazenada || HASH_FICTICIO).split(':');
  if (!salt || !hashArmazenado) return false;
  const hashCalculado = await scrypt(String(senha ?? ''), salt, KEYLEN);
  const bufferArmazenado = Buffer.from(hashArmazenado, 'hex');
  if (bufferArmazenado.length !== hashCalculado.length) return false;
  return crypto.timingSafeEqual(hashCalculado, bufferArmazenado) && Boolean(senhaHashArmazenada);
}

export function gerarTokenSessao() {
  return crypto.randomBytes(32).toString('hex');
}
