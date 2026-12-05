import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Unit served by this server (each unit has its own), the same model as the
// Planner de Ofícios: UNIDADE_NOME / UNIDADE_DESCRICAO in server/.env, kept in
// the database. It does not change during the session, so it is fetched once.
let cache = null;
let pedido = null;

function buscarUnidade() {
  pedido ??= api.unidade()
    .then((u) => { cache = u; return u; })
    .catch(() => { pedido = null; return null; });
  return pedido;
}

export function useUnidade() {
  const [unidade, setUnidade] = useState(cache);
  useEffect(() => {
    if (cache) return undefined;
    let vivo = true;
    buscarUnidade().then((u) => { if (vivo && u) setUnidade(u); });
    return () => { vivo = false; };
  }, []);
  return unidade;
}

/** Unit name, when configured (without it, nothing shows). */
export function NomeUnidade({ className }) {
  const unidade = useUnidade();
  if (!unidade?.nome) return null;
  return <span className={className} title={unidade.descricao ?? undefined}>{unidade.nome}</span>;
}
