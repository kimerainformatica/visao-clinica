// Rules of an audit, independent of the database: which answers a template
// accepts, the "consolidado" (conformity rate) and what is still missing to
// conclude. Pure functions so the tests run without MySQL.
import { ESCALAS, VALORES_ANTIGOS } from './modelos.js';
import { ErroValidacao } from '../lib/erros.js';

const LIMITE_OBS = 500;
const LIMITE_TEXTO = 200;
const LIMITE_TEXTO_LONGO = 4000;

/**
 * Every answerable point of a template, in display order.
 * checklist: one per item (chave = item id).
 * matriz: one per row × group × column (chave = 'linha.grupo.coluna').
 */
export function pontosDoModelo(modelo) {
  if (modelo.tipo === 'matriz') {
    const pontos = [];
    for (const linha of modelo.linhas.itens) {
      for (const grupo of modelo.grupos) {
        for (const coluna of grupo.colunas) {
          pontos.push({
            chave: `${linha.id}.${grupo.id}.${coluna.id}`,
            secaoId: grupo.id, secaoTitulo: grupo.titulo,
            linhaId: linha.id, linhaRotulo: linha.rotulo,
            texto: coluna.rotulo,
          });
        }
      }
    }
    return pontos;
  }
  return modelo.secoes.flatMap((s) => s.itens.map((i) => ({ chave: i.id, secaoId: s.id, secaoTitulo: s.titulo, texto: i.texto })));
}

/** Conduta slots of a matriz template: one per row × group with `conduta: true`. */
export function condutasDoModelo(modelo) {
  if (modelo.tipo !== 'matriz') return [];
  return modelo.linhas.itens.flatMap((linha) => modelo.grupos.filter((g) => g.conduta).map((g) => ({
    chave: `${linha.id}.${g.id}.conduta`, linhaId: linha.id, linhaRotulo: linha.rotulo, grupoId: g.id, grupoTitulo: g.titulo,
  })));
}

const opcoesDaEscala = (modelo) => ESCALAS[modelo.escala].opcoes;

/**
 * Keeps only known keys with valid values. Unknown keys are dropped (an old
 * client after a template change); an invalid value is an error.
 * Shape: { chave: { valor, obs? } }. An answer without valor and obs is removed.
 */
export function normalizarRespostas(modelo, bruto) {
  if (bruto == null) return {};
  if (typeof bruto !== 'object' || Array.isArray(bruto)) throw new ErroValidacao('Respostas em formato inválido');
  const validos = new Set(opcoesDaEscala(modelo).map((o) => o.valor));
  const valoresConduta = new Set((modelo.conduta?.opcoes ?? []).map((o) => o.valor));
  const chavesPontos = new Set(pontosDoModelo(modelo).map((p) => p.chave));
  const chavesConduta = new Set(condutasDoModelo(modelo).map((c) => c.chave));
  const limpo = {};
  const erros = [];

  for (const [chave, resposta] of Object.entries(bruto)) {
    const ehPonto = chavesPontos.has(chave);
    const ehConduta = chavesConduta.has(chave);
    if (!ehPonto && !ehConduta) continue;
    const r = typeof resposta === 'string' ? { valor: resposta } : (resposta ?? {});
    let valor = r.valor == null || r.valor === '' ? null : String(r.valor);
    // Old CME scale (Sim/Não) from a draft kept offline before the change.
    if (ehPonto && valor !== null && Object.hasOwn(VALORES_ANTIGOS, valor)) valor = VALORES_ANTIGOS[valor];
    const obs = modelo.observacaoPorItem && ehPonto && typeof r.obs === 'string' ? r.obs.trim().slice(0, LIMITE_OBS) : '';

    if (valor !== null && !(ehPonto ? validos : valoresConduta).has(valor)) {
      erros.push(`Resposta "${valor}" inválida em ${chave}`);
      continue;
    }
    if (valor === null && !obs) continue;
    limpo[chave] = obs ? { valor, obs } : { valor };
  }
  if (erros.length) throw new ErroValidacao(erros);
  return limpo;
}

const RE_DATA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Header/footer fields of the template; unknown fields dropped, types checked. */
export function normalizarCampos(modelo, bruto) {
  if (bruto == null) return {};
  if (typeof bruto !== 'object' || Array.isArray(bruto)) throw new ErroValidacao('Campos em formato inválido');
  const limpo = {};
  const erros = [];
  for (const campo of modelo.campos) {
    const v = bruto[campo.id];
    if (v == null || v === '') continue;
    const s = String(v).trim();
    if (!s) continue;
    if (campo.tipo === 'data' && !RE_DATA.test(s)) erros.push(`${campo.rotulo}: use uma data válida`);
    else if (campo.tipo === 'mes' && !RE_MES.test(s)) erros.push(`${campo.rotulo}: use um mês válido`);
    else if (campo.tipo === 'hora' && !RE_HORA.test(s)) erros.push(`${campo.rotulo}: use um horário válido (hh:mm)`);
    else if (campo.tipo === 'opcao' && !campo.opcoes.some((o) => o.valor === s)) erros.push(`${campo.rotulo}: opção inválida`);
    else limpo[campo.id] = s.slice(0, campo.tipo === 'texto_longo' ? LIMITE_TEXTO_LONGO : LIMITE_TEXTO);
  }
  if (erros.length) throw new ErroValidacao(erros);
  return limpo;
}

