// Runs a heavy, synchronous function (reading a SISREG export of tens of MB
// takes seconds) in a worker thread, so the server keeps answering everyone
// else meanwhile. At most MAXIMO run at once; the others wait their turn.
import { Worker } from 'node:worker_threads';
import { ErroValidacao } from './erros.js';

const TRABALHADOR = new URL('./segundoPlanoTrabalhador.js', import.meta.url);
// Only the memory limit goes to the worker: other process flags (--input-type of
// an --eval script, the internal ones of node --test) are refused by a Worker.
const OPCOES_NODE = process.execArgv.filter((a) => a.startsWith('--max-old-space-size'));
const MAXIMO = 2;
let ativos = 0;
const fila = [];

async function vez() {
  if (ativos < MAXIMO) { ativos++; return; }
  await new Promise((liberar) => fila.push(liberar));
  ativos++;
}

function liberar() {
  ativos--;
  fila.shift()?.();
}

/**
 * `funcao` exported by `modulo` (a URL, e.g. new URL('../sisreg/leitor.js',
 * import.meta.url)) called with `args` in a worker. Arguments and result go
 * by structured clone (Buffer arrives as Buffer; Map, Set and Date are kept;
 * class instances become plain objects). Validation errors come back as
 * ErroValidacao, with the same message.
 */
export async function emSegundoPlano(modulo, funcao, ...args) {
  await vez();
  try {
    return await new Promise((resolver, rejeitar) => {
      const worker = new Worker(TRABALHADOR, { workerData: { modulo: String(modulo), funcao, args }, execArgv: OPCOES_NODE });
      let respondeu = false;
      worker.once('message', (m) => {
        respondeu = true;
        worker.terminate();
        // A Buffer comes back as Uint8Array: Buffer again, as the callers expect.
        if (m.ok) { resolver(m.resultado instanceof Uint8Array ? Buffer.from(m.resultado.buffer, m.resultado.byteOffset, m.resultado.byteLength) : m.resultado); return; }
        const e = m.erro.name === 'ErroValidacao' ? new ErroValidacao(m.erro.message, m.erro.detalhes) : new Error(m.erro.message);
        if (m.erro.status) e.status = m.erro.status;
        rejeitar(e);
      });
      worker.once('error', (e) => { if (!respondeu) rejeitar(e); });
      worker.once('exit', (codigo) => { if (!respondeu) rejeitar(new Error(`Leitura em segundo plano terminou sem resposta (código ${codigo})`)); });
    });
  } finally {
    liberar();
  }
}
