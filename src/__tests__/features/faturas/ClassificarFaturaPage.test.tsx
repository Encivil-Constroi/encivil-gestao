import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({
  buscar: vi.fn(),
  lancar: vi.fn(async (_id: string, _r: string) => undefined),
  classificar: vi.fn(async (_id: string, _l: unknown[]) => undefined),
  getUser: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: m.toastError, success: m.toastSuccess } }))
vi.mock('react-router', () => ({
  useParams: () => ({ id: 'f1' }),
  useNavigate: () => vi.fn(),
  Link: ({ children, ...p }: { children: React.ReactNode }) => <a href="#" {...p}>{children}</a>,
}))
vi.mock('@/features/faturas/services/faturasService', () => ({
  buscarFatura: m.buscar,
  lancarFatura: m.lancar,
  classificarFatura: m.classificar,
  listarViaturasSimples: async () => [{ id: 'v1', nome: 'Carrinha', identificacao: '11-AA-11' }],
}))
vi.mock('@/features/faturas/components/DadosFiscaisForm', () => ({ DadosFiscaisForm: () => null }))
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getUser: m.getUser },
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: [{ id: 'p1', nome: 'Cimento', codigo: 'C1' }], error: null }) }) }),
    }),
  },
}))

import { ClassificarFaturaPage } from '@/features/faturas/components/ClassificarFaturaPage'

function faturaCom(linhas: Array<Record<string, unknown>>) {
  return { id: 'f1', fornecedor: 'Cimpor', estado: 'CLASSIFICADA', linhas }
}
const linhaOk = { id: 'l1', descricao: 'Cimento', destino: 'ARMAZEM', artigoId: 'p1', confianca: 0.9, lancado: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', () => true)
  m.getUser.mockImplementation(() => new Promise(r => setTimeout(() => r({ data: { user: { email: 'a@b.pt' } } }), 30)))
  m.lancar.mockResolvedValue(undefined)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('ClassificarFaturaPage', () => {
  it('dois cliques seguidos em Lançar chamam lancar_fatura uma só vez', async () => {
    m.buscar.mockResolvedValue(faturaCom([linhaOk]))
    render(<ClassificarFaturaPage />)
    const btn = await screen.findByRole('button', { name: /Lançar em Stock/ })
    await waitFor(() => expect(btn).not.toBeDisabled())
    fireEvent.click(btn)
    fireEvent.click(btn)
    await waitFor(() => expect(m.lancar).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 80))
    expect(m.lancar).toHaveBeenCalledTimes(1)
  })

  it('erro ao lançar fica visível no ecrã', async () => {
    m.buscar.mockResolvedValue(faturaCom([linhaOk]))
    m.lancar.mockRejectedValue(new Error('Fatura já lançada'))
    render(<ClassificarFaturaPage />)
    const btn = await screen.findByRole('button', { name: /Lançar em Stock/ })
    fireEvent.click(btn)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('Lançar fica desativado com linhas ARMAZEM sem artigo', async () => {
    m.buscar.mockResolvedValue(faturaCom([{ ...linhaOk, artigoId: undefined }]))
    render(<ClassificarFaturaPage />)
    const btn = await screen.findByRole('button', { name: /Lançar em Stock/ })
    expect(btn).toBeDisabled()
  })

  it('Lançar fica desativado com alterações por guardar', async () => {
    m.buscar.mockResolvedValue(faturaCom([linhaOk]))
    render(<ClassificarFaturaPage />)
    const btn = await screen.findByRole('button', { name: /Lançar em Stock/ })
    await waitFor(() => expect(btn).not.toBeDisabled())
    const selects = screen.getAllByRole('combobox')
    fireEvent.change(selects[0], { target: { value: 'OBRA' } })
    expect(btn).toBeDisabled()
  })
})

describe('ClassificarFaturaPage — destino Viatura (oficina)', () => {
  const linhaOficina = { id: 'l2', descricao: 'Mão de obra', destino: 'SERVICO', confianca: 0.5, lancado: false }

  it('BD sem o destino Viatura: a opção não aparece', async () => {
    m.buscar.mockResolvedValue({ ...faturaCom([linhaOficina]), estado: 'EXTRAIDA' })
    render(<ClassificarFaturaPage />)
    const destino = await screen.findByRole('combobox', { name: 'Destino — Mão de obra' })
    expect(Array.from((destino as HTMLSelectElement).options).map(o => o.value)).not.toContain('VIATURA')
  })

  it('Viatura pede a viatura; sem ela não guarda, com ela envia veiculo_id', async () => {
    m.buscar.mockResolvedValue({ ...faturaCom([linhaOficina]), estado: 'EXTRAIDA', suportaViatura: true })
    render(<ClassificarFaturaPage />)
    const destino = await screen.findByRole('combobox', { name: 'Destino — Mão de obra' })
    fireEvent.change(destino, { target: { value: 'VIATURA' } })
    fireEvent.click(screen.getByRole('button', { name: /Guardar Classificação/ }))
    expect(m.toastError).toHaveBeenCalledWith('Escolha a viatura das linhas com destino Viatura.')
    expect(m.classificar).not.toHaveBeenCalled()

    const viatura = await screen.findByRole('combobox', { name: 'Viatura — Mão de obra' })
    await screen.findByRole('option', { name: '11-AA-11 · Carrinha' })
    fireEvent.change(viatura, { target: { value: 'v1' } })
    fireEvent.click(screen.getByRole('button', { name: /Guardar Classificação/ }))
    await waitFor(() => expect(m.classificar).toHaveBeenCalledTimes(1))
    expect(m.classificar.mock.calls[0][1]).toEqual([{ id: 'l2', destino: 'VIATURA', artigo_id: undefined, veiculo_id: 'v1', confianca: 0.9 }])
  })

  it('Lançar fica desativado com linha Viatura sem viatura', async () => {
    m.buscar.mockResolvedValue(faturaCom([{ ...linhaOficina, destino: 'VIATURA', confianca: 0.9 }]))
    render(<ClassificarFaturaPage />)
    const btn = await screen.findByRole('button', { name: /Lançar em Stock/ })
    expect(btn).toBeDisabled()
  })
})

describe("ClassificarFaturaPage — cabeçalho (lote D)", () => {
  it("fornecedor é o título de nível 1 e o estado aparece em português", async () => {
    m.buscar.mockResolvedValue({ ...faturaCom([linhaOk]), estado: "EXTRAIDA" })
    render(<ClassificarFaturaPage />)
    expect(await screen.findByRole("heading", { level: 1, name: "Cimpor" })).toBeInTheDocument()
    expect(screen.getByText("Extraída")).toBeInTheDocument()
    expect(screen.queryByText("EXTRAIDA")).toBeNull()
  })

  it("link de voltar tem nome acessível e alvo de 40px", async () => {
    m.buscar.mockResolvedValue(faturaCom([linhaOk]))
    render(<ClassificarFaturaPage />)
    const voltar = await screen.findByRole("link", { name: "Voltar às faturas" })
    expect(voltar.className).toContain("size-10")
  })
})
