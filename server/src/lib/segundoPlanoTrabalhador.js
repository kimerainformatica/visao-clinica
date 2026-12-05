// Worker thread of lib/segundoPlano.js: imports the module, runs the function
// and sends back the result (or the error, keeping what the app shows).
import { parentPort, workerData } from 'node:worker_threads';

const { modulo, funcao, args } = workerData;
// Buffers arrive as Uint8Array (structured clone): back to Buffer for the readers.
const argumentos = args.map((a) => (a instanceof Uint8Array && !Buffer.isBuffer(a) ? Buffer.from(a.buffer, a.byteOffset, a.byteLength) : a));

try {
  const m = await import(modulo);
  const resultado = await m[funcao](...argumentos);
  parentPort.postMessage({ ok: true, resultado });
} catch (e) {
  parentPort.postMessage({ ok: false, erro: { name: e?.name, message: e?.message ?? String(e), detalhes: e?.detalhes, status: e?.status } });
}
