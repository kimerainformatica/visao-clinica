// Audit templates of the Auditorias module, mapped from the SCIRAS documents
// kept in the program folder ("checklist e ficha de auditoria"):
//
//   CHECKLIST CME.docx                               → modelo 'cme'
//   Checklist de Auditoria.docx (checklist diário)   → modelo 'cme-diario'
//   CHECKLIST LABORATÓRIO DE PROTESE DENTÁRIA.xlsx   → modelo 'protese'
//   FICHA DE AUDITORIA DE BIOSSEGURANÇA.pdf          → modelo 'biosseguranca'
//
// A template is data, not screens: the API validates answers against it and
// the interface draws the form from it. Item and row ids are stored in every
// audit, so they must never change once audits exist; a new version of a
// document gets a new `documento.versao` (and new ids only for new items).
//
// Two shapes:
//   tipo 'checklist' — sections of items, one answer (+ optional note) per item.
//   tipo 'matriz'    — the same groups of columns repeated per row
//                      (e.g. per consultório), with a "conduta" per group when NC.
//
// Every template answers each question with the same scale:
//   C = Conforme · NC = Não conforme · NA = Não se aplica.
// Write items so that "Conforme" is the expected situation. The check at the
// end of this file refuses to start the server with any other scale.

/** Answer scales. `conforme`: true counts as conforming, false as non-conforming, null is left out of the rate. */
export const ESCALAS = {
  c_nc_na: {
    rotulo: 'Conforme / Não conforme / Não se aplica',
    opcoes: [
      { valor: 'c', rotulo: 'Conforme', sigla: 'C', conforme: true },
      { valor: 'nc', rotulo: 'Não conforme', sigla: 'NC', conforme: false },
      { valor: 'na', rotulo: 'Não se aplica', sigla: 'NA', conforme: null },
    ],
  },
};

/** The one scale every template uses. */
export const ESCALA_PADRAO = 'c_nc_na';

/**
 * Values of the old CME scale (Sim/Não), still found in drafts kept offline on
 * a device: read as C / NC. Stored audits were converted by migration v8.
 */
export const VALORES_ANTIGOS = { sim: 'c', nao: 'nc' };

/** Builds `{ id, texto }` items numbered inside a section: prefixo-1, prefixo-2… */
const itens = (prefixo, textos) => textos.map((texto, i) => ({ id: `${prefixo}-${i + 1}`, texto }));

