// Health unit served by this server (each unit has its own server and
// database), described the same way as in the Planner de Ofícios:
// UNIDADE_NOME and UNIDADE_DESCRICAO in server/.env. The unit is written into
// the database as soon as the database is created (and again whenever .env
// changes it), so the database keeps the unit it belongs to even without .env.

export const LIMITE_NOME = 120;
export const LIMITE_DESCRICAO = 255;

function limpar(valor, limite) {
  const texto = String(valor ?? '').trim().replace(/\s+/g, ' ');
  return texto ? texto.slice(0, limite) : null;
}

/** Unit named in the environment (.env); empty fields come back as null. */
export function lerUnidadeDoEnv(env = process.env) {
  return {
    nome: limpar(env.UNIDADE_NOME, LIMITE_NOME),
    descricao: limpar(env.UNIDADE_DESCRICAO, LIMITE_DESCRICAO),
  };
}

/**
 * Unit in force: .env wins when it names one (and must then be written to the
 * database if it differs); with .env empty, the one stored in the database.
 */
export function resolverUnidade(doEnv, gravada) {
  if (doEnv.nome) {
    const mudou = !gravada || gravada.nome !== doEnv.nome || (gravada.descricao ?? null) !== doEnv.descricao;
    return { unidade: { nome: doEnv.nome, descricao: doEnv.descricao }, gravar: mudou };
  }
  return {
    unidade: gravada?.nome ? { nome: gravada.nome, descricao: gravada.descricao ?? null } : { nome: null, descricao: null },
    gravar: false,
  };
}
