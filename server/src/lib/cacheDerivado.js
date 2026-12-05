// Cache of data derived from the database (readings per specialty, Endo ×
// Dentística, billing panel). Each entry is valid while its `versao` (from
// versaoDados of the tables it reads) does not change. Callers that arrive
// while the value is being computed share the same computation instead of
// starting another one: ten people opening the same panel after an import
// cost one calculation, not ten.

export function criarCache({ limite = 30 } = {}) {
  const entradas = new Map();

  /** The value of `id` for this `versao`, computing it with `calcular` when missing. */
  async function obter(id, versao, calcular) {
    const atual = entradas.get(id);
    if (atual && atual.versao === versao) return atual.promessa;
    const promessa = Promise.resolve().then(calcular);
    entradas.delete(id);
    if (entradas.size >= limite) entradas.delete(entradas.keys().next().value); // the oldest
    entradas.set(id, { versao, promessa });
    // A failed computation is not kept: the next caller tries again.
    promessa.catch(() => { if (entradas.get(id)?.promessa === promessa) entradas.delete(id); });
    return promessa;
  }

  return { obter, limpar: () => entradas.clear(), get tamanho() { return entradas.size; } };
}
