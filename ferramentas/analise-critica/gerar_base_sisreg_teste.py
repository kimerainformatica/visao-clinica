#!/usr/bin/env python3
"""Base sintética para testar a Análise crítica da Visão Clínica (SISREG).

Gera, com semente fixa (sempre os mesmos dados):
  - base_sisreg_teste.csv              registros 100% fictícios no layout da análise
  - gabarito_base_sisreg_teste.json    alertas e ids que a aplicação deve apontar

Uso:
  python gerar_base_sisreg_teste.py [--saida PASTA]

Depois, na aplicação: Visão Clínica > Análise crítica > Arquivo CSV > enviar
base_sisreg_teste.csv e conferir com o gabarito (docs/ANALISE_CRITICA.md).
Nenhum dado real: profissionais PROF_xx, pacientes PAC_SYN_xxxx, unidades e
municípios fictícios.
"""
import argparse
import csv
import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

SEED = 42
COMPETENCIAS = ['2026-09', '2026-10', '2026-11']
COLUNAS = [
    'id_registro', 'competencia', 'unidade_executante', 'unidade_solicitante', 'turno',
    'profissional_id', 'profissional_nome', 'especialidade_ou_procedimento', 'tipo_atendimento',
    'status_agendamento', 'data_solicitacao', 'data_agendamento', 'data_execucao', 'paciente_id',
    'faixa_etaria', 'municipio_residencia',
]

UE = {
    'CENTRO': 'AMB-01 Ambulatório Sintético Centro',
    'LESTE': 'AMB-02 Ambulatório Sintético Leste',
}
UBS = [
    'UBS-01 Jardim das Acácias (fictícia)',
    'UBS-02 Vila Aurora (fictícia)',
    'UBS-03 Parque das Flores (fictícia)',
    'UBS-04 Morada do Sol (fictícia)',
    'UBS-05 Recanto Verde (fictícia)',
]
ESP = {
    'ENDO': 'ESP-01 Endodontia',
    'PERIO': 'ESP-02 Periodontia',
    'CIRURGIA': 'ESP-03 Cirurgia Oral Menor',
    'PROTESE': 'ESP-04 Prótese Dentária',
    'PEDIATRIA': 'ESP-05 Odontopediatria',
}
MUNICIPIOS = ['Município Sintético A', 'Município Sintético B', 'Município Sintético C']

PROFISSIONAIS = {
    'PROF_01': {'nome': 'Ana Paula Ribeiro', 'esp': 'ENDO', 'ue': 'CENTRO', 'turnos': ['Manha', 'Tarde']},
    'PROF_02': {'nome': 'Bruno Carvalho Lima', 'esp': 'PERIO', 'ue': 'CENTRO', 'turnos': ['Manha', 'Tarde']},
    'PROF_03': {'nome': 'Carla Mendes Souza', 'esp': 'PROTESE', 'ue': 'LESTE', 'turnos': ['Manha', 'Tarde']},
    'PROF_04': {'nome': 'Daniel Ferreira Rocha', 'esp': 'CIRURGIA', 'ue': 'CENTRO', 'turnos': ['Manha', 'Tarde', 'Noite']},
    'PROF_05': {'nome': 'Eduarda Pires Nogueira', 'esp': 'ENDO', 'ue': 'CENTRO', 'turnos': ['Manha', 'Tarde']},
    'PROF_06': {'nome': 'Fábio Teixeira Alves', 'esp': 'PERIO', 'ue': 'LESTE', 'turnos': ['Manha', 'Tarde']},
    'PROF_07': {'nome': 'Gabriela Moura Castro', 'esp': 'PEDIATRIA', 'ue': 'CENTRO', 'turnos': ['Manha', 'Tarde']},
    'PROF_08': {'nome': 'Henrique Duarte Melo', 'esp': 'ENDO', 'ue': 'LESTE', 'turnos': ['Manha', 'Tarde']},
    'PROF_09': {'nome': 'Isabela Rangel Prado', 'esp': 'CIRURGIA', 'ue': 'LESTE', 'turnos': ['Manha', 'Tarde']},
    'PROF_10': {'nome': 'João Vitor Siqueira', 'esp': 'PROTESE', 'ue': 'CENTRO', 'turnos': ['Tarde', 'Noite']},
}

