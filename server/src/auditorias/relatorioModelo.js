// Report documents of the Auditorias module. The standard is the SCIRAS report
// "RELATÓRIO DE AUDITORIA PROTESE JULHO A SETEMBRO - SCIRAS.docx" (program
// folder), laid out as the Norma Zero (ACQUAMA.QUAL.NOR.001) asks:
//   - control header: tipo, título, código, versão, emissão, próxima revisão (4.1);
//   - numbered sections in a fixed order (10.10 Relatórios / the prótese report);
//   - elaboração, revisão and aprovação with name and position (4.5);
//   - revision history of the template (4.6 / 3.2.3).
//
// Like the document templates of the Planner de Ofícios, each audit template
// has an editable report template (texts with {variáveis}); a report starts
// as a copy of it filled with the period's audits, is edited as a draft and is
// then emitted with a number. Changing the template never changes a report
// already created. Pure functions: the tests run without MySQL.
//
// Text markup, the same as the Planner's: a line starting with "# " is a
// subtitle, "- " a list item, anything else a paragraph; **text** is bold.
import { ErroValidacao } from '../lib/erros.js';
import { capitalizarNome } from '../lib/texto.js';
import { ehDataISO, somarMeses } from '../lib/datas.js';
import { NUCLEOS } from './modelos.js';
import { descreverPeriodo } from './relatorio.js';

/** Fixed structure; only titles and texts are edited. */
export const ESTRUTURA = [
  { id: 'dados', nivel: 1, tipo: 'dados', titulo: 'DADOS GERAIS' },
  { id: 'contextualizacao', nivel: 1, tipo: 'texto', titulo: 'CONTEXTUALIZAÇÃO DA ATIVIDADE' },
  { id: 'escopo', nivel: 1, tipo: 'texto', titulo: 'ESCOPO DO TRABALHO' },
  { id: 'metodologia', nivel: 2, tipo: 'texto', titulo: 'Metodologia aplicada' },
  { id: 'amostragens', nivel: 2, tipo: 'texto', titulo: 'Amostragens' },
  { id: 'equipe', nivel: 2, tipo: 'texto', titulo: 'Equipe de avaliadores' },
  { id: 'itens', nivel: 2, tipo: 'texto', titulo: 'Itens auditados' },
  { id: 'analise', nivel: 1, tipo: 'analise', titulo: 'ANÁLISE DOS RESULTADOS' },
  { id: 'conclusao', nivel: 1, tipo: 'texto', titulo: 'CONCLUSÃO' },
];

export const PAPEIS_ASSINATURA = [
  { id: 'elaboracao', rotulo: 'Elaboração' },
  { id: 'revisao', rotulo: 'Revisão' },
  { id: 'aprovacao', rotulo: 'Aprovação' },
];

/** How each finding of the analysis is labelled after its title. */
export const SITUACOES_NC = [
  { valor: 'nc', rotulo: 'Não conformidade' },
  { valor: 'tratada', rotulo: 'Não conformidade identificada, tratativa concluída' },
  { valor: 'melhoria', rotulo: 'Oportunidade de melhoria' },
];

/**
 * Deadline of a recommendation: a choice that writes the standard sentence of
 * the SCIRAS reports after the recommendation text.
 */
export const PRAZOS = [
  { valor: 'imediato', rotulo: 'Imediato', frase: 'Prazo: imediato, com adequação durante a auditoria e manutenção contínua da prática.' },
  { valor: '7', rotulo: '7 dias', frase: 'Recomenda-se prazo de até 7 dias corridos, a contar da ciência do relatório.' },
  { valor: '15', rotulo: '15 dias', frase: 'Recomenda-se prazo de até 15 dias corridos, a contar da ciência do relatório.' },
  { valor: '30', rotulo: '30 dias', frase: 'Recomenda-se prazo de até 30 dias corridos, a contar da ciência do relatório.' },
  { valor: '60', rotulo: '60 dias', frase: 'Recomenda-se prazo de até 60 dias corridos, a contar da ciência do relatório.' },
  { valor: '90', rotulo: '90 dias', frase: 'Recomenda-se prazo de até 90 dias corridos, a contar da ciência do relatório.' },
  { valor: 'gestao', rotulo: 'A definir', frase: 'Prazo a definir pela gestão responsável, conforme prioridade e planejamento institucional.' },
];
const VALORES_PRAZO = new Set(PRAZOS.map((p) => p.valor));

/** Recommendation as printed: the text, then the deadline sentence. */
export function textoDaRecomendacao(nc) {
  const frase = PRAZOS.find((p) => p.valor === nc?.prazo)?.frase;
  return [String(nc?.recomendacao ?? '').trim(), frase].filter(Boolean).join('\n');
}

/**
 * Answerable items of an audit template as the report sees them: one per
 * checklist item; in a matriz, one per group × column (the same column in
 * every consultório is one finding).
 */
export function itensDoModelo(modeloAud) {
  if (modeloAud.tipo === 'matriz') {
    return modeloAud.grupos.flatMap((g) => g.colunas.map((c) => ({ chave: `${g.id}.${c.id}`, secao: g.titulo, texto: c.rotulo })));
  }
  return modeloAud.secoes.flatMap((s) => s.itens.map((i) => ({ chave: i.id, secao: s.titulo, texto: i.texto })));
}

