// Endo × Dentística cross-check: outcome names and the 4 chart groups.
// Group colors follow the app's categorical order (validated for CVD, light + dark).

export const GRUPOS_ENDO = [
  { chave: 'endo', rotulo: 'Fechou na Endo', cor: 'var(--series-blue)' },
  { chave: 'dentistica', rotulo: 'Foi p/ Dentística sem fechar', cor: 'var(--series-orange)' },
  { chave: 'andamento', rotulo: 'Em andamento', cor: 'var(--series-aqua)' },
  { chave: 'sem', rotulo: 'Sem fechamento', cor: 'var(--series-violet)' },
];

export const RESULTADOS_ENDO = [
  {
    value: 'dentistica_no_prazo', grupo: 'dentistica', alvo: true,
    label: 'Fechou na Dentística no prazo',
    curto: 'Dentística no prazo',
    descricao: (prazo) => `Sem fechar o canal na Endo, restaurou na Dentística até ${prazo} dias após a abertura e não voltou nem agendou na Endo.`,
  },
  {
    value: 'dentistica_fora_prazo', grupo: 'dentistica',
    label: 'Fechou na Dentística após o prazo',
    curto: 'Dentística após prazo',
    descricao: (prazo) => `Sem fechar na Endo, restaurou na Dentística mais de ${prazo} dias após a abertura.`,
  },
  {
    value: 'dentistica_retornou_endo', grupo: 'dentistica',
    label: 'Dentística e voltou à Endo',
    curto: 'Dentística → voltou à Endo',
    descricao: () => 'Restaurou na Dentística sem o canal fechado e depois voltou (ou tem retorno marcado) na Endo — ainda sem fechamento.',
  },
  {
    value: 'sem_fechamento', grupo: 'sem',
    label: 'Sem fechamento',
    curto: 'Sem fechamento',
    descricao: (prazo) => `Não fechou na Endo nem foi à Dentística, sem visita na Endo há ${prazo} dias ou mais e sem retorno marcado.`,
  },
  {
    value: 'em_andamento', grupo: 'andamento',
    label: 'Em andamento na Endo',
    curto: 'Em andamento',
    descricao: (prazo) => `Ainda sem fechamento, mas com visita na Endo há menos de ${prazo} dias ou retorno marcado.`,
  },
  {
    value: 'dentistica_depois_endo', grupo: 'endo',
    label: 'Fechou na Endo (Dentística no meio)',
    curto: 'Endo, com Dentística no meio',
    descricao: () => 'Passou pela Dentística antes de fechar, mas o canal foi fechado na Endo.',
  },
  {
    value: 'concluido_endo', grupo: 'endo',
    label: 'Fechou na Endo',
    curto: 'Fechou na Endo',
    descricao: () => 'Canal fechado na Endo (tratamento ou retratamento endodôntico).',
  },
];

const porValor = Object.fromEntries(RESULTADOS_ENDO.map((r) => [r.value, r]));
export const resultadoEndo = (v) => porValor[v];
export const grupoEndo = (chave) => GRUPOS_ENDO.find((g) => g.chave === chave);
export const corResultado = (v) => grupoEndo(porValor[v]?.grupo)?.cor ?? 'var(--text-muted)';

/** Counts per outcome → counts per chart group. */
export function somarGrupos(contagens) {
  const g = Object.fromEntries(GRUPOS_ENDO.map((x) => [x.chave, 0]));
  for (const r of RESULTADOS_ENDO) g[r.grupo] += contagens?.[r.value] ?? 0;
  return g;
}
