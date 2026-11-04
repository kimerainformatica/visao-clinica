# Consumo de recursos e servidor necessário

Quanto o Dashboard SISREG usa de processador, memória, threads, disco e rede, e qual servidor ele precisa para rodar.
Todos os números foram **medidos** em 04/11/2026 com os dados reais da clínica.

## Resumo

| Recurso | Uso normal | Pico medido | Servidor recomendado |
|---|---|---|---|
| Processador | Quase parado (< 1% de 1 núcleo) | 1 núcleo por ≈ 2 s ao analisar um CSV mensal | **1 a 2 vCPU** |
| RAM (Node + MySQL + sistema) | ≈ 0,85 GB | ≈ 1,3 GB, durante a importação | **2 GB** |
| Threads | Node 12–13 · MySQL 43 | Igual (não crescem com o uso) | Qualquer servidor |
| Disco | ≈ 1,6 GB (programas + banco) | Banco cresce ≈ 14 MB por mês | **20 GB SSD** |
| Rede | Poucos KB por tela | 12 MB por arquivo importado | Qualquer link |

## Ambiente medido

| Item | Valor |
|---|---|
| Dados | 53.100 solicitações, 103.979 procedimentos e 17.353 pacientes (junho a setembro de 2026) |
| Versão | Com as especialidades e a verificação Endo × Dentística |
| Software | Node.js 24.20, MySQL 8.4.9 com a configuração padrão |
| Máquina | Intel Core i5-2400 (4 threads, 2011), 12 GB de RAM, HD mecânico de 5.400 rpm |

Esta máquina é antiga. Num servidor com processador atual e SSD NVMe, os tempos ficam menores, principalmente a
primeira leitura depois de ligar, que depende do disco.

## Processador

### Custo de cada operação

| Operação | Tempo de resposta | CPU do Node | Frequência |
|---|---|---|---|
| **Analisar um CSV mensal** do SISREG (12 MB, ≈ 25 mil linhas) | **2,1 a 2,7 s** | **1,5 a 1,8 s** | Poucas vezes por mês |
| Confirmar a importação (gravar no banco) | Alguns segundos | Divide o trabalho com o MySQL | Poucas vezes por mês |
| Painel de uma especialidade, 1ª vez depois de ligar | 1 a 7 s | < 0,5 s (o resto é leitura do disco) | Uma vez por especialidade |
| Verificação Endo × Dentística, 1º cálculo | 1,5 s | < 0,5 s | Uma vez por dia ou por importação |
| Mesmas telas com cache | 20 a 45 ms | ≈ 10 ms | A maior parte do uso |
| Lista de pacientes (50 por página) | 23 a 29 ms | ≈ 10 ms | |
| Exportação CSV de episódios (306 KB) | 43 ms | ≈ 30 ms | |

O resultado dos painéis fica guardado na memória. Ele só é recalculado depois de uma importação nova ou na virada do
dia. Por isso, o processador fica parado quase o tempo todo.

### Acessos simultâneos

| Pessoas abrindo telas ao mesmo tempo | Tempo médio (p50) | 95% das respostas em até (p95) | Erros |
|---|---|---|---|
| 10 | 69 ms | 103 ms | 0 |
| 25 | 123 ms | 192 ms | 0 |
| 50 | 213 ms | 330 ms | 0 |

O teste inteiro (telas sem cache + 85 requisições) consumiu **1,2 segundo de CPU** do Node. O MySQL usou 0,1 s de CPU
durante a análise de um CSV. **1 vCPU dá conta** da clínica. Um 2º vCPU só ajuda a importação a não atrasar as telas
de quem estiver usando o sistema naquele momento.

## Memória (RAM)

| Parte | Em repouso | Pico | Quando acontece o pico |
|---|---|---|---|
| Node.js (API + telas) | 56 a 84 MB | **426 MB** | Análise de um CSV de 12 MB (o arquivo inteiro é lido na memória). Volta a ≈ 365 MB e depois libera aos poucos |
| Node.js, só uso das telas | 84 MB | 155 MB | 50 acessos simultâneos |
| MySQL 8.4 (buffer do InnoDB de 128 MB, padrão) | 450 MB | 500 MB | Leitura das tabelas grandes |
| Sistema operacional Linux + proxy HTTPS | ≈ 300 MB | ≈ 350 MB | |
| **Total** | **≈ 0,85 GB** | **≈ 1,3 GB** | Importação |

- **1 GB de RAM não basta:** a importação pode estourar a memória.
- **2 GB é o recomendado.**
- Para economizar memória, reduza o MySQL com `innodb_buffer_pool_size=64M` no `my.ini`. O banco inteiro tem 57 MB,
  então ainda cabe no cache.

