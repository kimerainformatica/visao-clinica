import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { iniciarBanco, CONFIG_BANCO, unidadeDoServidor } from './db.js';
import authRouter from './routes/auth.js';
import especialidadesRouter from './routes/especialidades.js';
import importacoesRouter from './routes/importacoes.js';
import procedimentosRouter from './routes/procedimentos.js';
import configuracoesRouter from './routes/configuracoes.js';
import usuariosRouter from './routes/usuarios.js';
import verificacoesRouter from './routes/verificacoes.js';
import analiseCriticaRouter from './routes/analiseCritica.js';
import faturamentoRouter from './routes/faturamento.js';
import auditoriasRouter from './routes/auditorias.js';
import { requireAuth, requireModulo, limparSessoesExpiradas } from './middleware/requireAuth.js';
import { requireAdmin } from './middleware/requireAdmin.js';
import { tratarErros, rotaNaoEncontrada } from './middleware/errors.js';
import { compactarJson, compactarEstaticos } from './middleware/compactar.js';

// A promise rejected without a handler would end the process (and the app for
// everyone): it is logged instead. Every route already goes through rota().
process.on('unhandledRejection', (motivo) => {
  console.error(`[${new Date().toISOString()}] promessa rejeitada sem tratamento:`, motivo);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

// The Vite dev server proxies /api and clinic mode serves the SPA from this
// same process, so cross-origin access is off unless explicitly allowed
// (CORS_ORIGEM=http://host:porta) — cookies must not leak to any site.
if (process.env.CORS_ORIGEM) {
  app.use(cors({ origin: process.env.CORS_ORIGEM.split(','), credentials: true }));
}
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', compactarJson);

app.get('/api/health', (req, res) => res.json({ status: 'ok', versao: '3.0.0', hora: new Date().toISOString() }));
// Public: the login screen shows the unit (UNIDADE_NOME / UNIDADE_DESCRICAO, kept in the database).
app.get('/api/unidade', (req, res) => res.json(unidadeDoServidor()));
app.use('/api/auth', authRouter);

// Each module's API is closed to users without that module; the master
// (admin) has both. Users and the password change are shared.
const clinica = [requireAuth, requireModulo('clinica')];
app.use('/api/especialidades', ...clinica, especialidadesRouter);
app.use('/api/importacoes', ...clinica, importacoesRouter);
app.use('/api/procedimentos', ...clinica, procedimentosRouter);
app.use('/api/configuracoes', ...clinica, configuracoesRouter);
app.use('/api/verificacoes', ...clinica, verificacoesRouter);
app.use('/api/analise-critica', ...clinica, analiseCriticaRouter);
app.use('/api/faturamento', requireAuth, requireModulo('faturamento'), faturamentoRouter);
app.use('/api/auditorias', requireAuth, requireModulo('auditorias'), auditoriasRouter);
app.use('/api/usuarios', requireAuth, requireAdmin, usuariosRouter);
app.all('/api/*', rotaNaoEncontrada);

// Serve the built React app when present (production / clinic-server mode)
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  // Built files carry a hash in the name: gzipped and cached for a year (a new build changes the name).
  const assets = path.join(clientDist, 'assets');
  app.use('/assets', compactarEstaticos(assets), express.static(assets, { index: false, immutable: true, maxAge: '1y' }));
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(tratarErros);

try {
  await iniciarBanco();
} catch (err) {
  console.error(`Não foi possível conectar ao MySQL em ${CONFIG_BANCO.host}:${CONFIG_BANCO.port} (banco "${CONFIG_BANCO.database}", usuário "${CONFIG_BANCO.user}").`);
  console.error(`Motivo: ${err.code ?? ''} ${err.message}`);
  console.error('Verifique se o MySQL está ligado e se server/.env está preenchido (veja README).');
  process.exit(1);
}
const removidas = await limparSessoesExpiradas();
if (removidas) console.log(`[auth] ${removidas} sessão(ões) expirada(s) removida(s)`);

app.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  console.log(`Servidor rodando na porta ${PORT} (MySQL ${CONFIG_BANCO.host}:${CONFIG_BANCO.port}/${CONFIG_BANCO.database})`);
  console.log(`  unidade: ${unidadeDoServidor().nome ?? '(não definida — veja UNIDADE_NOME em server/.env)'}`);
  console.log(`  local:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  rede:   http://${ip}:${PORT}`);
});
