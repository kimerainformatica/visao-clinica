# Análise crítica da produção (Visão Clínica)

A aba **Visão Clínica → Análise crítica** analisa a produção de cada profissional e aponta alertas em oito cenários: absenteísmo, fila e espera, mix de consultas, unidades e turnos, série mensal, devoluções e qualidade dos dados.

Ela trabalha com duas fontes de dados:

- **SISREG importado:** os dados já carregados no sistema, de 1 a 12 meses. O master vê todas as especialidades. Os demais usuários veem só as especialidades liberadas na interface.
- **Arquivo CSV:** um arquivo no layout abaixo, como a base sintética de teste. O arquivo é lido na memória e não fica gravado.

## Layout do CSV

O separador pode ser `,`, `;` ou tabulação, e o arquivo pode estar em UTF-8 ou ANSI. Os nomes das colunas são reconhecidos sem diferenciar maiúsculas, acentos, espaços ou `_`. O botão **Modelo do CSV** na aba baixa o cabeçalho com uma linha de exemplo.

| Coluna | Formato | Observação |
|---|---|---|
| `id_registro` | texto | Identificador da linha. Se faltar, o sistema usa o número da linha. |
| `competencia` | `AAAA-MM` | Se faltar, vem da data de agendamento. |
| `unidade_executante` | texto | Ambulatório onde o atendimento acontece. |
| `unidade_solicitante` | texto | UBS de origem do encaminhamento. |
| `turno` | `Manha`, `Tarde` ou `Noite` | Aceito com ou sem acento. |
| `profissional_id` | texto | Sem id, o profissional é reconhecido pelo nome. |
| `profissional_nome` | texto | Grafias diferentes do mesmo nome são unificadas. |
| `especialidade_ou_procedimento` | texto | **Obrigatória.** |
| `tipo_atendimento` | `Consulta Inicial`, `Retorno`, `Exame` ou `Procedimento` | **Obrigatória.** |
| `status_agendamento` | `Realizado`, `Faltoso`, `Cancelado` ou `Devolvido` | **Obrigatória.** Qualquer outro valor conta como pendente. |
| `data_solicitacao` | `AAAA-MM-DD` | |
| `data_agendamento` | `AAAA-MM-DD` | Data marcada para o atendimento. |
| `data_execucao` | `AAAA-MM-DD` ou vazio | Fica vazia quando o atendimento não foi realizado. |
| `paciente_id` | texto | Usado só para identificar registros duplicados. |
| `faixa_etaria` | `0-11`, `12-17`, `18-59` ou `60+` | |
| `municipio_residencia` | texto | |

Além das três colunas obrigatórias, o arquivo precisa ter `profissional_id` ou `profissional_nome`, e também `competencia` ou `data_agendamento`.

## Regras dos alertas

A aba **Como calculamos** mostra as mesmas regras, com os limites em vigor.

| Cenário | Alerta | Regra |
|---|---|---|
| Base | Absenteísmo | faltosos ÷ (realizados + faltosos). Cancelados, devolvidos e pendentes ficam fora da conta. |
| 2 | Absenteísmo elevado | Vale para profissional, especialidade, UBS solicitante, turno ou unidade. Exige ≥ 20 atendimentos e absenteísmo ≥ 35% e ≥ média geral + 15 p.p. |
| 2 | Absenteísmo concentrado | Vale para profissional × UBS solicitante ou profissional × turno. Exige ≥ 10 atendimentos e absenteísmo ≥ 50%, ≥ média + 25 p.p. e ≥ o do próprio profissional + 20 p.p. Se a UBS ou o turno já está alto como um todo, o recorte não se repete. |
| 3 | Espera atípica | espera = execução − solicitação, só de realizados com datas coerentes. Alerta quando passa de 90 dias e de Q3 + 3 × IQR da especialidade. |
| 3 | Fila invertida | Atendimento solicitado ≥ 30 dias depois de um caso de espera atípica, atendido em ≤ 7 dias e antes dele. |
| 4 | Retorno excessivo / pouco retorno | % de retorno = retornos ÷ (iniciais + retornos), contando só realizados e faltosos. Alerta quando é ≥ 85% ou ≤ 10%, com ≥ 20 consultas e diferença de ≥ 20 p.p. em relação aos colegas da especialidade. |
| 5 | Diferença entre unidades / turnos | O mesmo profissional com ≥ 15 atendimentos em cada unidade ou turno e diferença de absenteísmo ≥ 25 p.p. Não se repete quando a unidade ou o turno já está alto como um todo. |
| 6 | Queda / pico de produção | Realizados por mês. Alerta com queda ≥ 50% ou alta ≥ 100% quando o mês anterior teve ≥ 15 realizados. |
| 7 | Devolução alta | devolvidos ÷ registros com desfecho. Alerta quando é ≥ 20% numa especialidade ou UBS com ≥ 20 registros. |
| 8 | Qualidade dos dados | São seis verificações: registro duplicado (mesmo paciente, especialidade, tipo, data e profissional; sai dos indicadores), id repetido, datas invertidas e realizado sem data de execução (os dois saem do cálculo da espera), profissional sem nome e nome escrito de formas diferentes. |