const CME = {
  codigo: 'cme',
  nucleo: 'SCIRAS',
  setor: 'Central de Material e Esterilização (CME)',
  titulo: 'Auditoria aplicada à Central de Material e Esterilização',
  descricao:
    'Instrumento elaborado pelo Serviço de Controle de Infecção Relacionado à Assistência à Saúde (SCIRAS) para avaliar a '
    + 'conformidade dos processos da CME quanto às normas de biossegurança, prevenção e controle de infecções relacionadas '
    + 'à assistência à saúde e às boas práticas da legislação vigente.',
  documento: {
    codigo: 'UEOMSPG/SCIRAS/ASS/CKL/003',
    versao: '01',
    emissao: '2026-01-17',
    revisao: '2027-01-17',
    origem: 'CHECKLIST CME.docx',
  },
  tipo: 'checklist',
  escala: ESCALA_PADRAO,
  observacaoPorItem: true,
  campos: [
    { id: 'data', rotulo: 'Data da auditoria', tipo: 'data', obrigatorio: true, posicao: 'inicio' },
    { id: 'auditor', rotulo: 'Auditor(a)', tipo: 'texto', obrigatorio: true, posicao: 'inicio', padrao: 'usuario' },
    { id: 'conclusao', rotulo: '8. Conclusão', tipo: 'texto_longo', posicao: 'fim' },
  ],
  secoes: [
    {
      id: 'infraestrutura', titulo: '1. Infraestrutura',
      itens: itens('infra', [
        'CME com áreas físicas separadas por barreiras visuais ou físicas (suja/limpa/esterilizada)',
        'Piso, paredes e superfícies laváveis e em bom estado de conservação',
        'Pia exclusiva para higienização das mãos, com torneira de acionamento não manual',
        'Presença de lavatório exclusivo para limpeza de materiais',
        'Sistema de ventilação adequado',
        'Iluminação suficiente e adequada',
      ]),
    },
    {
      id: 'higiene-maos', titulo: '2. Higiene das mãos',
      itens: itens('maos', [
        'Profissionais realizam a higiene das mãos antes e após manipular materiais',
        'Uso de sabonete líquido, papel toalha e álcool 70% disponíveis',
        'Técnicas corretas de higienização das mãos são observadas',
      ]),
    },
    {
      id: 'vestimenta-epi', titulo: '3. Vestimenta e EPI',
      itens: itens('epi', [
        'Profissionais usam avental limpo e de uso exclusivo no setor',
        'Uso de gorro cobrindo todo o cabelo',
        'Uso correto de máscara cirúrgica',
        'Uso de luvas conforme necessidade (limpeza, manipulação, embalagem)',
        'Uso de óculos de proteção ou protetor facial',
        'Calçados fechados e de uso exclusivo no setor',
      ]),
    },
    {
      id: 'limpeza-esterilizacao', titulo: '4. Limpeza, desinfecção e esterilização',
      itens: itens('limpeza', [
        'Materiais são lavados imediatamente após o uso',
        'Utilização de detergente enzimático na limpeza',
        'Enxágue com água potável ou destilada após limpeza',
        'Uso de escovas e EPIs adequados durante a limpeza',
        'Esterilização realizada conforme protocolo (tempo, temperatura, integridade)',
        'Indicadores químicos e biológicos são utilizados e registrados',
        'Embalagens estão íntegras e com data de validade',
        'Selagem das embalagens adequada',
        'Esterilizador (autoclave) validado e com manutenção em dia',
      ]),
    },
    {
      id: 'fluxo-materiais', titulo: '5. Fluxo de materiais e infecção cruzada',
      itens: itens('fluxo', [
        'Fluxo unidirecional dos materiais (sujo → limpo → esterilizado)',
        'Não há cruzamento entre material contaminado e esterilizado',
        'Carrinhos ou caixas para transporte dos materiais separados por tipo',
        'Profissionais respeitam zonas suja e limpa',
        'Armazenamento de materiais esterilizados em local apropriado',
        'Controle de validade dos materiais esterilizados',
        'Esterilização de instrumental rotativo entre pacientes',
      ]),
    },
    {
      id: 'documentacao', titulo: '6. Documentação e controle',
      itens: itens('doc', [
        'Registros de esterilização atualizados (tempo, carga, data, operador)',
        'Registros de testes biológicos/indicadores químicos',
        'POPs atualizados e disponíveis na unidade',
        'Profissionais treinados em biossegurança e manuseio de material',
        'Calendário de manutenção preventiva da autoclave e demais equipamentos',
      ]),
    },
    {
      id: 'armazenamento', titulo: '7. Armazenamento e organização',
      itens: itens('armaz', [
        'Materiais esterilizados organizados por data de esterilização',
        'Produtos químicos identificados e com validade dentro do prazo',
        'Armazenamento longe da umidade e luz solar direta',
        'Presença de armários exclusivos para material limpo/esterilizado',
      ]),
    },
  ],
};

