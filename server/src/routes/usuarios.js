import { Router } from 'express';
import { consultar, primeiro } from '../db.js';
import { hashSenha } from '../auth.js';
import { rota, idParam } from '../middleware/errors.js';
import { CARGOS, normalizarCargo } from '../lib/cargos.js';
import { CONSELHOS, UFS, normalizarConselho, conselhosExigidos } from '../lib/conselhos.js';

const router = Router();
const PAPEIS_VALIDOS = ['admin', 'equipe'];
const CAMPOS_PUBLICOS = `id, usuario, nome, cargo, conselho, conselho_numero, conselho_uf, papel,
  acesso_clinica, acesso_faturamento, acesso_auditorias, aprova_auditorias, ativo, criado_em`;

const flag = (v, padrao) => (v === undefined ? padrao : v ? 1 : 0);

/** Module flags of the request, each falling back to `padrao` (the stored row on edit). */
function lerAcessos(corpo, padrao) {
  return {
    clinica: flag(corpo.acesso_clinica, padrao.acesso_clinica),
    faturamento: flag(corpo.acesso_faturamento, padrao.acesso_faturamento),
    auditorias: flag(corpo.acesso_auditorias, padrao.acesso_auditorias),
  };
}

/** A team user must keep at least one module (the master always has all of them). */
function validarModulos(papel, acessos) {
  if (papel !== 'admin' && !acessos.clinica && !acessos.faturamento && !acessos.auditorias) {
    return 'Libere ao menos um módulo (Visão Clínica, Faturamento Clínico ou Auditorias) para o usuário';
  }
  return null;
}

async function contarAdminsAtivos(excluirId) {
  const linha = await primeiro(
    `SELECT COUNT(*) AS n FROM usuarios WHERE papel = 'admin' AND ativo = 1 AND id <> ?`,
    [excluirId ?? 0]
  );
  return linha.n;
}

router.get('/', rota(async (req, res) => {
  res.json(await consultar(`SELECT ${CAMPOS_PUBLICOS} FROM usuarios ORDER BY usuario`));
}));

/** Positions offered when creating or editing a profile, with the council each one requires. */
router.get('/cargos', (req, res) => {
  res.json(CARGOS.map((c) => ({ ...c, conselhos: conselhosExigidos(c.valor) })));
});

/** Professional councils and states offered for the registration printed in signatures. */
router.get('/conselhos', (req, res) => {
  res.json({ conselhos: CONSELHOS, ufs: UFS });
});

router.post('/', rota(async (req, res) => {
  const { usuario, senha, nome, papel } = req.body ?? {};
  if (!usuario || !usuario.trim()) return res.status(400).json({ erro: 'Usuário é obrigatório' });
  if (!senha || senha.length < 6) return res.status(400).json({ erro: 'A senha precisa ter ao menos 6 caracteres' });
  const papelFinal = PAPEIS_VALIDOS.includes(papel) ? papel : 'equipe';
  const acessos = lerAcessos(req.body ?? {}, { acesso_clinica: 1, acesso_faturamento: 0, acesso_auditorias: 0 });
  const erroModulos = validarModulos(papelFinal, acessos);
  if (erroModulos) return res.status(400).json({ erro: erroModulos });
  const cargo = normalizarCargo(req.body?.cargo);
  const conselho = normalizarConselho(req.body ?? {});

  const chave = usuario.trim().toLowerCase();
  if (await primeiro('SELECT id FROM usuarios WHERE usuario = ?', [chave])) {
    return res.status(409).json({ erro: `Já existe um usuário "${chave}"` });
  }
  const info = await consultar(
    `INSERT INTO usuarios (usuario, nome, cargo, conselho, conselho_numero, conselho_uf, senha_hash, papel,
       acesso_clinica, acesso_faturamento, acesso_auditorias)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [chave, nome?.trim() || chave, cargo, conselho.conselho, conselho.conselho_numero, conselho.conselho_uf,
      await hashSenha(senha), papelFinal, acessos.clinica, acessos.faturamento, acessos.auditorias]
  );
  res.status(201).json(await primeiro(`SELECT ${CAMPOS_PUBLICOS} FROM usuarios WHERE id = ?`, [info.insertId]));
}));

router.put('/:id', idParam, rota(async (req, res) => {
  const existente = await primeiro('SELECT * FROM usuarios WHERE id = ?', [req.id]);
  if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado' });

  const { nome, papel, ativo } = req.body ?? {};
  const papelFinal = papel !== undefined ? (PAPEIS_VALIDOS.includes(papel) ? papel : existente.papel) : existente.papel;
  const ativoFinal = ativo !== undefined ? (ativo ? 1 : 0) : existente.ativo;
  const acessos = lerAcessos(req.body ?? {}, existente);
  const erroModulos = validarModulos(papelFinal, acessos);
  if (erroModulos) return res.status(400).json({ erro: erroModulos });
  const cargo = normalizarCargo(req.body?.cargo, existente.cargo);
  const conselho = normalizarConselho(req.body ?? {}, existente);
  // Without the module, the user stops approving audit reports too.
  const aprova = acessos.auditorias || papelFinal === 'admin' ? existente.aprova_auditorias : 0;

  const vaiPerderAdmin = existente.papel === 'admin' && (papelFinal !== 'admin' || ativoFinal === 0);
  if (vaiPerderAdmin && (await contarAdminsAtivos(existente.id)) === 0) {
    return res.status(409).json({ erro: 'Precisa haver ao menos um administrador ativo no sistema' });
  }

  await consultar(
    `UPDATE usuarios SET nome = ?, cargo = ?, conselho = ?, conselho_numero = ?, conselho_uf = ?, papel = ?, ativo = ?,
       acesso_clinica = ?, acesso_faturamento = ?, acesso_auditorias = ?, aprova_auditorias = ? WHERE id = ?`,
    [nome?.trim() || existente.nome, cargo, conselho.conselho, conselho.conselho_numero, conselho.conselho_uf, papelFinal,
      ativoFinal, acessos.clinica, acessos.faturamento, acessos.auditorias, aprova, req.id]
  );
  if (!ativoFinal) await consultar('DELETE FROM sessoes WHERE usuario_id = ?', [req.id]);
  res.json(await primeiro(`SELECT ${CAMPOS_PUBLICOS} FROM usuarios WHERE id = ?`, [req.id]));
}));

router.put('/:id/senha', idParam, rota(async (req, res) => {
  const existente = await primeiro('SELECT id FROM usuarios WHERE id = ?', [req.id]);
  if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado' });
  const { senha_nova } = req.body ?? {};
  if (!senha_nova || senha_nova.length < 6) {
    return res.status(400).json({ erro: 'A nova senha precisa ter ao menos 6 caracteres' });
  }
  await consultar('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [await hashSenha(senha_nova), req.id]);
  await consultar('DELETE FROM sessoes WHERE usuario_id = ?', [req.id]);
  res.status(204).end();
}));

router.delete('/:id', idParam, rota(async (req, res) => {
  const existente = await primeiro('SELECT * FROM usuarios WHERE id = ?', [req.id]);
  if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado' });
  if (req.usuario.id === req.id) {
    return res.status(409).json({ erro: 'Você não pode remover o próprio usuário' });
  }
  if (existente.papel === 'admin' && (await contarAdminsAtivos(existente.id)) === 0) {
    return res.status(409).json({ erro: 'Precisa haver ao menos um administrador ativo no sistema' });
  }
  await consultar('DELETE FROM usuarios WHERE id = ?', [req.id]);
  res.status(204).end();
}));

export default router;