# Status de cada profissional por mês (contagens exatas: taxas estáveis, sem alerta por acaso).
BASE = {'Realizado': 19, 'Faltoso': 3, 'Cancelado': 1, 'Devolvido': 1}  # absenteísmo 13,6%
# Tipo de atendimento, em ciclo: 10 iniciais, 9 retornos, 4 procedimentos, 1 exame (47% de retorno).
TIPOS_BASE = ['Consulta Inicial', 'Retorno'] * 9 + ['Consulta Inicial', 'Procedimento', 'Procedimento', 'Procedimento', 'Procedimento', 'Exame']
TIPOS = {
    'PROF_08': ['Retorno'] * 20 + ['Consulta Inicial'] * 2 + ['Procedimento'] * 2,  # cenário 4: retorno excessivo
    'PROF_10': ['Consulta Inicial'] * 22 + ['Retorno', 'Procedimento'],  # cenário 4 (inverso): quase sem retorno
}


class Gerador:
    def __init__(self):
        self.rng = random.Random(SEED)
        self.linhas = []
        self.contador_status = {}  # (prof, status) -> n: distribui turnos e UBS por igual
        self.contador_tipo = {}
        self.chaves = set()

    def dia(self, comp, de=1, ate=28):
        ano, mes = map(int, comp.split('-'))
        return date(ano, mes, self.rng.randint(de, ate))

    def _tipo(self, prof):
        ciclo = TIPOS.get(prof, TIPOS_BASE)
        n = self.contador_tipo.get(prof, 0)
        self.contador_tipo[prof] = n + 1
        return ciclo[n % len(ciclo)]

    def _paciente(self, prof, quando, tipo):
        while True:
            pac = f'PAC_SYN_{self.rng.randint(1, 600):04d}'
            chave = (pac, prof, quando, tipo)
            if chave not in self.chaves:
                self.chaves.add(chave)
                return pac

    def _faixa(self, esp):
        if esp == 'PEDIATRIA':
            return self.rng.choice(['0-11', '0-11', '12-17'])
        return self.rng.choices(['12-17', '18-59', '60+'], weights=[1, 6, 3])[0]

    def registro(self, prof, comp, status, *, ubs=None, ue=None, turno=None, tipo=None,
                 espera=None, execucao=None, cenario='base', anexar=True):
        p = PROFISSIONAIS[prof]
        n = self.contador_status.get((prof, status), 0)
        self.contador_status[(prof, status)] = n + 1
        turno = turno or p['turnos'][n % len(p['turnos'])]
        ubs = ubs or UBS[n % len(UBS)]
        tipo = tipo or self._tipo(prof)
        if status == 'Devolvido':
            # Devolvido pela regulação: não chegou a ser agendado.
            solicitacao = self.dia(comp) - timedelta(days=self.rng.randint(0, 10))
            agendamento, execucao_real = None, None
        else:
            agendamento = execucao or self.dia(comp)
            solicitacao = agendamento - timedelta(days=espera if espera is not None else self.rng.randint(10, 60))
            execucao_real = agendamento if status == 'Realizado' else None
        linha = {
            'id_registro': None,
            'competencia': comp,
            'unidade_executante': UE[ue or p['ue']],
            'unidade_solicitante': ubs,
            'turno': turno,
            'profissional_id': prof,
            'profissional_nome': p['nome'],
            'especialidade_ou_procedimento': ESP[p['esp']],
            'tipo_atendimento': tipo,
            'status_agendamento': status,
            'data_solicitacao': solicitacao.isoformat(),
            'data_agendamento': agendamento.isoformat() if agendamento else '',
            'data_execucao': execucao_real.isoformat() if execucao_real else '',
            'paciente_id': self._paciente(prof, agendamento or solicitacao, tipo),
            'faixa_etaria': self._faixa(p['esp']),
            'municipio_residencia': self.rng.choice(MUNICIPIOS),
            '_cenario': cenario,
        }
        if anexar:
            self.linhas.append(linha)
        return linha

    def lote(self, prof, comp, cotas, **kw):
        for status, quantos in cotas.items():
            for _ in range(quantos):
                self.registro(prof, comp, status, **kw)


