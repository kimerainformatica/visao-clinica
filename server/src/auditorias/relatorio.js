// Reports of the Auditorias module: the concluded audits of one template in a
// week or a month, consolidated. Base model, the same for every template:
// totals, rate per sub-period (days of the week / weeks of the month), per
// section (and per row in a matriz), the audits of the period and the items
// that were non-conforming most often. Pure functions: the tests run without MySQL.
import { pontosDoModelo, resumir } from './regras.js';
import { ErroValidacao } from '../lib/erros.js';

export const PERIODOS = ['semanal', 'mensal'];

const RE_DATA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Dates as 'YYYY-MM-DD' strings, computed in UTC so no time zone shifts a day.
const paraData = (iso) => new Date(`${iso}T00:00:00Z`);
const paraIso = (d) => d.toISOString().slice(0, 10);
const somarDias = (iso, n) => {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return paraIso(d);
};
const diaSemana = (iso) => paraData(iso).getUTCDay();
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const ddmmaaaa = (iso) => `${ddmm(iso)}/${iso.slice(0, 4)}`;

/** Monday of the week of `iso` (weeks run Monday to Sunday). */
export const inicioDaSemana = (iso) => somarDias(iso, -((diaSemana(iso) + 6) % 7));

function ultimoDiaDoMes(mes) {
  const [y, m] = mes.split('-').map(Number);
  return paraIso(new Date(Date.UTC(y, m, 0)));
}

function mesVizinho(mes, delta) {
  const [y, m] = mes.split('-').map(Number);
  return paraIso(new Date(Date.UTC(y, m - 1 + delta, 1))).slice(0, 7);
}

/**
 * Range of a report. semanal: `referencia` is any day of the week
 * (YYYY-MM-DD); mensal: the month (YYYY-MM; a full date also works).
 * Sub-periods: the 7 days of the week, or the weeks of the month (cut at the month's edges).
 */
export function intervaloDoPeriodo(periodo, referencia) {
  if (!PERIODOS.includes(periodo)) throw new ErroValidacao('Escolha o relatório semanal ou mensal');
  const ref = String(referencia ?? '').trim();

  if (periodo === 'semanal') {
    if (!RE_DATA.test(ref)) throw new ErroValidacao('Informe um dia da semana do relatório (data válida)');
    const inicio = inicioDaSemana(ref);
    const fim = somarDias(inicio, 6);
    return {
      periodo, inicio, fim, referencia: inicio,
      rotulo: `Semana de ${ddmmaaaa(inicio)} a ${ddmmaaaa(fim)}`,
      anterior: somarDias(inicio, -7),
      proximo: somarDias(inicio, 7),
      subperiodos: Array.from({ length: 7 }, (_, i) => {
        const dia = somarDias(inicio, i);
        return { inicio: dia, fim: dia, rotulo: `${DIAS[diaSemana(dia)]} ${ddmm(dia)}` };
      }),
    };
  }

  const mes = RE_DATA.test(ref) ? ref.slice(0, 7) : ref;
  if (!RE_MES.test(mes)) throw new ErroValidacao('Informe o mês do relatório (mês válido)');
  const inicio = `${mes}-01`;
  const fim = ultimoDiaDoMes(mes);
  const subperiodos = [];
  for (let s = inicio, n = 1; s <= fim; n++) {
    const domingo = somarDias(inicioDaSemana(s), 6);
    const ate = domingo < fim ? domingo : fim;
    subperiodos.push({ inicio: s, fim: ate, rotulo: `Semana ${n} · ${ddmm(s)}${ate !== s ? `–${ddmm(ate)}` : ''}` });
    s = somarDias(ate, 1);
  }
  const [y, m] = mes.split('-').map(Number);
  return {
    periodo, inicio, fim, referencia: mes,
    rotulo: `${MESES[m - 1].charAt(0).toUpperCase()}${MESES[m - 1].slice(1)} de ${y}`,
    anterior: mesVizinho(mes, -1),
    proximo: mesVizinho(mes, 1),
    subperiodos,
  };
}

/** Longest range of a report document (src/auditorias/relatorioModelo.js). */
export const DIAS_MAXIMOS_INTERVALO = 366;

/**
 * Any range from `inicio` to `fim` (YYYY-MM-DD), as used by the report
 * documents: a week, a month, a quarter… Sub-periods are the months it touches
 * (cut at the range's edges).
 */
export function intervaloLivre(inicio, fim) {
  if (!RE_DATA.test(String(inicio ?? '')) || !RE_DATA.test(String(fim ?? ''))) {
    throw new ErroValidacao('Informe o início e o fim do período (datas válidas)');
  }
  if (fim < inicio) throw new ErroValidacao('O fim do período vem antes do início');
  const dias = Math.round((paraData(fim) - paraData(inicio)) / 86400000) + 1;
  if (dias > DIAS_MAXIMOS_INTERVALO) throw new ErroValidacao('O período do relatório vai até um ano');
  const subperiodos = [];
  for (let s = inicio; s <= fim;) {
    const ultimo = ultimoDiaDoMes(s.slice(0, 7));
    const ate = ultimo < fim ? ultimo : fim;
    const [y, m] = s.split('-').map(Number);
    subperiodos.push({ inicio: s, fim: ate, rotulo: `${MESES[m - 1]}/${y}` });
    s = somarDias(ate, 1);
  }
  return { periodo: 'livre', inicio, fim, referencia: inicio, rotulo: `${ddmmaaaa(inicio)} a ${ddmmaaaa(fim)}`, subperiodos };
}

