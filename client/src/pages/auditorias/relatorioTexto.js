// Helpers of the report documents, the same rules as the server
// (server/src/auditorias/relatorioModelo.js): section numbers and the text
// markup — "# " subtitle, "- " list item, **bold**.

/** Level 1 → "1", "2"…; level 2 → "3.1", "3.2"… */
export function numerarSecoes(secoes) {
  let a = 0;
  let b = 0;
  return secoes.map((s) => {
    if (s.nivel === 1) { a++; b = 0; return { ...s, numero: String(a) }; }
    b++;
    return { ...s, numero: `${a}.${b}` };
  });
}

export function blocosDoTexto(texto) {
  return String(texto ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    if (l.startsWith('# ')) return { tipo: 'titulo', texto: l.slice(2).trim() };
    if (l.startsWith('- ')) return { tipo: 'item', texto: l.slice(2).trim() };
    return { tipo: 'paragrafo', texto: l };
  });
}

export function trechos(texto) {
  return String(texto ?? '').split(/(\*\*[^*]+\*\*)/).filter(Boolean)
    .map((t) => (/^\*\*[^*]+\*\*$/.test(t) ? { texto: t.slice(2, -2), negrito: true } : { texto: t }));
}

export const PAPEIS = { elaboracao: 'Elaboração', revisao: 'Revisão', aprovacao: 'Aprovação' };

/** Stages of a report (server: src/auditorias/assinaturas.js) and the tag class of each. */
export const ETAPAS = {
  rascunho: { rotulo: 'Rascunho', tag: 'status-aguardando' },
  emitido: { rotulo: 'Aguardando revisão', tag: 'status-em_andamento' },
  revisado: { rotulo: 'Aguardando aprovação', tag: 'status-em_andamento' },
  aprovado: { rotulo: 'Aprovado', tag: 'status-concluido' },
};

/** "03/12/2026" and "14:05" of a DATETIME string. */
export function dataHoraDaAssinatura(valor) {
  const [data = '', hora = ''] = String(valor ?? '').split(/[ T]/);
  const [a, m, d] = data.split('-');
  return { data: d && m && a ? `${d}/${m}/${a}` : '', hora: hora.slice(0, 5) };
}

/** Stamp of an electronic signature, as printed in place of the hand-signature line. */
export function partesDoCarimbo(bloco) {
  const { data, hora } = dataHoraDaAssinatura(bloco.assinadoEm);
  const quem = [bloco.cargo, bloco.registro].filter(Boolean).map((x) => `, ${x}`).join('');
  return { antes: 'Documento assinado eletronicamente por ', nome: bloco.nome, depois: `${quem}, em ${data}, às ${hora}.` };
}

export const SITUACOES = [
  { valor: 'nc', rotulo: 'Não conformidade' },
  { valor: 'tratada', rotulo: 'Não conformidade identificada, tratativa concluída' },
  { valor: 'melhoria', rotulo: 'Oportunidade de melhoria' },
];

/** Deadline choices: each writes the standard sentence after the recommendation (same as the server). */
export const PRAZOS = [
  { valor: 'imediato', rotulo: 'Imediato', frase: 'Prazo: imediato, com adequação durante a auditoria e manutenção contínua da prática.' },
  { valor: '7', rotulo: '7 dias', frase: 'Recomenda-se prazo de até 7 dias corridos, a contar da ciência do relatório.' },
  { valor: '15', rotulo: '15 dias', frase: 'Recomenda-se prazo de até 15 dias corridos, a contar da ciência do relatório.' },
  { valor: '30', rotulo: '30 dias', frase: 'Recomenda-se prazo de até 30 dias corridos, a contar da ciência do relatório.' },
  { valor: '60', rotulo: '60 dias', frase: 'Recomenda-se prazo de até 60 dias corridos, a contar da ciência do relatório.' },
  { valor: '90', rotulo: '90 dias', frase: 'Recomenda-se prazo de até 90 dias corridos, a contar da ciência do relatório.' },
  { valor: 'gestao', rotulo: 'A definir', frase: 'Prazo a definir pela gestão responsável, conforme prioridade e planejamento institucional.' },
];

export function textoDaRecomendacao(nc) {
  const frase = PRAZOS.find((p) => p.valor === nc?.prazo)?.frase;
  return [String(nc?.recomendacao ?? '').trim(), frase].filter(Boolean).join('\n');
}

export const rotuloSituacao = (v) => SITUACOES.find((s) => s.valor === v)?.rotulo ?? 'Não conformidade';

export const numeroDoRelatorio = (r) => (r?.numero ? `${String(r.numero).padStart(3, '0')}/${r.ano}` : null);

/** Downloads a file from the API (name from Content-Disposition). */
export async function baixarArquivo(url, nomePadrao = 'arquivo') {
  const res = await fetch(url);
  if (!res.ok) {
    let mensagem = `Erro ${res.status}`;
    try { mensagem = (await res.json()).erro || mensagem; } catch { /* not JSON */ }
    throw new Error(mensagem);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = m ? decodeURIComponent(m[1]) : nomePadrao;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/** Today as YYYY-MM-DD (local). */
export const hoje = () => new Date().toLocaleDateString('sv-SE');

const iso = (d) => d.toLocaleDateString('sv-SE');

/**
 * Range of a new report: semanal (Monday–Sunday of `ref`), mensal (YYYY-MM),
 * trimestral (YYYY-Tn) or personalizado (inicio/fim as given).
 */
export function intervaloDe(tipo, ref, inicio, fim) {
  if (tipo === 'semanal') {
    const d = new Date(`${ref}T12:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const f = new Date(d);
    f.setDate(f.getDate() + 6);
    return { inicio: iso(d), fim: iso(f) };
  }
  if (tipo === 'mensal') {
    if (!/^\d{4}-\d{2}$/.test(ref ?? '')) return null;
    const [y, m] = ref.split('-').map(Number);
    return { inicio: `${ref}-01`, fim: iso(new Date(y, m, 0, 12)) };
  }
  if (tipo === 'trimestral') {
    const m = /^(\d{4})-T([1-4])$/.exec(ref ?? '');
    if (!m) return null;
    const y = Number(m[1]);
    const t = Number(m[2]);
    return { inicio: iso(new Date(y, (t - 1) * 3, 1, 12)), fim: iso(new Date(y, t * 3, 0, 12)) };
  }
  if (!inicio || !fim || fim < inicio) return null;
  return { inicio, fim };
}
