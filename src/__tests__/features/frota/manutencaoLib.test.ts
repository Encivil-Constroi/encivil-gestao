import { describe, it, expect } from 'vitest'
import {
  TIPO_OUTRO, filtrarHistorico, periodoCustos, custoLinha, resumoCustos, rotuloSemCusto, custoPorUnidade, folhasCustosOficina, temCusto, PERIODOS_CUSTOS, agruparPorDia, totalCusto, diferencas, periodoMes, periodoAno, linhasExportacao, formatarLeitura, MOTIVOS_OFICINA, rotuloMotivo, textoHaDias,
} from '@/features/frota/lib/manutencao'
import type { HistoricoManutencaoRow } from '@/features/frota/db'

function linha(o: Partial<HistoricoManutencaoRow>): HistoricoManutencaoRow {
  return {
    id: 'm', veiculo_id: 'v1', veiculo_nome: 'Carrinha', identificacao: '00-AA-00', unidade_contador: 'km',
    item_id: null, item_rotulo: null, descricao: null, data: '2026-09-10', km_na_altura: null, custo: null,
    oficina: null, observacoes: null, condutor_nome: null, registado_por: 'Carlos', registado_em: '2026-09-10T10:00:00Z',
    editado_por: null, editado_em: null, ...o,
  }
}

const a = linha({ id: 'a', item_id: 'i-oleo', item_rotulo: 'Óleo', custo: 80, oficina: 'Polo 2' })
const b = linha({ id: 'b', veiculo_id: 'v2', identificacao: '11-BB-11', veiculo_nome: 'Grua', descricao: 'Lâmpada do farol', custo: 12.5, data: '2026-09-12' })
const c = linha({ id: 'c', item_id: 'i-oleo', item_rotulo: 'Óleo', custo: null, data: '2026-09-10', observacoes: 'Filtro Mann' })

describe('filtrarHistorico', () => {
  it('por tipo do catálogo e por "outro"', () => {
    expect(filtrarHistorico([a, b, c], { tipo: 'i-oleo', texto: '' }).map(l => l.id)).toEqual(['a', 'c'])
    expect(filtrarHistorico([a, b, c], { tipo: TIPO_OUTRO, texto: '' }).map(l => l.id)).toEqual(['b'])
  })
  it('pesquisa livre ignora acentos e maiúsculas, e procura em oficina/observações/matrícula', () => {
    expect(filtrarHistorico([a, b, c], { tipo: '', texto: 'POLO' }).map(l => l.id)).toEqual(['a'])
    expect(filtrarHistorico([a, b, c], { tipo: '', texto: 'lampada' }).map(l => l.id)).toEqual(['b'])
    expect(filtrarHistorico([a, b, c], { tipo: '', texto: 'mann' }).map(l => l.id)).toEqual(['c'])
    expect(filtrarHistorico([a, b, c], { tipo: '', texto: '11-bb' }).map(l => l.id)).toEqual(['b'])
  })
})

describe('agruparPorDia e totais', () => {
  it('dias do mais recente para o mais antigo, com o custo do dia', () => {
    const g = agruparPorDia([a, b, c])
    expect(g.map(d => d.data)).toEqual(['2026-09-12', '2026-09-10'])
    expect(g[1].linhas.map(l => l.id)).toEqual(['a', 'c'])
    expect(g[1].custo).toBe(80)
    expect(totalCusto([a, b, c])).toBe(92.5)
  })
})

describe('custo com peças do armazém', () => {
  it('custo da linha = serviço externo + peças; sem nenhum dos dois não tem custo', () => {
    expect(custoLinha({ custo: 80, custo_pecas: 25 })).toBe(105)
    expect(custoLinha({ custo: null, custo_pecas: 25 })).toBe(25)
    expect(temCusto({ custo: null, custo_pecas: 0 })).toBe(false)
    expect(temCusto({ custo: null })).toBe(false)
    expect(temCusto({ custo: 0 })).toBe(true)
    expect(totalCusto([{ custo: 80, custo_pecas: 25 }, { custo: null, custo_pecas: 10 }])).toBe(115)
  })

  it('exportação separa serviço externo, peças, total e nº da fatura', () => {
    const [x] = linhasExportacao([linha({ custo: null, custo_pecas: 37.5, fatura_numero: 'FT 1' })])
    expect(x).toMatchObject({ 'Serviço externo (€)': '', 'Peças do armazém (€)': 37.5, 'Total (€)': 37.5, 'Nº da fatura': 'FT 1' })
  })
})

describe('resumoCustos (ficha da viatura)', () => {
  it('soma serviço externo e peças e conta as intervenções', () => {
    const r = resumoCustos([
      linha({ id: 'x', custo: 80, custo_pecas: 25 }),
      linha({ id: 'y', custo: null, custo_pecas: 10 }),
      linha({ id: 'z', custo: null }),
    ])
    expect(r).toEqual({ total: 115, externo: 80, pecas: 35, intervencoes: 3 })
  })

  it('com período conta só as linhas dentro dele, limites incluídos', () => {
    const r = resumoCustos([
      linha({ id: 'antes', data: '2025-12-21', custo: 999 }),
      linha({ id: 'inicio', data: '2025-12-22', custo: 10 }),
      linha({ id: 'fim', data: '2026-12-21', custo: 5, custo_pecas: 1 }),
    ], { desde: '2025-12-22', ate: '2026-12-21' })
    expect(r).toEqual({ total: 16, externo: 15, pecas: 1, intervencoes: 2 })
  })

  it('sem linhas dá tudo a zero', () => {
    expect(resumoCustos([])).toEqual({ total: 0, externo: 0, pecas: 0, intervencoes: 0 })
  })
})