// Daily internal audit of the CME by the nurse, from the Núcleo da Qualidade:
// another document than the SCIRAS CME checklist above, which stays. Each
// question answered SIM on paper is "Conforme" here. Questions the paper
// groups in one box (EPI + álcool + papel toalha…) are separate items, and the
// equipment ticked one by one (seladoras, autoclaves, rolls of paper) is one
// item each, so a broken autoclave shows as its own non-conformity.
const CME_DIARIO = {
  codigo: 'cme-diario',
  nucleo: 'QUALIDADE',
  setor: 'Central de Material e Esterilização (CME)',
  titulo: 'Checklist diário – Auditoria interna CME',
  descricao: 'Checklist diário do Núcleo da Qualidade aplicado pelo(a) enfermeiro(a) na CME: área suja (limpeza e '
    + 'descontaminação), área limpa (preparo e esterilização) e arsenal (estoque de esterilizados).',
  documento: {
    codigo: 'UEOMSPG/CME/ADM/FM/001',
    versao: '01',
    emissao: '2025-06-24',
    revisao: '2025-06-25',
    validade: '2027-06-25',
    origem: 'Checklist de Auditoria.docx',
  },
  tipo: 'checklist',
  escala: ESCALA_PADRAO,
  observacaoPorItem: true,
  campos: [
    { id: 'data', rotulo: 'Data da auditoria', tipo: 'data', obrigatorio: true, posicao: 'inicio' },
    { id: 'horario', rotulo: 'Horário da auditoria', tipo: 'hora', obrigatorio: true, posicao: 'inicio' },
    // "auditor": the id the consolidated report and the panel read the auditor from.
    { id: 'auditor', rotulo: 'Enfermeiro(a) responsável', tipo: 'texto', obrigatorio: true, posicao: 'inicio', padrao: 'usuario' },
    { id: 'asb_suja_1', rotulo: 'Área suja – ASB/TSB e nº do conselho', tipo: 'texto', posicao: 'inicio' },
    { id: 'asb_suja_2', rotulo: 'Área suja – 2º ASB/TSB e nº do conselho', tipo: 'texto', posicao: 'inicio' },
    { id: 'asb_limpa_1', rotulo: 'Área limpa – ASB/TSB e nº do conselho', tipo: 'texto', posicao: 'inicio' },
    { id: 'asb_limpa_2', rotulo: 'Área limpa – 2º ASB/TSB e nº do conselho', tipo: 'texto', posicao: 'inicio' },
    { id: 'observacoes', rotulo: 'Observações gerais', tipo: 'texto_longo', posicao: 'fim' },
  ],
  secoes: [
    {
      id: 'area-suja', titulo: 'Área suja – limpeza e descontaminação',
      itens: itens('suja', [
        'Uso de EPIs completos pelos ASB/TSB?',
        'Disponibilidade de álcool em gel?',
        'Disponibilidade de papel toalha?',
        'Piso limpo, seco e sem risco de escorregar?',
        'Iluminação adequada?',
        'Funcionamento da lavadora ultrassônica?',
        'Qualidade da água (sem odor, cor ou resíduos)?',
        'Ar-condicionado funcionando?',
        'Funcionamento da pistola de ar comprimido?',
        'Disponibilidade de produtos químicos? (informe quais na observação)',
      ]),
    },
    {
      id: 'area-limpa', titulo: 'Área limpa – preparo e esterilização',
      itens: itens('limpa', [
        'Uso de EPIs completos pelas ASB?',
        'Bancadas limpas e organizadas?',
        'Disponibilidade de álcool em gel?',
        'Disponibilidade de etiquetas de validade?',
        'Disponibilidade de fita termocrômica (fita zebrada)?',
        'Seladora térmica 01 em funcionamento?',
        'Seladora térmica 02 em funcionamento?',
        'Seladora térmica 03 em funcionamento?',
        'Disponibilidade de papel grau cirúrgico 100 mm × 100 m?',
        'Disponibilidade de papel grau cirúrgico 120 mm × 100 m?',
        'Disponibilidade de papel grau cirúrgico 300 mm × 100 m?',
        'Ar-condicionado funcionando?',
        'Água destilada disponível para uso nas autoclaves?',
        'Autoclave 01 em funcionamento?',
        'Autoclave 02 em funcionamento?',
        'Autoclave 03 em funcionamento?',
        'Autoclave 04 em funcionamento?',
        'Funcionamento da mini-incubadora?',
        'Disponibilidade de testes biológicos (indicadores)?',
        'Disponibilidade de integradores químicos Classe V?',
        'Montagem e identificação dos pacotes adequadas?',
      ]),
    },
    {
      id: 'arsenal', titulo: 'Arsenal – estoque de esterilizados',
      itens: itens('arsenal', [
        'Prateleiras limpas e organizadas?',
        'Instrumentais com etiquetas coloridas próximas ao vencimento?',
        'Validade dos pacotes e kits checada?',
        'Integridade das embalagens (sem danos ou violação)?',
      ]),
    },
  ],
};

