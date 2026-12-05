import { consultar, primeiro, modulosDoUsuario } from '../db.js';
import { rotuloCargo } from '../lib/cargos.js';
import { registroDoConselho, conselhoPendente } from '../lib/conselhos.js';
import { rota } from './errors.js';

export const NOME_COOKIE = 'kimera_sessao';
export const DURACAO_SESSAO_HORAS = 12;

/**
 * The user as the app sees them (req.usuario, login and /auth/me): position
 * and council registration go into signature blocks; aprovaAuditorias marks
 * a director who approves audit reports. conselhoPendente: the position
 * requires a council registration the user has not informed yet (the login
 * asks for it before anything else).
 */
export function perfilPublico(u) {
  return {
    id: u.id, usuario: u.usuario, nome: u.nome, papel: u.papel,
    cargo: u.cargo, cargoNome: rotuloCargo(u.cargo), registro: registroDoConselho(u),
    aprovaAuditorias: Number(u.aprova_auditorias) === 1, modulos: modulosDoUsuario(u),
    conselhoPendente: conselhoPendente(u),
  };
}

export function novaExpiracao() {
  return new Date(Date.now() + DURACAO_SESSAO_HORAS * 3600000);
}

/** Removes expired sessions; called on startup and after each login. */
export async function limparSessoesExpiradas() {
  const r = await consultar('DELETE FROM sessoes WHERE expira_em < NOW()');
  return r.affectedRows;
}

/** Valid session only: the routes of /api/auth (profile, password, registration). */
export const requireSessao = rota(async (req, res, next) => {
  const token = req.cookies?.[NOME_COOKIE];
  if (!token) return res.status(401).json({ erro: 'Não autenticado' });

  const sessao = await primeiro(
    `SELECT s.token, s.usuario_id, TIMESTAMPDIFF(SECOND, NOW(), s.expira_em) AS restante,
            u.id, u.usuario, u.nome, u.cargo, u.conselho, u.conselho_numero, u.conselho_uf, u.papel, u.ativo,
            u.acesso_clinica, u.acesso_faturamento, u.acesso_auditorias, u.aprova_auditorias
     FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ?`,
    [token]
  );
  if (!sessao || sessao.restante <= 0 || !sessao.ativo) {
    if (sessao) await consultar('DELETE FROM sessoes WHERE token = ?', [token]);
    res.clearCookie(NOME_COOKIE);
    return res.status(401).json({ erro: sessao ? 'Sessão expirada, faça login novamente' : 'Não autenticado' });
  }

  // Sliding expiration: active use keeps the session alive through a shift.
  // Refreshed at most every 5 minutes so plain reads do not write to the DB.
  if (sessao.restante < DURACAO_SESSAO_HORAS * 3600 - 300) {
    await consultar('UPDATE sessoes SET expira_em = ? WHERE token = ?', [novaExpiracao(), token]);
  }

  req.usuario = perfilPublico(sessao);
  req.sessaoToken = token;
  next();
});

/**
 * Session of a user ready to use the system: whoever still owes the council
 * registration of the position gets 403 until informing it at login.
 */
export function requireAuth(req, res, next) {
  requireSessao(req, res, (erro) => {
    if (erro) return next(erro);
    if (req.usuario.conselhoPendente) {
      const siglas = req.usuario.conselhoPendente.conselhos.map((c) => c.valor).join(' / ');
      return res.status(403).json({ erro: `Informe o seu registro no ${siglas} para usar o sistema`, conselhoPendente: true });
    }
    next();
  });
}

const NOME_MODULO = { clinica: 'Visão Clínica', faturamento: 'Faturamento Clínico', auditorias: 'Auditorias' };

/** Must run after requireAuth: blocks users without access to the module. */
export function requireModulo(modulo) {
  return (req, res, next) => {
    if (!req.usuario?.modulos?.includes(modulo)) {
      return res.status(403).json({ erro: `Seu usuário não tem acesso ao módulo ${NOME_MODULO[modulo] ?? modulo}` });
    }
    next();
  };
}
