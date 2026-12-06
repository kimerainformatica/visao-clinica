# Relatório de funcionamento — parte a parte (dezembro/2026)

Como o sistema funciona hoje, módulo por módulo. Para ligar, configurar e importar,
veja o [README](../README.md); para o servidor necessário,
[RECURSOS-SERVIDOR.md](RECURSOS-SERVIDOR.md).

**Sumário:**

1. [Visão geral](#1-visão-geral)
2. [Acesso, usuários e cargos](#2-acesso-usuários-e-cargos)
3. [Visão Clínica](#3-visão-clínica)
4. [Faturamento Clínico](#4-faturamento-clínico)
5. [Auditorias](#5-auditorias)
6. [Uso simultâneo e desempenho](#6-uso-simultâneo-e-desempenho)
7. [Segurança e dados sensíveis](#7-segurança-e-dados-sensíveis)
8. [Banco de dados e atualizações](#8-banco-de-dados-e-atualizações)
9. [Testes e verificação](#9-testes-e-verificação)

---

## 1. Visão geral

O sistema roda em um computador da unidade e é acessado pelos demais na rede local, pelo navegador.

| Parte | O que faz | Onde fica |
|---|---|---|
| Servidor | Node.js + Express. Regras, permissões e geração de planilhas e Word | `server/` |
| Interface | React + Vite, servida pelo próprio servidor | `client/` |
| Banco | MySQL 8.4, só no próprio computador (127.0.0.1) | tabelas criadas e atualizadas sozinhas |

São três módulos, liberados por usuário:

- **Visão Clínica:** agendamentos do SISREG por especialidade (faltas, retornos e produção).
- **Faturamento Clínico:** o arquivo do SISREG de cada competência, profissional por profissional, e o Corretor BPA.
- **Auditorias:** checklists de auditoria, relatórios no padrão da Norma Zero e assinatura eletrônica.

Quem tem mais de um módulo escolhe em qual entrar e troca pelo seletor no topo do menu.

## 2. Acesso, usuários e cargos

**Perfis:**

- **Master** (administrador): entra em tudo e é o único que mexe em Usuários. Também define os responsáveis pelas auditorias e os núcleos de cada cargo.
- **Equipe:** só os módulos marcados no cadastro. O servidor recusa (403) qualquer chamada a um módulo não liberado, mesmo que a tela seja aberta à mão.

**Cadastro:**

- Cada usuário tem um **cargo** da unidade, escolhido de uma lista: direção, administrativo, TI, qualidade e enfermagem, atendimento e um cargo de dentista por especialidade.
- Quem assina documentos informa o **conselho profissional** (CRO, COREN, CRM, CRF e outros), com UF e número. Ele sai nas assinaturas como "CRO-SP 12345".
- **Registro obrigatório por cargo:** dentistas e ASB precisam do **CRO**, enfermeiras e a Coordenação da Qualidade do **COREN**, e a direção técnica ou clínica de CRO, CRM ou COREN. Se a pessoa entra sem o registro cadastrado, aparece logo após o login uma tela pedindo o número e a UF. O sistema só abre depois de salvar, e o servidor recusa o acesso aos módulos até lá. Depois de salvo, só o master corrige o registro, em Usuários, onde o cargo sem registro aparece marcado como "Falta o registro".
- A marca **Direção – aprova auditorias** dá a aprovação final dos relatórios de auditoria.

**Senha e sessão:**

- A senha é guardada com hash `scrypt`. O cálculo roda fora da linha principal, para não travar os outros usuários.
- Depois de **5 senhas erradas**, o acesso fica bloqueado por 10 minutos. Vale para o login, a troca de senha e a assinatura.
- Trocar a própria senha encerra as outras sessões abertas.
- A sessão é por cookie.

**Unidade:** cada servidor atende uma unidade, definida no `server/.env` e gravada no banco. Ela aparece no login, no menu e nos documentos.

## 3. Visão Clínica

**Importação do SISREG.** Arraste os CSV de agendamentos da unidade executante, confira a análise (novas, atualizadas, pendente→confirmado, códigos novos) e importe.

- A leitura do arquivo roda em segundo plano, para a tela dos outros usuários não travar durante uma importação.
- Reimportar um mês não duplica nada. Uma exportação mais antiga não sobrescreve uma mais nova.

**Por especialidade:**

- **Painel:** comparecimentos, faltas, críticos, sem retorno e produção.
- **Pacientes e agenda:** com busca, filtros e ordenação.
- **Acompanhamento da equipe:** situação do tratamento e observações. É o único dado editável; o resto vem do SISREG.
- **"Como calculamos":** explica cada indicador.

**Verificação Endo × Dentística:** os pacientes que não fecharam o canal na Endodontia e foram restaurar na Dentística dentro do prazo, com o caminho de cada canal, um ranking por dentista e uma fila de ação.

**Análise crítica:** a produção de cada profissional com alertas de absenteísmo, espera e fila invertida, mix de retorno, diferença entre unidades e turnos, queda ou pico mensal, devolução e qualidade dos dados. Funciona sobre o SISREG importado (1 a 12 meses) ou sobre um CSV enviado na tela, que não fica gravado. As regras, o layout do CSV e a base sintética de teste com o gabarito estão em [ANALISE_CRITICA.md](ANALISE_CRITICA.md).

**Configurações:**

- Limites dos alertas, gerais ou por especialidade.
- Especialidades visíveis.
- Correção da classificação dos procedimentos (consulta × procedimento). A correção vale também para o Faturamento.

## 4. Faturamento Clínico

**Arquivos do mês:** guarda o CSV do SISREG como veio, um por competência. Enviar outro do mesmo mês substitui o anterior. Esse envio não altera o Visão Clínica.

**Painel do mês:**

- **Mapa:** profissionais × dias, com em vermelho os dias "só consulta" (consulta ou retorno sem nenhum procedimento).
- **Profissionais:** os totais do mês ou de um dia.
- **Lista dos dias em alerta.**

**Outras telas:**

- **Ficha do profissional:** calendário e dia a dia, com setas para o profissional anterior e o próximo.
- **Arquivo por profissional:** as linhas originais, no layout completo ou resumido, com filtros. A exportação baixa exatamente o que está na tela.
- **Extrair:** CSV ou planilha Excel do recorte escolhido (mês, dia, profissional ou dia do profissional).
- **Exportação avulsa:** lê o arquivo de outra unidade só para extrair, com os mesmos filtros. Nada é gravado: o arquivo fica na memória, ligado a quem o enviou, e some ao descartar, depois de um tempo sem uso ou quando o servidor reinicia.

Planilhas Excel e arquivos grandes são gerados em segundo plano.

**Corretor BPA:** aplica ao arquivo `PA*.txt` do BPA as regras do bot `corretor_bpa.py` e as regras novas.

- As regras novas completam o endereço, o sexo, o município e o telefone pelo cadastro do paciente no SISREG.
- As **verificações** só apontam problemas, sem corrigir: CNS, CPF, CBO, datas, duplicidade, cabeçalho.
- O master liga e desliga as regras e edita as listas.
- O detalhe de cada regra está no README.

## 5. Auditorias

### 5.1 Checklists disponíveis

| Checklist | Setor | Núcleo do checklist | Itens |
|---|---|---|---|
| Auditoria aplicada à CME | Central de Material e Esterilização | SCIRAS | 40 |
| Checklist diário – Auditoria interna CME | Central de Material e Esterilização | Qualidade | 35 |
| Checklist do Laboratório de Prótese Dentária | Laboratório de Prótese | SCIRAS | 20 |
| Ficha de Auditoria de Biossegurança | Consultórios odontológicos | SCIRAS | 221 (itens × consultórios) |

- Todos usam a mesma escala: **C** (conforme), **NC** (não conforme) e **NA** (não se aplica). Os NA ficam fora do cálculo da conformidade.
- Cada item tem um campo de observação.
- O cabeçalho tem os campos do documento original, como data, horário, responsável e ASB/TSB com nº do conselho no checklist diário.
- O checklist é **fiel ao documento da unidade**: código, versão e datas de emissão, revisão e validade aparecem na tela.
- Onde o papel junta várias perguntas no mesmo quadro, cada uma vira um item. Equipamentos numerados (seladoras, autoclaves, papel grau cirúrgico) são um item cada.

### 5.2 Núcleo de cada auditoria (pelo cargo)

O núcleo que aparece no painel, no cabeçalho da auditoria e nos textos do relatório vem do **cargo de quem faz a auditoria**, não do checklist. O master define os núcleos de cada cargo em *Auditorias → Responsáveis → Núcleos de cada cargo*. A configuração atual é:

| Cargo | Núcleos |
|---|---|
| Enfermeira do NEP/SCIRAS | SCIRAS e NEP (escolhe a cada auditoria e a cada relatório) |
| Enfermeira da Qualidade | Qualidade |
| Coordenação da Qualidade | Qualidade |
| Enfermeira do CME | CME |

- **Cargo com mais de um núcleo:** a pessoa escolhe, no card do checklist e em "Novo relatório", em qual núcleo está atuando. O relatório de um núcleo junta só as auditorias feitas naquele núcleo, com as fotos delas.
- **Cargo sem núcleo definido:** usa o núcleo do checklist.
- **O que já foi criado:** cada auditoria e cada relatório guardam o núcleo com que foram criados. Mudar a configuração não altera o que já existe.

### 5.3 Quem faz o quê

O master define, em **Responsáveis**, quem audita e quem revisa cada checklist, e quem é a direção:

| Papel | Pode |
|---|---|
| **Auditor(a)** | Abrir, preencher e concluir auditorias do checklist; elaborar e assinar o relatório |
| **Revisor(a)** | Consultar as auditorias; revisar e assinar os relatórios que lhe forem atribuídos, ou devolvê-los |
| **Direção** | Consultar as auditorias de todos os checklists; aprovar e assinar os relatórios já revisados, ou devolvê-los |
| **Master** | Tudo, inclusive reabrir auditoria concluída e relatório assinado |

**Separação de funções:** quem audita um checklist não pode ser revisor dele, e quem elabora um relatório não o revisa nem o aprova.

### 5.4 Preenchimento

- **Salvamento automático:** cada marcação é salva menos de um segundo depois. A tela mostra o que falta (pendências) antes de concluir.
- **Vários aparelhos na mesma auditoria:** o servidor junta as alterações de cada aparelho item a item, com a linha travada durante a gravação. Um tablet não apaga as respostas do outro.
- **Sem rede:** uma auditoria já aberta continua sendo preenchida. As marcações ficam guardadas no aparelho e sobem quando a rede volta, sem sobrescrever o que outro aparelho mudou em outros itens. Abrir uma auditoria nova exige rede.
- **Evidências:** fotos (JPEG/PNG, reduzidas no próprio aparelho) ou PDF.
  - Podem ser ligadas a um item não conforme ou à auditoria toda, como prova de que a auditoria foi feita no setor.
  - Limites: 30 por auditoria, foto de até 4 MB e PDF de até 10 MB.
  - O tipo do arquivo é conferido pelo conteúdo, não pelo nome.
- **Concluir:** trava a auditoria. Só o master reabre.

### 5.5 Relatório consolidado

Em *Relatórios*, escolha o checklist e a semana ou o mês. A tela junta as auditorias concluídas no período e mostra:

- a conformidade geral e por seção;
- os itens mais não conformes;
- a lista das auditorias.

Os rascunhos do período só são contados, com um aviso.

### 5.6 Relatório de auditoria (documento, Norma Zero)

**Modelo do relatório:** cada checklist tem um modelo editável pelo master.

- O modelo tem textos com variáveis como `{unidade}`, `{periodo}`, `{nucleo}` e `{setor}`, achados padrão por item e o histórico de versões.
- O modelo segue a Norma Zero:
  - cabeçalho de controle: tipo, título, código, versão, emissão e próxima revisão;
  - seções numeradas em ordem fixa;
  - elaboração, revisão e aprovação com nome e cargo.
- O timbre da unidade sai no topo de cada página.

**Gerar:** escolha o checklist, o período (semana, mês, trimestre ou datas livres) e, se for o caso, o núcleo. O relatório nasce como cópia do modelo, preenchida com:

- os números do período;
- uma não conformidade por item NC, com a frequência e as observações;
- as fotos das auditorias.

**Rascunho:**

- Tudo é editável. "Atualizar dados" traz auditorias concluídas depois, sem perder os textos já escritos.
- Se duas pessoas editarem o mesmo rascunho, o segundo salvamento é recusado com um aviso para recarregar, em vez de sobrescrever.
- Mudar o modelo não altera relatórios já criados.

**Word:** o relatório baixa em `.docx`, com o nome pelo código do modelo e o número.

### 5.7 Assinaturas e tramitação

As etapas do relatório são **Rascunho → Emitido → Revisado → Aprovado**:

1. **Elaboração:** o autor assina com a própria senha. O relatório recebe número e ano e fica travado; o autor não edita nem reabre.
2. **Revisão:** o revisor escolhido no rascunho confere e assina, ou devolve com motivo obrigatório.
3. **Aprovação:** qualquer pessoa da direção confere e assina, ou devolve com motivo.

Como as assinaturas funcionam:

- **Devolver:** volta o relatório a rascunho para o autor corrigir. Retira as assinaturas e mantém o número.
- **Reabrir:** só o master reabre um relatório assinado. O motivo é opcional e fica no histórico.
- **Registro de cada assinatura:** nome, cargo, conselho, data e hora, IP e o **hash SHA-256 do conteúdo assinado**. Se o conteúdo mudar depois, a assinatura deixa de conferir.
- **Carimbo:** sai no documento e no Word como "Documento assinado eletronicamente por … em …".
- **Histórico:** todas as ações (assinou, devolveu, reabriu, com o motivo) ficam no histórico do relatório.
- **Contador no menu:** mostra quantos relatórios esperam a assinatura de cada pessoa.
- **Bloqueio:** errar a senha de assinatura 5 vezes bloqueia, como no login.

## 6. Uso simultâneo e desempenho

Medido com 40 usuários abrindo ao mesmo tempo as telas mais pesadas, com o cache já preenchido:

| | Antes | Depois |
|---|---|---|
| Tempo mediano | 738 ms | 385 ms |
| 95% dos pedidos até | 1.663 ms | 691 ms |
| Pior caso | 2.357 ms | 897 ms |
| Pior caso com o cache vazio | 7,4 s | 2,6 s |
| Importação de CSV prendendo o servidor | 3,4 s | 0,26 s |
| Geração de Excel prendendo o servidor | 3,4 s | 0,27 s |

O que permite isso:

- **Cache por tabela:** cada leitura sabe de quais tabelas depende. Salvar uma auditoria não apaga o cache da Visão Clínica. Quando várias pessoas pedem o mesmo dado ao mesmo tempo, o cálculo é feito uma vez só.
- **Segundo plano:** a leitura de CSV e a geração de planilhas rodam em threads separadas (até 2 ao mesmo tempo).
- **Banco:** pool de conexões, índices para as consultas mais usadas e contagens que só juntam tabelas quando precisam.
- **Rede:** respostas grandes compactadas (gzip), arquivos da interface com cache de 1 ano e a interface carregada por partes. O pacote inicial caiu de 555 KB para 213 KB.
- **Proteção:** um erro em uma tela não derruba o resto da aplicação.

## 7. Segurança e dados sensíveis

- **Arquivos fora do repositório:** os arquivos do SISREG (nome, CNS, endereço e telefone dos pacientes), as pastas `arquivos SISREG/` e `backup/` e o `.env` nunca são versionados.
- **Banco:** o MySQL só aceita conexões do próprio computador.
- **Permissões:** são conferidas no servidor, em toda chamada, e não só escondidas na tela.
- **Senhas e assinaturas:** hash `scrypt`, bloqueio por tentativas e assinatura com conferência de conteúdo (hash).
- **Conexão:** a aplicação usa HTTP simples, para a rede interna. Não exponha a porta na internet sem um proxy HTTPS.

## 8. Banco de dados e atualizações

- **Migrações:** o servidor aplica sozinho as mudanças de estrutura ao subir, guardadas em `schema_migracoes` e hoje na versão 15. Basta atualizar o código, gerar a interface e reiniciar.
- **Dados existentes:** as migrações só acrescentam ou ajustam estrutura. Nenhum dado existente é apagado.
- **Navegador com a versão antiga:** se uma tela já aberta tentar carregar uma parte da versão anterior, a página recarrega uma vez sozinha.

Tabelas por módulo:

| Módulo | Tabelas |
|---|---|
| Visão Clínica | `solicitacoes`, `solicitacao_itens`, `pacientes`, `profissionais`, `procedimentos`, `especialidades`, `importacoes`, `acompanhamentos` |
| Faturamento | `faturamento_arquivos`, `faturamento_linhas`, `bpa_config`, `bpa_correcoes` |
| Auditorias | `auditorias`, `auditoria_evidencias`, `auditoria_responsaveis`, `auditoria_cargo_nucleos`, `auditoria_relatorio_modelos`, `auditoria_timbrado`, `auditoria_relatorios`, `auditoria_relatorio_assinaturas`, `auditoria_relatorio_tramites` |
| Comum | `usuarios`, `sessoes`, `unidade`, `configuracoes`, `schema_migracoes` |

## 9. Testes e verificação

```bash
npm test -w server
```

**Testes automáticos:** são 100, dos quais 99 passam e 1 é pulado (exige MySQL de teste). Cobrem:

- o leitor do SISREG, a classificação, as métricas e a importação;
- a verificação Endo × Dentística;
- o faturamento e a exportação avulsa;
- o Corretor BPA, comparado byte a byte com o `.py`;
- as regras de auditoria, o relatório consolidado e o documento;
- as assinaturas, o preenchimento sem rede e o cache.

**Testes ponta a ponta:** cada parte nova foi testada no sistema real, com usuários temporários apagados ao final:

- o fluxo completo de assinaturas, com devolução e permissões;
- o checklist diário do CME;
- o núcleo por cargo e a escolha NEP/SCIRAS;
- a carga com 40 usuários;
- dois aparelhos na mesma auditoria e dois editores no mesmo relatório.
