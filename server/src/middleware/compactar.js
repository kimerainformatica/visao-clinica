// Gzip for what the app sends, with Node's own zlib (no extra package):
//   - JSON answers above 16 KB (patient lists, panels) are compressed in
//     libuv's thread pool, so compressing does not hold the other requests;
//   - the built JS/CSS of the app is compressed once and kept in memory.
// Helps the sector tablets on a weak Wi-Fi; on the cable it costs nearly nothing.
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const gzip = promisify(zlib.gzip);
const MINIMO = 16 * 1024;
const aceitaGzip = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');

/** res.json compressed when the client accepts it and the body is large. */
export function compactarJson(req, res, next) {
  if (!aceitaGzip(req)) return next();
  const json = res.json.bind(res);
  res.json = (corpo) => {
    const texto = JSON.stringify(corpo);
    if (texto === undefined || Buffer.byteLength(texto) < MINIMO) return json(corpo);
    gzip(texto, { level: 6 }).then((dados) => {
      if (res.headersSent) return;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.end(dados);
    }, () => { if (!res.headersSent) json(corpo); });
    return res;
  };
  next();
}

/**
 * Hashed files of the build (/assets/index-ab12.js): cached by the browser
 * for a year (the name changes when the content changes) and sent gzipped.
 */
export function compactarEstaticos(pastaAssets) {
  const prontos = new Map();
  const TIPOS = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
  return async (req, res, next) => {
    const tipo = TIPOS[path.extname(req.path)];
    if (!tipo || !aceitaGzip(req) || req.path.includes('..')) return next();
    try {
      let dados = prontos.get(req.path);
      if (!dados) {
        dados = await gzip(await fs.readFile(path.join(pastaAssets, req.path)), { level: 9 });
        prontos.set(req.path, dados);
      }
      res.setHeader('Content-Type', tipo);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.end(dados);
    } catch {
      next(); // not found or unreadable: the static handler answers
    }
  };
}