/** Variables the texts of a template may use; filled when a report is created. */
export const VARIAVEIS = [
  { nome: 'unidade', descricao: 'Nome da unidade' },
  { nome: 'setor', descricao: 'Setor auditado' },
  { nome: 'nucleo', descricao: 'Sigla do núcleo (ex.: SCIRAS)' },
  { nome: 'nucleo_nome', descricao: 'Nome do núcleo por extenso' },
  { nome: 'periodo', descricao: 'Período do relatório (ex.: julho a setembro de 2026)' },
  { nome: 'auditorias', descricao: 'Auditorias concluídas no período (ex.: três auditorias)' },
  { nome: 'conformidade', descricao: 'Índice de conformidade do período (ex.: 87,5%)' },
  { nome: 'nao_conformes', descricao: 'Quantos itens foram não conformes no período' },
  { nome: 'equipe', descricao: 'Auditores do período, um por linha' },
  { nome: 'itens', descricao: 'Seções e itens do checklist desta auditoria' },
];

/** Norma Zero, Quadro 3: documents not listed are revised at most every 2 years. */
export const MESES_REVISAO = 24;

const LIMITES = { curto: 120, titulo: 200, codigo: 60, texto: 20000, bloco: 4000, nota: 1000, ncs: 200 };

// --- Standard texts --------------------------------------------------------

// The prótese report, as written by the SCIRAS (unit, núcleo, period and
// number of audits became variables).
const TEXTOS_PROTESE = {
  avaliador: 'Enfermeira – {nucleo}',
  contextualizacao: [
    'A auditoria foi realizada pelo {nucleo_nome} ({nucleo}) no Laboratório de Prótese Dentária do {unidade}. O presente relatório apresenta os resultados consolidados de {auditorias} realizadas no Laboratório de Prótese Dentária, referentes ao período de {periodo}, tendo como objetivo avaliar as condições de higiene, organização, estrutura e funcionamento do setor, com ênfase nas práticas de biossegurança adotadas durante a execução das atividades laboratoriais de confecção, manipulação, acabamento e ajustes de próteses dentárias.',
    'A avaliação contempla a verificação das condições de limpeza e desinfecção de bancadas, equipamentos e superfícies de trabalho, a organização e o armazenamento de materiais e instrumentais, a identificação e segregação de materiais provenientes dos consultórios odontológicos, o controle do fluxo de recebimento, manipulação e devolução de trabalhos protéticos, a utilização adequada dos Equipamentos de Proteção Individual (EPIs) e o gerenciamento dos resíduos gerados nas atividades laboratoriais. Abrange, ainda, a verificação da existência e adequação da sinalização de segurança e biossegurança no ambiente, considerando que sua ausência ou insuficiência pode comprometer a identificação de áreas, equipamentos e possíveis riscos ocupacionais, dificultar a orientação dos profissionais e favorecer a ocorrência de acidentes e falhas nos processos de trabalho.',
    'Por meio dessa avaliação, busca-se identificar possíveis não conformidades, reconhecer situações de risco de contaminação cruzada e riscos ocupacionais, orientar os profissionais quanto às boas práticas de biossegurança e subsidiar a adoção de medidas corretivas e preventivas. Dessa forma, pretende-se fortalecer o controle de infecção no ambiente laboratorial, promover condições seguras de trabalho e contribuir para a qualidade dos processos de produção protética e a segurança dos pacientes e profissionais envolvidos.',
  ].join('\n'),
  escopo: [
    'O escopo da avaliação compreendeu a inspeção das condições de higiene, limpeza e desinfecção do ambiente, bancadas, equipamentos e superfícies; a organização e identificação dos materiais e instrumentais; o fluxo de recebimento, manipulação, armazenamento e devolução dos trabalhos protéticos; a segregação de materiais limpos e contaminados; a disponibilidade e utilização dos Equipamentos de Proteção Individual (EPIs); e a verificação da segregação, identificação, acondicionamento e descarte adequado dos resíduos gerados nas atividades laboratoriais, conforme sua classificação e as normas institucionais de gerenciamento de resíduos de serviços de saúde.',
    'Também foram avaliadas as condições de sinalização de segurança e biossegurança do setor, incluindo a identificação de áreas, equipamentos e riscos associados às atividades desenvolvidas, visando verificar a adequação das informações disponíveis para orientação e segurança dos profissionais.',
    'A auditoria teve como finalidade identificar conformidades e não conformidades, avaliar possíveis riscos relacionados às atividades laboratoriais e fornecer subsídios para orientações e implementação de melhorias nos processos, contribuindo para o fortalecimento das práticas de biossegurança e da segurança ocupacional no setor.',
  ].join('\n'),
  metodologia: [
    'A auditoria foi conduzida pelo {nucleo_nome} ({nucleo}), por meio de inspeção presencial no Laboratório de Prótese Dentária do {unidade}, seguindo as seguintes etapas:',
    '- **Inspeção do ambiente físico:** avaliação das condições estruturais, organização, limpeza e conservação do ambiente laboratorial.',
    '- **Verificação das práticas de higienização:** observação das condições de limpeza e desinfecção de bancadas, equipamentos e superfícies de trabalho.',
    '- **Avaliação dos processos de trabalho:** verificação do fluxo de recebimento, manipulação, armazenamento e devolução dos trabalhos protéticos.',
    '- **Avaliação da biossegurança:** verificação das práticas de prevenção de contaminação cruzada e utilização adequada dos Equipamentos de Proteção Individual (EPIs).',
    '- **Verificação da organização dos materiais:** avaliação da identificação, acondicionamento e armazenamento dos materiais e instrumentais utilizados nas atividades laboratoriais.',
    '- **Avaliação do gerenciamento de resíduos:** verificação da segregação, identificação e acondicionamento dos resíduos gerados no setor, conforme sua classificação.',
    '- **Verificação da sinalização de segurança:** avaliação da presença e adequação das sinalizações de segurança e biossegurança, considerando os riscos associados às atividades desenvolvidas no laboratório.',
    '- **Registro das evidências:** preenchimento da ficha de auditoria, com registro dos itens avaliados e das conformidades e não conformidades identificadas durante a avaliação.',
    '- **Consolidação das informações:** organização dos registros obtidos para subsidiar a análise dos resultados e a identificação de oportunidades de melhoria.',
    'Ao término da auditoria, as evidências coletadas subsidiaram a elaboração deste relatório, permitindo registrar as conformidades e não conformidades identificadas e direcionar recomendações para o aprimoramento dos processos de trabalho, das condições organizacionais e estruturais e da segurança no ambiente laboratorial.',
  ].join('\n'),
  amostragens: [
    'Foram auditados os seguintes ambientes e processos:',
    '- Ambiente físico e condições estruturais do Laboratório de Prótese Dentária',
    '- Organização, limpeza e conservação do setor',
    '- Higienização e desinfecção de bancadas, equipamentos e superfícies',
    '- Recebimento, manipulação, armazenamento e devolução dos trabalhos protéticos',
    '- Identificação, acondicionamento e organização de materiais e instrumentais',
    '- Utilização dos Equipamentos de Proteção Individual (EPIs)',
    '- Segregação e acondicionamento dos resíduos gerados',
    '- Sinalização de segurança e biossegurança',
    '- Condições gerais de segurança ocupacional e prevenção de riscos no ambiente laboratorial',
  ].join('\n'),
  itens: [
    '# 1. Segurança estrutural e condições ambientais',
    '- Condições gerais da estrutura física do setor',
    '- Sinalização de segurança adequada',
    '- Condições de conservação do piso',
    '- Organização e segurança das instalações elétricas e fiações',
    '- Adequação da iluminação',
    '- Condições de ventilação do ambiente',
    '- Armazenamento e acondicionamento adequado de materiais inflamáveis',
    '# 2. Condições de biossegurança',
    '- Higienização das superfícies antes e após os procedimentos',
    '- Disponibilidade e condições de uso da pia para higienização das mãos',
    '- Disponibilidade de sabonete líquido e papel-toalha',
    '- Disponibilidade de preparação alcoólica para higienização das mãos',
    '- Segregação, identificação e descarte adequado dos resíduos',
    '- Organização e prevenção de riscos de contaminação cruzada',
    '# 3. Equipamentos de Proteção Individual (EPIs) e conduta profissional',
    '- Disponibilidade e utilização adequada dos EPIs pelos profissionais',
    '- Uso de EPIs compatíveis com as atividades desenvolvidas',
    '- Ausência de adornos durante a execução das atividades laboratoriais',
    '- Observância das práticas de biossegurança no ambiente de trabalho',
    '# 4. Oportunidades de melhoria',
    '- Identificação de necessidades de melhorias na estrutura física',
    '- Identificação de oportunidades de melhoria nos processos de trabalho',
    '- Identificação de situações que possam comprometer a segurança dos profissionais e a organização do setor',
  ].join('\n'),
  conclusao: [
    'A auditoria realizada pelo {nucleo_nome} ({nucleo}) no Laboratório de Prótese Dentária do {unidade} possibilitou identificar não conformidades relacionadas às condições estruturais, sinalização de segurança, organização dos processos de trabalho e adesão às práticas de biossegurança.',
    'Durante a avaliação, foram realizadas orientações aos profissionais quanto ao uso adequado dos Equipamentos de Proteção Individual (EPIs) e à prevenção de riscos ocupacionais. Também foram identificadas situações que demandam adequações estruturais e organizacionais, visando minimizar riscos e fortalecer a segurança no ambiente laboratorial.',
    'Ressalta-se a importância do acompanhamento das recomendações apresentadas, da implementação das medidas corretivas e preventivas e do monitoramento contínuo pelo setor responsável, em conjunto com o {nucleo}, visando à melhoria dos processos de trabalho, à prevenção de acidentes e à promoção de um ambiente seguro para os profissionais.',
    'Dessa forma, a auditoria constitui uma ferramenta de avaliação e aprimoramento contínuo, contribuindo para o fortalecimento da qualidade e da segurança das atividades desenvolvidas no Laboratório de Prótese Dentária.',
  ].join('\n'),
};

