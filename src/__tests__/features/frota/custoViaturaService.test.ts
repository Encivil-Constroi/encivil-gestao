import { describe, it, expect, vi, beforeEach } from 'vitest'

// Cada RPC tem a sua resposta: o fallback chama a 2.ª (histórico) quando a 1.ª não existe
const estado = vi.hoisted(() => ({
  respostas: {} as Record<string, { data: unknown; error: { code?: string; message: string } | null }>,
  chamadas: [] as { fn: string; args: Record<string, unknown> }[],
}))

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) => {
      estado.chamadas.push({ fn, args })
      return Promise.resolve(estado.respostas[fn] ?? { data: null, error: null })
    },
  },
}))

import { custoViatura, atualizarOficina } from '@/features/frota/services/manutencaoService'

beforeEach(() => { estado.respostas = {}; estado.chamadas = [] })

describe('custoViatura', () => {
  it('converte o que a RPC devolve (numeric como texto)', async () => {
    estado.respostas.frota_custo_viatura = { error: null, data: {
      oficina_externo: '120.00', oficina_pecas: 30.5, intervencoes: 2, combustivel: '136.50', litros: '80.000', abastecimentos: 2,
      leitura_inicio: '20000', leitura_fim: 21000, unidade: 'km',
      faturas: [{ fatura_id: 'f', fornecedor: 'Pneus Norte', numero: 'FT 9', data: '2026-09-16', total: '120.00' }],
    } }
    expect(await custoViatura('v1', { desde: '2026-09-01', ate: '2026-09-30' })).toEqual({
      oficinaExterno: 120, oficinaPecas: 30.5, intervencoes: 2, combustivel: 136.5, litros: 80, abastecimentos: 2,
      leituraInicio: 20000, leituraFim: 21000, unidade: 'km',
      faturas: [{ faturaId: 'f', fornecedor: 'Pneus Norte', numero: 'FT 9', data: '2026-09-16', total: 120 }],
    })
    expect(estado.chamadas[0]).toEqual({ fn: 'frota_custo_viatura', args: { p_veiculo_id: 'v1', p_desde: '2026-09-01', p_ate: '2026-09-30' } })
  })

  it('BD sem a função: soma a oficina pelo histórico e deixa o combustível de fora (null)', async () => {
    estado.respostas.frota_custo_viatura = { data: null, error: { code: 'PGRST202', message: 'not found' } }
    estado.respostas.frota_historico_manutencoes = { error: null, data: [
      { data: '2026-09-10', custo: 100, custo_pecas: 20 }, { data: '2026-09-12', custo: null, custo_pecas: 0 },
    ] }
    expect(await custoViatura('v1', { desde: '2026-09-01', ate: '2026-09-30' })).toEqual({
      oficinaExterno: 100, oficinaPecas: 20, intervencoes: 2, combustivel: null, litros: null, abastecimentos: null,
      leituraInicio: null, leituraFim: null, unidade: null, faturas: [],
    })
    expect(estado.chamadas[1].args).toMatchObject({ p_veiculo_id: 'v1', p_desde: '2026-09-01', p_ate: '2026-09-30' })
  })

  it('outros erros sobem', async () => {
    estado.respostas.frota_custo_viatura = { data: null, error: { code: '42501', message: 'Sem permissão' } }
    await expect(custoViatura('v1', { desde: '2026-09-01', ate: '2026-09-30' })).rejects.toMatchObject({ code: '42501' })
  })
})

describe('atualizarOficina', () => {
  it('envia o nome sem espaços nas pontas', async () => {
    estado.respostas.frota_atualizar_oficina = { error: null, data: { id: 'a', nome: 'Auto Silva', interna: false, ativo: false } }
    expect(await atualizarOficina({ id: 'a', nome: '  Auto Silva ', ativo: false })).toMatchObject({ ativo: false })
    expect(estado.chamadas[0].args).toEqual({ p_id: 'a', p_nome: 'Auto Silva', p_ativo: false })
  })

  it('nome repetido e BD antiga dão mensagens claras', async () => {
    estado.respostas.frota_atualizar_oficina = { data: null, error: { code: '23505', message: 'duplicate key' } }
    await expect(atualizarOficina({ id: 'a', nome: 'X Lda', ativo: true })).rejects.toThrow('Já existe uma oficina com esse nome.')
    estado.respostas.frota_atualizar_oficina = { data: null, error: { code: '42883', message: 'function does not exist' } }
    await expect(atualizarOficina({ id: 'a', nome: 'X Lda', ativo: true })).rejects.toThrow(/falta atualizar a base de dados/)
  })
})
