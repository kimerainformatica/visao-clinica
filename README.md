# Visão Clínica · Instituto ACQUA

Painel para acompanhar os agendamentos do **SISREG** por especialidade odontológica (UEO Sorrir):
comparecimentos, **faltas**, pacientes sem retorno e procedimentos realizados.
Todas as especialidades do arquivo são importadas e guardadas; a interface libera
uma de cada vez — hoje, **Ortodontia**. Roda em um computador da clínica e é
acessado pelos demais na **rede local**.

Além do painel clínico, o sistema tem o módulo **Faturamento Clínico** (arquivo do SISREG por
competência e Corretor BPA) e o módulo **Auditorias** (checklists, relatórios no padrão da
Norma Zero e assinatura eletrônica). O funcionamento de cada parte está em
[docs/FUNCIONAMENTO.md](docs/FUNCIONAMENTO.md).

O visual segue a identidade do Instituto ACQUA, a mesma do Planner de Ofícios:
- **Logo:** o logotipo da ACQUA.
- **Cores:** menu verde-petróleo e destaques verde-água.
- **Fontes:** Sora e Plus Jakarta Sans, embutidas, sem depender de internet.
- **Tema:** claro, escuro ou automático.

## Stack

- **Banco:** MySQL 8.4 (versão ZIP em `%USERPROFILE%\MySQL`, porta 3306, só aceita conexões do próprio computador)
- **Backend:** Node.js 22.5+ + Express + `mysql2` — `server/`
- **Frontend:** React + Vite + `lucide-react` — `client/` (logo em `client/src/assets/`, cores em `client/src/index.css`)
- Versão anterior (SQLite, cadastro manual): `backup/versao-sqlite-2026-10-15.tar.gz`

## Ligar o sistema

```bat
ferramentas\iniciar-sistema.bat
```

Liga o MySQL (se estiver desligado), gera a interface se preciso e sobe o sistema em
`http://localhost:3001`. Os outros computadores da rede acessam por
`http://<IP-DESTE-COMPUTADOR>:3001` (veja o IP com `ipconfig`; o Firewall do Windows
pode pedir para liberar o Node na primeira vez).

Para o MySQL ligar sozinho com o Windows, rode **uma vez** como administrador
`ferramentas\instalar-servico-mysql.bat` (feche antes o MySQL aberto pelo outro script).

Desenvolvimento (recarrega ao salvar): `npm run dev` → `http://localhost:5173`.

## Configuração do banco

`server/.env` (não versionar):

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=dashboard
DB_PASSWORD=...
DB_NAME=dashboard_sisreg
PORT=3001          # opcional; porta do sistema