def gerar():
    g = Gerador()
    for comp in COMPETENCIAS:
        for prof in PROFISSIONAIS:
            if prof == 'PROF_04':
                # Cenário 2: absenteísmo elevado, concentrado na UBS-03.
                g.lote(prof, comp, {'Faltoso': 6, 'Realizado': 2}, ubs=UBS[2], cenario='absenteismo')
                outras = [UBS[0], UBS[1], UBS[3], UBS[4]]
                k = 0
                for status, quantos in {'Realizado': 7, 'Faltoso': 2, 'Devolvido': 6, 'Cancelado': 1}.items():
                    for _ in range(quantos):
                        g.registro(prof, comp, status, ubs=outras[k % 4], cenario='absenteismo')
                        k += 1
            elif prof == 'PROF_05':
                # Cenário 5: mesmo profissional, duas unidades e dois turnos bem diferentes.
                g.lote(prof, comp, {'Realizado': 11, 'Faltoso': 1}, ue='CENTRO', turno='Manha', cenario='variacao')
                g.lote(prof, comp, {'Realizado': 6, 'Faltoso': 5, 'Cancelado': 1}, ue='LESTE', turno='Tarde', cenario='variacao')
            elif prof == 'PROF_06' and comp == '2026-10':
                # Cenário 6: queda brusca (férias ou bloqueio de agenda).
                g.lote(prof, comp, {'Realizado': 5, 'Faltoso': 1}, cenario='serie_queda')
            elif prof == 'PROF_07' and comp == '2026-11':
                # Cenário 6: pico atípico.
                g.lote(prof, comp, {'Realizado': 48, 'Faltoso': 7, 'Cancelado': 3, 'Devolvido': 2}, cenario='serie_pico')
            elif prof == 'PROF_09':
                # Cenário 7: Cirurgia Oral Menor com muitas devoluções.
                g.lote(prof, comp, {'Realizado': 13, 'Faltoso': 2, 'Devolvido': 7, 'Cancelado': 2}, cenario='devolucao')
            else:
                g.lote(prof, comp, BASE, cenario='mix' if prof in TIPOS else 'base')

    # Cenário 7: a UBS-05 tem muitos encaminhamentos devolvidos (em todas as especialidades).
    profs = list(PROFISSIONAIS)
    for k in range(50):
        g.registro(profs[k % 10], COMPETENCIAS[k % 3], 'Devolvido', ubs=UBS[4], tipo='Consulta Inicial', cenario='devolucao')

    # Cenário 3: espera muito longa na Prótese e casos recentes atendidos antes deles.
    atipicos = [g.registro('PROF_03', '2026-11', 'Realizado', tipo='Consulta Inicial', espera=210 + k * 22,
                           execucao=date(2026, 11, 20 + k), cenario='espera') for k in range(6)]
    a_frente = []
    for k in range(5):
        comp = '2026-09' if k < 3 else '2026-10'
        a_frente.append(g.registro('PROF_10', comp, 'Realizado', tipo='Procedimento', espera=1 + k,
                                   execucao=g.dia(comp, 5, 25), cenario='fila'))

    # Ids em ordem embaralhada: a posição no arquivo não denuncia os casos.
    g.rng.shuffle(g.linhas)
    for i, linha in enumerate(g.linhas, 1):
        linha['id_registro'] = f'REG-{i:05d}'

    # Cenário 8: lote de saneamento no fim do arquivo, rastreável pelos ids REG-9xxxx.
    def anexar(linha, id_registro, cenario):
        linha = dict(linha, id_registro=id_registro, _cenario=cenario)
        g.linhas.append(linha)
        return linha

    def novo(prof, comp, status, id_registro, cenario, **campos):
        linha = g.registro(prof, comp, status, cenario=cenario, anexar=False)
        linha.update(campos)
        return anexar(linha, id_registro, cenario)

    copiaveis = [l for l in g.linhas if l['profissional_id'] == 'PROF_02' and l['status_agendamento'] == 'Realizado']
    duplicados = [anexar(copiaveis[k], f'REG-9000{k + 1}', 'duplicado') for k in range(4)]
    original = next(l for l in g.linhas if l['profissional_id'] == 'PROF_09' and l['status_agendamento'] == 'Realizado')
    repetido = anexar(original, original['id_registro'], 'id_repetido')

    invertidas = []
    for id_registro, prof, comp in [('REG-90011', 'PROF_06', '2026-09'), ('REG-90012', 'PROF_06', '2026-11')]:
        dia = g.dia(comp)
        invertidas.append(novo(prof, comp, 'Realizado', id_registro, 'data_invertida',
                               data_solicitacao=(dia + timedelta(days=15)).isoformat(),
                               data_agendamento=dia.isoformat(), data_execucao=dia.isoformat()))
    dia = g.dia('2026-10')
    invertidas.append(novo('PROF_02', '2026-10', 'Faltoso', 'REG-90013', 'data_invertida',
                           data_solicitacao=(dia + timedelta(days=5)).isoformat(),
                           data_agendamento=dia.isoformat(), data_execucao=''))

    sem_execucao = [novo(prof, comp, 'Realizado', id_registro, 'realizado_sem_execucao', data_execucao='')
                    for id_registro, prof, comp in [('REG-90021', 'PROF_07', '2026-09'),
                                                    ('REG-90022', 'PROF_01', '2026-10'),
                                                    ('REG-90023', 'PROF_09', '2026-11')]]
    sem_nome = [novo('PROF_02', comp, 'Realizado', id_registro, 'sem_nome', profissional_nome='')
                for id_registro, comp in [('REG-90031', '2026-09'), ('REG-90032', '2026-11')]]
    variantes = [novo('PROF_01', comp, 'Realizado', id_registro, 'nome_variante', profissional_nome=nome)
                 for id_registro, comp, nome in [('REG-90041', '2026-09', '  ana paula ribeiro  '),
                                                 ('REG-90042', '2026-10', 'ANA PAULA RIBEIRO'),
                                                 ('REG-90043', '2026-11', 'Ana  Paula Ribeiro'),
                                                 ('REG-90044', '2026-11', 'ana paula RIBEIRO')]]

    return g.linhas, {
        'atipicos': atipicos, 'a_frente': a_frente, 'duplicados': duplicados, 'repetido': repetido,
        'invertidas': invertidas, 'sem_execucao': sem_execucao, 'sem_nome': sem_nome, 'variantes': variantes,
    }