**Como o SISREG importado é convertido para este layout:**

- **Status:** consulta ou procedimento confirmado vira Realizado. Consulta pendente com data já passada vira Faltoso, pela mesma regra dos painéis. O resto fica pendente.
- **Turno:** sai da hora do atendimento.
- **Tipo:** sai da categoria do procedimento (consulta, retorno ou procedimento).
- **Espera:** é calculada só nas consultas, porque o procedimento é registrado no dia em que é feito.
- **Cancelado e Devolvido:** não existem na exportação do SISREG.
- **Duplicados:** a verificação por conteúdo não se aplica, porque cada número de solicitação é único.

## Base sintética de teste

O gerador fica em `ferramentas/analise-critica/gerar_base_sisreg_teste.py`. Ele usa só a biblioteca padrão do Python 3 e uma semente fixa (42), então gera sempre os mesmos dados:

```
python ferramentas/analise-critica/gerar_base_sisreg_teste.py --saida C:\pasta\de\teste
```

Ele grava dois arquivos:

- `base_sisreg_teste.csv`: 816 registros fictícios das competências 2026-09, 2026-10 e 2026-11, com 10 profissionais, 5 UBS, 2 ambulatórios e 5 especialidades.
- `gabarito_base_sisreg_teste.json`: os alertas esperados, os valores e os ids de cada alerta.

No fim, o gerador imprime um resumo dos cenários injetados.

Todos os dados são inventados: profissionais `PROF_01` a `PROF_10`, pacientes `PAC_SYN_xxxx`, e UBS e municípios marcados como fictícios. Os arquivos `.csv` não vão para o repositório.

Para conferir à mão, abra a aba **Análise crítica**, escolha **Arquivo CSV**, envie `base_sisreg_teste.csv` e compare com o gabarito abaixo. O teste automático (`npm test`) faz essa mesma conferência sempre que o Python está instalado.

### Gabarito

Absenteísmo geral esperado: **17,1%**. O resultado deve ter **18 alertas**: 12 dos cenários e 6 de qualidade dos dados.

| Cenário | Alerta esperado | Onde | Valor de referência |
|---|---|---|---|
| 1. Linha de base | nenhum | PROF_02, PROF_03, PROF_09 | absenteísmo entre 12% e 15% |
| 2. Absenteísmo elevado | Absenteísmo elevado | PROF_04 | 47,1% |
| 2. Absenteísmo concentrado | Absenteísmo concentrado | PROF_04 na UBS-03 Parque das Flores | 75,0% (18 de 24) |
| 3. Gargalo de fila | Espera atípica | ESP-04 Prótese Dentária | 6 casos acima de 133 dias; maior espera: 320 dias |
| 3. Gargalo de fila | Fila invertida | ESP-04 Prótese Dentária | 5 atendimentos |
| 4. Mix assistencial | Retorno excessivo | PROF_08 | 90,9% de retorno |
| 4. Mix assistencial | Pouco retorno | PROF_10 | 0% de retorno |
| 5. Unidades e turnos | Diferença entre unidades | PROF_05: AMB-02 Leste × AMB-01 Centro | 37,1 p.p. (45,5% × 8,3%) |
| 5. Unidades e turnos | Diferença entre turnos | PROF_05: Tarde × Manhã | 37,1 p.p. |
| 6. Série histórica | Queda de produção | PROF_06 em 2026-10 | −75% (20 → 5 realizados) |
| 6. Série histórica | Pico de produção | PROF_07 em 2026-11 | +152,6% (19 → 48 realizados) |
| 7. Devolução | Devolução alta | ESP-03 Cirurgia Oral Menor | 31,6% |
| 7. Devolução | Devolução alta | UBS-05 Recanto Verde | 31,1% |

Na fila (cenário 3), os ids não seguem um padrão porque as linhas são embaralhadas. A lista exata está no gabarito JSON, por exemplo `REG-00295` entre as esperas atípicas e `REG-00056` entre os atendidos à frente.

Os casos de qualidade dos dados (cenário 8) ficam no fim do arquivo, com ids `REG-9xxxx`:

| Alerta esperado | Registros |
|---|---|
| Registro duplicado | `REG-90001` a `REG-90004`, que copiam registros de PROF_02, e a segunda linha de `REG-00009` |
| ID repetido | `REG-00009`, que aparece duas vezes |
| Datas invertidas | `REG-90011`, `REG-90012` (execução antes da solicitação) e `REG-90013` (agendamento antes da solicitação) |
| Realizado sem data de execução | `REG-90021`, `REG-90022` e `REG-90023` |
| Profissional sem nome | `REG-90031` e `REG-90032`, reconhecidos como PROF_02 pelo id |
| Nome escrito de formas diferentes | `REG-90041` a `REG-90044`, de PROF_01, unificados como "Ana Paula Ribeiro" |

Se o gerador mudar, o gabarito JSON muda junto e continua sendo a referência. Esta tabela documenta a versão com semente 42.