# Unidade atendida por este servidor (cada unidade tem o seu), como no Planner de Ofícios
UNIDADE_NOME=NOME DA UNIDADE
UNIDADE_DESCRICAO=Descrição da unidade (ex.: tipo e estado)
```

O sistema cria as tabelas sozinho na primeira subida (`schema_migracoes`). Na criação do banco a
unidade do `.env` é gravada na tabela `unidade`, para que o banco saiba a que unidade pertence.
Ela aparece no login e no menu, e `GET /api/unidade` a devolve sem login (`{ nome, descricao }`).
Se o `.env` mudar, o banco é atualizado na próxima subida. Com o `.env` vazio, vale a unidade gravada no banco. A senha do
`root` do MySQL fica em `%USERPROFILE%\MySQL\CREDENCIAIS-ROOT.txt` (fora do repositório).

## Login

Os três módulos (Visão Clínica, Faturamento Clínico e Auditorias) são separados, e cada
usuário é liberado por módulo em **Usuários**:

- **Master** (papel administrador): entra em todos os módulos, vê e edita tudo,
  inclusive Usuários. O script abaixo cria o usuário como master.
- **Equipe**: só os módulos marcados no cadastro. O servidor recusa (403)
  qualquer chamada a um módulo não liberado. Os usuários que já existiam
  continuam com o Visão Clínica, e o Faturamento é liberado um a um.
- Quem tem mais de um módulo entra numa tela de escolha e troca pelo seletor do
  menu. Usuários e Minha conta são compartilhados e mantêm o módulo em que a
  pessoa estava. Depois de atualizar o sistema, **reinicie o servidor**: se um
  servidor antigo continuar no ar, a tela mostra um aviso e libera só o Visão Clínica.

Sessão por cookie, senha com hash `scrypt`. O usuário administrador foi trazido
do banco antigo com a mesma senha. Criar usuário ou trocar senha esquecida:

```bash
npm run usuario:criar -w server -- <usuario> <senha> "Nome opcional"
```

## Importar o SISREG

No SISREG, exporte os **agendamentos da unidade executante** (CSV, um arquivo por mês;
o nome termina com a data da exportação, ex.: `...SORRIR-20261013.csv`).

- **Pela tela:** menu *Importar SISREG* → arraste um ou vários arquivos → confira a
  análise (novas, atualizadas, pendente→confirmado, códigos novos) → *Importar*.
- **Em lote:** `npm run importar -w server -- "arquivos SISREG"` (pasta ou arquivos).

Reimportar um mês não duplica nada: a chave é o nº da solicitação + código do
procedimento. A situação e o cadastro do paciente só são substituídos por uma
exportação **mais nova** — um arquivo antigo enviado depois é ignorado.

### Como o arquivo é lido

- Cada linha é um procedimento de uma **solicitação** (data/hora, paciente, profissional
  e situação são os mesmos em todas as linhas dela).
- A **especialidade** vem do `codigo_interno` (`server/src/sisreg/classificacao.js`):
  os 4 primeiros dígitos agrupam por especialidade (0257 ortodontia, 0250 endodontia,
  0120 Sorrir Móvel…); os grupos de consulta 0598/0710/2018 são mapeados código a
  código. Códigos novos são classificados na importação e podem ser corrigidos em
  *Configurações → Procedimentos*.
- **Consulta/retorno** (agenda) é onde se mede falta; **procedimento** é a produção do
  atendimento.

## Regras dos indicadores

Texto completo no botão **"Como calculamos"** de cada especialidade.

- **Compareceu** — situação CONFIRMADO.
- **Falta** — consulta/retorno PENDENTE com data anterior à exportação que a trouxe.
- **Sem atualização** — PENDENTE com data já passada, mas exportada antes/no dia;
  reexporte o mês (a tela de importação mostra quantas há por mês).
- **Data de referência** — último dia com atendimento confirmado nos dados; "dias sem
  retorno" e "próximo agendamento" são medidos contra ela.
- **Crítico** — N faltas seguidas (padrão 2). **Sem retorno** — sem agenda futura e sem
  comparecer há N dias (padrão 45). **Faltoso** — ao menos 1 falta na janela.
- Limites em *Configurações*, gerais ou por especialidade.
- **Acompanhamento da equipe** (no painel do paciente): situação do tratamento e
  observações; concluído/abandonou/transferido tira o paciente dos alertas. É o único
  dado editável — o resto vem do SISREG.

## Verificação Endo × Dentística

Menu *Verificações → Endo × Dentística*, para administradores ou quando a Endodontia está liberada. A verificação
cruza os pacientes da Endodontia com a Dentística e mostra o caminho de cada canal, da abertura ao fechamento, com
dentista, procedimentos e datas.

- **Alvo:** o paciente não fechou o canal na Endo e foi à Dentística restaurar dentro do prazo (padrão 90 dias, ajustável
  para 30, 60 ou 120), sem voltar à Endo.
- **Marcos da Endo:** vêm do código SIGTAP.
  - abertura: `0307020010` e `0307020070`
  - curativo: `0307020029`
  - conclusão: `0307020045`, `053` e `061`
  - retratamento: `0307020088`, `096` e `100`
- **Fechamento na Dentística:** restaurações e capeamentos (SIGTAP `030701…`).
- **Abas:**
  - **Visão geral:** indicadores, fluxo e gráficos por mês.
  - **Por dentista:** ranking, ficha de cada dentista e cruzamento Endo × Dentística.
  - **Pacientes:** fila de ação com o caminho completo de cada paciente.
- **Taxas:** contam só os episódios já decididos, sem os que ainda estão em andamento. Todas as listas exportam CSV.
- **Código:** a regra fica em `server/src/services/verificacaoEndo.js`, e os testes em
  `server/test/verificacaoEndo.test.js`.

## Faturamento Clínico

Segundo módulo do sistema (seletor no topo da barra lateral). Usa a mesma
exportação de agendamentos do SISREG, mas guarda o arquivo como foi enviado,
um por competência. Enviar outro arquivo do mesmo mês substitui o anterior.
Esse envio não altera os dados do Visão Clínica.

O módulo tem duas telas no menu:

- **Arquivos do mês**: enviar o CSV e escolher a competência ("Abrir no painel").
- **Painel do mês**: a tela de trabalho. Os filtros (busca, dia, ordem e
  "Só com alerta") ficam na URL e valem para três formas de ver os mesmos dados:
  - *Mapa do mês*: profissionais × dias. Em **vermelho** ficam os dias em que o
    profissional só registrou consulta/retorno, sem nenhum procedimento. Clicar
    num dia seleciona o dia. O rodapé conta os profissionais em alerta por dia.
  - *Profissionais*: os totais do mês ou, com um dia selecionado, os números do dia.
  - *Dias só consulta*: uma linha por profissional e dia em alerta.
- **Arquivo por profissional**: as linhas do arquivo do SISREG no layout completo (todas as
  colunas, como vieram), agrupadas por profissional e ordenadas por data e hora, ou na ordem
  do arquivo. Filtros por profissional, dia, tipo (consultas e retornos ou procedimentos) e
  busca (paciente, CNS, solicitação, procedimento). Há também a opção de layout resumido. "Exportar" baixa
  exatamente as linhas da tela, na mesma ordem, no CSV original do SISREG.
- **Ficha do profissional**: abre ao clicar num profissional. Mostra o calendário
  e o dia a dia, que selecionam o mesmo dia. As setas passam para o profissional
  anterior ou o próximo da lista que estava na tela.
- **Extrair (CSV)**: há um único painel, no fim do painel do mês e na ficha. O
  recorte segue a seleção: mês inteiro, um dia, um profissional ou um dia do
  profissional. A busca e "Só com alerta" filtram só a tela.
  - *arquivo completo*: linhas originais, no layout do SISREG, com todas as situações;
  - *linhas dos dias só consulta*: linhas originais só dos dias em alerta;
  - *lista dos dias só consulta* e, no mês inteiro, *resumo por profissional*.
- Por padrão contam só as linhas CONFIRMADO. "Todas" inclui as pendentes.
  A classificação consulta × procedimento é a mesma do Visão Clínica, e as
  correções feitas em Configurações → Procedimentos também valem aqui.

### Corretor BPA

Menu *Faturamento → Corretor BPA*. É o bot `corretor_bpa.py` dentro do sistema:
envie o arquivo exportado do BPA (`PA*.txt`), baixe o corrigido e importe no BPA.
O código fica em `server/src/services/bpa.js`, e os testes em `server/test/bpa.test.js`.

- **Regras do bot**, campo a campo no layout do BPA-I (linhas `03`):
  - CPF ou CNS, nunca os dois;
  - raça/cor padrão;
  - CEP antigo, CEP vazio com tipo conhecido e CEPs recusados;
  - tipo de logradouro 999;
  - CID por procedimento;
  - endereço padrão, rua só com números por extenso e número vazio ou S/N.
- **Regras novas**, cada uma pode ser desligada:
  - endereço, sexo, município (IBGE) e telefone vêm do **cadastro do paciente no SISREG** (pelo CNS) antes do endereço padrão;
  - CPF inválido com CNS válido mantém o CNS;
  - a idade é recalculada pela data de nascimento.
- **Verificações** (só apontam):
  - dígitos do CNS e do CPF, CNS do profissional e CBO;
  - datas e competência, quantidade;
  - raça indígena sem etnia, possível duplicidade;
  - número de linhas e campo de controle do cabeçalho.
- **Edição das regras:** o master liga e desliga as regras e edita as listas (CEPs recusados, endereço padrão, CID por procedimento) em *Regras do corretor*. "Corrigir de novo" aplica as regras atuais a um arquivo já enviado.
- **Diferenças em relação ao `.py`, todas intencionais:**
  - O bot trocava `999`+letra em qualquer ponto da linha e corrompia CNS e telefone terminados em 999. Agora a regra age só no tipo de logradouro.
  - No Windows, o bot gravava `\r\r\n`. Agora o arquivo sai com CRLF simples.
  - Os números por extenso corrigem DEZOITO e OITOCENTOS.
  - Com só as regras do bot ligadas, a saída é igual byte a byte à do `.py`. O teste roda os dois e compara.

## Auditorias

Terceiro módulo, liberado por usuário. Traz os checklists de auditoria da unidade:

- CME (SCIRAS);
- checklist diário da CME;
- Laboratório de Prótese;
- Biossegurança dos consultórios.

Todos usam a escala C / NC / NA, com evidências por foto ou PDF e preenchimento em vários aparelhos ou sem rede.

**Responsáveis e núcleos.** O master define quem audita e quem revisa cada checklist e quem é a direção.
O núcleo de cada auditoria (SCIRAS, NEP, Qualidade ou CME) vem do cargo de quem audita. Um cargo pode ter mais de um núcleo, como a Enfermeira do NEP/SCIRAS, e nesse caso a pessoa escolhe a cada auditoria.

**Relatórios.**

- **Consolidado:** semanal ou mensal.
- **Documento no padrão da Norma Zero:** gerado de um modelo editável, com Word.
- **Assinatura eletrônica em três etapas:** elaboração, revisão e aprovação, com cargo e registro no conselho. Cada assinatura guarda o hash do conteúdo, e o revisor ou a direção podem devolver o relatório com motivo.

Funcionamento detalhado: [docs/FUNCIONAMENTO.md](docs/FUNCIONAMENTO.md#5-auditorias).

## Relatório de funcionamento

Como cada parte do sistema funciona hoje (acesso, os três módulos, uso simultâneo, segurança,
banco e testes): [docs/FUNCIONAMENTO.md](docs/FUNCIONAMENTO.md).

## Recursos de servidor

Processador, memória, threads, disco e rede medidos com os dados reais, e o servidor necessário:
[docs/RECURSOS-SERVIDOR.md](docs/RECURSOS-SERVIDOR.md). Em resumo:

- 1 a 2 vCPU, 2 GB de RAM e 20 GB de SSD.
- O pico de uso é a importação de um CSV mensal: ≈ 2 s de CPU e 426 MB de RAM no Node.

## Testes

```bash
npm test -w server   # SISREG, faturamento, Corretor BPA, auditorias e assinaturas (banco dashboard_sisreg_teste)
```

## Dados sensíveis

Os arquivos do SISREG trazem nome, CNS, endereço e telefone dos pacientes. A pasta
`arquivos SISREG/` e `backup/` ficam fora do versionamento (`.gitignore`). O MySQL só
escuta em `127.0.0.1`. A app roda em HTTP simples para a rede interna — não exponha a
porta 3001 na internet sem um proxy HTTPS.
