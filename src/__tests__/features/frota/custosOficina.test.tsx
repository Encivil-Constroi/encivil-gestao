import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { CustosOficina as Custos, ParagensOficina } from '@/features/frota/services/manutencaoService'

const mocks = vi.hoisted(() => ({
  custos: undefined as Custos | null | undefined,
  loading: false,
  error: null as string | null,
  pedidos: [] as { desde: string; ate: string }[],
  reload: vi.fn(),
  exportar: vi.fn(async (_f: { nome: string; linhas: Record<string, unknown>[] }[], _n: string) => {}),
  paragens: null as ParagensOficina | null,
}))

vi.mock('@/app/lib/exportXlsx', () => ({ exportarXlsxMultiFolha: mocks.exportar }))

vi.mock('@/features/frota/hooks/useManutencao', () => ({
  useParagensOficina: () => ({ paragens: mocks.paragens, loading: false, error: null }),
  useCustosOficina: (p: { desde: string; ate: string }) => {
    mocks.pedidos.push(p)
    return { custos: mocks.custos, loading: mocks.loading, error: mocks.error, reload: mocks.reload }
  },
}))
vi.mock('@/features/frota/lib/frota', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/frota/lib/frota')>()),
  hojeIso: () => '2026-12-21',
}))

import { CustosOficina } from '@/features/frota/components/manutencao/CustosOficina'

const euros = (s: string) => s.replace(/\s/g, ' ')

function abrir() {
  render(<MemoryRouter><CustosOficina /></MemoryRouter>)
}

const dados: Custos = {
  total: 1450.5, intervencoes: 9, semCusto: 2, externo: 1200, pecas: 250.5, faturasViatura: 980,
  porViatura: [
    { veiculoId: 'g', nome: 'Giratória', identificacao: 'GIR-01', total: 1000, intervencoes: 3 },
    { veiculoId: 'c', nome: 'Carrinha', identificacao: null, total: 450.5, intervencoes: 6 },
  ],
  porTipo: [
    { itemId: null, rotulo: 'Outros trabalhos', total: 900, intervencoes: 4 },
    { itemId: 'i', rotulo: 'Mudança de óleo', total: 550.5, intervencoes: 5 },
  ],
}

beforeEach(() => {
  mocks.paragens = null
  mocks.custos = dados
  mocks.loading = false
  mocks.error = null
  mocks.pedidos = []
  mocks.reload.mockClear()
  mocks.exportar.mockClear()
})
afterEach(cleanup)

describe('CustosOficina', () => {
  it('mostra o total do mês, as intervenções e o aviso das que não têm custo', () => {
    abrir()
    expect(screen.getByRole('heading', { name: 'Custos da oficina' })).toBeTruthy()
    expect(euros(screen.getByTestId('custos-total').textContent ?? '')).toBe('1450,50 €')
    expect(screen.getByText(/9 intervenções · 01\/12\/2026 a 21\/12\/2026/)).toBeTruthy()
    expect(screen.getByText(/2 sem custo indicado/)).toBeTruthy()
    expect(mocks.pedidos.at(-1)).toEqual({ desde: '2026-12-01', ate: '2026-12-21' })
  })

  it('divide serviços externos e peças do armazém e mostra a conferência com as faturas', () => {
    abrir()
    expect(euros(screen.getByTestId('custos-divisao').textContent ?? '')).toBe('Serviços externos 1200,00 € · Peças do armazém 250,50 €')
    expect(euros(screen.getByTestId('custos-faturas').textContent ?? '')).toMatch(/980,00 € em faturas classificadas para viaturas/)
  })

  it('BD só com a 1.ª migration: sem divisão nem conferência', () => {
    mocks.custos = { ...dados, externo: null, pecas: null, faturasViatura: null }
    abrir()
    expect(screen.queryByTestId('custos-divisao')).toBeNull()
    expect(screen.queryByTestId('custos-faturas')).toBeNull()
  })

  it('lista por viatura (com ligação à ficha) e por tipo', () => {
    abrir()
    const viaturas = within(screen.getByRole('list', { name: 'Custo por viatura' }))
    const link = viaturas.getByRole('link', { name: /GIR-01/ })
    expect(link.getAttribute('href')).toBe('/frota/viatura/g')
    expect(viaturas.getByText('Carrinha')).toBeTruthy()
    const tipos = within(screen.getByRole('list', { name: 'Custo por tipo de intervenção' }))
    expect(tipos.getByText('Outros trabalhos')).toBeTruthy()
    expect(tipos.getByText('Mudança de óleo')).toBeTruthy()
  })

  it('trocar o período pede o intervalo certo', () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(mocks.pedidos.at(-1)).toEqual({ desde: '2026-11-01', ate: '2026-11-30' })
    fireEvent.click(screen.getByRole('button', { name: 'Últimos 12 meses' }))
    expect(mocks.pedidos.at(-1)).toEqual({ desde: '2025-12-22', ate: '2026-12-21' })
  })

  it('exporta para Excel o resumo, por viatura e por tipo do período escolhido', async () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    await vi.waitFor(() => expect(mocks.exportar).toHaveBeenCalled())
    const [folhas, nome] = mocks.exportar.mock.calls[0]
    expect(folhas.map(f => f.nome)).toEqual(['Resumo', 'Por viatura', 'Por tipo'])
    expect(folhas[1].linhas).toHaveLength(2)
    expect(nome).toBe('custos_oficina_2026-12-01_2026-12-21')
  })

  it('mostra os dias de viaturas na oficina (por motivo e a mais parada) e leva-os para o Excel', async () => {
    mocks.paragens = { dias: 9, entradas: 3,
      porViatura: [{ veiculoId: 'v1', nome: 'Carrinha', identificacao: '11-AA-11', entradas: 2, dias: 7 }],
      porMotivo: [{ motivo: 'AVARIA', entradas: 2, dias: 7 }, { motivo: null, entradas: 1, dias: 2 }] }
    abrir()
    expect(screen.getByTestId('custos-paragens')).toHaveTextContent(
      '9 dias de viaturas na oficina (3 entradas: avaria 7 · motivo por indicar 2) · mais parada: 11-AA-11 (7 dias)')
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }))
    await vi.waitFor(() => expect(mocks.exportar).toHaveBeenCalled())
    expect(mocks.exportar.mock.calls.at(-1)![0].map(f => f.nome)).toEqual(['Resumo', 'Por viatura', 'Por tipo', 'Dias na oficina'])
  })

  it('sem entradas na oficina (ou BD sem a migration) não mostra a linha dos dias', () => {
    abrir()
    expect(screen.queryByTestId('custos-paragens')).not.toBeInTheDocument()
  })

  it('período sem manutenções diz isso, sem listas', () => {
    mocks.custos = { total: 0, intervencoes: 0, semCusto: 0, externo: 0, pecas: 0, faturasViatura: 0, porViatura: [], porTipo: [] }
    abrir()
    expect(screen.getByText('Sem manutenções neste período.')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Custo por viatura' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Exportar Excel' })).toBeNull()
  })

  it('BD ainda sem a função: o bloco não aparece', () => {
    mocks.custos = null
    abrir()
    expect(screen.queryByRole('heading', { name: 'Custos da oficina' })).toBeNull()
  })

  it('erro: mensagem e tentar de novo', () => {
    mocks.custos = undefined
    mocks.error = 'Não foi possível carregar os custos da oficina'
    abrir()
    expect(screen.getByText('Não foi possível carregar os custos da oficina')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(mocks.reload).toHaveBeenCalled()
  })
})
