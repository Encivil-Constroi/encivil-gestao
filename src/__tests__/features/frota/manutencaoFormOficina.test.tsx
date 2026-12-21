// Formulário de manutenção com a reforma da oficina (BD com 20261221120000):
// oficina da lista, fatura (nº e foto) e peças do armazém, tudo numa só chamada.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { invalidateCache } from '@/app/lib/useAsync'
import type { ItemCatalogoRow, OficinaRow, PecaDisponivelRow } from '@/features/frota/db'

const mocks = vi.hoisted(() => ({
  oficinas: [] as OficinaRow[],
  pecas: [] as PecaDisponivelRow[],
  registarPassagem: vi.fn(async (_a: Record<string, unknown>) => ['m-nova'] as string[]),
  editar: vi.fn(async (_a: Record<string, unknown>) => true as const),
  editarOficinaFatura: vi.fn(async (_a: Record<string, unknown>) => true as const),
  criarOficina: vi.fn(async (nome: string) => ({ id: 'o-nova', nome, interna: false, ativo: true })),
  paraEditar: null as unknown,
}))

vi.mock('@/features/auth/useRole', () => ({ useRole: () => ({ role: 'mecanico', isAdmin: false, podeFrota: true }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const oleo: ItemCatalogoRow = {
  id: 'i-oleo', chave: 'oleo', rotulo: 'Óleo', categoria: 'REVISAO_PERIODICA', natureza: 'MANUTENCAO',
  intervalo_km_padrao: null, intervalo_meses_padrao: 12, limiar_atencao_km: 2000, limiar_urgente_km: 500,
  limiar_atencao_dias: 30, limiar_urgente_dias: 7, ordem: 1, ativo: true, criado_por: null, criado_em: '', atualizado_em: '',
}
const viaturas = [{ id: '0b6f8a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', nome: 'Carrinha 1', identificacao: '00-AA-00', marca: 'Renault', modelo: 'Master', tipo: 'viatura' }]
const V = viaturas[0].id

vi.mock('@/features/frota/hooks/useFrota', () => ({
  useResumoFrota: () => ({ viaturas, loading: false, error: null, reload: vi.fn() }),
  useCatalogo: () => ({ catalogo: [oleo], loading: false, error: null, reload: vi.fn() }),
}))
vi.mock('@/features/frota/services/frotaService', () => ({ registarManutencao: vi.fn() }))
vi.mock('@/features/frota/services/manutencaoService', () => ({
  carregarContextoViatura: async () => ({
    viatura: { id: V, nome: 'Carrinha 1', marca: 'Renault', modelo: 'Master', identificacao: '00-AA-00', tipo: 'viatura', unidade_contador: 'km', data_ultima_revisao: null, km_ultima_revisao: null },
    kmAtual: 1000, itens: [],
  }),
  carregarManutencao: async () => mocks.paraEditar,
  editarManutencao: mocks.editar,
  listarOficinas: async () => mocks.oficinas,
  criarOficina: mocks.criarOficina,
  listarPecasDisponiveis: async () => mocks.pecas,
  registarPassagem: mocks.registarPassagem,
  editarOficinaFatura: mocks.editarOficinaFatura,
}))

import { toast } from 'sonner'
import { ManutencaoFormPage } from '@/features/frota/components/ManutencaoFormPage'

const clicar = (el: Element) => act(async () => { fireEvent.click(el) })
const escrever = (el: Element, value: string) => act(async () => { fireEvent.change(el, { target: { value } }) })
const gravar = () => clicar(screen.getByRole('button', { name: /Gravar \d* ?intervenç|Guardar correção/ }))

async function abrir(caminho: string) {
  render(
    <MemoryRouter initialEntries={[caminho]}>
      <Routes>
        <Route path="/frota/manutencao/nova" element={<ManutencaoFormPage />} />
        <Route path="/frota/manutencao/:id/editar" element={<ManutencaoFormPage />} />
        <Route path="/frota/manutencao" element={<p>HISTORICO</p>} />
        <Route path="/frota/viatura/:id" element={<p>FICHA</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await act(async () => {})
}

const oficina = () => screen.getByRole('combobox', { name: /^Oficina/ })

beforeEach(() => {
  invalidateCache('frota-*')
  mocks.oficinas = [
    { id: 'o-propria', nome: 'Oficina própria', interna: true, ativo: true },
    { id: 'o-silva', nome: 'Auto Silva', interna: false, ativo: true },
  ]
  mocks.pecas = [
    { id: 'p-filtro', codigo: 'FLT-1', nome: 'Filtro de óleo', unidade: 'un', stock_atual: 3, custo_unitario: 12.5 },
    { id: 'p-oleo', codigo: 'OLE-1', nome: 'Óleo 5W30', unidade: 'L', stock_atual: 20, custo_unitario: 6 },
  ]
  for (const m of [mocks.registarPassagem, mocks.editar, mocks.editarOficinaFatura, mocks.criarOficina]) m.mockClear()
  vi.mocked(toast.error).mockClear()
})
afterEach(cleanup)

describe('registar com a reforma da oficina', () => {
  it('oficina vem da lista (sem texto livre); a externa pede nº e foto da fatura, a própria não', async () => {
    await abrir(`/frota/manutencao/nova?viatura=${V}`)
    expect(screen.queryByPlaceholderText(/Polo 2 \/ oficina externa/)).toBeNull()
    await escrever(oficina(), 'o-silva')
    expect(screen.getByRole('textbox', { name: /Nº da fatura/ })).toBeTruthy()
    expect(screen.getByText('Foto da fatura')).toBeTruthy()
    await escrever(oficina(), 'o-propria')
    expect(screen.queryByRole('textbox', { name: /Nº da fatura/ })).toBeNull()
    expect(screen.getByText(/o trabalho do mecânico não tem custo/)).toBeTruthy()
  })

  it('grava tudo numa só chamada: trabalhos, oficina, fatura e peças', async () => {
    await abrir(`/frota/manutencao/nova?viatura=${V}`)
    await clicar(screen.getByRole('checkbox', { name: 'Óleo' }))
    await escrever(screen.getByRole('textbox', { name: 'Custo — Óleo' }), '80,5')
    await escrever(oficina(), 'o-silva')
    await escrever(screen.getByRole('textbox', { name: /Nº da fatura/ }), ' FT 9 ')

    await escrever(screen.getByRole('textbox', { name: 'Procurar artigo do armazém' }), 'filtro')
    await clicar(within(screen.getByRole('list', { name: 'Artigos encontrados' })).getByRole('button', { name: /Filtro de óleo/ }))
    await escrever(screen.getByRole('textbox', { name: 'Quantidade — Filtro de óleo' }), '2')
    expect(within(screen.getByRole('list', { name: 'Peças a tirar do armazém' })).getAllByText(/25,00/).length).toBeGreaterThan(0)
    expect(within(screen.getByLabelText('Custo desta intervenção')).getByText(/105,50/)).toBeTruthy()

    await gravar()
    expect(mocks.registarPassagem).toHaveBeenCalledTimes(1)
    expect(mocks.registarPassagem.mock.calls[0][0]).toMatchObject({
      veiculoId: V, oficinaId: 'o-silva', faturaNumero: 'FT 9', faturaFotoPath: null,
      linhas: [{ itemId: 'i-oleo', descricao: null, custo: 80.5, atualiza: true, proximaData: null }],
      pecas: [{ produtoId: 'p-filtro', quantidade: 2 }],
    })
    expect(screen.getByText('FICHA')).toBeTruthy()
  })

  it('na oficina própria não grava nº de fatura, mesmo que tenha sido escrito antes', async () => {
    await abrir(`/frota/manutencao/nova?viatura=${V}`)
    await clicar(screen.getByRole('checkbox', { name: 'Óleo' }))
    await escrever(oficina(), 'o-silva')
    await escrever(screen.getByRole('textbox', { name: /Nº da fatura/ }), 'FT 1')
    await escrever(oficina(), 'o-propria')
    await gravar()
    expect(mocks.registarPassagem.mock.calls[0][0]).toMatchObject({ oficinaId: 'o-propria', faturaNumero: null, faturaFotoPath: null })
  })

  it('não deixa tirar mais do que há em stock', async () => {
    await abrir(`/frota/manutencao/nova?viatura=${V}`)
    await clicar(screen.getByRole('checkbox', { name: 'Óleo' }))
    await escrever(screen.getByRole('textbox', { name: 'Procurar artigo do armazém' }), 'flt')
    await clicar(screen.getByRole('button', { name: /Filtro de óleo/ }))
    await escrever(screen.getByRole('textbox', { name: 'Quantidade — Filtro de óleo' }), '5')
    expect(screen.getByText(/Só há 3/)).toBeTruthy()
    await gravar()
    expect(mocks.registarPassagem).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('Não há stock suficiente de "Filtro de óleo".')
  })

  it('cria uma oficina nova sem sair do formulário e fica escolhida', async () => {
    await abrir(`/frota/manutencao/nova?viatura=${V}`)
    await escrever(oficina(), '__nova')
    await escrever(screen.getByRole('textbox', { name: 'Nome da nova oficina' }), 'Pneus Norte')
    await clicar(screen.getByRole('button', { name: 'Adicionar' }))
    expect(mocks.criarOficina).toHaveBeenCalledWith('Pneus Norte')
    expect((oficina() as HTMLSelectElement).value).toBe('o-nova')
  })
})

describe('corrigir com a reforma da oficina', () => {
  it('guarda a correção e depois a oficina e a fatura', async () => {
    mocks.paraEditar = {
      manutencao: {
        id: 'm1', veiculo_id: V, item_id: oleo.id, descricao: null, data: '2026-09-10', km_na_altura: 1000,
        custo: 80, oficina: 'Auto Silva', observacoes: null, atualiza_proxima: true, condutor_id: null, criado_por: 'u', criado_em: '',
        oficina_id: 'o-silva', fatura_numero: 'FT 1', fatura_foto_path: null,
      },
      edicoes: [],
    }
    await abrir('/frota/manutencao/m1/editar')
    expect((oficina() as HTMLSelectElement).value).toBe('o-silva')
    await escrever(screen.getByRole('textbox', { name: /Nº da fatura/ }), 'FT 2')
    await gravar()
    expect(mocks.editar.mock.calls[0][0]).toMatchObject({ id: 'm1', oficina: 'Auto Silva', custo: 80 })
    expect(mocks.editarOficinaFatura).toHaveBeenCalledWith({ id: 'm1', oficinaId: 'o-silva', faturaNumero: 'FT 2', faturaFotoPath: null })
    expect(screen.getByText('HISTORICO')).toBeTruthy()
  })
})