// Standard findings of the prótese report, keyed by checklist item: when the
// item is non-conforming in the period, the report starts with these texts.
const ACHADOS_PROTESE = {
  'estrutural-1': {
    titulo: 'Ausência de sinalização de segurança – Risco de queimaduras',
    descricao: 'Identificada ausência de sinalização de segurança na área do Laboratório de Prótese Dentária onde são utilizadas fontes de calor/chamas durante a execução das atividades laboratoriais, caracterizando risco de queimaduras e acidentes ocupacionais, devido à falta de identificação e alerta sobre o perigo existente no local.',
    recomendacao: 'Providenciar a instalação de sinalização de segurança visível e adequada, com indicação de risco de queimaduras e presença de fonte de calor/chamas, visando alertar os profissionais e prevenir acidentes ocupacionais.',
    prazo: '30',
  },
  'estrutural-2': {
    titulo: 'Fiação elétrica exposta próxima à área da pia',
    descricao: 'Identificada presença de fiação elétrica exposta na parede, próxima à área da pia do Laboratório de Prótese Dentária, representando risco de choque elétrico e acidentes ocupacionais, especialmente pela proximidade com área sujeita à presença de água e umidade.',
    recomendacao: 'Solicitar avaliação e adequação das instalações elétricas por profissional qualificado, providenciando a proteção e o isolamento adequado da fiação, de modo a eliminar a exposição e reduzir os riscos de acidentes elétricos. Adotar de imediato medidas preventivas de segurança.',
    prazo: '7',
  },
  'estrutural-4': {
    titulo: 'Condições inadequadas de ventilação e climatização',
    descricao: 'Identificadas condições inadequadas de ventilação ou climatização do Laboratório de Prótese Dentária (por exemplo, aparelho de ar-condicionado sem funcionamento), comprometendo o conforto térmico e as condições ambientais de trabalho.',
    recomendacao: 'Manter o acompanhamento das condições de funcionamento dos equipamentos, garantindo a realização de manutenções preventivas e corretivas sempre que necessário, a fim de assegurar condições ambientais adequadas para o desenvolvimento das atividades laboratoriais.',
    prazo: '30',
  },
  'estrutural-5': {
    titulo: 'Ausência de sinalização para armazenamento de materiais inflamáveis',
    descricao: 'Identificada ausência de sinalização de segurança na área destinada ao armazenamento de materiais inflamáveis utilizados nas atividades do Laboratório de Prótese Dentária, dificultando a identificação do risco e a orientação dos profissionais quanto aos cuidados necessários para o armazenamento e manuseio desses produtos.',
    recomendacao: 'Providenciar sinalização de segurança específica para identificação de materiais inflamáveis, com indicação de risco de incêndio, além de assegurar o armazenamento adequado dos produtos, conforme as orientações do fabricante e as normas de segurança aplicáveis.',
    prazo: '15',
  },
  'epi-1': {
    titulo: 'Utilização inadequada de Equipamentos de Proteção Individual (EPIs)',
    descricao: 'Durante a auditoria, foram identificados profissionais executando atividades no Laboratório de Prótese Dentária sem a utilização dos Equipamentos de Proteção Individual (EPIs) necessários, expondo-se a riscos ocupacionais e de contaminação durante a realização dos procedimentos laboratoriais.',
    recomendacao: 'Realizada orientação imediata pelo {nucleo} aos profissionais quanto à obrigatoriedade e à importância da utilização adequada dos EPIs, reforçando as práticas de biossegurança e a prevenção de riscos ocupacionais. Recomenda-se manter o cumprimento contínuo dessa prática durante a execução das atividades.',
    prazo: 'imediato',
  },
  'epi-4': {
    titulo: 'Uso de adornos durante as atividades laboratoriais',
    descricao: 'Identificado profissional utilizando adornos durante a execução das atividades no Laboratório de Prótese Dentária, em desacordo com as boas práticas de biossegurança, podendo favorecer a contaminação e comprometer a segurança durante os processos de trabalho.',
    recomendacao: 'Realizada orientação aos profissionais quanto à proibição do uso de adornos durante as atividades laborais, reforçando a norma do adorno zero, a importância da adesão às medidas de biossegurança e às normas institucionais, com retirada dos adornos durante a auditoria.',
    prazo: 'imediato',
  },
  'melhoria-2': {
    titulo: 'Ausência de sinalização e identificação das etapas do processo de trabalho',
    descricao: 'Identificada ausência de sinalização e identificação das etapas do processo de trabalho no Laboratório de Prótese Dentária, dificultando a visualização e compreensão do fluxo operacional pelos profissionais, podendo favorecer falhas na organização, execução e continuidade dos processos.',
    recomendacao: 'Providenciar sinalização e identificação visual das etapas do processo de trabalho, por meio de placas, etiquetas ou fluxograma, de modo a facilitar a compreensão do fluxo, padronizar as atividades e melhorar a organização do setor.',
    prazo: '30',
  },
};