describe('períodos', () => {
  it('mês e ano até hoje', () => {
    const hoje = new Date('2026-09-15T12:00:00Z')
    expect(periodoMes(hoje)).toEqual({ desde: '2026-09-01', ate: '2026-09-15' })
    expect(periodoAno(hoje)).toEqual({ desde: '2026-01-01', ate: '2026-09-15' })
  })

  it('mês e ano contam pelo dia de Lisboa (virada do ano às 00:30 de Lisboa)', () => {
    const hoje = new Date('2026-12-31T23:30:00Z') // 23:30 em Lisboa no inverno: ainda 31/12
    expect(periodoAno(hoje)).toEqual({ desde: '2026-01-01', ate: '2026-12-31' })
    const depois = new Date('2026-07-31T23:30:00Z') // 00:30 de 01/08 em Lisboa
    expect(periodoMes(depois)).toEqual({ desde: '2026-08-01', ate: '2026-08-01' })
  })
})

describe('periodoCustos', () => {
  it('mês atual, mês anterior, ano e últimos 12 meses', () => {
    expect(periodoCustos('MES', '2026-12-21')).toEqual({ desde: '2026-12-01', ate: '2026-12-21' })
    expect(periodoCustos('MES_ANTERIOR', '2026-12-21')).toEqual({ desde: '2026-11-01', ate: '2026-11-30' })
    expect(periodoCustos('ANO', '2026-12-21')).toEqual({ desde: '2026-01-01', ate: '2026-12-21' })
    expect(periodoCustos('12_MESES', '2026-12-21')).toEqual({ desde: '2025-12-22', ate: '2026-12-21' })
  })

  it('mês anterior em janeiro é dezembro do ano anterior; fevereiro bissexto', () => {
    expect(periodoCustos('MES_ANTERIOR', '2027-01-04')).toEqual({ desde: '2026-12-01', ate: '2026-12-31' })
    expect(periodoCustos('MES_ANTERIOR', '2028-03-10')).toEqual({ desde: '2028-02-01', ate: '2028-02-29' })
  })

  it('12 meses a partir de 29/02 não inventa datas', () => {
    expect(periodoCustos('12_MESES', '2028-02-29')).toEqual({ desde: '2027-03-01', ate: '2028-02-29' })
  })

  it('todas as opções têm rótulo', () => {
    expect(PERIODOS_CUSTOS.map(p => p.valor)).toEqual(['MES', 'MES_ANTERIOR', 'ANO', '12_MESES'])
    expect(PERIODOS_CUSTOS.every(p => p.rotulo.length > 0)).toBe(true)
  })
})

describe('diferencas', () => {
  it('só os campos que mudaram, com o rótulo do item', () => {
    const d = diferencas(
      { item_id: 'i1', descricao: null, data: '2026-09-10', km_na_altura: 100, custo: 50, oficina: 'X', observacoes: null },
      { item_id: 'i2', descricao: null, data: '2026-09-10', km_na_altura: 110, custo: 50, oficina: 'X', observacoes: 'ok' },
      id => (id === 'i1' ? 'Óleo' : 'Travões'),
    )
    expect(d).toEqual([
      { campo: 'Tipo', antes: 'Óleo', depois: 'Travões' },
      { campo: 'Km/Horas', antes: '100', depois: '110' },
      { campo: 'Observações', antes: '—', depois: 'ok' },
    ])
  })
})

describe('exportação e leituras', () => {
  it('uma linha por intervenção, com quem registou e quem corrigiu', () => {
    const [x] = linhasExportacao([linha({ item_rotulo: 'Óleo', custo: 80, editado_por: 'Ana', editado_em: '2026-09-11T09:00:00Z' })])
    expect(x).toMatchObject({ 'Data': '10/09/2026', 'Tipo': 'Óleo', 'Serviço externo (€)': 80, 'Peças do armazém (€)': '', 'Total (€)': 80, 'Registado por': 'Carlos', 'Editado por': 'Ana' })
  })
  it('horas nas máquinas', () => {
    expect(formatarLeitura(1500, 'horas')).toMatch(/h$/)
    expect(formatarLeitura(null, 'km')).toBe('—')
  })
})

describe('oficina própria sem custo', () => {
  it('rotulo: oficina própria diz "Sem custo"; o resto sem valor fica "—"', () => {
    expect(rotuloSemCusto(linha({ oficina: 'Oficina própria', oficina_interna: true }))).toBe('Sem custo (oficina própria)')
    expect(rotuloSemCusto(linha({ oficina: 'Auto Silva', oficina_interna: false }))).toBe('—')
    expect(rotuloSemCusto(linha({ oficina: 'Auto Silva' }))).toBe('—')
  })

  it('no Excel a oficina própria sem peças conta 0 € (não fica em branco)', () => {
    const [x, y] = linhasExportacao([linha({ oficina_interna: true }), linha({ oficina_interna: false })])
    expect(x['Total (€)']).toBe(0)
    expect(y['Total (€)']).toBe('')
  })
})

