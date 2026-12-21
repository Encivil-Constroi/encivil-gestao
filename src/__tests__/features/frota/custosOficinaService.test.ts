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
      total: 450, intervencoes: 4, semCusto: 1,
      porViatura: [{ veiculoId: 'g', nome: 'Giratória', identificacao: 'GIR-01', total: 300, intervencoes: 2 }],
      porTipo: [{ itemId: null, rotulo: 'Outros trabalhos', total: 300, intervencoes: 2 }],
    })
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