const ACHADOS_POR_MODELO = { protese: ACHADOS_PROTESE };

// The same report written for any sector: the starting point of the other
// templates, adjusted by the master in "Modelos de relatório".
const TEXTOS_GERAIS = {
  avaliador: 'Auditor(a) – {nucleo}',
  contextualizacao: [
    'A auditoria foi realizada pelo {nucleo_nome} ({nucleo}) no setor {setor} do {unidade}. O presente relatório apresenta os resultados consolidados de {auditorias} realizadas no setor, referentes ao período de {periodo}, tendo como objetivo avaliar as condições de higiene, organização, estrutura e funcionamento do setor, com ênfase nas práticas de biossegurança e de prevenção e controle de infecções relacionadas à assistência à saúde.',
    'Por meio dessa avaliação, busca-se identificar possíveis não conformidades, reconhecer situações de risco, orientar os profissionais quanto às boas práticas e subsidiar a adoção de medidas corretivas e preventivas, contribuindo para a segurança dos pacientes e dos profissionais envolvidos.',
  ].join('\n'),
  escopo: [
    'O escopo da avaliação compreendeu os itens do instrumento de auditoria do setor {setor}, relacionados no item "Itens auditados" deste relatório.',
    'A auditoria teve como finalidade identificar conformidades e não conformidades, avaliar possíveis riscos relacionados às atividades do setor e fornecer subsídios para orientações e implementação de melhorias nos processos.',
  ].join('\n'),
  metodologia: [
    'A auditoria foi conduzida pelo {nucleo_nome} ({nucleo}), por meio de inspeção presencial no setor {setor}, seguindo as seguintes etapas:',
    '- **Inspeção do ambiente e dos processos:** observação das condições estruturais, da organização e das práticas adotadas no setor.',
    '- **Registro das evidências:** preenchimento da ficha de auditoria, com registro dos itens avaliados e das conformidades e não conformidades identificadas durante a avaliação.',
    '- **Consolidação das informações:** organização dos registros obtidos para subsidiar a análise dos resultados e a identificação de oportunidades de melhoria.',
    'Ao término da auditoria, as evidências coletadas subsidiaram a elaboração deste relatório, permitindo registrar as conformidades e não conformidades identificadas e direcionar recomendações para o aprimoramento dos processos de trabalho.',
  ].join('\n'),
  amostragens: [
    'Foram auditados os ambientes e processos do setor {setor} contemplados no instrumento de auditoria, no período de {periodo}.',
  ].join('\n'),
  itens: '{itens}',
  conclusao: [
    'A auditoria realizada pelo {nucleo_nome} ({nucleo}) no setor {setor} do {unidade} possibilitou identificar as conformidades e não conformidades descritas neste relatório.',
    'Ressalta-se a importância do acompanhamento das recomendações apresentadas, da implementação das medidas corretivas e preventivas e do monitoramento contínuo pelo setor responsável, em conjunto com o {nucleo}.',
    'Dessa forma, a auditoria constitui uma ferramenta de avaliação e aprimoramento contínuo, contribuindo para o fortalecimento da qualidade e da segurança das atividades desenvolvidas no setor.',
  ].join('\n'),
};