const PROTESE = {
  codigo: 'protese',
  nucleo: 'SCIRAS',
  setor: 'Laboratório de Prótese Dentária',
  titulo: 'Checklist do Laboratório de Prótese Dentária',
  descricao: 'Auditoria mensal do SCIRAS no laboratório de prótese: segurança estrutural, biossegurança, EPI e conduta, '
    + 'segurança do paciente e pontos de melhoria.',
  documento: {
    codigo: 'UEOMSPG/SCIRAS/ASS/CKL/002',
    versao: '01',
    emissao: '2026-01-06',
    revisao: '2027-08-06',
    origem: 'CHECKLIST LABORATÓRIO DE PROTESE DENTÁRIA.xlsx',
  },
  tipo: 'checklist',
  escala: 'c_nc_na',
  observacaoPorItem: true,
  campos: [
    { id: 'competencia', rotulo: 'Mês auditado', tipo: 'mes', obrigatorio: true, posicao: 'inicio' },
    { id: 'data', rotulo: 'Data da auditoria', tipo: 'data', posicao: 'inicio' },
    { id: 'auditor', rotulo: 'Auditor(a)', tipo: 'texto', obrigatorio: true, posicao: 'inicio', padrao: 'usuario' },
    { id: 'observacoes', rotulo: 'Observações', tipo: 'texto_longo', posicao: 'fim' },
  ],
  secoes: [
    {
      id: 'seguranca-estrutural', titulo: 'Segurança estrutural',
      itens: itens('estrutural', [
        'Há sinalização de segurança adequada no setor?',
        'Piso, fiação e iluminação estão adequados e seguros?',
        'Área limpa e contaminada tem separação?',
        'Ventilação adequada?',
        'Materiais inflamáveis estão armazenados corretamente?',
      ]),
    },
    {
      id: 'biosseguranca', titulo: 'Biossegurança',
      itens: itens('bio', [
        'Desinfecção é realizada imediatamente após recebimento?',
        'Superfícies são higienizadas antes e após procedimentos?',
        'Há pia, sabonete, papel toalha e álcool 70% disponíveis?',
        'Descarte de resíduos conforme RDC 222/2018?',
      ]),
    },
    {
      id: 'epi-conduta', titulo: 'EPI e conduta',
      itens: itens('epi', [
        'Profissionais usam EPI completo?',
        'Avental manga longa bem ajustado (pescoço e cintura)?',
        'Uso de sapato fechado obrigatório?',
        'Zero adorno (sem fones, relógios, pulseiras)?',
        'Unhas curtas e sem alongamentos?',
      ]),
    },
    {
      id: 'seguranca-paciente', titulo: 'Segurança do paciente',
      itens: itens('paciente', [
        'Há comunicação formal com a clínica para ajustes?',
        'Há controle de prazos e qualidade final das próteses?',
        'Equipe com treinamento atualizado?',
      ]),
    },
    {
      // In the original sheet these ask whether something is *needed*: "Conforme"
      // means no improvement is pending.
      id: 'pontos-melhoria', titulo: 'Pontos de melhoria',
      itens: itens('melhoria', [
        'Melhorias estruturais necessárias?',
        'Processos que precisam de revisão?',
        'Necessidade de treinamento adicional?',
      ]),
    },
  ],
};

const CONSULTORIOS = Array.from({ length: 17 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return { id: n, rotulo: `Consultório ${n}` };
});

