import { Router } from 'express';
import multer from 'multer';
import { rota, idParam } from '../middleware/errors.js';
import { ErroValidacao } from '../lib/erros.js';
import {
  evidenciasDaAuditoria, adicionarEvidencia, atualizarEvidencia, removerEvidencia, arquivoDaEvidencia, LIMITES_EVIDENCIA,
} from '../services/auditoriaEvidencias.js';

// Evidence of an audit (services/auditoriaEvidencias.js). Mounted by
// routes/auditorias.js before its "/:id" routes.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITES_EVIDENCIA.pdf, files: 2 } })
  .fields([{ name: 'arquivo', maxCount: 1 }, { name: 'miniatura', maxCount: 1 }]);

/** Multer's own errors become messages about evidence. */
function receberArquivos(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new ErroValidacao('Arquivo grande demais: fotos até 4 MB e PDFs até 10 MB'));
    if (err instanceof multer.MulterError) return next(new ErroValidacao('Envie um arquivo por vez (foto ou PDF)'));
    return next(err);
  });
}

function evidenciaParam(req, res, next) {
  const id = Number(req.params.evidencia);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erro: 'Identificador inválido' });
  req.evidencia = id;
  next();
}

const nomeArquivo = (nome) => `inline; filename="${nome.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`;

router.get('/evidencias/:evidencia/:parte(arquivo|miniatura)', evidenciaParam, rota(async (req, res) => {
  const a = await arquivoDaEvidencia(req.usuario, req.evidencia, { miniatura: req.params.parte === 'miniatura' });
  res.setHeader('Content-Type', a.tipo);
  res.setHeader('Content-Disposition', nomeArquivo(a.nome));
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(a.conteudo);
}));

router.get('/:id/evidencias', idParam, rota(async (req, res) => {
  res.json(await evidenciasDaAuditoria(req.usuario, req.id));
}));

router.post('/:id/evidencias', idParam, receberArquivos, rota(async (req, res) => {
  res.status(201).json(await adicionarEvidencia(req.usuario, req.id, {
    arquivo: req.files?.arquivo?.[0], miniatura: req.files?.miniatura?.[0], chave: req.body?.chave, legenda: req.body?.legenda,
  }));
}));

router.patch('/:id/evidencias/:evidencia', idParam, evidenciaParam, rota(async (req, res) => {
  res.json(await atualizarEvidencia(req.usuario, req.id, req.evidencia, req.body ?? {}));
}));

router.delete('/:id/evidencias/:evidencia', idParam, evidenciaParam, rota(async (req, res) => {
  await removerEvidencia(req.usuario, req.id, req.evidencia);
  res.status(204).end();
}));

export default router;