const TEXTOS_POR_MODELO = { protese: TEXTOS_PROTESE };

const TEXTOS_COMUNS = {
  equipe: '{equipe}',
  introAnalise: 'No período de {periodo} foram concluídas {auditorias}, com índice de conformidade de {conformidade} e {nao_conformes} item(ns) avaliado(s) como não conforme(s). As não conformidades identificadas e as recomendações de melhoria estão descritas a seguir.',
  nota: 'Atenção: o prazo sugerido é uma recomendação do {nucleo} e deve ser pactuado com a gestão responsável.',
};

// --- Helpers ---------------------------------------------------------------

/** "UEOMSPG/SCIRAS/ASS/CKL/002" → "UEOMSPG/SCIRAS/ASS/REL/002" (Norma Zero, item 8). */
export function codigoDoRelatorio(codigoDocumento) {
  const c = String(codigoDocumento ?? '').toUpperCase();
  return /\/[A-Z]{2,4}\/\d{3}$/.test(c) ? c.replace(/\/[A-Z]{2,4}\/(\d{3})$/, '/REL/$1') : 'UEOMSPG/QUAL/ASS/REL/001';
}

/** Adds section numbers: level 1 → "1", "2"…; level 2 → "3.1", "3.2"… */
export function numerarSecoes(secoes) {
  let a = 0;
  let b = 0;
  return secoes.map((s) => {
    if (s.nivel === 1) { a++; b = 0; return { ...s, numero: String(a) }; }
    b++;
    return { ...s, numero: `${a}.${b}` };
  });
}

/** Lines of a text → blocks: { tipo: 'titulo' | 'item' | 'paragrafo', texto }. */
export function blocosDoTexto(texto) {
  return String(texto ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    if (l.startsWith('# ')) return { tipo: 'titulo', texto: l.slice(2).trim() };
    if (l.startsWith('- ')) return { tipo: 'item', texto: l.slice(2).trim() };
    return { tipo: 'paragrafo', texto: l };
  });
}

/** "a **b** c" → [{ texto: 'a ' }, { texto: 'b', negrito: true }, { texto: ' c' }]. */
export function trechos(texto) {
  return String(texto ?? '').split(/(\*\*[^*]+\*\*)/).filter(Boolean)
    .map((t) => (/^\*\*[^*]+\*\*$/.test(t) ? { texto: t.slice(2, -2), negrito: true } : { texto: t }));
}

export function substituir(texto, variaveis) {
  return String(texto ?? '').replace(/\{(\w+)\}/g, (marca, nome) => (Object.hasOwn(variaveis, nome) ? String(variaveis[nome]) : marca));
}

const EXTENSO = ['nenhuma', 'uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze',
  'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove', 'vinte'];

export function quantasAuditorias(n) {
  const numero = EXTENSO[n] ?? String(n);
  return `${numero} ${n === 1 ? 'auditoria' : 'auditorias'}`;
}

const formatarPct = (v) => (v == null ? 'não calculado (sem itens respondidos)' : `${String(v).replace('.', ',')}%`);
const ddmmaaaa = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** The checklist of an audit template as report text ("# seção" + "- item"). */
export function itensDoChecklist(modeloAud) {
  const numerar = (titulo, i) => (/^\d/.test(titulo) ? titulo : `${i + 1}. ${titulo}`);
  const semInterrogacao = (t) => t.replace(/\s*\?$/, '');
  if (modeloAud.tipo === 'matriz') {
    const linhas = [`Avaliados por ${modeloAud.linhas.rotulo.toLowerCase()} (${modeloAud.linhas.itens.length}):`];
    modeloAud.grupos.forEach((g, i) => {
      linhas.push(`# ${numerar(g.titulo, i)}`);
      for (const c of g.colunas) linhas.push(`- ${semInterrogacao(c.rotulo)}`);
    });
    return linhas.join('\n');
  }
  return modeloAud.secoes.flatMap((s, i) => [`# ${numerar(s.titulo, i)}`, ...s.itens.map((it) => `- ${semInterrogacao(it.texto)}`)]).join('\n');
}

// --- Template --------------------------------------------------------------

/** Standard report template of an audit template (before the master edits it). */
export function modeloPadrao(modeloAud, hoje) {
  const textos = { ...TEXTOS_GERAIS, ...(TEXTOS_POR_MODELO[modeloAud.codigo] ?? {}), ...TEXTOS_COMUNS };
  return {
    controle: {
      tipo: 'RELATÓRIO',
      titulo: `RELATÓRIO DE AUDITORIA – ${modeloAud.setor.toUpperCase()}`,
      codigo: codigoDoRelatorio(modeloAud.documento?.codigo),
      versao: '01',
      emissao: hoje,
      proximaRevisao: somarMeses(hoje, MESES_REVISAO),
    },
    identificacao: { responsavel: '', direcao: '', email: '' },
    avaliador: textos.avaliador,
    secoes: ESTRUTURA.map((s) => ({ id: s.id, titulo: s.titulo, texto: s.tipo === 'texto' ? textos[s.id] ?? '' : '' })),
    analise: { intro: textos.introAnalise, nota: textos.nota, tabelas: true },
    achados: structuredClone(ACHADOS_POR_MODELO[modeloAud.codigo] ?? {}),
    assinaturas: PAPEIS_ASSINATURA.map((p) => ({ papel: p.id, nome: '', cargo: '' })),
    historico: [{ versao: '01', data: hoje, alteracoes: 'Emissão inicial: modelo padrão do relatório de auditoria (Norma Zero).', por: null }],
  };
}