/**
 * How the period reads in the text of a report: whole months by name
 * ("julho a setembro de 2026", "julho de 2026"), any other range by date.
 * `competencia`/`ano` fill the "Mês de competência" and "Ano" of the header.
 */
export function descreverPeriodo(inicio, fim) {
  const [yi, mi, di] = inicio.split('-').map(Number);
  const [yf, mf] = fim.split('-').map(Number);
  const mesesInteiros = di === 1 && fim === ultimoDiaDoMes(fim.slice(0, 7));
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const ano = yi === yf ? String(yi) : `${yi} a ${yf}`;
  if (mesesInteiros) {
    const mesmoMes = yi === yf && mi === mf;
    const texto = mesmoMes ? `${MESES[mi - 1]} de ${yi}`
      : yi === yf ? `${MESES[mi - 1]} a ${MESES[mf - 1]} de ${yi}`
        : `${MESES[mi - 1]} de ${yi} a ${MESES[mf - 1]} de ${yf}`;
    const competencia = mesmoMes ? maiuscula(MESES[mi - 1]) : `${maiuscula(MESES[mi - 1])} a ${maiuscula(MESES[mf - 1])}`;
    return { texto, competencia, ano };
  }
  const texto = inicio === fim ? ddmmaaaa(inicio) : `${ddmmaaaa(inicio)} a ${ddmmaaaa(fim)}`;
  return { texto, competencia: texto, ano };
}

const taxa = (c, nc) => (c + nc > 0 ? Math.round((c / (c + nc)) * 1000) / 10 : null);
const zerado = () => ({ total: 0, respondidos: 0, conformes: 0, naoConformes: 0, naoAplica: 0 });

function acumular(alvo, r) {
  alvo.total += r.total;
  alvo.respondidos += r.respondidos;
  alvo.conformes += r.conformes;
  alvo.naoConformes += r.naoConformes;
  alvo.naoAplica += r.naoAplica;
}

const fechar = (c) => ({ ...c, conformidade: taxa(c.conformes, c.naoConformes) });

/**
 * Consolidates the concluded audits of a period. Each audit:
 * { id, data_referencia: 'YYYY-MM-DD', campos, respostas, autor? }.
 * The period's rate sums every point answered in it — conformes ÷
 * (conformes + não conformes), "não se aplica" left out — the same rule as
 * one audit, so an audit with more points weighs more.
 */
export function consolidarPeriodo(modelo, auditorias, intervalo) {
  const pontos = pontosDoModelo(modelo);
  const ordemDoPonto = new Map(pontos.map((p, i) => [p.chave, i]));
  const geral = zerado();
  const secoes = new Map();
  const linhas = new Map();
  const itens = new Map();
  const condutas = new Map((modelo.conduta?.opcoes ?? []).map((o) => [o.valor, { valor: o.valor, rotulo: o.rotulo, quantidade: 0 }]));
  const sub = intervalo.subperiodos.map((s) => ({ ...s, auditorias: 0, ...zerado() }));
  const lista = [];

  // Every section/row of the template is listed, even with no answers ("—").
  for (const p of pontos) {
    if (!secoes.has(p.secaoId)) secoes.set(p.secaoId, { id: p.secaoId, titulo: p.secaoTitulo, ...zerado() });
    if (p.linhaId && !linhas.has(p.linhaId)) linhas.set(p.linhaId, { id: p.linhaId, rotulo: p.linhaRotulo, ...zerado() });
  }

  const ordenadas = [...auditorias].sort((a, b) => String(a.data_referencia).localeCompare(String(b.data_referencia)) || a.id - b.id);
  for (const a of ordenadas) {
    const r = resumir(modelo, a.respostas ?? {});
    acumular(geral, r);
    for (const s of r.secoes) acumular(secoes.get(s.id), s);
    for (const l of r.linhas) acumular(linhas.get(l.id), l);

    const data = String(a.data_referencia ?? '').slice(0, 10);
    const s = sub.find((x) => data >= x.inicio && data <= x.fim);
    if (s) { s.auditorias++; acumular(s, r); }

    for (const nc of r.naoConformidades) {
      const item = itens.get(nc.chave) ?? { chave: nc.chave, secao: nc.secao, texto: nc.texto, linha: nc.linha, ocorrencias: 0, observacoes: [] };
      item.ocorrencias++;
      if (nc.obs) item.observacoes.push({ data, obs: nc.obs, auditoria: a.id });
      itens.set(nc.chave, item);
      if (nc.conduta && condutas.has(nc.conduta)) condutas.get(nc.conduta).quantidade++;
    }

    const campos = a.campos ?? {};
    lista.push({
      id: a.id,
      data,
      turno: campos.turno ?? null,
      auditor: campos.auditor || campos.avaliador || a.autor || null,
      total: r.total,
      respondidos: r.respondidos,
      conformes: r.conformes,
      naoConformes: r.naoConformes,
      naoAplica: r.naoAplica,
      conformidade: r.conformidade,
    });
  }

  return {
    ...fechar(geral),
    quantidade: lista.length,
    auditorias: lista,
    subperiodos: sub.map(fechar),
    secoes: [...secoes.values()].map(fechar),
    linhas: modelo.tipo === 'matriz' ? [...linhas.values()].map(fechar) : [],
    // Most frequent first; ties in the template's order.
    itensNaoConformes: [...itens.values()].sort((a, b) => b.ocorrencias - a.ocorrencias || ordemDoPonto.get(a.chave) - ordemDoPonto.get(b.chave)),
    condutas: [...condutas.values()],
  };
}
