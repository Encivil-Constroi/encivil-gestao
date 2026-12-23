import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { CustoViatura } from '@/features/frota/services/manutencaoService'

const mocks = vi.hoisted(() => ({
  custo: undefined as CustoViatura | undefined,
  loading: false,
  error: null as string | null,
  pedidos: [] as { veiculoId: string; desde: string; ate: string }[],
  pedidosParagens: [] as unknown[],
  paragens: null as { dias: number; entradas: number; porViatura: []; porMotivo: [] } | null,
}))

vi.mock('@/features/frota/hooks/useManutencao', () => ({
  useParagensOficina: (p: unknown) => { mocks.pedidosParagens.push(p); return { paragens: mocks.paragens, loading: false, error: null } },
  useCustoViatura: (veiculoId: string, p: { desde: string; ate: string }) => {
    mocks.pedidos.push({ veiculoId, ...p })
    return { custo: mocks.custo, loading: mocks.loading, error: mocks.error, reload: vi.fn() }
  },
}))
vi.mock('@/features/frota/lib/frota', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/frota/lib/frota')>()),
  hojeIso: () => '2026-12-22',
}))

import { CustosViatura } from '@/features/frota/components/manutencao/CustosViatura'

const euros = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

const base: CustoViatura = {
  oficinaExterno: 120, oficinaPecas: 30.5, intervencoes: 2,
  combustivel: 149.5, litros: 100, abastecimentos: 3,
  leituraInicio: 20000, leituraFim: 21000, unidade: 'km',
  faturas: [],
}

function abrir() {
  render(<MemoryRouter><CustosViatura veiculoId="v1" /></MemoryRouter>)
}

describe('CustosViatura (ficha da viatura)', () => {
  beforeEach(() => { mocks.custo = undefined; mocks.loading = false; mocks.error = null; mocks.pedidos = []; mocks.pedidosParagens = []; mocks.paragens = null })
  afterEach(cleanup)

  it('pede os custos desta viatura nos últimos 12 meses', () => {
    abrir()
    expect(mocks.pedidos.at(-1)).toEqual({ veiculoId: 'v1', desde: '2025-12-23', ate: '2026-12-22' })
  })

  it('total = oficina + combustível, com a divisão e o custo por km', () => {
    mocks.custo = base
    abrir()
    expect(euros(screen.getByTestId('custo-viatura-total').textContent)).toMatch(/300,00/)
    const divisao = euros(screen.getByTestId('custo-viatura-divisao').textContent)
    expect(divisao).toMatch(/Serviço externo 120,00/)
    expect(divisao).toMatch(/Peças do armazém 30,50/)
    expect(euros(screen.getByTestId('custo-viatura-combustivel').textContent)).toMatch(/149,50.*100 litros/)
    expect(euros(screen.getByTestId('custo-viatura-unidade').textContent)).toMatch(/0,30 €\/km.*1000 km/)
  })

  it('mostra os dias na oficina desta viatura nos 12 meses', () => {
    mocks.custo = base
    mocks.paragens = { dias: 6, entradas: 2, porViatura: [], porMotivo: [] }
    abrir()
    expect(mocks.pedidosParagens.at(-1)).toEqual({ veiculoId: 'v1', desde: '2025-12-23', ate: '2026-12-22' })
    expect(screen.getByTestId('custo-viatura-paragens')).toHaveTextContent('Dias na oficina6 dias2 entradas')
  })

  it('máquina: custo por hora', () => {
    mocks.custo = { ...base, unidade: 'horas', leituraInicio: 100, leituraFim: 200 }
    abrir()
    expect(euros(screen.getByTestId('custo-viatura-unidade').textContent)).toMatch(/3,00 €\/h.*100 h/)
  })

  it('sem leituras no período não mostra o custo por km', () => {
    mocks.custo = { ...base, leituraInicio: null }
    abrir()
    expect(screen.queryByTestId('custo-viatura-unidade')).toBeNull()
  })

  it('BD antiga (sem combustível): só a oficina, como antes', () => {
    mocks.custo = { ...base, combustivel: null, litros: null, abastecimentos: null, leituraInicio: null, leituraFim: null, unidade: null }
    abrir()
    expect(euros(screen.getByTestId('custo-viatura-total').textContent)).toMatch(/150,50/)
    expect(screen.queryByTestId('custo-viatura-combustivel')).toBeNull()
  })

  it('lista as faturas classificadas para a viatura, para conferir', () => {
    mocks.custo = { ...base, faturas: [{ faturaId: 'f1', fornecedor: 'Pneus Norte', numero: 'FT 9/2026', data: '2026-09-16', total: 120 }] }
    abrir()
    const lista = screen.getByRole('list', { name: 'Faturas para esta viatura' })
    expect(euros(within(lista).getByText(/Pneus Norte/).closest('li')!.textContent)).toMatch(/FT 9\/2026.*16\/09\/2026.*120,00/)
  })

  it('sem nenhum custo no período diz isso', () => {
    mocks.custo = { ...base, oficinaExterno: 0, oficinaPecas: 0, intervencoes: 0, combustivel: 0, litros: 0, abastecimentos: 0 }
    abrir()
    expect(screen.getByText('Sem custos nos últimos 12 meses.')).toBeTruthy()
    expect(screen.queryByTestId('custo-viatura-total')).toBeNull()
  })

  it('erro ao carregar aparece em vez do total', () => {
    mocks.error = 'Não foi possível carregar os custos da viatura'
    abrir()
    expect(screen.getByText('Não foi possível carregar os custos da viatura')).toBeTruthy()
    expect(screen.queryByTestId('custo-viatura-total')).toBeNull()
  })
})
