import { describe, it, expect, vi, beforeEach } from 'vitest'

const estado = vi.hoisted(() => ({ data: null as unknown, error: null as { code?: string; message: string } | null }))

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: () => Promise.resolve({ data: estado.data, error: estado.error }) },
}))

import { custosOficina } from '@/features/frota/services/manutencaoService'

beforeEach(() => { estado.data = null; estado.error = null })

describe('custosOficina', () => {
  it('converte os totais (numeric chega como número ou texto) e mantém a ordem do servidor', async () => {
    estado.data = {
      total: '450.00', intervencoes: 4, sem_custo: 1,
      por_viatura: [{ veiculo_id: 'g', nome: 'Giratória', identificacao: 'GIR-01', total: '300', intervencoes: 2 }],
      por_tipo: [{ item_id: null, rotulo: 'Outros trabalhos', total: 300, intervencoes: 2 }],
    }
    expect(await custosOficina({ desde: '2026-12-01', ate: '2026-12-31' })).toEqual({
      total: 450, intervencoes: 4, semCusto: 1, externo: null, pecas: null, faturasViatura: null,
      porViatura: [{ veiculoId: 'g', nome: 'Giratória', identificacao: 'GIR-01', total: 300, intervencoes: 2 }],
      porTipo: [{ itemId: null, rotulo: 'Outros trabalhos', total: 300, intervencoes: 2 }],
    })
  })

  it('com a reforma da oficina: serviço externo, peças e faturas de viaturas', async () => {
    estado.data = { total: 425, externo: '400', pecas: 25, faturas_viatura: '120.50', intervencoes: 2, sem_custo: 0, por_viatura: [], por_tipo: [] }
    expect(await custosOficina({ desde: '2026-10-01', ate: '2026-10-31' })).toMatchObject({ externo: 400, pecas: 25, faturasViatura: 120.5 })
  })

  it.each(['PGRST202', '42883'])('BD ainda sem a função (%s) → null, sem erro', async code => {
    estado.error = { code, message: 'function does not exist' }
    expect(await custosOficina({ desde: '2026-12-01', ate: '2026-12-31' })).toBeNull()
  })

  it('outros erros sobem (ex.: sem permissão)', async () => {
    estado.error = { code: '42501', message: 'Sem permissão para ver os custos da frota' }
    await expect(custosOficina({ desde: '2026-12-01', ate: '2026-12-31' })).rejects.toMatchObject({ code: '42501' })
  })
})
