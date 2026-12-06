// Visão Clínica → Análise crítica: production of the professionals, with the
// alerts of the plan, over the imported SISREG data or over a CSV sent on
// screen (read in memory, never stored).
import { Router } from 'express';
import multer from 'multer';
import { rota } from '../middleware/errors.js';
import { ErroValidacao } from '../lib/erros.js';
import { COLUNAS, analisarArquivo } from '../analiseCritica/csv.js';
import { analisarSisreg, competenciasSisreg } from '../analiseCritica/fontes.js';
import { REGRAS } from '../analiseCritica/motor.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Browsers send multipart filenames as latin1; recover the UTF-8 name. */
function nomeOriginal(arquivo) {
  const nome = Buffer.from(arquivo.originalname, 'latin1').toString('utf8');
  return nome.includes('�') ? arquivo.originalname : nome;
}

/** Months with imported data, the columns of the CSV layout and the thresholds. */
router.get('/opcoes', rota(async (req, res) => {
  res.json({ competencias: await competenciasSisreg(), colunas: COLUNAS, regras: REGRAS });
}));

/** Imported SISREG data of the months inicio..fim (YYYY-MM). The master sees every specialty. */
router.get('/sisreg', rota(async (req, res) => {
  const { inicio, fim } = req.query;
  if (!MES.test(inicio ?? '') || !MES.test(fim ?? '')) throw new ErroValidacao('Informe o mês inicial e o final (AAAA-MM)');
  res.json(await analisarSisreg(inicio, fim, { todas: req.usuario.papel === 'admin' }));
}));

/** A CSV in the layout of the test base, analyzed and discarded. */
router.post('/arquivo', upload.single('arquivo'), rota(async (req, res) => {
  if (!req.file) throw new ErroValidacao('Envie o arquivo CSV');
  res.json(analisarArquivo(req.file.buffer, nomeOriginal(req.file)));
}));

export default router;