# ---- Valores de referência, calculados aqui de forma independente da aplicação ----

def indicadores(linhas):
    n = {s: 0 for s in ['Realizado', 'Faltoso', 'Cancelado', 'Devolvido']}
    iniciais = retornos = 0
    for l in linhas:
        n[l['status_agendamento']] += 1
        if l['status_agendamento'] in ('Realizado', 'Faltoso'):
            iniciais += l['tipo_atendimento'] == 'Consulta Inicial'
            retornos += l['tipo_atendimento'] == 'Retorno'
    desfecho = n['Realizado'] + n['Faltoso']
    return {
        'absenteismo': round(n['Faltoso'] / desfecho, 4) if desfecho else None,
        'devolucao': round(n['Devolvido'] / len(linhas), 4) if linhas else None,
        'retorno_pct': round(retornos / (iniciais + retornos), 4) if iniciais + retornos else None,
    }


def gabarito(linhas, casos):
    fora = {id(l) for l in casos['duplicados']} | {id(casos['repetido'])}
    validas = [l for l in linhas if id(l) not in fora]

    def de(**filtro):
        return [l for l in validas if all(l[k] == v for k, v in filtro.items())]

    def serie(prof):
        return {c: sum(1 for l in de(profissional_id=prof, competencia=c) if l['status_agendamento'] == 'Realizado') for c in COMPETENCIAS}

    def espera(l):
        return (date.fromisoformat(l['data_execucao']) - date.fromisoformat(l['data_solicitacao'])).days

    abs_ue = {k: indicadores(de(profissional_id='PROF_05', unidade_executante=UE[k]))['absenteismo'] for k in UE}
    abs_turno = {t: indicadores(de(profissional_id='PROF_05', turno=t))['absenteismo'] for t in ['Manha', 'Tarde']}
    s06, s07 = serie('PROF_06'), serie('PROF_07')
    alertas = [
        {'cenario': 2, 'tipo': 'absenteismo_elevado', 'dimensao': 'profissional', 'entidade': 'PROF_04',
         'valor': indicadores(de(profissional_id='PROF_04'))['absenteismo']},
        {'cenario': 2, 'tipo': 'absenteismo_concentrado', 'dimensao': 'profissional', 'entidade': 'PROF_04', 'detalhe': UBS[2],
         'valor': indicadores(de(profissional_id='PROF_04', unidade_solicitante=UBS[2]))['absenteismo']},
        {'cenario': 3, 'tipo': 'espera_outlier', 'dimensao': 'especialidade', 'entidade': ESP['PROTESE'],
         'valor': max(espera(l) for l in casos['atipicos'])},
        {'cenario': 3, 'tipo': 'fila_invertida', 'dimensao': 'especialidade', 'entidade': ESP['PROTESE'],
         'valor': len(casos['a_frente'])},
        {'cenario': 4, 'tipo': 'mix_retorno_alto', 'dimensao': 'profissional', 'entidade': 'PROF_08',
         'valor': indicadores(de(profissional_id='PROF_08'))['retorno_pct']},
        {'cenario': 4, 'tipo': 'mix_retorno_baixo', 'dimensao': 'profissional', 'entidade': 'PROF_10',
         'valor': indicadores(de(profissional_id='PROF_10'))['retorno_pct']},
        {'cenario': 5, 'tipo': 'variacao_unidade', 'dimensao': 'profissional', 'entidade': 'PROF_05',
         'detalhe': f"{UE['LESTE']} × {UE['CENTRO']}", 'valor': round(abs_ue['LESTE'] - abs_ue['CENTRO'], 4)},
        {'cenario': 5, 'tipo': 'variacao_turno', 'dimensao': 'profissional', 'entidade': 'PROF_05',
         'detalhe': 'Tarde × Manhã', 'valor': round(abs_turno['Tarde'] - abs_turno['Manha'], 4)},
        {'cenario': 6, 'tipo': 'serie_queda', 'dimensao': 'profissional', 'entidade': 'PROF_06', 'competencia': '2026-10',
         'valor': round(s06['2026-10'] / s06['2026-09'] - 1, 4), 'serie': s06},
        {'cenario': 6, 'tipo': 'serie_pico', 'dimensao': 'profissional', 'entidade': 'PROF_07', 'competencia': '2026-11',
         'valor': round(s07['2026-11'] / s07['2026-10'] - 1, 4), 'serie': s07},
        {'cenario': 7, 'tipo': 'devolucao_alta', 'dimensao': 'especialidade', 'entidade': ESP['CIRURGIA'],
         'valor': indicadores(de(especialidade_ou_procedimento=ESP['CIRURGIA']))['devolucao']},
        {'cenario': 7, 'tipo': 'devolucao_alta', 'dimensao': 'unidade_solicitante', 'entidade': UBS[4],
         'valor': indicadores(de(unidade_solicitante=UBS[4]))['devolucao']},
        {'cenario': 8, 'tipo': 'dado_duplicado', 'dimensao': 'dados', 'entidade': 'base'},
        {'cenario': 8, 'tipo': 'id_repetido', 'dimensao': 'dados', 'entidade': 'base'},
        {'cenario': 8, 'tipo': 'data_invertida', 'dimensao': 'dados', 'entidade': 'base'},
        {'cenario': 8, 'tipo': 'realizado_sem_execucao', 'dimensao': 'dados', 'entidade': 'base'},
        {'cenario': 8, 'tipo': 'profissional_sem_nome', 'dimensao': 'dados', 'entidade': 'base'},
        {'cenario': 8, 'tipo': 'nome_inconsistente', 'dimensao': 'dados', 'entidade': 'PROF_01'},
    ]

    def ids(lista):
        return sorted(l['id_registro'] for l in lista)

    return {
        'semente': SEED,
        'arquivo': 'base_sisreg_teste.csv',
        'total_linhas': len(linhas),
        'competencias': COMPETENCIAS,
        'absenteismo_geral': indicadores(validas)['absenteismo'],
        'alertas': alertas,
        'registros': {
            'espera_outlier': ids(casos['atipicos']),
            'fila_invertida': ids(casos['a_frente']),
            'dado_duplicado': ids(casos['duplicados'] + [casos['repetido']]),
            'id_repetido': [casos['repetido']['id_registro']],
            'data_invertida': ids(casos['invertidas']),
            'realizado_sem_execucao': ids(casos['sem_execucao']),
            'profissional_sem_nome': ids(casos['sem_nome']),
            'nome_inconsistente': ids(casos['variantes']),
        },
        # Cenário 1 (linha de base): estes não devem aparecer em nenhum alerta.
        'sem_alerta': ['PROF_02', 'PROF_03', 'PROF_09'],
    }


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')  # acentos também no terminal do Windows
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--saida', default='.', help='pasta onde gravar o CSV e o gabarito (padrão: a atual)')
    args = parser.parse_args()
    saida = Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    linhas, casos = gerar()
    with open(saida / 'base_sisreg_teste.csv', 'w', newline='', encoding='utf-8') as f:
        escritor = csv.DictWriter(f, fieldnames=COLUNAS, extrasaction='ignore')
        escritor.writeheader()
        escritor.writerows(linhas)
    esperado = gabarito(linhas, casos)
    with open(saida / 'gabarito_base_sisreg_teste.json', 'w', encoding='utf-8') as f:
        json.dump(esperado, f, ensure_ascii=False, indent=2)

    print(f'Base sintética (semente {SEED}): {len(linhas)} registros em {", ".join(COMPETENCIAS)}')
    print(f'Absenteísmo geral esperado: {esperado["absenteismo_geral"] * 100:.1f}%')
    print('Cenários injetados (alerta esperado):')
    for a in esperado['alertas']:
        alvo = a['entidade'] + (f' / {a["detalhe"]}' if a.get('detalhe') else '') + (f' / {a["competencia"]}' if a.get('competencia') else '')
        valor = f' = {a["valor"]}' if 'valor' in a else ''
        print(f'  {a["cenario"]}. {a["tipo"]:<24} {alvo}{valor}')
    print('Registros que cada alerta deve listar:')
    for tipo, lista in esperado['registros'].items():
        print(f'  {tipo:<23} {", ".join(lista)}')
    print(f'Sem alerta (linha de base): {", ".join(esperado["sem_alerta"])}')
    print(f'Arquivos: {saida / "base_sisreg_teste.csv"} e {saida / "gabarito_base_sisreg_teste.json"}')


if __name__ == '__main__':
    main()
