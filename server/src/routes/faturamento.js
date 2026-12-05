import { Router } from 'express';
import multer from 'multer';
import { rota, idParam } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { ErroValidacao } from '../lib/erros.js';
import { emSegundoPlano } from '../lib/segundoPlano.js';

// Reading a month's file (tens of MB) takes seconds: done in a worker thread so the server keeps answering.
const LEITOR = new URL('../services/faturamento.js', import.meta.url);
const lerEmSegundoPlano = (buffer) => emSegundoPlano(LEITOR, 'lerArquivoFaturamento', buffer);
import {
  salvarArquivo, listarArquivos, removerArquivo, painel, exportar, linhasOrganizadas,
} from '../services/faturamento.js';
import { abrirAvulso, consultarAvulso, exportarAvulso, descartarAvulso } from '../services/faturamentoAvulso.js';
import {
  obterConfig, salvarConfig, corrigirArquivo, corrigirNovamente, listarCorrecoes, obterCorrecao, removerCorrecao, arquivoDaCorrecao,
} from '../services/bpaCorrecoes.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });

/** Browsers send multipart filenames as latin1; recover the UTF-8 name. */
function nomeOriginal(arquivo) {
  const nome = Buffer.from(arquivo.originalname, 'latin1').toString('utf8');
  return nome.includes('�') ? arquivo.originalname : nome;
}

router.get('/arquivos', rota(async (req, res) => {
  res.json(await listarArquivos());
}));

router.post('/arquivos', upload.single('arquivo'), rota(async (req, res) => {
  if (!req.file) throw new ErroValidacao('Envie o arquivo exportado do SISREG (.csv)');
  const leitura = await lerEmSegundoPlano(req.file.buffer);
  res.json(await salvarArquivo(leitura, { arquivo: nomeOriginal(req.file), usuarioId: req.usuario.id }));
}));

router.delete('/arquivos/:id', requireAdmin, idParam, rota(async (req, res) => {
  await removerArquivo(req.id);
  res.status(204).end();
}));

router.get('/arquivos/:id/painel', idParam, rota(async (req, res) => {
  res.json(await painel(req.id, { situacao: req.query.situacao || 'confirmados' }));
}));

router.get('/arquivos/:id/linhas', idParam, rota(async (req, res) => {
  const { cpf, data, situacao, categoria, busca, ordem, pagina, porPagina } = req.query;
  res.json(await linhasOrganizadas(req.id, {
    cpf: cpf || undefined, data: data || undefined, situacao: situacao || 'todas', categoria: categoria || undefined,
    busca: busca || undefined, ordem: ordem || 'profissional', pagina, porPagina,
  }));
}));

/** Query string of an extraction → options of exportar / exportarAvulso. */
function opcoesDeExportacao(req) {
  const { tipo, cpf, data, situacao, categoria, busca, ordem, formato, layout, dividir } = req.query;
  return {
    tipo, cpf: cpf || undefined, data: data || undefined, situacao: situacao || 'confirmados',
    categoria: categoria || undefined, busca: busca || undefined, ordem: ordem || 'profissional',
    formato: formato || 'xlsx', layout: layout || 'resumido', dividir: dividir || undefined, geradoPor: req.usuario.nome || req.usuario.usuario,
  };
}

function enviarArquivo(res, { nome, conteudo, tipo }) {
  res.setHeader('Content-Type', tipo);
  res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(conteudo);
}

router.get('/arquivos/:id/exportar', idParam, rota(async (req, res) => {
  enviarArquivo(res, await exportar(req.id, opcoesDeExportacao(req)));
}));

// --- Exportação avulsa ----------------------------------------------------
// A file (another unit's, for example) read only to extract: kept in memory
// for a while, never stored in the database (services/faturamentoAvulso.js).

router.post('/avulso', upload.single('arquivo'), rota(async (req, res) => {
  if (!req.file) throw new ErroValidacao('Envie o arquivo exportado do SISREG (.csv)');
  const leitura = await lerEmSegundoPlano(req.file.buffer);
  res.json(abrirAvulso(leitura, { arquivo: nomeOriginal(req.file), unidade: req.body?.unidade, usuarioId: req.usuario.id }));
}));

router.get('/avulso/:token', rota(async (req, res) => {
  res.json(consultarAvulso(req.params.token, req.usuario.id));
}));

router.get('/avulso/:token/exportar', rota(async (req, res) => {
  enviarArquivo(res, await exportarAvulso(req.params.token, req.usuario.id, opcoesDeExportacao(req)));
}));

router.delete('/avulso/:token', rota(async (req, res) => {
  descartarAvulso(req.params.token, req.usuario.id);
  res.status(204).end();
}));

// --- Corretor BPA -------------------------------------------------------
// Anyone with the module corrects files; only the master changes the rules
// or deletes a run.

router.get('/bpa/config', rota(async (req, res) => {
  res.json(await obterConfig());
}));

router.put('/bpa/config', requireAdmin, rota(async (req, res) => {
  res.json(await salvarConfig(req.body?.config, req.usuario.id));
}));

router.get('/bpa', rota(async (req, res) => {
  res.json(await listarCorrecoes());
}));

router.post('/bpa', upload.single('arquivo'), rota(async (req, res) => {
  if (!req.file) throw new ErroValidacao('Envie o arquivo exportado do BPA (.txt)');
  res.json(await corrigirArquivo(req.file.buffer, { arquivo: nomeOriginal(req.file), usuarioId: req.usuario.id }));
}));

router.get('/bpa/:id', idParam, rota(async (req, res) => {
  res.json(await obterCorrecao(req.id));
}));

router.post('/bpa/:id/corrigir-novamente', idParam, rota(async (req, res) => {
  res.json(await corrigirNovamente(req.id, req.usuario.id));
}));

router.get('/bpa/:id/arquivo', idParam, rota(async (req, res) => {
  const { nome, tipo, conteudo } = await arquivoDaCorrecao(req.id, req.query.tipo || 'corrigido');
  res.setHeader('Content-Type', tipo);
  res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.send(conteudo);
}));

router.delete('/bpa/:id', requireAdmin, idParam, rota(async (req, res) => {
  await removerCorrecao(req.id);
  res.status(204).end();
}));

export default router;
