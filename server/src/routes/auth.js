import { Router } from 'express';
import { consultar, primeiro, modulosDoUsuario } from '../db.js';
import { hashSenha, verificarSenha, gerarTokenSessao } from '../auth.js';
import { requireAuth, NOME_COOKIE, novaExpiracao, limparSessoesExpiradas, DURACAO_SESSAO_HORAS } from '../middleware/requireAuth.js';
import { rota } from '../middleware/errors.js';
import { minutosBloqueado, registrarFalha, registrarSucesso } from '../lib/limiteSenha.js';
import { perfilPublico } from '../middleware/requireAuth.js';

const router = Router();

router.post('/login', rota(async (req, res) => {
  const { usuario, senha } = req.body ?? {};
  if (typeof usuario !== 'string' || typeof senha !== 'string' || !usuario.trim() || !senha) {
    return res.status(400).json({ erro: 'Usuário e senha são obrigatórios' });
  }
  const chave = usuario.trim().toLowerCase();

  const minutos = minutosBloqueado(chave);
  if (minutos) return res.status(429).json({ erro: `Muitas tentativas. Tente novamente em ${minutos} min.` });

  const registro = await primeiro('SELECT * FROM usuarios WHERE usuario = ? AND ativo = 1', [chave]);
  // Always compares (a fictitious hash for an unknown login): same answer time either way.
  const senhaValida = (await verificarSenha(senha, registro?.senha_hash)) && Boolean(registro);
  if (senhaValida && modulosDoUsuario(registro).length === 0) {
    return res.status(403).json({ erro: 'Seu usuário não tem nenhum módulo liberado. Fale com o administrador.' });
  }

  if (!senhaValida) {
    registrarFalha(chave);
    return res.status(401).json({ erro: 'Usuário ou senha inválidos' });
  }

  registrarSucesso(chave);
  await limparSessoesExpiradas();

  const token = gerarTokenSessao();
  await consultar('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?, ?, ?)', [token, registro.id, novaExpiracao()]);

  res.cookie(NOME_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: DURACAO_SESSAO_HORAS * 3600 * 1000,
  });
  res.json(perfilPublico(registro));
}));

router.post('/logout', rota(async (req, res) => {
  const token = req.cookies?.[NOME_COOKIE];
  if (token) await consultar('DELETE FROM sessoes WHERE token = ?', [token]);
  res.clearCookie(NOME_COOKIE);
  res.status(204).end();
}));

router.get('/me', requireAuth, (req, res) => {
  res.json(req.usuario);
});

router.put('/senha', requireAuth, rota(async (req, res) => {
  const { senha_atual, senha_nova } = req.body ?? {};
  if (!senha_atual || !senha_nova) {
    return res.status(400).json({ erro: 'Informe a senha atual e a nova senha' });
  }
  if (senha_nova.length < 6) {
    return res.status(400).json({ erro: 'A nova senha precisa ter ao menos 6 caracteres' });
  }
  const minutos = minutosBloqueado(req.usuario.usuario);
  if (minutos) return res.status(429).json({ erro: `Muitas tentativas de senha. Tente novamente em ${minutos} min.` });
  const registro = await primeiro('SELECT senha_hash FROM usuarios WHERE id = ?', [req.usuario.id]);
  // 400, not 401: the app treats 401 as an expired session and would log the person out.
  if (!(await verificarSenha(senha_atual, registro?.senha_hash))) {
    registrarFalha(req.usuario.usuario);
    return res.status(400).json({ erro: 'Senha atual incorreta' });
  }
  registrarSucesso(req.usuario.usuario);
  await consultar('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [await hashSenha(senha_nova), req.usuario.id]);
  // A new password ends the other sessions of the person (another computer that kept the old one).
  await consultar('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?', [req.usuario.id, req.sessaoToken]);
  res.status(204).end();
}));

export default router;