describe('custoPorUnidade', () => {
  it('divide pelo percorrido; sem leituras ou sem andar dá null', () => {
    expect(custoPorUnidade(300, 20000, 21000)).toBeCloseTo(0.3)
    expect(custoPorUnidade(300, null, 21000)).toBeNull()
    expect(custoPorUnidade(300, 21000, 21000)).toBeNull()
    expect(custoPorUnidade(0, 20000, 21000)).toBe(0)
  })
})

describe('folhasCustosOficina (Excel da Visão geral)', () => {
  it('resumo, por viatura e por tipo, com o período', () => {
    const folhas = folhasCustosOficina({
      total: 150, intervencoes: 3, semCusto: 1, externo: 120, pecas: 30, faturasViatura: 100,
      porViatura: [{ veiculoId: 'v', nome: 'Carrinha', identificacao: '11-AA-11', total: 150, intervencoes: 3 }],
      porTipo: [{ itemId: null, rotulo: 'Outros trabalhos', total: 150, intervencoes: 3 }],
    }, { desde: '2026-12-01', ate: '2026-12-22' })
    expect(folhas.map(f => f.nome)).toEqual(['Resumo', 'Por viatura', 'Por tipo'])
    expect(folhas[0].linhas).toEqual([
      { Indicador: 'Período', Valor: '01/12/2026 a 22/12/2026' },
      { Indicador: 'Total (€)', Valor: 150 },
      { Indicador: 'Serviços externos (€)', Valor: 120 },
      { Indicador: 'Peças do armazém (€)', Valor: 30 },
      { Indicador: 'Intervenções', Valor: 3 },
      { Indicador: 'Sem custo indicado', Valor: 1 },
      { Indicador: 'Faturas classificadas para viaturas (€)', Valor: 100 },
    ])
    expect(folhas[1].linhas).toEqual([{ 'Matrícula': '11-AA-11', 'Viatura/Máquina': 'Carrinha', 'Intervenções': 3, 'Custo (€)': 150 }])
    expect(folhas[2].linhas).toEqual([{ 'Tipo de intervenção': 'Outros trabalhos', 'Intervenções': 3, 'Custo (€)': 150 }])
  })

  it('numa BD sem a reforma não inventa a divisão', () => {
    const [resumo] = folhasCustosOficina({
      total: 10, intervencoes: 1, semCusto: 0, externo: null, pecas: null, faturasViatura: null, porViatura: [], porTipo: [],
    }, { desde: '2026-12-01', ate: '2026-12-22' })
    expect(resumo.linhas.map(l => l.Indicador)).toEqual(['Período', 'Total (€)', 'Intervenções', 'Sem custo indicado'])
  })
})

describe('entradas na oficina', () => {
  it('rótulos dos motivos, com "por indicar" para as entradas sem motivo', () => {
    expect(MOTIVOS_OFICINA.map(m => m.rotulo)).toEqual(['Avaria', 'Revisão', 'Acidente', 'Outro'])
    expect(rotuloMotivo('ACIDENTE')).toBe('Acidente')
    expect(rotuloMotivo(null)).toBe('Motivo por indicar')
  })

  it('há quantos dias está na oficina', () => {
    expect(textoHaDias(0)).toBe('entrou hoje')
    expect(textoHaDias(1)).toBe('há 1 dia')
    expect(textoHaDias(12)).toBe('há 12 dias')
  })

  it('o Excel ganha os dias na oficina quando há paragens', () => {
    const base = { total: 10, intervencoes: 1, semCusto: 0, externo: 10, pecas: 0, faturasViatura: null,
      porViatura: [], porTipo: [] }
    const paragens = { dias: 7, entradas: 2,
      porViatura: [{ veiculoId: 'v1', nome: 'Carrinha', identificacao: '11-AA-11', entradas: 2, dias: 7 }],
      porMotivo: [{ motivo: 'AVARIA' as const, entradas: 1, dias: 5 }, { motivo: null, entradas: 1, dias: 2 }] }
    const folhas = folhasCustosOficina(base, { desde: '2026-12-01', ate: '2026-12-23' }, paragens)
    expect(folhas.map(f => f.nome)).toEqual(['Resumo', 'Por viatura', 'Por tipo', 'Dias na oficina'])
    expect(folhas[0].linhas).toContainEqual({ Indicador: 'Dias na oficina', Valor: 7 })
    expect(folhas[3].linhas).toEqual([
      { 'Matrícula': '11-AA-11', 'Viatura/Máquina': 'Carrinha', 'Entradas': 2, 'Dias na oficina': 7 },
    ])
    expect(folhasCustosOficina(base, { desde: '2026-12-01', ate: '2026-12-23' }).map(f => f.nome)).toHaveLength(3)
  })
})