const BIOSSEGURANCA = {
  codigo: 'biosseguranca',
  nucleo: 'SCIRAS',
  setor: 'Consultórios odontológicos',
  titulo: 'Ficha de Auditoria de Biossegurança',
  descricao: 'Ronda do enfermeiro avaliador pelos 17 consultórios: adornos, uso de EPIs, identificação/sinalização/limpeza, '
    + 'insumos e resíduos. Cada não conformidade recebe um código de conduta.',
  documento: {
    codigo: 'UEOMSPG/NUC/CCIRAS/FCH/001',
    versao: '01',
    emissao: '2026-11-12',
    revisao: '2026-11-18',
    validade: '2028-11-18',
    origem: 'FICHA DE AUDITORIA DE BIOSSEGURANÇA.pdf',
  },
  tipo: 'matriz',
  escala: 'c_nc_na',
  observacaoPorItem: false,
  campos: [
    { id: 'data', rotulo: 'Data da auditoria', tipo: 'data', obrigatorio: true, posicao: 'inicio' },
    {
      id: 'turno', rotulo: 'Turno', tipo: 'opcao', obrigatorio: true, posicao: 'inicio',
      opcoes: [{ valor: 'matutino', rotulo: 'Matutino' }, { valor: 'vespertino', rotulo: 'Vespertino' }],
    },
    { id: 'avaliador', rotulo: 'Enfermeiro(a) avaliador(a)', tipo: 'texto', obrigatorio: true, posicao: 'inicio', padrao: 'usuario' },
    { id: 'observacao', rotulo: 'Observação', tipo: 'texto_longo', posicao: 'fim' },
  ],
  linhas: { rotulo: 'Consultório', itens: CONSULTORIOS },
  grupos: [
    {
      id: 'adornos', titulo: 'Adornos', conduta: true,
      colunas: [{ id: 'dentista', rotulo: 'Dentista' }, { id: 'asb', rotulo: 'ASB' }],
    },
    {
      id: 'epis', titulo: 'Uso de EPIs', conduta: true,
      colunas: [{ id: 'dentista', rotulo: 'Dentista' }, { id: 'asb', rotulo: 'ASB' }],
    },
    {
      id: 'identificacao', titulo: 'Identificação / sinalização / limpeza', conduta: true,
      colunas: [
        { id: 'almotolias', rotulo: 'Almotolias' },
        { id: 'abertura-antisseptico', rotulo: 'Abertura do antisséptico' },
        { id: 'limpeza-cadeira', rotulo: 'Limpeza da cadeira' },
        { id: 'perfurocortante', rotulo: 'Perfurocortante' },
      ],
    },
    {
      id: 'insumos', titulo: 'Insumos', conduta: true,
      colunas: [
        { id: 'preparacao-alcoolica', rotulo: 'Preparação alcoólica' },
        { id: 'sabonete', rotulo: 'Sabonete líquido' },
        { id: 'papel-toalha', rotulo: 'Papel toalha' },
      ],
    },
    {
      id: 'residuos', titulo: 'Resíduos (lixo)', conduta: true,
      colunas: [
        { id: 'comum', rotulo: 'Comum (descarte)' },
        { id: 'infectante', rotulo: 'Infectante (descarte)' },
      ],
    },
  ],
  conduta: {
    rotulo: 'Código de conduta (quando NC)',
    opcoes: [{ valor: '0', rotulo: 'Notificação' }, { valor: '1', rotulo: 'Orientação' }],
  },
};

/** Templates of every núcleo (SCIRAS, NEP, Qualidade, CME). */
export const MODELOS = [CME, CME_DIARIO, PROTESE, BIOSSEGURANCA];

for (const m of MODELOS) {
  if (m.escala !== ESCALA_PADRAO) {
    throw new Error(`Modelo de auditoria "${m.codigo}": use a escala padrão C / NC / NA (escala '${ESCALA_PADRAO}')`);
  }
}

export const NUCLEOS = [
  { id: 'SCIRAS', nome: 'Serviço de Controle de Infecção Relacionado à Assistência à Saúde' },
  { id: 'NEP', nome: 'Núcleo de Educação Permanente' },
  { id: 'QUALIDADE', nome: 'Núcleo da Qualidade' },
  // The CME nurses' own group ("conduzida pelo Serviço da Central… (CME)").
  { id: 'CME', nome: 'Serviço da Central de Material e Esterilização' },
];

const POR_CODIGO = new Map(MODELOS.map((m) => [m.codigo, m]));

export function obterModelo(codigo) {
  return POR_CODIGO.get(codigo) ?? null;
}
