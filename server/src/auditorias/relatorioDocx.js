// A report document as a Word file, laid out by the Norma Zero (ACQUAMA.QUAL.NOR.001):
//   4.1  letterhead (logos) and control header on every page: tipo, título,
//        código, versão, emissão, próxima revisão;
//   4.2  Arial 12, justified, 1.5 line spacing, first-line indent 1.25 cm,
//        margins top 3 cm, bottom/left/right 2 cm; section titles in capitals, bold, numbered;
//   4.4  page numbers from the second page, bottom right;
//   4.5  elaboração / revisão / aprovação with name and position.
// The body follows the SCIRAS prótese report (sections, findings as boxes, signatures).
import {
  AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, LevelFormat, Packer, PageNumber, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { blocosDoTexto, numerarSecoes, trechos, textoDaRecomendacao, PAPEIS_ASSINATURA, SITUACOES_NC } from './relatorioModelo.js';
import { partesDoCarimbo, dataHoraDaAssinatura } from './assinaturas.js';

const CM = 567; // twips
const FONTE = 'Arial';
const TAMANHO = 24; // half-points = 12 pt
const LARGURA_UTIL = 21 * CM - 4 * CM; // A4 minus 2 cm on each side
const COR_TITULO_NC = 'E8F4F3';

const ddmmaaaa = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : '—');
const pct = (v) => (v == null ? '—' : `${String(v).replace('.', ',')}%`);

const run = (texto, extra = {}) => new TextRun({ text: texto, font: FONTE, size: TAMANHO, ...extra });
const runs = (texto, extra = {}) => trechos(texto).map((t) => run(t.texto, { bold: t.negrito || extra.bold, ...extra, ...(t.negrito ? { bold: true } : {}) }));

function paragrafo(texto, { recuo = true, alinhamento = AlignmentType.JUSTIFIED, extra = {}, antes = 0, depois = 120 } = {}) {
  return new Paragraph({
    alignment: alinhamento,
    spacing: { line: 360, before: antes, after: depois },
    indent: recuo ? { firstLine: Math.round(1.25 * CM) } : undefined,
    children: runs(texto, extra),
  });
}

/** Text with the template markup ("# " subtitle, "- " item) → paragraphs. */
function paragrafosDoTexto(texto) {
  return blocosDoTexto(texto).map((b) => {
    if (b.tipo === 'titulo') return paragrafo(b.texto, { recuo: false, extra: { bold: true }, antes: 120 });
    if (b.tipo === 'item') {
      return new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: 360, after: 60 },
        numbering: { reference: 'marcador', level: 0 },
        children: runs(b.texto),
      });
    }
    return paragrafo(b.texto);
  });
}

function tituloDeSecao(s) {
  const texto = `${s.numero} ${s.nivel === 1 ? s.titulo.toUpperCase() : s.titulo}`;
  return new Paragraph({
    spacing: { before: 360, after: 120, line: 360 },
    indent: s.nivel === 2 ? { left: Math.round(1.25 * CM) } : undefined,
    keepNext: true,
    children: [run(texto, { bold: true })],
  });
}

const borda = { style: BorderStyle.SINGLE, size: 4, color: '808080' };
const bordas = { top: borda, bottom: borda, left: borda, right: borda };

function celula(conteudo, { largura, sombra, colunas, alinhamento = AlignmentType.LEFT, tamanho = TAMANHO } = {}) {
  const filhos = (Array.isArray(conteudo) ? conteudo : [conteudo]).map((c) => (c instanceof Paragraph ? c
    : new Paragraph({ alignment: alinhamento, children: typeof c === 'string' ? runs(c, { size: tamanho }) : c })));
  return new TableCell({
    children: filhos,
    width: largura ? { size: largura, type: WidthType.DXA } : undefined,
    columnSpan: colunas,
    borders: bordas,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    shading: sombra ? { type: ShadingType.CLEAR, color: 'auto', fill: sombra } : undefined,
  });
}

function tabela(linhas, larguras) {
  return new Table({
    width: { size: LARGURA_UTIL, type: WidthType.DXA },
    columnWidths: larguras,
    rows: linhas,
  });
}

const espaco = () => new Paragraph({ spacing: { after: 120 }, children: [] });

/**
 * Photos as numbered figures (Norma Zero 4.3): centred image, "FIGURA N" in
 * capitals size 10, the description below. `fig` = { imagens: Map(id → image), n }.
 * Photos no longer in the database are skipped.
 */
