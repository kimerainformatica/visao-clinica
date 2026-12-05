import { Router } from 'express';
import { rota, idParam } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import {
  listarModelos, obterModeloDetalhado, definirResponsaveis, definirAprovadores, listarNucleosDosCargos, definirNucleosDoCargo, listarAuditorias, obterAuditoria, criarAuditoria,
  salvarAuditoria, concluirAuditoria, reabrirAuditoria, removerAuditoria, relatorioAuditorias,
} from '../services/auditorias.js';
import relatorios from './auditoriaRelatorios.js';
import evidencias from './auditoriaEvidencias.js';

// Mounted behind requireAuth + requireModulo('auditorias').
const router = Router();

// Report documents (/documentos, /relatorio-modelos, /timbrado) and evidence
// (/evidencias/:id/…, /:id/evidencias): before "/:id".
router.use(relatorios);
router.use(evidencias);

router.get('/modelos', rota(async (req, res) => {
  res.json(await listarModelos(req.usuario));
}));

router.get('/modelos/:codigo', rota(async (req, res) => {
  res.json(await obterModeloDetalhado(req.usuario, req.params.codigo));
}));

// { usuarios: [ids of auditors], revisores: [ids] }
router.put('/modelos/:codigo/responsaveis', requireAdmin, rota(async (req, res) => {
  await definirResponsaveis(req.params.codigo, req.body?.usuarios, req.body?.revisores);
  res.json(await listarModelos(req.usuario));
}));

// Directors who approve the reports: { usuarios: [ids] }
router.put('/aprovadores', requireAdmin, rota(async (req, res) => {
  await definirAprovadores(req.body?.usuarios);
  res.json(await listarModelos(req.usuario));
}));

// Núcleo (SCIRAS or Qualidade) of each position: audits and reports take the
// núcleo of their author's position. PUT { nucleos: ['NEP', 'SCIRAS'] } ([] = not set)
router.get('/cargos-nucleos', requireAdmin, rota(async (req, res) => {
  res.json(await listarNucleosDosCargos());
}));

router.put('/cargos-nucleos/:cargo', requireAdmin, rota(async (req, res) => {
  res.json(await definirNucleosDoCargo(req.params.cargo, req.body?.nucleos ?? req.body?.nucleo));
}));

// ?modelo=cme&periodo=semanal|mensal&referencia=YYYY-MM-DD (semanal) or YYYY-MM (mensal)
router.get('/relatorios', rota(async (req, res) => {
  const { modelo, periodo, referencia } = req.query;
  res.json(await relatorioAuditorias(req.usuario, { modelo, periodo, referencia }));
}));

router.get('/', rota(async (req, res) => {
  res.json(await listarAuditorias(req.usuario, { modelo: req.query.modelo, status: req.query.status }));
}));

router.post('/', rota(async (req, res) => {
  res.status(201).json(await criarAuditoria(req.usuario, req.body?.modelo, req.body?.nucleo));
}));

router.get('/:id', idParam, rota(async (req, res) => {
  res.json(await obterAuditoria(req.usuario, req.id));
}));

router.put('/:id', idParam, rota(async (req, res) => {
  res.json(await salvarAuditoria(req.usuario, req.id, req.body ?? {}));
}));

router.post('/:id/concluir', idParam, rota(async (req, res) => {
  res.json(await concluirAuditoria(req.usuario, req.id));
}));

router.post('/:id/reabrir', requireAdmin, idParam, rota(async (req, res) => {
  res.json(await reabrirAuditoria(req.usuario, req.id));
}));

router.delete('/:id', idParam, rota(async (req, res) => {
  await removerAuditoria(req.usuario, req.id);
  res.status(204).end();
}));

export default router;
