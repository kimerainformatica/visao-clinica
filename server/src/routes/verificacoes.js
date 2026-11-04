import { Router } from 'express';
import { rota, idParam } from '../middleware/errors.js';
import { primeiro } from '../db.js';
import { ehDataISO } from '../lib/datas.js';
import { ErroValidacao } from '../lib/erros.js';
import {
  painelVerificacao, listarEpisodios, listarPacientesEndo, caminhoPaciente, RESULTADOS, CHAVES_ORDENACAO_PACIENTE,
} from '../services/verificacaoEndo.js';

const router = Router();

// Same rule as the specialty screens: while Endodontia is hidden from the
// interface, only admins can read its patients.
const acessoEndo = rota(async (req, res, next) => {
  const endo = await primeiro(`SELECT visivel FROM especialidades WHERE slug = 'endodontia'`);
  if (!endo?.visivel && req.usuario.papel !== 'admin') {
    return res.status(403).json({ erro: 'A Endodontia ainda não está liberada na interface' });
  }
  next();
});

function validarPeriodo({ inicio, fim }) {
  for (const [rotulo, v] of [['início', inicio], ['fim', fim]]) {
    if (v && !ehDataISO(v)) throw new ErroValidacao(`Data de ${rotulo} inválida`);
  }
  if (inicio && fim && inicio > fim) throw new ErroValidacao('A data inicial é maior que a final');
}

router.get('/endo-dentistica/painel', acessoEndo, rota(async (req, res) => {
  validarPeriodo(req.query);
  res.json(await painelVerificacao(req.query));
}));

const ROTULO_RESULTADO = {
  dentistica_no_prazo: 'Fechou na Dentística no prazo, sem retorno à Endo',
  dentistica_fora_prazo: 'Fechou na Dentística após o prazo',
  dentistica_retornou_endo: 'Dentística e depois voltou/agendou Endo',
  sem_fechamento: 'Sem fechamento',
  em_andamento: 'Em andamento na Endo',
  dentistica_depois_endo: 'Dentística no meio, fechou na Endo',
  concluido_endo: 'Fechou na Endo',
};

const COLUNAS_CSV = [
  ['Resultado', (e) => ROTULO_RESULTADO[e.resultado]],
  ['Paciente', (e) => e.paciente.nome],
  ['CNS', (e) => e.paciente.cns],
  ['Idade', (e) => e.paciente.idade],
  ['Telefones', (e) => e.paciente.telefones],
  ['Município', (e) => e.paciente.municipio],
  ['Início (abertura)', (e) => e.inicio],
  ['Abertura registrada', (e) => (e.inicioPorAbertura ? 'sim' : 'não (sessão única ou antes dos dados)')],
  ['Profissional Endo (abertura)', (e) => e.profissionalAbertura.nome],
  ['Sessões na Endo', (e) => e.sessoesEndo],
  ['Curativos', (e) => e.curativos],
  ['Faltas na Endo', (e) => e.faltasEndo],
  ['Última sessão Endo', (e) => e.ultimaEndo],
  ['Fechamento Endo', (e) => e.conclusao?.dia],
  ['Procedimento de fechamento', (e) => e.conclusao?.procedimento],
  ['Profissional fechamento Endo', (e) => e.conclusao?.profissional.nome],
  ['Dias até fechar na Endo', (e) => e.diasAteConclusao],
  ['Dentística (data)', (e) => e.dentistica?.dia],
  ['Dentística (procedimentos)', (e) => e.dentistica?.procedimentos.join(' + ')],
  ['Profissional Dentística', (e) => e.dentistica?.profissional.nome],
  ['Dias abertura → Dentística', (e) => e.dentistica?.diasDesdeAbertura],
  ['Retorno à Endo após Dentística', (e) => e.retornoEndoAposDentistica?.dia],
  ['Restauração após fechar na Endo', (e) => e.restauracaoPosEndo?.dia],
  ['Dias fechamento → restauração', (e) => e.restauracaoPosEndo?.dias],
];

