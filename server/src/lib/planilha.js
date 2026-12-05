// Formatted Excel extraction with the institute's identity. Callers describe
// the document; this file only draws it.
//
// Divided document (sections with a title): a "Resumo" sheet with the logo,
// the filters, the summary and an index linking to each sheet; then one sheet
// per section (professional, day…), each with the logo, its band, a link back
// to the summary, a frozen header with Excel's filter, the rows and a subtotal.
// Single table (one untitled section): everything on one sheet.
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.join(__dirname, '..', 'assets', 'logo-acqua.png');

// Instituto ACQUA palette (same tokens as the screens).
const COR = {
  escuro: 'FF0B3D44', destaque: 'FF0F7C72', claro: 'FFE6F4F2', zebra: 'FFF6FAFA', link: 'FF0F6E8C',
  pendente: 'FFFFF3D6', alerta: 'FFFCE4E4', borda: 'FFD3E9E6', suave: 'FF4F6F73', branco: 'FFFFFFFF',
};
const FORMATO = { data: 'dd/mm/yyyy', numero: '#,##0', moeda: '"R$" #,##0.00', percentual: '0%' };
const preenchimento = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const MIN_COLUNAS = 6;
export const NOME_RESUMO = 'Resumo';

/** 'YYYY-MM-DD' → Excel date (UTC, so the day never shifts). */
function valorCelula(v, tipo) {
  if (v == null || v === '') return null;
  if (tipo === 'data' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  return v;
}

const doisDigitos = (n) => String(n).padStart(2, '0');
function agoraTexto(d = new Date()) {
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

/** Valid, unique sheet name (Excel: up to 31 characters, none of []:*?/\). */
export function nomeDeAba(texto, usados) {
  const base = String(texto ?? '').replace(/[[\]:*?/\\]/g, '-').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').slice(0, 31).trim() || 'Aba';
  let nome = base;
  for (let i = 2; usados.has(nome.toLowerCase()); i++) {
    const sufixo = ` (${i})`;
    nome = `${base.slice(0, 31 - sufixo.length).trim()}${sufixo}`;
  }
  usados.add(nome.toLowerCase());
  return nome;
}
const linkParaAba = (nome) => `#'${nome.replace(/'/g, "''")}'!A1`;

/** Drawing helpers bound to one sheet; `r` is the next free row. */
function desenhista(wb, ws, n, logo) {
  const d = { r: 1 };
  // Excel does not grow merged cells to fit wrapped text: estimate the lines.
  const larguraTotal = Array.from({ length: n }, (_, i) => ws.getColumn(i + 1).width ?? 14).reduce((s, w) => s + w, 0);
  const alturaPara = (texto, tamanho) => {
    const linhas = Math.max(1, Math.ceil((String(texto).length * (tamanho / 10) * 1.05) / larguraTotal));
    return linhas > 1 ? linhas * tamanho * 1.45 : null;
  };

  d.faixa = (valor, { font, fill, altura, alinhamento = 'left' } = {}) => {
    ws.mergeCells(d.r, 1, d.r, n);
    const c = ws.getCell(d.r, 1);
    c.value = valor;
    c.font = { name: 'Calibri', size: 10, ...font };
    c.alignment = { vertical: 'middle', horizontal: alinhamento, wrapText: true };
    if (fill) c.fill = preenchimento(fill);
    const estimada = typeof valor === 'string' ? alturaPara(valor, c.font.size) : null;
    if (altura || estimada) ws.getRow(d.r).height = Math.max(altura ?? 0, estimada ?? 0);
    d.r++;
    return c;
  };

  d.identidade = (doc, titulo = doc.titulo) => {
    if (logo != null) ws.addImage(logo, { tl: { col: 0.1, row: 0.25 }, ext: { width: 236, height: 72 }, editAs: 'oneCell' });
    for (let i = 1; i <= 4; i++) ws.getRow(i).height = 15;
    d.r = 5;
    d.faixa(titulo, { font: { size: 16, bold: true, color: { argb: COR.destaque } }, altura: 24 });
    const unidade = doc.unidade?.nome
      ? `Instituto ACQUA · ${doc.unidade.nome}${doc.unidade.descricao ? ` — ${doc.unidade.descricao}` : ''}`
      : 'Instituto ACQUA · Visão Clínica';
    d.faixa(unidade, { font: { color: { argb: COR.escuro }, bold: true } });
    d.faixa([doc.subtitulo, `Gerado em ${doc.geradoEm}${doc.geradoPor ? ` por ${doc.geradoPor}` : ''}`].filter(Boolean).join('   ·   '),
      { font: { color: { argb: COR.suave } } });
  };

  d.pares = (titulo, pares) => {
    if (!pares?.length) return;
    d.r++;
    d.faixa(titulo.toUpperCase(), { font: { bold: true, color: { argb: COR.escuro } }, fill: COR.claro, altura: 18 });
    for (const [rotulo, valor, tipo] of pares) {
      const l = ws.getCell(d.r, 1);
      l.value = rotulo;
      l.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COR.suave } };
      ws.mergeCells(d.r, 2, d.r, n);
      const v = ws.getCell(d.r, 2);
      v.value = valorCelula(valor, tipo);
      v.font = { name: 'Calibri', size: 10, color: { argb: COR.escuro } };
      v.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      if (FORMATO[tipo]) v.numFmt = FORMATO[tipo];
      for (let col = 1; col <= n; col++) ws.getCell(d.r, col).border = { bottom: { style: 'hair', color: { argb: COR.borda } } };
      d.r++;
    }
  };

  d.banda = (titulo, detalhe) => d.faixa({
    richText: [
      { text: titulo, font: { name: 'Calibri', size: 11, bold: true, color: { argb: COR.branco } } },
      ...(detalhe ? [{ text: `     ${detalhe}`, font: { name: 'Calibri', size: 10, color: { argb: 'FFCFE8E5' } } }] : []),
    ],
  }, { fill: COR.escuro, altura: 22 });

  d.link = (texto, alvo) => {
    const c = ws.getCell(d.r, 1);
    c.value = { text: texto, hyperlink: linkParaAba(alvo) };
    c.font = { name: 'Calibri', size: 10, underline: true, color: { argb: COR.link } };
    d.r++;
  };

  // Style objects shared by every data cell (tens of thousands of them).
  const fonteDados = { name: 'Calibri', size: 10 };
  const fonteLink = { name: 'Calibri', size: 10, underline: true, color: { argb: COR.link } };
  const bordaDados = { bottom: { style: 'hair', color: { argb: COR.borda } } };
  const fundos = { alerta: preenchimento(COR.alerta), pendente: preenchimento(COR.pendente), zebra: preenchimento(COR.zebra) };
  const horizontal = (col) => (col.tipo && col.tipo !== 'data' ? 'right' : 'left');

  /** Header + rows + total. `congelar` freezes everything above the rows; `filtro` adds Excel's filter. */
  d.tabela = (colunas, linhas, total, { congelar = false, filtro = false } = {}) => {
    const linhaCab = d.r;
    const cab = ws.getRow(linhaCab);
    colunas.forEach((col, i) => {
      const c = cab.getCell(i + 1);
      c.value = col.titulo;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COR.escuro } };
      c.fill = preenchimento(COR.claro);
      c.alignment = { vertical: 'middle', horizontal: horizontal(col), wrapText: true };
      c.border = { bottom: { style: 'medium', color: { argb: COR.destaque } } };
    });
    cab.height = 30;
    d.r++;

    const alinhamentos = colunas.map((col) => ({ vertical: 'top', horizontal: horizontal(col), wrapText: (col.largura ?? 14) >= 30 }));
    linhas.forEach((l, k) => {
      const row = ws.getRow(d.r);
      const fundo = l.alerta ? fundos.alerta : l.pendente ? fundos.pendente : k % 2 === 1 ? fundos.zebra : null;
      colunas.forEach((col, i) => {
        const c = row.getCell(i + 1);
        c.value = valorCelula(l.valores[i], col.tipo);
        c.style = {
          font: c.value?.hyperlink ? fonteLink : fonteDados, border: bordaDados, alignment: alinhamentos[i],
          ...(FORMATO[col.tipo] ? { numFmt: FORMATO[col.tipo] } : {}),
          ...(fundo ? { fill: fundo } : {}),
        };
      });
      d.r++;
    });
    if (filtro && linhas.length) ws.autoFilter = { from: { row: linhaCab, column: 1 }, to: { row: d.r - 1, column: colunas.length } };
    if (congelar) ws.views = [{ state: 'frozen', ySplit: linhaCab, showGridLines: false }];

    if (total) {
      const row = ws.getRow(d.r);
      colunas.forEach((col, i) => {
        const c = row.getCell(i + 1);
        c.value = valorCelula(total[i], col.tipo);
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COR.escuro } };
        if (FORMATO[col.tipo]) c.numFmt = FORMATO[col.tipo];
        c.alignment = { horizontal: horizontal(col) };
        c.border = { top: { style: 'thin', color: { argb: COR.destaque } } };
      });
      d.r++;
    }
  };

  d.legenda = (texto) => {
    if (!texto) return;
    d.r++;
    d.faixa(texto, { font: { size: 9, italic: true, color: { argb: COR.suave } } });
  };
  return d;
}

