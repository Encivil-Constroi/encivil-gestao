import { useAsync } from '@/app/lib/useAsync'
import { useMutation } from '@/app/lib/useMutation'
import { registarManutencao } from '../services/frotaService'
import {
  listarHistorico, carregarDia, carregarManutencao, carregarContextoViatura, editarManutencao,
  definirEstadoViatura, listarChecklistsRecentes, custosOficina,
  listarOficinas, criarOficina, atualizarOficina, custoViatura, listarPecasDisponiveis, registarPassagem, editarOficinaFatura,
  listarOficinaEmCurso, entrarOficina, atualizarEntradaOficina, paragensOficina,
} from '../services/manutencaoService'

const INVALIDA_FROTA = ['frota-*', 'alertas-*']

// Registar ou corrigir uma manutenção invalida 'frota-*', o que inclui estes totais
export function useCustosOficina(p: { desde: string; ate: string }) {
  const { data, loading, error, reload } = useAsync(() => custosOficina(p), [p.desde, p.ate],
    { cacheKey: `frota-custos-oficina-${p.desde}-${p.ate}`, cacheTtl: 30_000,
      errorMsg: 'Não foi possível carregar os custos da oficina' })
  // undefined = a carregar; null = BD ainda sem a função
  return { custos: data, loading, error, reload }
}

export function useCustoViatura(veiculoId: string, p: { desde: string; ate: string }) {
  const { data, loading, error, reload } = useAsync(() => custoViatura(veiculoId, p), [veiculoId, p.desde, p.ate],
    { cacheKey: `frota-custo-viatura-${veiculoId}-${p.desde}-${p.ate}`, cacheTtl: 30_000,
      errorMsg: 'Não foi possível carregar os custos da viatura' })
  return { custo: data, loading, error, reload }
}

// Entradas e saídas da oficina: undefined = a carregar; null = BD ainda sem a migration
export function useOficinaEmCurso() {
  const { data, loading, error, reload } = useAsync(listarOficinaEmCurso, [],
    { cacheKey: 'frota-oficina-em-curso', cacheTtl: 15_000, errorMsg: 'Não foi possível carregar as entradas na oficina' })
  return { entradas: data, loading, error, reload }
}

export function useParagensOficina(p: { desde: string; ate: string; veiculoId?: string | null }) {
  const { data, loading, error } = useAsync(() => paragensOficina(p), [p.desde, p.ate, p.veiculoId ?? ''],
    { cacheKey: `frota-oficina-paragens-${p.veiculoId ?? 'todas'}-${p.desde}-${p.ate}`, cacheTtl: 30_000,
      errorMsg: 'Não foi possível carregar os dias na oficina' })
  return { paragens: data, loading, error }
}

export function useEntrarOficina() {
  const { mutate, loading } = useMutation(entrarOficina, 'Erro ao pôr na oficina', { invalidates: INVALIDA_FROTA })
  return { entrar: async (a: Parameters<typeof entrarOficina>[0]) => (await mutate(a)) === true, loading }
}

export function useAtualizarEntradaOficina() {
  const { mutate, loading } = useMutation(atualizarEntradaOficina, 'Erro ao guardar o motivo', { invalidates: INVALIDA_FROTA })
  return { atualizar: async (a: Parameters<typeof atualizarEntradaOficina>[0]) => (await mutate(a)) === true, loading }
}

export function useHistoricoManutencoes(f: { veiculoId: string | null; desde: string; ate: string }) {
  const { data, loading, error, reload } = useAsync(
    () => listarHistorico({ veiculoId: f.veiculoId, desde: f.desde, ate: f.ate }), [f.veiculoId, f.desde, f.ate],
    { cacheKey: `frota-historico-${f.veiculoId ?? 'todas'}-${f.desde}-${f.ate}`, cacheTtl: 15_000,
      errorMsg: 'Não foi possível carregar o histórico de manutenções' })
  return { linhas: data ?? [], loading, error, reload }
}

