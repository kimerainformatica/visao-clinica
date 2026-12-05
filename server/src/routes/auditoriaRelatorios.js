import { Router } from 'express';
import multer from 'multer';
import { rota, idParam } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import {
  listarModelosRelatorio, obterModeloRelatorio, salvarModeloRelatorio, previaModeloRelatorio,
  listarRelatorios, contarParaAssinar, obterRelatorio, criarRelatorio, salvarRelatorio, atualizarDadosDoRelatorio,
  definirRevisor, assinarRelatorio, devolverRelatorio, reabrirRelatorio, removerRelatorio, docxDoRelatorio,
  obterTimbrado, infoTimbrado, salvarTimbrado, removerTimbrado, LIMITE_TIMBRADO,
} from '../services/auditoriaRelatorios.js';

// Report documents of the Auditorias module (services/auditoriaRelatorios.js).
// Mounted by routes/auditorias.js before its "/:id" routes.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_TIMBRADO } });

// --- Report templates (only the master saves) ---

router.get('/relatorio-modelos', rota(async (req, res) => {
  res.json(await listarModelosRelatorio(req.usuario));
}));

router.get('/relatorio-modelos/:codigo', rota(async (req, res) => {
  res.json(await obterModeloRelatorio(req.usuario, req.params.codigo));
}));

router.put('/relatorio-modelos/:codigo', requireAdmin, rota(async (req, res) => {
  res.json(await salvarModeloRelatorio(req.usuario, req.params.codigo, req.body ?? {}));
}));

router.post('/relatorio-modelos/:codigo/previa', requireAdmin, rota(async (req, res) => {
  res.json(await previaModeloRelatorio(req.usuario, req.params.codigo, req.body ?? {}));
}));

// --- Letterhead ---

router.get('/timbrado', rota(async (req, res) => {
  if (req.query.info !== undefined) { res.json(await infoTimbrado()); return; }
  const t = await obterTimbrado();
  res.setHeader('Content-Type', t.tipo);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(t.imagem);
}));

router.put('/timbrado', requireAdmin, upload.single('imagem'), rota(async (req, res) => {
  res.json(await salvarTimbrado(req.usuario, req.file));
}));

router.delete('/timbrado', requireAdmin, rota(async (req, res) => {
  await removerTimbrado();
  res.status(204).end();
}));

// --- Reports ---

router.get('/documentos', rota(async (req, res) => {
  res.json(await listarRelatorios(req.usuario, { modelo: req.query.modelo || undefined }));
}));

// Menu counter: reports waiting for this user's review or approval.
router.get('/documentos/para-assinar', rota(async (req, res) => {
  res.json({ total: await contarParaAssinar(req.usuario) });
}));

router.post('/documentos', rota(async (req, res) => {
  const { modelo, inicio, fim, nucleo } = req.body ?? {};
  res.status(201).json(await criarRelatorio(req.usuario, { modelo, inicio, fim, nucleo }));
}));

router.get('/documentos/:id', idParam, rota(async (req, res) => {
  res.json(await obterRelatorio(req.usuario, req.id));
}));

router.put('/documentos/:id', idParam, rota(async (req, res) => {
  res.json(await salvarRelatorio(req.usuario, req.id, req.body?.conteudo, req.body?.revisao));
}));

router.post('/documentos/:id/atualizar-dados', idParam, rota(async (req, res) => {
  res.json(await atualizarDadosDoRelatorio(req.usuario, req.id));
}));

// Who reviews a draft: { usuario: id | null }
router.put('/documentos/:id/revisor', idParam, rota(async (req, res) => {
  res.json(await definirRevisor(req.usuario, req.id, req.body?.usuario ?? null));
}));

// Electronic signature of the current stage (author, reviewer or director): { senha }
router.post('/documentos/:id/assinar', idParam, rota(async (req, res) => {
  res.json(await assinarRelatorio(req.usuario, req.id, { senha: req.body?.senha }, req.ip));
}));

// Reviewer or director sends it back to the author: { motivo }
router.post('/documentos/:id/devolver', idParam, rota(async (req, res) => {
  res.json(await devolverRelatorio(req.usuario, req.id, { motivo: req.body?.motivo }));
}));

router.post('/documentos/:id/reabrir', requireAdmin, idParam, rota(async (req, res) => {
  res.json(await reabrirRelatorio(req.usuario, req.id, { motivo: req.body?.motivo }));
}));

router.get('/documentos/:id/docx', idParam, rota(async (req, res) => {
  const { nome, tipo, conteudo } = await docxDoRelatorio(req.usuario, req.id);
  res.setHeader('Content-Type', tipo);
  res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(conteudo);
}));

router.delete('/documentos/:id', idParam, rota(async (req, res) => {
  await removerRelatorio(req.usuario, req.id);
  res.status(204).end();
}));

export default router;
