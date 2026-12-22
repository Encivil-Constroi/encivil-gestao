import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { OficinaRow } from '@/features/frota/db'
import { mockUseRole } from './frotaFixtures'

const mocks = vi.hoisted(() => ({
  role: 'mecanico' as string,
  oficinas: undefined as OficinaRow[] | null | undefined,
  atualizar: vi.fn(async (a: { id: string; nome: string; ativo: boolean }) => ({ ...a, interna: false } as OficinaRow)),
  criar: vi.fn(async (nome: string) => ({ id: 'nova', nome, interna: false, ativo: true } as OficinaRow)),
  sucesso: vi.fn(),
}))

vi.mock('@/features/auth/useRole', () => ({ useRole: () => mockUseRole(mocks.role) }))
vi.mock('@/features/frota/hooks/useManutencao', () => ({
  useOficinas: () => ({ oficinas: mocks.oficinas, loading: false, error: null, reload: vi.fn() }),
  useAtualizarOficina: () => ({ atualizar: mocks.atualizar, loading: false }),
  useCriarOficina: () => ({ criar: mocks.criar, loading: false }),
}))
vi.mock('sonner', () => ({ toast: { success: mocks.sucesso, error: vi.fn() } }))

import { OficinasPage } from '@/features/frota/components/OficinasPage'

const lista: OficinaRow[] = [
  { id: 'p', nome: 'Oficina própria', interna: true, ativo: true },
  { id: 'a', nome: 'Auto Silva', interna: false, ativo: true },
  { id: 'b', nome: 'Bateria Messines', interna: false, ativo: false },
]

function abrir() {
  render(<MemoryRouter><OficinasPage /></MemoryRouter>)
}
const linha = (nome: string) => screen.getByText(nome).closest('li') as HTMLElement

describe('OficinasPage', () => {
  beforeEach(() => {
    mocks.role = 'mecanico'; mocks.oficinas = lista
    mocks.atualizar.mockClear(); mocks.criar.mockClear(); mocks.sucesso.mockClear()
  })
  afterEach(cleanup)

  it('lista as oficinas: a própria marcada e sem "Desativar"; a desativada marcada', () => {
    abrir()
    const propria = within(linha('Oficina própria'))
    expect(propria.getByText('Própria')).toBeTruthy()
    expect(propria.queryByRole('button', { name: /Desativar/ })).toBeNull()
    expect(within(linha('Bateria Messines')).getByText('Desativada')).toBeTruthy()
    expect(within(linha('Bateria Messines')).getByRole('button', { name: 'Reativar Bateria Messines' })).toBeTruthy()
  })

  it('renomear guarda o nome novo e mantém o estado', async () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Auto Silva' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Novo nome de Auto Silva' }), { target: { value: 'Auto Silva Lda' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(mocks.atualizar).toHaveBeenCalledWith({ id: 'a', nome: 'Auto Silva Lda', ativo: true }))
    await vi.waitFor(() => expect(mocks.sucesso).toHaveBeenCalledWith('Oficina guardada.'))
  })

  it('nome curto não chega a ser enviado', () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Auto Silva' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Novo nome de Auto Silva' }), { target: { value: ' x ' } })
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('desativar e reativar', async () => {
    abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Auto Silva' }))
    await vi.waitFor(() => expect(mocks.atualizar).toHaveBeenCalledWith({ id: 'a', nome: 'Auto Silva', ativo: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Reativar Bateria Messines' }))
    await vi.waitFor(() => expect(mocks.atualizar).toHaveBeenCalledWith({ id: 'b', nome: 'Bateria Messines', ativo: true }))
  })

  it('acrescentar uma oficina', async () => {
    abrir()
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da nova oficina' }), { target: { value: 'Pneus Norte' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await vi.waitFor(() => expect(mocks.criar).toHaveBeenCalledWith('Pneus Norte'))
  })

  it('quem não escreve na frota só consulta', () => {
    mocks.role = 'leitura'
    abrir()
    expect(screen.getByText('Auto Silva')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Renomear|Desativar|Adicionar/ })).toBeNull()
  })

  it('BD ainda sem a lista de oficinas: explica em vez de mostrar uma lista vazia', () => {
    mocks.oficinas = null
    abrir()
    expect(screen.getByText(/ainda não está disponível/i)).toBeTruthy()
  })
})
