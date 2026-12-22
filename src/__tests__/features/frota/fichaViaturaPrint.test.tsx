import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import type { HistoricoManutencaoRow } from '@/features/frota/db'
import type { CustoViatura } from '@/features/frota/services/manutencaoService'

const mocks = vi.hoisted(() => ({
  linhas: [] as HistoricoManutencaoRow[],
  loading: false,
  custo: undefined as CustoViatura | undefined,
  pedidosCusto: [] as { veiculoId: string; desde: string; ate: string }[],
  pedidos: [] as { veiculoId: string | null; desde: string; ate: string }[],
}))

vi.mock('@/features/frota/hooks/useFrota', () => ({
  useFichaViatura: () => ({
    ficha: {
      viatura: { id: 'v1', codigo: 'V-01', nome: 'Carrinha', identificacao: '50-AA-50', tipo: 'viatura', unidadeContador: 'km' },
      detalhe: {}, obraNome: null, kmAtual: 9800, itens: [], alertas: [], manutencoes: [], checklists: [], atribuicoes: [],
      colaboradores: new Map(),
    },
  }),
  useCatalogo: () => ({ catalogo: [{ id: 'i-oleo', rotulo: 'Óleo' }] }),
}))
vi.mock('@/features/frota/hooks/useManutencao', () => ({
  useHistoricoManutencoes: (f: { veiculoId: string | null; desde: string; ate: string }) => {
    mocks.pedidos.push(f)
    return { linhas: mocks.linhas, loading: mocks.loading, error: null, reload: vi.fn() }
  },
  useCustoViatura: (veiculoId: string, p: { desde: string; ate: string }) => {
    mocks.pedidosCusto.push({ veiculoId, ...p })
    return { custo: mocks.custo, loading: false, error: null, reload: vi.fn() }
  },
}))
vi.mock('@/features/frota/lib/frota', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/frota/lib/frota')>()),
  hojeIso: () => '2026-12-22',
}))

import { FichaViaturaPrintPage } from '@/features/frota/components/FichaViaturaPrintPage'

const euros = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

function linha(o: Partial<HistoricoManutencaoRow>): HistoricoManutencaoRow {
  return {
    id: 'm', veiculo_id: 'v1', veiculo_nome: 'Carrinha', identificacao: '50-AA-50', unidade_contador: 'km',
    item_id: null, item_rotulo: null, descricao: null, data: '2026-10-10', km_na_altura: 9000, custo: null,
    oficina: null, observacoes: null, condutor_nome: null, registado_por: 'Carlos', registado_em: '2026-10-10T10:00:00Z',
    editado_por: null, editado_em: null, ...o,
  }
}

function abrir() {
  render(
    <MemoryRouter initialEntries={['/frota/viatura/v1/imprimir']}>
      <Routes><Route path="/frota/viatura/:id/imprimir" element={<FichaViaturaPrintPage />} /></Routes>
    </MemoryRouter>,
  )
}

describe('Ficha da viatura impressa — custos', () => {
  beforeEach(() => {
    mocks.linhas = []; mocks.loading = false; mocks.pedidos = []; mocks.custo = undefined; mocks.pedidosCusto = []
    vi.spyOn(window, 'print').mockImplementation(() => {})
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('o custo de cada manutenção inclui as peças do armazém', () => {
    mocks.linhas = [linha({ id: 'a', item_id: 'i-oleo', item_rotulo: 'Óleo', custo: 80, custo_pecas: 25, oficina: 'Oficina própria' })]
    abrir()
    expect(mocks.pedidos.at(-1)?.veiculoId).toBe('v1')
    const tabela = screen.getByRole('table', { name: 'Últimas manutenções' })
    const celulas = within(tabela).getAllByRole('row')[1]
    expect(euros(celulas.textContent)).toMatch(/Óleo/)
    expect(euros(celulas.textContent)).toMatch(/105,00/)
  })

  it('mostra o custo dos últimos 12 meses: oficina + combustível e custo por km', () => {
    mocks.custo = {
      oficinaExterno: 80, oficinaPecas: 40, intervencoes: 2, combustivel: 180, litros: 100, abastecimentos: 2,
      leituraInicio: 20000, leituraFim: 21000, unidade: 'km', faturas: [],
    }
    abrir()
    expect(mocks.pedidosCusto.at(-1)).toEqual({ veiculoId: 'v1', desde: '2025-12-23', ate: '2026-12-22' })
    const total = euros(screen.getByTestId('custo-12-meses').textContent)
    expect(total).toMatch(/últimos 12 meses: 300,00/)
    expect(total).toMatch(/oficina 120,00 €: serviço externo 80,00 € · peças do armazém 40,00 €; combustível 180,00 €/)
    expect(total).toMatch(/0,30 €\/km/)
  })

  it('oficina própria sem peças: "Sem custo" em vez de "—"', () => {
    mocks.linhas = [linha({ id: 'p', descricao: 'Lavagem', oficina: 'Oficina própria', oficina_interna: true })]
    abrir()
    const tabela = screen.getByRole('table', { name: 'Últimas manutenções' })
    expect(within(tabela).getAllByRole('row')[1].textContent).toMatch(/Sem custo \(oficina própria\)/)
  })

  it('espera pelo histórico antes de montar a ficha', () => {
    mocks.loading = true
    abrir()
    expect(screen.getByText('A preparar a ficha…')).toBeTruthy()
  })
})