const texto = (v, limite) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, limite);
const linha = (v, limite) => texto(v, limite).replace(/\s+/g, ' ');

function normalizarAssinaturas(bruto) {
  const lista = Array.isArray(bruto) ? bruto : [];
  return PAPEIS_ASSINATURA.map((p) => {
    const a = lista.find((x) => x?.papel === p.id) ?? {};
    return { papel: p.id, nome: linha(a.nome, LIMITES.curto), cargo: linha(a.cargo, LIMITES.curto) };
  });
}

/** Standard findings of a template: only items the audit template has; empty ones are dropped. */
function normalizarAchados(bruto, chavesValidas) {
  const saida = {};
  if (!bruto || typeof bruto !== 'object') return saida;
  for (const [chave, a] of Object.entries(bruto)) {
    if (chavesValidas && !chavesValidas.has(chave)) continue;
    const achado = {
      titulo: linha(a?.titulo, 300),
      descricao: texto(a?.descricao, LIMITES.bloco),
      recomendacao: texto(a?.recomendacao, LIMITES.bloco),
      prazo: VALORES_PRAZO.has(a?.prazo) ? a.prazo : '',
    };
    if (achado.titulo || achado.descricao || achado.recomendacao || achado.prazo) saida[chave] = achado;
  }
  return saida;
}

function normalizarSecoes(bruto, base) {
  const lista = Array.isArray(bruto) ? bruto : [];
  return base.map((s) => {
    const nova = lista.find((x) => x?.id === s.id) ?? {};
    return {
      ...s,
      titulo: linha(nova.titulo, LIMITES.titulo) || s.titulo,
      texto: s.tipo === 'texto' ? texto(nova.texto ?? s.texto, LIMITES.texto) : '',
    };
  });
}

/**
 * Saves an edited template. Versão and emissão only change through a new
 * version (`novaVersao` with what changed), which goes to the history, as
 * Norma Zero 3.2.3 asks: date, what changed and who.
 */
export function aplicarEdicaoDoModelo(atual, bruto, { novaVersao = false, alteracoes = '', usuario = null, hoje, chavesValidas = null }) {
  if (!bruto || typeof bruto !== 'object') throw new ErroValidacao('Envie o modelo do relatório');
  const erros = [];
  const c = bruto.controle ?? {};
  const controle = {
    tipo: linha(c.tipo, 40).toUpperCase() || 'RELATÓRIO',
    titulo: linha(c.titulo, LIMITES.titulo),
    codigo: linha(c.codigo, LIMITES.codigo).toUpperCase(),
    versao: atual.controle.versao,
    emissao: atual.controle.emissao,
    proximaRevisao: c.proximaRevisao,
  };
  if (!controle.titulo) erros.push('Informe o título do documento');
  if (!controle.codigo) erros.push('Informe o código do documento (Norma Zero)');
  const historico = [...(atual.historico ?? [])];
  if (novaVersao) {
    const motivo = linha(alteracoes, 500);
    if (!motivo) erros.push('Descreva o que mudou nesta versão (histórico de revisões)');
    controle.versao = String((Number.parseInt(atual.controle.versao, 10) || 0) + 1).padStart(2, '0');
    controle.emissao = hoje;
    if (!ehDataISO(controle.proximaRevisao) || controle.proximaRevisao <= hoje) {
      controle.proximaRevisao = somarMeses(hoje, MESES_REVISAO);
    }
    historico.push({ versao: controle.versao, data: hoje, alteracoes: motivo, por: usuario });
  }
  if (!ehDataISO(controle.proximaRevisao)) erros.push('Informe a data da próxima revisão');
  else if (controle.emissao && controle.proximaRevisao <= controle.emissao) erros.push('A próxima revisão deve ser depois da emissão');
  if (erros.length) throw new ErroValidacao(erros);

  const id = bruto.identificacao ?? {};
  const an = bruto.analise ?? {};
  return {
    controle,
    identificacao: {
      responsavel: linha(id.responsavel, LIMITES.curto),
      direcao: linha(id.direcao, LIMITES.curto),
      email: linha(id.email, LIMITES.curto),
    },
    avaliador: linha(bruto.avaliador, LIMITES.titulo),
    secoes: normalizarSecoes(bruto.secoes, ESTRUTURA.map((s) => ({ id: s.id, tipo: s.tipo, titulo: s.titulo, texto: '' })))
      .map(({ id: sid, titulo, texto: t }) => ({ id: sid, titulo, texto: t })),
    analise: { intro: texto(an.intro, LIMITES.bloco), nota: texto(an.nota, LIMITES.nota), tabelas: an.tabelas !== false },
    achados: normalizarAchados(bruto.achados === undefined ? atual.achados : bruto.achados, chavesValidas),
    assinaturas: normalizarAssinaturas(bruto.assinaturas),
    historico,
  };
}

/** A stored template, with any section added to ESTRUTURA later filled from the standard. */
export function completarModelo(salvo, modeloAud, hoje) {
  const padrao = modeloPadrao(modeloAud, hoje);
  if (!salvo) return padrao;
  return {
    ...padrao,
    ...salvo,
    controle: { ...padrao.controle, ...salvo.controle },
    identificacao: { ...padrao.identificacao, ...salvo.identificacao },
    secoes: ESTRUTURA.map((s) => salvo.secoes?.find((x) => x.id === s.id) ?? padrao.secoes.find((x) => x.id === s.id)),
    analise: { ...padrao.analise, ...salvo.analise },
    // Templates saved before the standard findings existed start with the standard ones.
    achados: salvo.achados ?? padrao.achados,
    assinaturas: normalizarAssinaturas(salvo.assinaturas),
  };
}