/** Initial header of a new audit: fields marked `padrao: 'usuario'` get the auditor's name; dates get today. */
export function camposIniciais(modelo, { nomeUsuario, hoje }) {
  const campos = {};
  for (const c of modelo.campos) {
    if (c.padrao === 'usuario' && nomeUsuario) campos[c.id] = nomeUsuario;
    else if (c.tipo === 'data' && c.obrigatorio) campos[c.id] = hoje;
    else if (c.tipo === 'mes' && c.obrigatorio) campos[c.id] = hoje.slice(0, 7);
  }
  return campos;
}

/** Date the audit refers to, used to sort and filter: the audit date, or the 1st of the audited month. */
export function dataReferencia(campos) {
  if (campos.data) return campos.data;
  if (campos.competencia) return `${campos.competencia}-01`;
  return null;
}

const taxa = (conformes, naoConformes) => (conformes + naoConformes > 0
  ? Math.round((conformes / (conformes + naoConformes)) * 1000) / 10
  : null);

function contador() {
  return { total: 0, respondidos: 0, conformes: 0, naoConformes: 0, naoAplica: 0 };
}

function somar(c, conforme) {
  c.respondidos++;
  if (conforme === true) c.conformes++;
  else if (conforme === false) c.naoConformes++;
  else c.naoAplica++;
}

const fechar = (c) => ({ ...c, conformidade: taxa(c.conformes, c.naoConformes) });

/**
 * The "consolidado": conformity = conforming ÷ (conforming + non-conforming).
 * "Não se aplica" and unanswered points stay out of the rate. Broken down by
 * section/group and, in a matriz, by row; non-conformities listed with notes.
 */
export function resumir(modelo, respostas = {}) {
  const porValor = new Map(opcoesDaEscala(modelo).map((o) => [o.valor, o.conforme]));
  const geral = contador();
  const secoes = new Map();
  const linhas = new Map();
  const naoConformidades = [];

  for (const p of pontosDoModelo(modelo)) {
    const s = secoes.get(p.secaoId) ?? { id: p.secaoId, titulo: p.secaoTitulo, ...contador() };
    secoes.set(p.secaoId, s);
    let l = null;
    if (p.linhaId) {
      l = linhas.get(p.linhaId) ?? { id: p.linhaId, rotulo: p.linhaRotulo, ...contador(), condutasPendentes: 0 };
      linhas.set(p.linhaId, l);
    }
    for (const c of [geral, s, l].filter(Boolean)) c.total++;

    const r = respostas[p.chave];
    if (!r?.valor || !porValor.has(r.valor)) continue;
    const conforme = porValor.get(r.valor);
    for (const c of [geral, s, l].filter(Boolean)) somar(c, conforme);
    if (conforme === false) {
      naoConformidades.push({
        chave: p.chave, secao: p.secaoTitulo, texto: p.texto, linha: p.linhaRotulo ?? null, obs: r.obs ?? '',
        conduta: p.linhaId ? respostas[`${p.linhaId}.${p.secaoId}.conduta`]?.valor ?? null : null,
      });
    }
  }

  // A group with any NC in a row needs its conduta (Notificação/Orientação).
  let condutasPendentes = 0;
  for (const c of condutasDoModelo(modelo)) {
    const grupo = modelo.grupos.find((g) => g.id === c.grupoId);
    const temNc = grupo.colunas.some((col) => porValor.get(respostas[`${c.linhaId}.${c.grupoId}.${col.id}`]?.valor) === false);
    if (temNc && !respostas[c.chave]?.valor) {
      condutasPendentes++;
      linhas.get(c.linhaId).condutasPendentes++;
    }
  }

  return {
    ...fechar(geral),
    condutasPendentes,
    secoes: [...secoes.values()].map(fechar),
    linhas: modelo.tipo === 'matriz' ? [...linhas.values()].map(fechar) : [],
    naoConformidades,
  };
}

/** What still blocks concluding the audit, in words for the auditor. Empty = can conclude. */
export function pendencias(modelo, campos = {}, respostas = {}) {
  const lista = [];
  for (const c of modelo.campos) {
    if (c.obrigatorio && !campos[c.id]) lista.push(`Preencha "${c.rotulo}"`);
  }
  const r = resumir(modelo, respostas);
  const faltam = r.total - r.respondidos;
  if (faltam > 0) {
    if (modelo.tipo === 'matriz') {
      const linhasIncompletas = r.linhas.filter((l) => l.respondidos < l.total).map((l) => l.id);
      lista.push(`${faltam} ${faltam === 1 ? 'ponto sem resposta' : 'pontos sem resposta'} (${modelo.linhas.rotulo.toLowerCase()} ${linhasIncompletas.join(', ')})`);
    } else {
      lista.push(`${faltam} ${faltam === 1 ? 'item sem resposta' : 'itens sem resposta'}`);
    }
  }
  if (r.condutasPendentes > 0) {
    lista.push(`${r.condutasPendentes} ${r.condutasPendentes === 1 ? 'não conformidade sem código de conduta' : 'não conformidades sem código de conduta'}`);
  }
  return lista;
}