## Threads e conexões

| Processo | Threads | Observação |
|---|---|---|
| Node.js | 12 a 13 | Um processo só. O JavaScript roda numa thread (event loop), e o restante são threads internas do Node (libuv, coleta de lixo, compilação) |
| MySQL | 43 | Threads internas do InnoDB + uma por conexão aberta |
| Conexões Node → MySQL | Até 10 | `connectionLimit: 10` em `server/src/db.js` |

O número de threads **não cresce** com o número de usuários, porque o Node atende todos na mesma thread.

Consequência: enquanto um CSV está sendo analisado (≈ 2 s), as outras requisições esperam. Para uma clínica isso é
aceitável, porque a importação é rara e rápida.

## Disco (armazenamento)

| Item | Tamanho |
|---|---|
| MySQL 8.4 (programa) | 1,2 GB. Em Linux, pelo pacote da distribuição, ≈ 250 MB |
| Pasta de dados do MySQL (sistema + logs de redo + banco) | 361 MB |
| Banco do sistema (dados + índices) | **57 MB** |
| Dependências (`node_modules`) | 87 MB |
| Código do servidor + interface compilada | < 1 MB |
| Node.js | ≈ 100 MB |

### Crescimento

| Período | Solicitações | Banco |
|---|---|---|
| Por mês | ≈ 13.500 | ≈ 14 MB |
| Por ano | ≈ 162 mil | ≈ 170 MB |
| Em 5 anos | ≈ 810 mil | < 1 GB |

As maiores tabelas são `solicitacoes` (30 MB), `solicitacao_itens` (16 MB) e `pacientes` (10,5 MB).

Os arquivos CSV do SISREG **não ficam guardados** no servidor: são lidos na importação e descartados. Se guardar
backups diários (`mysqldump`, ≈ 30 MB cada) por 30 dias, conte com mais ≈ 1 GB.

**20 GB de SSD** sobram por muitos anos.

## Rede

| Tráfego | Tamanho |
|---|---|
| Interface (baixada uma vez por computador, depois fica no cache do navegador) | 0,4 MB |
| Cada tela (dados em JSON) | 3 a 36 KB |
| Exportação CSV | Até ≈ 300 KB |
| Envio de um CSV do SISREG | ≈ 12 MB |

Com toda a equipe usando o dia inteiro, o tráfego fica em poucos GB por mês.

## Servidor recomendado

| Recurso | Mínimo | Recomendado |
|---|---|---|
| vCPU | 1 | 2 |
| RAM | 2 GB | 2 a 4 GB |
| Disco | 20 GB SSD | 40 GB SSD/NVMe |
| Sistema | Ubuntu 24.04 LTS ou Windows 10/11 | Ubuntu 24.04 LTS |
| Software | Node.js 22.5+ e MySQL 8.4 | Node.js 24 LTS e MySQL 8.4 |

### No mesmo servidor do Planner de Ofícios

Os dois sistemas podem dividir **um único MySQL**, cada um com seu banco e usuário.

| Recurso | Os dois juntos |
|---|---|
| RAM no pico | ≈ 1,6 GB (Node 426 MB + Python 152 MB + um MySQL ≈ 550 MB + sistema ≈ 350 MB) → use **4 GB** |
| vCPU | **2**, porque a importação daqui e as exportações em PDF do Planner usam um núcleo cada por alguns segundos |
| Disco | 20 GB deste sistema + o espaço dos documentos do Planner |

## Requisitos para rodar fora da rede da clínica

Os arquivos do SISREG têm nome, CNS, endereço e telefone de pacientes (LGPD). Num servidor acessível pela internet:

1. **HTTPS obrigatório:** um proxy (Caddy ou Nginx) com certificado na frente da porta do Node. O sistema sozinho
   fala só HTTP.
2. **MySQL fechado:** continua escutando só em `127.0.0.1`.
3. **Firewall:** só as portas 22 (SSH, por chave) e 443 abertas.
4. **Backup fora do servidor:** `mysqldump` diário.
5. **Senhas fortes** em todos os usuários.
6. **Servidor no Brasil**, de preferência.

## Como medimos

- **Telas:** um script entra no sistema e abre as telas mais pesadas, primeiro sem cache e depois com 10, 25 e 50
  requisições simultâneas.
- **Importação:** envio dos CSV reais de agosto e julho para `/api/importacoes/analisar`, a etapa que lê e compara o
  arquivo sem gravar nada.
- **Memória e threads:** amostrados a cada 100–250 ms pelo Windows (`WorkingSet` e número de threads do processo).
  CPU pelo tempo de processador acumulado.
- **Disco:** `information_schema.tables` (dados + índices) e o tamanho das pastas.