// --- Report ----------------------------------------------------------------

export function variaveisDoRelatorio({ modeloAud, unidade, intervalo, consolidado, auditores = [] }) {
  const nucleo = NUCLEOS.find((n) => n.id === modeloAud.nucleo);
  const nome = unidade?.nome;
  return {
    unidade: nome ? (nome === nome.toUpperCase() ? capitalizarNome(nome) : nome) : 'unidade',
    setor: modeloAud.setor,
    nucleo: modeloAud.nucleo,
    nucleo_nome: nucleo?.nome ?? modeloAud.nucleo,
    periodo: descreverPeriodo(intervalo.inicio, intervalo.fim).texto,
    auditorias: quantasAuditorias(consolidado.quantidade),
    conformidade: formatarPct(consolidado.conformidade),
    nao_conformes: String(consolidado.naoConformes),
    equipe: auditores.length ? auditores.map((a) => `- ${a}`).join('\n') : '- (informe os auditores do período)',
    itens: itensDoChecklist(modeloAud),
  };
}

/**
 * One finding per non-conforming item of the period, most frequent first.
 * In a matriz template the same column across rows (consultórios) is one finding.
 */
export function naoConformidadesDoPeriodo(modeloAud, consolidado, { avaliador = '', achados = {}, sub = (t) => t } = {}) {
  const total = consolidado.quantidade;
  const vezes = (n) => `${n} de ${total} auditoria${total === 1 ? '' : 's'} do período`;
  const observacoes = (lista) => lista.map((o) => `${ddmmaaaa(o.data)}: ${o.obs}`);
  // The template's standard finding for the item, when the master wrote one.
  const bloco = ({ chave, tituloPadrao, ocorrencia, obs }) => {
    const a = achados[chave] ?? {};
    return {
      chave,
      titulo: sub(a.titulo) || tituloPadrao,
      situacao: 'nc',
      avaliador,
      descricao: [sub(a.descricao), ocorrencia, ...observacoes(obs)].filter(Boolean).join('\n'),
      recomendacao: sub(a.recomendacao),
      prazo: a.prazo ?? '',
    };
  };

  if (modeloAud.tipo === 'matriz') {
    const grupos = new Map();
    for (const item of consolidado.itensNaoConformes) {
      const chave = item.chave.split('.').slice(1).join('.'); // linha.grupo.coluna → grupo.coluna
      const g = grupos.get(chave) ?? { chave, secao: item.secao, texto: item.texto, linhas: [], ocorrencias: 0, observacoes: [] };
      g.ocorrencias += item.ocorrencias;
      if (item.linha && !g.linhas.includes(item.linha)) g.linhas.push(item.linha);
      g.observacoes.push(...item.observacoes);
      grupos.set(chave, g);
    }
    return [...grupos.values()].sort((a, b) => b.ocorrencias - a.ocorrencias).map((g) => bloco({
      chave: g.chave,
      tituloPadrao: `${g.secao} – ${g.texto}`,
      ocorrencia: `Não conformidade registrada ${g.ocorrencias} vez(es) no período, em: ${g.linhas.join(', ')}.`,
      obs: g.observacoes,
    }));
  }

  return consolidado.itensNaoConformes.map((item) => bloco({
    chave: item.chave,
    tituloPadrao: item.texto.replace(/\s*\?$/, ''),
    ocorrencia: `Não conformidade registrada em ${vezes(item.ocorrencias)} (${item.secao}).`,
    obs: item.observacoes,
  }));
}

/**
 * Photos of the period's audits placed in the report: each one under the
 * finding of its item (in a matriz, the item without the consultório);
 * photos of the audit as a whole, or of items that were not non-conforming,
 * go to the photographic record (registros). Photos already in the report
 * (`presentes`) are left out, so this also tops up a draft.
 * `fotos`: [{ id, chave, legenda, data, linhaRotulo }].
 */
export function distribuirFotos(modeloAud, ncs, fotos, presentes = new Set()) {
  const chaveDoBloco = (chave) => (modeloAud.tipo === 'matriz' && chave ? chave.split('.').slice(1).join('.') : chave);
  const novasNcs = ncs.map((n) => ({ ...n, evidencias: [...(n.evidencias ?? [])] }));
  const porChave = new Map(novasNcs.filter((n) => n.chave).map((n) => [n.chave, n]));
  const registros = [];
  for (const f of fotos) {
    if (presentes.has(f.id)) continue;
    const legenda = [f.linhaRotulo, f.legenda].filter(Boolean).join(' – ');
    const foto = { id: f.id, legenda, data: f.data };
    const bloco = f.chave ? porChave.get(chaveDoBloco(f.chave)) : null;
    if (bloco) bloco.evidencias.push(foto);
    else registros.push(foto);
  }
  return { ncs: novasNcs, registros };
}

/** Ids of every photo a report shows (findings and photographic record). */
export function fotosDoRelatorio(conteudo) {
  return [
    ...(conteudo.analise?.ncs ?? []).flatMap((n) => (n.evidencias ?? []).map((e) => e.id)),
    ...(conteudo.registros ?? []).map((e) => e.id),
  ];
}

/** Numbers of the period kept with the report (tables of the analysis). */
export function resumoDoConsolidado(consolidado) {
  return {
    quantidade: consolidado.quantidade,
    conformidade: consolidado.conformidade,
    conformes: consolidado.conformes,
    naoConformes: consolidado.naoConformes,
    naoAplica: consolidado.naoAplica,
    secoes: consolidado.secoes.map((s) => ({ titulo: s.titulo, conformes: s.conformes, naoConformes: s.naoConformes, conformidade: s.conformidade })),
    auditorias: consolidado.auditorias.map((a) => ({ data: a.data, auditor: a.auditor, naoConformes: a.naoConformes, conformidade: a.conformidade })),
  };
}