function figuras(lista, fig) {
  const LARGURA_MAX = 454; // 12 cm at 96 dpi
  const ALTURA_MAX = 340; // 9 cm
  const saida = [];
  for (const f of lista ?? []) {
    const img = fig.imagens.get(f.id);
    if (!img?.largura || !img?.altura) continue;
    const escala = Math.min(LARGURA_MAX / img.largura, ALTURA_MAX / img.altura, 1);
    fig.n += 1;
    const descricao = [f.legenda, f.data ? `registro de ${ddmmaaaa(f.data)}` : null].filter(Boolean).join(' – ');
    saida.push(
      new Paragraph({
        alignment: AlignmentType.CENTER, spacing: { before: 120, after: 40 }, keepNext: true,
        children: [new ImageRun({
          type: img.tipo === 'image/png' ? 'png' : 'jpg',
          data: img.imagem,
          transformation: { width: Math.round(img.largura * escala), height: Math.round(img.altura * escala) },
        })],
      }),
      new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [run(`FIGURA ${fig.n}`, { size: 20, bold: true })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [run(descricao || 'Evidência da auditoria', { size: 20 })] }),
    );
  }
  return saida;
}

// --- Header / footer -------------------------------------------------------

function cabecalho(c, timbrado) {
  const pequeno = 18; // 9 pt
  const rotulo = (t) => celula([new Paragraph({ children: [run(t, { size: pequeno, bold: true })] })], { largura: Math.round(LARGURA_UTIL * 0.18) });
  const centro = (t) => celula([new Paragraph({ alignment: AlignmentType.CENTER, children: [run(t, { size: 20, bold: true })] })], { largura: Math.round(LARGURA_UTIL * 0.5) });
  const direita = (linhas) => celula(linhas.map((l) => new Paragraph({ children: [run(l, { size: pequeno })] })), { largura: Math.round(LARGURA_UTIL * 0.32) });
  const filhos = [];
  if (timbrado) {
    const largura = 642; // 17 cm at 96 dpi
    filhos.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [new ImageRun({
        type: timbrado.tipo === 'image/jpeg' ? 'jpg' : 'png',
        data: timbrado.imagem,
        transformation: { width: largura, height: Math.round((largura * timbrado.altura) / timbrado.largura) },
      })],
    }));
  }
  filhos.push(tabela([
    new TableRow({ children: [rotulo('Tipo de Documento'), centro(c.tipo || 'RELATÓRIO'), direita([`Código: ${c.codigo || '—'}`])] }),
    new TableRow({
      children: [rotulo('Título do Documento'), centro(c.titulo || ''), direita([
        `Versão: ${c.versao || '—'}`, `Emissão: ${ddmmaaaa(c.emissao)}`, `Próxima revisão: ${ddmmaaaa(c.proximaRevisao)}`,
      ])],
    }),
  ], [Math.round(LARGURA_UTIL * 0.18), Math.round(LARGURA_UTIL * 0.5), Math.round(LARGURA_UTIL * 0.32)]));
  filhos.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  return new Header({ children: filhos });
}

const rodapeNumerado = () => new Footer({
  children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ font: FONTE, size: 20, children: [PageNumber.CURRENT] })] })],
});

// --- Body ------------------------------------------------------------------

function tabelaIdentificacao(r) {
  const id = r.identificacao ?? {};
  const linhas = [
    ['Setor auditado', id.setor],
    ['Profissional responsável', id.responsavel],
    ['Direção vinculada', id.direcao],
    ['E-mail do setor', id.email],
    ['Mês de competência', id.competencia],
    ['Ano', id.ano],
    ['Período', r.periodo?.texto],
    ['Relatório nº', r.numero || (r.rascunho ? 'rascunho (número dado na emissão)' : '—')],
  ];
  const l1 = Math.round(LARGURA_UTIL * 0.35);
  const l2 = LARGURA_UTIL - l1;
  return tabela(linhas.map(([rotulo, valor]) => new TableRow({
    children: [celula([new Paragraph({ children: [run(`${rotulo}:`, { bold: true })] })], { largura: l1 }), celula(valor || '—', { largura: l2 })],
  })), [l1, l2]);
}