export function useDiaDaViatura(veiculoId: string, data: string) {
  const r = useAsync(() => carregarDia(veiculoId, data), [veiculoId, data],
    { errorMsg: 'Não foi possível carregar o detalhe do dia' })
  return { dia: r.data, loading: r.loading, error: r.error }
}

export function useManutencaoParaEditar(id?: string) {
  const r = useAsync(() => carregarManutencao(id!), [id],
    { enabled: !!id, errorMsg: 'Manutenção não encontrada' })
  return { dados: r.data, loading: r.loading, error: r.error }
}

export function useContextoViatura(veiculoId?: string) {
  const r = useAsync(() => carregarContextoViatura(veiculoId!), [veiculoId],
    { enabled: !!veiculoId, errorMsg: 'Não foi possível carregar a viatura' })
  return { contexto: r.data, loading: r.loading, error: r.error }
}

export function useChecklistsRecentes() {
  const r = useAsync(listarChecklistsRecentes, [],
    { cacheKey: 'frota-checklists-recentes', cacheTtl: 30_000, errorMsg: 'Não foi possível carregar os checklists' })
  return { checklists: r.data ?? [], loading: r.loading, error: r.error }
}

export function useGravarManutencao() {
  const criador = useMutation(registarManutencao, 'Erro ao registar a manutenção', { invalidates: INVALIDA_FROTA })
  const atualizador = useMutation(editarManutencao, 'Erro ao guardar a correção', { invalidates: INVALIDA_FROTA })
  return {
    registar: criador.mutate, editar: atualizador.mutate,
    loading: criador.loading || atualizador.loading,
  }
}

// oficinas === undefined: a carregar; null: BD sem a reforma da oficina (formulário antigo)
export function useOficinas() {
  const { data, loading, error, reload } = useAsync(listarOficinas, [],
    { cacheKey: 'frota-oficinas', cacheTtl: 60_000, errorMsg: 'Não foi possível carregar as oficinas' })
  return { oficinas: data, loading, error, reload }
}

export function useCriarOficina() {
  const { mutate: criar, loading } = useMutation(criarOficina, 'Erro ao criar a oficina', { invalidates: ['frota-oficinas'] })
  return { criar, loading }
}

// O nome da oficina aparece no histórico e nos custos: invalida tudo da frota
export function useAtualizarOficina() {
  const { mutate: atualizar, loading } = useMutation(atualizarOficina, 'Erro ao guardar a oficina', { invalidates: ['frota-*'] })
  return { atualizar, loading }
}

export function usePecasDisponiveis(ativo: boolean) {
  const { data, loading, error } = useAsync(listarPecasDisponiveis, [],
    { enabled: ativo, cacheKey: 'frota-pecas-disponiveis', cacheTtl: 30_000, errorMsg: 'Não foi possível carregar os artigos do armazém' })
  return { pecas: data ?? [], loading, error }
}

// As peças mexem no stock: invalida também as listas do armazém
export function useRegistarPassagem() {
  const { mutate: registar, loading } = useMutation(registarPassagem, 'Erro ao registar a manutenção',
    { invalidates: [...INVALIDA_FROTA, 'armazem-*'] })
  return { registar, loading }
}

export function useEditarOficinaFatura() {
  const { mutate: editar, loading } = useMutation(editarOficinaFatura, 'Erro ao guardar a oficina e a fatura', { invalidates: INVALIDA_FROTA })
  return { editar, loading }
}

export function useDefinirEstadoViatura() {
  const { mutate, loading } = useMutation(
    async (veiculoId: string, estado: 'LIVRE' | 'OFICINA'): Promise<true> => definirEstadoViatura(veiculoId, estado),
    'Erro ao mudar o estado da viatura', { invalidates: INVALIDA_FROTA },
  )
  const definir = async (veiculoId: string, estado: 'LIVRE' | 'OFICINA') => (await mutate(veiculoId, estado)) === true
  return { definir, loading }
}
