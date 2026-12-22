import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { HistoricoManutencaoRow } from '@/features/frota/db'

const mocks = vi.hoisted(() => ({
  linhas: [] as HistoricoManutencaoRow[],
  loading: false,
  error: null as string | null,
  pedidos: [] as { veiculoId: string | null; desde: string; ate: string }[],
}))

vi.mock('@/features/frota/hooks/useManutencao', () => ({
  useHistoricoManutencoes: (f: { veiculoId: string | null; desde: string; ate: string }) => {
    mocks.pedidos.push(f)
    return { linhas: mocks.linhas, loading: mocks.loading, error: mocks.error, reload: vi.fn() }
  },
}))
vi.mock('@/features/frota/lib/frota', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/frota/lib/frota')>()),
  hojeIso: () => '2026-12-22',
}))

import { CustosViatura } from '@/features/frota/components/manutencao/CustosViatura'

const euros = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

function linha(o: Partial<HistoricoManutencaoRow>): HistoricoManutencaoRow {
  return {
    id: 'm', veiculo_id: 'v1', veiculo_nome: 'Carrinha', identificacao: '00-AA-00', unidade_contador: 'km',
    item_id: null, item_rotulo: null, descricao: null, data: '2026-10-10', km_na_altura: null, custo: null,
    oficina: null, observacoes: null, condutor_nome: null, registado_por: 'Carlos', registado_em: '2026-10-10T10:00:00Z',
    editado_por: null, editado_em: null, ...o,
  }
}

function abrir() {
  render(<MemoryRouter><CustosViatura veiculoId="v1" /></MemoryRouter>)
}

describe('CustosViatura (ficha da viatura)', () => {
  beforeEach(() => { mocks.linhas = []; mocks.loading = false; mocks.error = null; mocks.pedidos = [] })
  afterEach(cleanup)

  it('pede o histórico desta viatura nos últimos 12 meses', () => {
    abrir()
    expect(mocks.pedidos.at(-1)).toEqual({ veiculoId: 'v1', desde: '2025-12-23', ate: '2026-12-22' })
  })

  it('mostra o total com serviço externo e peças do armazém', () => {
    mocks.linhas = [linha({ id: 'a', custo: 120, custo_pecas: 30.5 }), linha({ id: 'b', custo: null, custo_pecas: 10 })]
    abrir()
    expect(euros(screen.getByTestId('custo-viatura-total').textContent)).toMatch(/160,50/)
    const divisao = euros(screen.getByTestId('custo-viatura-divisao').textContent)
    expect(divisao).toMatch(/Serviço externo 120,00/)
    expect(divisao).toMatch(/Peças do armazém 40,50/)
    expect(screen.getByText(/2 intervenções/)).toBeTruthy()
  })

  it('sem manutenções no período diz isso e não mostra a divisão', () => {
    abrir()
    expect(screen.getByText('Sem manutenções nos últimos 12 meses.')).toBeTruthy()
    expect(screen.queryByTestId('custo-viatura-divisao')).toBeNull()
  })

  it('erro ao carregar aparece em vez do total', () => {
    mocks.error = 'Não foi possível carregar o histórico de manutenções'
    abrir()
    expect(screen.getByText('Não foi possível carregar o histórico de manutenções')).toBeTruthy()
    expect(screen.queryByTestId('custo-viatura-total')).toBeNull()
  })
})