/**
 * A new report: the template with its variables filled for the period and
 * the findings of the concluded audits. Everything after this is a copy.
 */
export function montarRelatorio({ modeloRel, modeloAud, unidade, intervalo, consolidado, auditores = [], fotos = [] }) {
  const variaveis = variaveisDoRelatorio({ modeloAud, unidade, intervalo, consolidado, auditores });
  const sub = (t) => substituir(t, variaveis);
  const periodo = descreverPeriodo(intervalo.inicio, intervalo.fim);
  const avaliador = sub(modeloRel.avaliador);
  const { ncs, registros } = distribuirFotos(
    modeloAud,
    naoConformidadesDoPeriodo(modeloAud, consolidado, { avaliador, achados: modeloRel.achados ?? {}, sub }),
    fotos
  );
  return {
    controle: { ...modeloRel.controle },
    periodo: { inicio: intervalo.inicio, fim: intervalo.fim, texto: periodo.texto },
    identificacao: {
      setor: modeloAud.setor,
      responsavel: modeloRel.identificacao.responsavel,
      direcao: modeloRel.identificacao.direcao,
      email: modeloRel.identificacao.email,
      competencia: periodo.competencia,
      ano: periodo.ano,
    },
    secoes: ESTRUTURA.map((s) => {
      const doModelo = modeloRel.secoes.find((x) => x.id === s.id);
      return { id: s.id, nivel: s.nivel, tipo: s.tipo, titulo: doModelo?.titulo || s.titulo, texto: s.tipo === 'texto' ? sub(doModelo?.texto) : '' };
    }),
    analise: {
      intro: sub(modeloRel.analise.intro),
      nota: sub(modeloRel.analise.nota),
      tabelas: modeloRel.analise.tabelas !== false,
      ncs,
    },
    registros,
    avaliador,
    resumo: resumoDoConsolidado(consolidado),
    assinaturas: modeloRel.assinaturas.map((a) => ({ ...a })),
  };
}

const SITUACOES = new Set(SITUACOES_NC.map((s) => s.valor));

/** Saves the edited parts of a draft; control header, period and numbers stay as created. */
export function aplicarEdicaoDoRelatorio(atual, bruto) {
  if (!bruto || typeof bruto !== 'object') throw new ErroValidacao('Envie o conteúdo do relatório');
  const id = bruto.identificacao ?? {};
  const an = bruto.analise ?? {};
  const ncs = Array.isArray(an.ncs) ? an.ncs : [];
  if (ncs.length > LIMITES.ncs) throw new ErroValidacao(`No máximo ${LIMITES.ncs} itens na análise dos resultados`);
  // Photos: only ones the report already had (never ids of other audits);
  // their caption can change. Photos taken out stay out on "Atualizar dados".
  const fotosAtuais = new Map([
    ...(atual.analise?.ncs ?? []).flatMap((n) => n.evidencias ?? []),
    ...(atual.registros ?? []),
  ].map((f) => [f.id, f]));
  const usadas = new Set();
  const fotos = (lista) => (Array.isArray(lista) ? lista : []).flatMap((f) => {
    const id = Number(f?.id);
    const original = fotosAtuais.get(id);
    if (!original || usadas.has(id)) return [];
    usadas.add(id);
    return [{ id, legenda: linha(f.legenda, 300), data: original.data }];
  });
  const ncsLimpas = ncs.map((n) => ({ n, evidencias: fotos(n?.evidencias) }));
  const registros = fotos(bruto.registros);
  const retiradas = [...new Set([...(atual.fotosRetiradas ?? []), ...[...fotosAtuais.keys()].filter((id) => !usadas.has(id))])];
  return {
    ...atual,
    registros,
    fotosRetiradas: retiradas,
    identificacao: Object.fromEntries(['setor', 'responsavel', 'direcao', 'email', 'competencia', 'ano']
      .map((k) => [k, linha(id[k] ?? atual.identificacao[k], LIMITES.curto)])),
    secoes: normalizarSecoes(bruto.secoes, atual.secoes),
    analise: {
      intro: texto(an.intro, LIMITES.bloco),
      nota: texto(an.nota, LIMITES.nota),
      tabelas: an.tabelas !== false,
      ncs: ncsLimpas.map(({ n, evidencias }) => ({
        chave: typeof n?.chave === 'string' ? n.chave.slice(0, 120) : null,
        evidencias,
        titulo: linha(n?.titulo, 300),
        situacao: SITUACOES.has(n?.situacao) ? n.situacao : 'nc',
        avaliador: linha(n?.avaliador, LIMITES.titulo),
        descricao: texto(n?.descricao, LIMITES.bloco),
        recomendacao: texto(n?.recomendacao, LIMITES.bloco),
        prazo: VALORES_PRAZO.has(n?.prazo) ? n.prazo : '',
      })),
    },
    // Signature blocks come from the users who sign (src/auditorias/assinaturas.js), never from the text.
    assinaturas: atual.assinaturas,
  };
}

/** What is still missing to emit a report. */
export function pendenciasDoRelatorio(conteudo) {
  const faltas = [];
  if (!conteudo.identificacao?.setor) faltas.push('Informe o setor auditado');
  for (const s of conteudo.secoes ?? []) {
    if (s.tipo === 'texto' && !s.texto?.trim()) faltas.push(`Escreva o texto de "${s.titulo}"`);
  }
  (conteudo.analise?.ncs ?? []).forEach((n, i) => {
    if (!n.titulo) faltas.push(`Dê um título ao item ${i + 1} da análise dos resultados`);
    if (!n.descricao) faltas.push(`Descreva o item ${i + 1} da análise dos resultados`);
  });
  return faltas;
}