function quadro(numero, titulo, cabecalhos, linhas, larguras, fonte) {
  const cab = new TableRow({
    tableHeader: true,
    children: cabecalhos.map((h, i) => celula([new Paragraph({ alignment: i ? AlignmentType.CENTER : AlignmentType.LEFT, children: [run(h, { bold: true, size: 20 })] })], { largura: larguras[i], sombra: COR_TITULO_NC })),
  });
  const corpo = linhas.length ? linhas.map((l) => new TableRow({
    children: l.map((v, i) => celula(String(v ?? '—'), { largura: larguras[i], alinhamento: i ? AlignmentType.CENTER : AlignmentType.LEFT, tamanho: 20 })),
  })) : [new TableRow({ children: [celula('Nenhuma auditoria concluída no período.', { colunas: cabecalhos.length, tamanho: 20 })] })];
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 240, after: 60 }, keepNext: true, children: [run(`Quadro ${numero} – ${titulo}`, { size: 20 })] }),
    tabela([cab, ...corpo], larguras),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 240 }, children: [run(`Fonte: ${fonte}`, { size: 20 })] }),
  ];
}

function analise(r, fig) {
  const an = r.analise ?? {};
  const resumo = r.resumo ?? {};
  const filhos = [];
  if (an.intro) filhos.push(...paragrafosDoTexto(an.intro));
  if (an.tabelas) {
    const fonte = `fichas de auditoria do período (${r.periodo?.texto ?? ''}).`;
    const l = [Math.round(LARGURA_UTIL * 0.52), Math.round(LARGURA_UTIL * 0.14), Math.round(LARGURA_UTIL * 0.14), Math.round(LARGURA_UTIL * 0.2)];
    filhos.push(...quadro(1, 'Conformidade por seção', ['Seção', 'C', 'NC', 'Conformidade'],
      (resumo.secoes ?? []).map((s) => [s.titulo, s.conformes, s.naoConformes, pct(s.conformidade)]), l, fonte));
    filhos.push(...quadro(2, 'Auditorias concluídas no período', ['Data', 'Auditor(a)', 'NC', 'Conformidade'],
      (resumo.auditorias ?? []).map((a) => [ddmmaaaa(a.data), a.auditor || '—', a.naoConformes, pct(a.conformidade)]),
      [Math.round(LARGURA_UTIL * 0.2), Math.round(LARGURA_UTIL * 0.46), Math.round(LARGURA_UTIL * 0.14), Math.round(LARGURA_UTIL * 0.2)], fonte));
  }
  const situacao = (v) => SITUACOES_NC.find((s) => s.valor === v)?.rotulo ?? 'Não conformidade';
  for (const nc of an.ncs ?? []) {
    const rotulado = (rotulo, texto) => {
      const blocos = blocosDoTexto(texto);
      const primeiro = blocos.shift();
      return [
        new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: [run(`${rotulo}: `, { bold: true }), ...runs(primeiro?.texto ?? '—')] }),
        ...blocos.map((b) => new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: runs(b.tipo === 'item' ? `• ${b.texto}` : b.texto) })),
      ];
    };
    filhos.push(tabela([
      new TableRow({ cantSplit: true, children: [celula([new Paragraph({ children: [run(`${nc.titulo} – ${situacao(nc.situacao)}`, { bold: true })] })], { largura: LARGURA_UTIL, sombra: COR_TITULO_NC })] }),
      new TableRow({ children: [celula(rotulado('Avaliador', nc.avaliador), { largura: LARGURA_UTIL })] }),
      new TableRow({ children: [celula(rotulado('Descrição primária', nc.descricao), { largura: LARGURA_UTIL })] }),
      new TableRow({ children: [celula(rotulado('Recomendação de melhoria e prazo de execução', textoDaRecomendacao(nc)), { largura: LARGURA_UTIL })] }),
    ], [LARGURA_UTIL]));
    filhos.push(...figuras(nc.evidencias, fig));
    filhos.push(espaco());
  }
  if (!(an.ncs ?? []).length) filhos.push(paragrafo('Não foram identificadas não conformidades no período.'));
  if (an.nota) filhos.push(paragrafo(an.nota, { recuo: false, extra: { italics: true } }));
  return filhos;
}