function celulaCsv(v) {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

router.get('/endo-dentistica/episodios', acessoEndo, rota(async (req, res) => {
  validarPeriodo(req.query);
  const { V, lista } = await listarEpisodios(req.query);

  if (req.query.formato === 'csv') {
    const linhas = [COLUNAS_CSV.map(([r]) => r).join(';'), ...lista.map((e) => COLUNAS_CSV.map(([, f]) => celulaCsv(f(e))).join(';'))];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="verificacao-endo-dentistica-${V.referencia}.csv"`);
    return res.send('﻿' + linhas.join('\r\n'));
  }

  const tamanho = Math.min(500, Math.max(1, Number(req.query.page_size) || 50));
  const totalPages = Math.max(1, Math.ceil(lista.length / tamanho));
  const pagina = Math.min(totalPages, Math.max(1, Number(req.query.page) || 1));
  const inicio = (pagina - 1) * tamanho;
  res.json({
    items: lista.slice(inicio, inicio + tamanho),
    total: lista.length,
    page: pagina,
    pageSize: tamanho,
    totalPages,
    referencia: V.referencia,
    resultados: RESULTADOS,
  });
}));

const COLUNAS_CSV_PACIENTE = [
  ['Situação (episódio mais grave)', (l) => ROTULO_RESULTADO[l.pior]],
  ['Paciente', (l) => l.paciente.nome],
  ['CNS', (l) => l.paciente.cns],
  ['Idade', (l) => l.paciente.idade],
  ['Telefones', (l) => l.paciente.telefones],
  ['Município', (l) => l.paciente.municipio],
  ['Bairro', (l) => l.paciente.bairro],
  ['Episódios', (l) => l.episodios.length],
  ['Fechados na Endo', (l) => l.fechadosEndo],
  ['Dentística sem canal fechado', (l) => l.semCanalDentistica],
  ['Dentista(s) Endo', (l) => l.dentistasEndo.join(' / ')],
  ['Primeiro início na Endo', (l) => l.inicio],
  ['Última sessão Endo', (l) => l.ultimaEndo],
  ['Dias sem Endo', (l) => l.diasSemEndo],
  ['Próximo retorno Endo', (l) => l.proximoEndo],
  ['Sessões na Endo', (l) => l.sessoesEndo],
  ['Faltas na Endo', (l) => l.faltasEndo],
  ['Dentística (data)', (l) => l.dentistica?.dia],
  ['Dentista Dentística', (l) => l.dentistica?.profissional],
];

router.get('/endo-dentistica/pacientes', acessoEndo, rota(async (req, res) => {
  validarPeriodo(req.query);
  if (req.query.ordenar_por && !CHAVES_ORDENACAO_PACIENTE.includes(req.query.ordenar_por)) throw new ErroValidacao('Ordenação inválida');
  const { V, linhas, contagem, totalPacientes } = await listarPacientesEndo(req.query);

  if (req.query.formato === 'csv') {
    const texto = [COLUNAS_CSV_PACIENTE.map(([r]) => r).join(';'), ...linhas.map((l) => COLUNAS_CSV_PACIENTE.map(([, f]) => celulaCsv(f(l))).join(';'))];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pacientes-endo-dentistica-${V.referencia}.csv"`);
    return res.send('﻿' + texto.join('\r\n'));
  }

  const tamanho = Math.min(500, Math.max(1, Number(req.query.page_size) || 50));
  const totalPages = Math.max(1, Math.ceil(linhas.length / tamanho));
  const pagina = Math.min(totalPages, Math.max(1, Number(req.query.page) || 1));
  const inicio = (pagina - 1) * tamanho;
  res.json({
    items: linhas.slice(inicio, inicio + tamanho),
    total: linhas.length,
    totalPacientes,
    contagem,
    page: pagina,
    pageSize: tamanho,
    totalPages,
    referencia: V.referencia,
  });
}));

router.get('/endo-dentistica/pacientes/:id', acessoEndo, idParam, rota(async (req, res) => {
  res.json(await caminhoPaciente(req.id, req.query.prazo));
}));

export default router;
