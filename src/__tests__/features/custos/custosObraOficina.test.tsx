import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import type { CustoConsolidado } from '@/features/custos/services/custosService'

const mocks = vi.hoisted(() => ({
  custo: undefined as CustoConsolidado | undefined,
  exportar: vi.fn(async (_l: Record<string, unknown>[], _n: string, _f: string) => {}),
}))

vi.mock('@/features/obras/hooks/useObras', () => ({
  useObra: () => ({ obra: { id: 'o1', name: 'Moradia Faro' }, loading: false, error: null, reload: vi.fn() }),
}))
vi.mock('@/features/custos/useCustoObra', () => ({
  useCustoConsolidado: () => ({ custo: mocks.custo, loading: false, error: null, reload: vi.fn() }),
  useActualizarOrcamentos: () => ({ actualizar: vi.fn(), loading: false, error: null }),
}))
vi.mock('@/app/lib/exportXlsx', () => ({ exportarXlsx: mocks.exportar }))
// O gráfico não interessa aqui (e o ResponsiveContainer não mede nada em jsdom)
vi.mock('@/features/custos/components/DashboardRentabilidade', () => ({ DashboardRentabilidade: () => null }))

import { CustosObraPage } from '@/features/custos/components/CustosObraPage'

const base: CustoConsolidado = {
  materiais: 100, maoDeObra: 0, combustivel: 50, fornecedores: 0, subempreiteiros: 0, oficina: 0, total: 150,
}

function abrir() {
  render(
    <MemoryRouter initialEntries={['/obras/o1/custos']}>
      <Routes><Route path="/obras/:id/custos" element={<CustosObraPage />} /></Routes>
    </MemoryRouter>,
  )
}

describe('Custo da obra — oficina das viaturas', () => {
  beforeEach(() => { mocks.custo = base; mocks.exportar.mockClear() })
  afterEach(cleanup)

  it('mostra o cartão "Oficina (viaturas)" quando há custo e leva-o para o Excel', async () => {
    mocks.custo = { ...base, oficina: 345.5, total: 495.5 }
    abrir()
    expect(screen.getByTestId('custo-obra-oficina')).toHaveTextContent(/Oficina \(viaturas\).*345,50/)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /CSV/ })) })
    const [linhas] = mocks.exportar.mock.calls[0]
    expect(linhas.at(-1)).toEqual({ Categoria: 'Oficina (viaturas)', Real: 345.5, Orcamento: '', Desvio: '' })
  })

  it('sem custo de oficina o cartão não aparece', () => {
    abrir()
    expect(screen.queryByTestId('custo-obra-oficina')).not.toBeInTheDocument()
  })
})