function assinaturas(r) {
  const largura = Math.round(LARGURA_UTIL / 3);
  const linhaCarimbo = { style: BorderStyle.SINGLE, size: 4, color: '5B7DB1', space: 2 };
  const bordaCarimbo = { top: linhaCarimbo, bottom: linhaCarimbo, left: linhaCarimbo, right: linhaCarimbo };
  const centro = (filhos, extra = {}) => new Paragraph({ alignment: AlignmentType.CENTER, ...extra, children: filhos });
  // Signed electronically: the stamp takes the place of the line for a hand signature (as in the Planner de Ofícios).
  const cel = (a) => {
    const papel = PAPEIS_ASSINATURA.find((p) => p.id === a.papel)?.rotulo ?? a.papel;
    const carimbo = a.assinadoEm ? partesDoCarimbo(a) : null;
    return celula([
      centro([run(papel.toUpperCase(), { bold: true, size: 20 })]),
      carimbo
        ? centro([run(carimbo.antes, { size: 15 }), run(carimbo.nome, { size: 15, bold: true }), run(carimbo.depois, { size: 15 })],
          { spacing: { before: 120, after: 120 }, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF4FB' }, border: bordaCarimbo })
        : centro([run('______________________________', { size: 20 })], { spacing: { before: 480 } }),
      centro([run(a.nome || 'Nome', { size: 20, bold: true })]),
      centro([run(a.cargo || 'Cargo', { size: 18 })]),
      ...(a.registro ? [centro([run(a.registro, { size: 18 })])] : []),
      centro([run(carimbo ? `DATA: ${dataHoraDaAssinatura(a.assinadoEm).data}` : 'DATA: ____/____/____', { size: 18 })], { spacing: { before: 120 } }),
    ], { largura });
  };
  return [
    new Paragraph({ spacing: { before: 480, after: 120 }, keepNext: true, children: [run('ASSINATURAS', { bold: true })] }),
    tabela([new TableRow({ cantSplit: true, children: (r.assinaturas ?? []).map(cel) })], [largura, largura, largura]),
  ];
}

/**
 * The Word file of a report. `relatorio` is the stored content plus
 * `numero` ("001/2026" or null) and `rascunho`; `timbrado` the letterhead
 * image ({ tipo, imagem, largura, altura }) or null.
 */
export async function gerarDocx(relatorio, { timbrado = null, imagens = new Map() } = {}) {
  const fig = { imagens, n: 0 };
  const corpo = [];
  if (relatorio.rascunho) {
    corpo.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [run('RASCUNHO – DOCUMENTO AINDA NÃO EMITIDO', { bold: true, color: 'B42318' })] }));
  }
  for (const s of numerarSecoes(relatorio.secoes ?? [])) {
    corpo.push(tituloDeSecao(s));
    if (s.tipo === 'dados') corpo.push(tabelaIdentificacao(relatorio));
    else if (s.tipo === 'analise') corpo.push(...analise(relatorio, fig));
    else corpo.push(...paragrafosDoTexto(s.texto));
  }
  corpo.push(...assinaturas(relatorio));
  // Photos of the audit as a whole: an appendix made by the author (Norma Zero 9.5).
  const apendice = figuras(relatorio.registros, fig);
  if (apendice.length) {
    corpo.push(new Paragraph({ pageBreakBefore: true, spacing: { after: 240 }, children: [run('APÊNDICE A – REGISTRO FOTOGRÁFICO DA AUDITORIA', { bold: true })] }));
    corpo.push(...apendice);
  }

  const header = cabecalho(relatorio.controle ?? {}, timbrado);
  const doc = new Document({
    creator: 'Visão Clínica',
    title: relatorio.controle?.titulo ?? 'Relatório de auditoria',
    styles: { default: { document: { run: { font: FONTE, size: TAMANHO } } } },
    numbering: {
      config: [{
        reference: 'marcador',
        levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }],
      }],
    },
    sections: [{
      properties: {
        titlePage: true,
        page: {
          size: { width: 21 * CM, height: Math.round(29.7 * CM) },
          margin: { top: 3 * CM, bottom: 2 * CM, left: 2 * CM, right: 2 * CM, header: Math.round(0.8 * CM), footer: Math.round(0.8 * CM) },
        },
      },
      headers: { default: header, first: cabecalho(relatorio.controle ?? {}, timbrado) },
      footers: { default: rodapeNumerado(), first: new Footer({ children: [new Paragraph({ children: [] })] }) },
      children: corpo,
    }],
  });
  return Packer.toBuffer(doc);
}