function novaAba(wb, nome, colunas, rodape) {
  const n = Math.max(colunas.length, MIN_COLUNAS);
  const ws = wb.addWorksheet(nome, {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 },
    },
    headerFooter: { oddFooter: `&L&8Instituto ACQUA · ${rodape.replace(/&/g, '&&')}&R&8Página &P de &N` },
  });
  ws.columns = Array.from({ length: n }, (_, i) => ({ width: colunas[i]?.largura ?? 14 }));
  return { ws, n };
}

/**
 * doc = {
 *   titulo, subtitulo, unidade: { nome, descricao }, geradoPor,
 *   filtros: [[rótulo, valor, tipo?]], resumo: [[rótulo, valor, tipo?]],
 *   colunas: [{ titulo, largura?, tipo? }],
 *   secoes: [{ titulo?, aba?, detalhe?, indice?: [valores], linhas: [{ valores, pendente?, alerta? }], total?: [valores] }],
 *   colunasIndice?: [{ titulo, largura?, tipo? }]   (first column = link to the sheet),
 *   totalIndice?: [valores], legenda?: string,
 * }
 * Returns the .xlsx as a Buffer.
 */
export async function gerarPlanilha(doc) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Visão Clínica · Instituto ACQUA';
  wb.created = new Date();
  const logo = fs.existsSync(LOGO) ? wb.addImage({ buffer: fs.readFileSync(LOGO), extension: 'png' }) : null;
  const base = { ...doc, geradoEm: agoraTexto() };
  const secoes = doc.secoes.filter((s) => s.linhas.length);

  // --- Single table: everything on one sheet ----------------------------------
  if (!secoes.length || (secoes.length === 1 && !secoes[0].titulo)) {
    const colunasResumo = doc.colunas.map((c, i) => (i === 0 ? { ...c, largura: Math.max(c.largura ?? 14, 24) } : c));
    const { ws, n } = novaAba(wb, NOME_RESUMO, colunasResumo, doc.titulo);
    const d = desenhista(wb, ws, n, logo);
    d.identidade(base);
    d.pares('Filtros aplicados', doc.filtros);
    d.pares('Resumo', doc.resumo);
    d.r++;
    if (!secoes.length) d.faixa('Nenhuma linha com estes filtros.', { font: { italic: true, color: { argb: COR.suave } } });
    else d.tabela(doc.colunas, secoes[0].linhas, secoes[0].total, { filtro: true });
    d.legenda(doc.legenda);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // --- Divided: "Resumo" with the index, then one sheet per section -----------
  const usados = new Set([NOME_RESUMO.toLowerCase()]);
  const nomes = secoes.map((s) => nomeDeAba(s.aba ?? s.titulo, usados));
  const colunasIndice = doc.colunasIndice ?? [{ titulo: 'Aba', largura: 36 }, { titulo: 'Detalhe', largura: 70 }];

  const resumo = novaAba(wb, NOME_RESUMO, colunasIndice.map((c, i) => (i === 0 ? { ...c, largura: Math.max(c.largura ?? 14, 24) } : c)), doc.titulo);
  const dr = desenhista(wb, resumo.ws, resumo.n, logo);
  dr.identidade(base);
  dr.pares('Filtros aplicados', doc.filtros);
  dr.pares('Resumo', doc.resumo);
  dr.r++;
  dr.faixa(`ABAS DESTE ARQUIVO (${secoes.length}) — clique no nome para abrir`, { font: { bold: true, color: { argb: COR.escuro } }, fill: COR.claro, altura: 18 });
  dr.tabela(colunasIndice, secoes.map((s, i) => ({
    valores: [{ text: s.titulo, hyperlink: linkParaAba(nomes[i]) }, ...(s.indice ?? [s.detalhe])],
  })), doc.totalIndice);
  dr.legenda(doc.legenda);

  const linhaFiltros = (doc.filtros ?? []).map(([rotulo, valor]) => `${rotulo}: ${valor}`).join('   ·   ');
  secoes.forEach((s, i) => {
    const { ws, n } = novaAba(wb, nomes[i], doc.colunas, `${doc.titulo} · ${s.titulo}`);
    const d = desenhista(wb, ws, n, logo);
    d.identidade(base);
    if (linhaFiltros) d.faixa(linhaFiltros, { font: { size: 9, color: { argb: COR.suave } } });
    d.r++;
    d.banda(s.titulo, s.detalhe);
    d.link(`← Voltar ao ${NOME_RESUMO}`, NOME_RESUMO);
    d.tabela(doc.colunas, s.linhas, s.total, { congelar: true, filtro: true });
    if (s.linhas.some((l) => l.pendente || l.alerta)) d.legenda(doc.legenda);
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
