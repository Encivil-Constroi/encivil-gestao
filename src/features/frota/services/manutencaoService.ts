import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/integrations/supabase/client'
import {
  frotaDb,
  type HistoricoManutencaoRow, type ManutencaoRow, type OficinaRow, type PecaDisponivelRow, type VeiculoItemRow, type ChecklistRow,
  type VeiculoFrotaRow, type LinhaTempoRow, type FrotaDatabase, type MotivoOficina, type OficinaEmCursoRow,
} from '../db'
import { resumoCustos } from '../lib/manutencao'

export type EdicaoRow = {
  id: string
  manutencao_id: string
  antes: Record<string, unknown>
  depois: Record<string, unknown>
  editado_por: string | null
  editado_em: string
}

// A tabela das correções ainda não está em db.ts (partilhado): declarada aqui
type EdicoesDb = {
  __InternalSupabase: FrotaDatabase['__InternalSupabase']
  public: {
    Tables: { veiculo_manutencao_edicoes: { Row: EdicaoRow; Insert: never; Update: never; Relationships: [] } }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
const edicoesDb = supabase as unknown as SupabaseClient<EdicoesDb>

export const LIMITE_HISTORICO = 2000

// Site publicado antes da migration 20261221090000: sem a função, o bloco de custos não aparece
const RPC_INEXISTENTE = new Set(['PGRST202', '42883'])

export type CustosOficina = {
  total: number
  intervencoes: number
  semCusto: number
  // null numa BD sem a reforma da oficina (20261221120000)
  externo: number | null
  pecas: number | null
  faturasViatura: number | null
  porViatura: { veiculoId: string; nome: string; identificacao: string | null; total: number; intervencoes: number }[]
  porTipo: { itemId: string | null; rotulo: string; total: number; intervencoes: number }[]
}

export async function custosOficina(p: { desde: string; ate: string }): Promise<CustosOficina | null> {
  const { data, error } = await frotaDb.rpc('frota_custos_oficina', { p_desde: p.desde, p_ate: p.ate })
  if (error) {
    if (error.code && RPC_INEXISTENTE.has(error.code)) return null
    throw error
  }
  return {
    total: Number(data.total),
    intervencoes: data.intervencoes,
    semCusto: data.sem_custo,
    externo: data.externo != null ? Number(data.externo) : null,
    pecas: data.pecas != null ? Number(data.pecas) : null,
    faturasViatura: data.faturas_viatura != null ? Number(data.faturas_viatura) : null,
    porViatura: data.por_viatura.map(v => ({
      veiculoId: v.veiculo_id, nome: v.nome, identificacao: v.identificacao, total: Number(v.total), intervencoes: v.intervencoes,
    })),
    porTipo: data.por_tipo.map(t => ({ itemId: t.item_id, rotulo: t.rotulo, total: Number(t.total), intervencoes: t.intervencoes })),
  }
}

export type FaturaViatura = { faturaId: string; fornecedor: string; numero: string | null; data: string; total: number }

export type CustoViatura = {
  oficinaExterno: number
  oficinaPecas: number
  intervencoes: number
  // null numa BD sem 20261222090000: a ficha mostra só a oficina, como antes
  combustivel: number | null
  litros: number | null
  abastecimentos: number | null
  leituraInicio: number | null
  leituraFim: number | null
  unidade: string | null
  faturas: FaturaViatura[]
}

export async function custoViatura(veiculoId: string, p: { desde: string; ate: string }): Promise<CustoViatura> {
  const { data, error } = await frotaDb.rpc('frota_custo_viatura', { p_veiculo_id: veiculoId, p_desde: p.desde, p_ate: p.ate })
  if (error) {
    if (!(error.code && RPC_INEXISTENTE.has(error.code))) throw error
    const r = resumoCustos(await listarHistorico({ veiculoId, desde: p.desde, ate: p.ate }))
    return {
      oficinaExterno: r.externo, oficinaPecas: r.pecas, intervencoes: r.intervencoes,
      combustivel: null, litros: null, abastecimentos: null, leituraInicio: null, leituraFim: null, unidade: null, faturas: [],
    }
  }
  const num = (v: number | string | null) => (v == null ? null : Number(v))
  return {
    oficinaExterno: Number(data.oficina_externo),
    oficinaPecas: Number(data.oficina_pecas),
    intervencoes: data.intervencoes,
    combustivel: Number(data.combustivel),
    litros: Number(data.litros),
    abastecimentos: data.abastecimentos,
    leituraInicio: num(data.leitura_inicio),
    leituraFim: num(data.leitura_fim),
    unidade: data.unidade,
    faturas: data.faturas.map(f => ({ faturaId: f.fatura_id, fornecedor: f.fornecedor, numero: f.numero, data: f.data, total: Number(f.total) })),
  }
}

export async function listarHistorico(f: { veiculoId: string | null; desde: string | null; ate: string | null }): Promise<HistoricoManutencaoRow[]> {
  const { data, error } = await frotaDb.rpc('frota_historico_manutencoes', {
    p_veiculo_id: f.veiculoId, p_desde: f.desde || null, p_ate: f.ate || null, p_limite: LIMITE_HISTORICO,
  })
  if (error) throw error
  return data ?? []
}

export type EdicaoComAutor = EdicaoRow & { editado_por_nome: string }

export type DiaDaViatura = { manutencoes: HistoricoManutencaoRow[]; edicoes: EdicaoComAutor[] }

const mesmoInstante = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime()

// Os perfis só são legíveis por cada um: o nome de quem corrigiu vem da linha do tempo (SECURITY DEFINER)
async function autoresDasEdicoes(veiculoId: string, edicoes: EdicaoRow[]): Promise<EdicaoComAutor[]> {
  if (edicoes.length === 0) return []
  const { data, error } = await frotaDb.rpc('frota_linha_tempo', { p_veiculo_id: veiculoId, p_limite: 1000 })
  if (error) throw error
  const eventos: LinhaTempoRow[] = (data ?? []).filter(e => e.tipo === 'EDICAO')
  return edicoes.map(e => ({
    ...e,
    editado_por_nome: eventos.find(ev => ev.ref_id === e.manutencao_id && mesmoInstante(ev.quando, e.editado_em))?.utilizador ?? 'Utilizador',
  }))
}

export async function listarEdicoes(manutencaoIds: string[], veiculoId: string): Promise<EdicaoComAutor[]> {
  if (manutencaoIds.length === 0) return []
  const { data, error } = await edicoesDb.from('veiculo_manutencao_edicoes')
    .select('id, manutencao_id, antes, depois, editado_por, editado_em')
    .in('manutencao_id', manutencaoIds).order('editado_em', { ascending: false })
  if (error) throw error
  return autoresDasEdicoes(veiculoId, data ?? [])
}

// Tudo o que foi feito a uma viatura num dia, com as correções de cada intervenção
export async function carregarDia(veiculoId: string, data: string): Promise<DiaDaViatura> {
  const manutencoes = await listarHistorico({ veiculoId, desde: data, ate: data })
  const edicoes = await listarEdicoes(manutencoes.filter(m => m.editado_em).map(m => m.id), veiculoId)
  return { manutencoes, edicoes }
}

// '*': as colunas da oficina/fatura só existem depois de 20261221120000 e o site sai antes da migration
const SELECT_MANUTENCAO = '*'

export type ManutencaoParaEditar = { manutencao: ManutencaoRow; edicoes: EdicaoComAutor[] }

export async function carregarManutencao(id: string): Promise<ManutencaoParaEditar> {
  const { data, error } = await frotaDb.from('veiculo_manutencoes').select(SELECT_MANUTENCAO).eq('id', id).single()
  if (error) throw error
  return { manutencao: data, edicoes: await listarEdicoes([id], data.veiculo_id) }
}

export type ContextoViatura = {
  viatura: Pick<VeiculoFrotaRow, 'id' | 'nome' | 'marca' | 'modelo' | 'identificacao' | 'tipo' | 'unidade_contador'
    | 'data_ultima_revisao' | 'km_ultima_revisao'>
  kmAtual: number | null
  itens: VeiculoItemRow[]
}

// Última revisão e leitura atual: o ponto de partida do mecânico antes de gravar
export async function carregarContextoViatura(veiculoId: string): Promise<ContextoViatura> {
  const [v, km, itens] = await Promise.all([
    frotaDb.from('comb_veiculos')
      .select('id, nome, marca, modelo, identificacao, tipo, unidade_contador, data_ultima_revisao, km_ultima_revisao')
      .eq('id', veiculoId).single(),
    frotaDb.rpc('km_atual_veiculo', { p_veiculo_id: veiculoId }),
    frotaDb.from('frota_veiculo_itens')
      .select('id, veiculo_id, item_id, ativo, intervalo_km, intervalo_meses, proxima_km, proxima_data, ultima_km, ultima_data, atualizado_por, atualizado_em')
      .eq('veiculo_id', veiculoId),
  ])
  for (const r of [v, km, itens]) if (r.error) throw r.error
  return { viatura: v.data!, kmAtual: km.data ?? null, itens: itens.data ?? [] }
}

export async function editarManutencao(a: {
  id: string; itemId: string | null; descricao: string | null; data: string
  km: number | null; custo: number | null; oficina: string | null; observacoes: string | null
}): Promise<true> {
  const { error } = await frotaDb.rpc('editar_manutencao', {
    p_id: a.id, p_item_id: a.itemId, p_descricao: a.descricao, p_data: a.data,
    p_km: a.km, p_custo: a.custo, p_oficina: a.oficina, p_observacoes: a.observacoes,
  })
  if (error) throw error
  return true
}

// ── Reforma da oficina (20261221120000) ─────────────────────────────────────

const SEM_TABELA = new Set(['42P01', 'PGRST205'])

// null = BD ainda sem a reforma: o formulário fica como antes (oficina em texto livre)
export async function listarOficinas(): Promise<OficinaRow[] | null> {
  const { data, error } = await frotaDb.from('frota_oficinas').select('id, nome, interna, ativo')
    .order('interna', { ascending: false }).order('nome').order('id')
  if (error) {
    if (error.code && SEM_TABELA.has(error.code)) return null
    throw error
  }
  return data ?? []
}

export async function criarOficina(nome: string): Promise<OficinaRow> {
  const { data, error } = await frotaDb.from('frota_oficinas').insert({ nome: nome.trim() })
    .select('id, nome, interna, ativo').single()
  if (error) {
    if (error.code === '23505') throw new Error('Já existe uma oficina com esse nome.')
    throw error
  }
  return data
}

// Renomear/desativar só pela função (a oficina própria não se desativa)
export async function atualizarOficina(a: { id: string; nome: string; ativo: boolean }): Promise<OficinaRow> {
  const { data, error } = await frotaDb.rpc('frota_atualizar_oficina', { p_id: a.id, p_nome: a.nome.trim(), p_ativo: a.ativo })
  if (error) {
    if (error.code === '23505') throw new Error('Já existe uma oficina com esse nome.')
    if (error.code && RPC_INEXISTENTE.has(error.code)) throw new Error('Ainda não é possível alterar oficinas: falta atualizar a base de dados.')
    throw error
  }
  return data
}

export async function listarPecasDisponiveis(): Promise<PecaDisponivelRow[]> {
  const { data, error } = await frotaDb.rpc('frota_pecas_disponiveis')
  if (error) throw error
  return (data ?? []).map(p => ({ ...p, stock_atual: Number(p.stock_atual), custo_unitario: Number(p.custo_unitario) }))
}

export type LinhaPassagem = { itemId: string | null; descricao: string | null; custo: number | null; atualiza: boolean; proximaData: string | null }

// Uma passagem pela oficina numa só transação: trabalhos, oficina, fatura e peças do armazém
export async function registarPassagem(a: {
  veiculoId: string; data: string; km: number | null; oficinaId: string | null
  faturaNumero: string | null; faturaFotoPath: string | null; observacoes: string | null
  linhas: LinhaPassagem[]; pecas: { produtoId: string; quantidade: number }[]
}): Promise<string[]> {
  const { data, error } = await frotaDb.rpc('frota_registar_passagem', {
    p_veiculo_id: a.veiculoId, p_data: a.data, p_km: a.km, p_oficina_id: a.oficinaId,
    p_fatura_numero: a.faturaNumero, p_fatura_foto_path: a.faturaFotoPath, p_observacoes: a.observacoes,
    p_linhas: a.linhas.map(l => ({ item_id: l.itemId, descricao: l.descricao, custo: l.custo, atualiza: l.atualiza, proxima_data: l.proximaData })),
    p_pecas: a.pecas.map(p => ({ produto_id: p.produtoId, quantidade: p.quantidade })),
  })
  if (error) throw error
  return data.ids
}

export async function editarOficinaFatura(a: {
  id: string; oficinaId: string | null; faturaNumero: string | null; faturaFotoPath: string | null
}): Promise<true> {
  const { error } = await frotaDb.rpc('frota_editar_oficina_fatura', {
    p_id: a.id, p_oficina_id: a.oficinaId, p_fatura_numero: a.faturaNumero, p_fatura_foto_path: a.faturaFotoPath,
  })
  if (error) throw error
  return true
}

// ── Entradas e saídas da oficina (20261223090000) ──────────────────────────
export type EntradaOficina = {
  id: string; veiculoId: string; entrada: string; motivo: MotivoOficina | null; nota: string | null
  obraId: string | null; obraNome: string | null; trabalhos: number; dias: number
}

const paraEntrada = (r: OficinaEmCursoRow): EntradaOficina => ({
  id: r.id, veiculoId: r.veiculo_id, entrada: r.entrada, motivo: r.motivo, nota: r.nota,
  obraId: r.obra_id, obraNome: r.obra_nome, trabalhos: r.trabalhos, dias: r.dias,
})

// null numa BD sem a migration: o separador mostra a oficina como antes
export async function listarOficinaEmCurso(): Promise<EntradaOficina[] | null> {
  const { data, error } = await frotaDb.rpc('frota_oficina_em_curso')
  if (error) {
    if (error.code && RPC_INEXISTENTE.has(error.code)) return null
    throw error
  }
  return (data ?? []).map(paraEntrada)
}

export async function entrarOficina(a: { veiculoId: string; motivo: MotivoOficina; nota: string | null }): Promise<true> {
  const { error } = await frotaDb.rpc('frota_entrar_oficina', { p_veiculo_id: a.veiculoId, p_motivo: a.motivo, p_nota: a.nota })
  if (error) {
    if (!(error.code && RPC_INEXISTENTE.has(error.code))) throw error
    return definirEstadoViatura(a.veiculoId, 'OFICINA')
  }
  return true
}

export async function atualizarEntradaOficina(a: { id: string; motivo: MotivoOficina; nota: string | null }): Promise<true> {
  const { error } = await frotaDb.rpc('frota_atualizar_entrada_oficina', { p_id: a.id, p_motivo: a.motivo, p_nota: a.nota })
  if (error) throw error
  return true
}

export type ParagensOficina = {
  dias: number
  entradas: number
  porViatura: { veiculoId: string; nome: string; identificacao: string | null; entradas: number; dias: number }[]
  porMotivo: { motivo: MotivoOficina | null; entradas: number; dias: number }[]
}

export async function paragensOficina(p: { desde: string; ate: string; veiculoId?: string | null }): Promise<ParagensOficina | null> {
  const { data, error } = await frotaDb.rpc('frota_paragens_oficina', { p_desde: p.desde, p_ate: p.ate, p_veiculo_id: p.veiculoId ?? null })
  if (error) {
    if (error.code && RPC_INEXISTENTE.has(error.code)) return null
    throw error
  }
  return {
    dias: data.dias,
    entradas: data.entradas,
    porViatura: data.por_viatura.map(v => ({ veiculoId: v.veiculo_id, nome: v.nome, identificacao: v.identificacao, entradas: v.entradas, dias: v.dias })),
    porMotivo: data.por_motivo,
  }
}

export async function definirEstadoViatura(veiculoId: string, estado: 'LIVRE' | 'OFICINA'): Promise<true> {
  const { error } = await frotaDb.rpc('definir_estado_viatura', { p_veiculo_id: veiculoId, p_estado: estado })
  if (error) throw error
  return true
}

const SELECT_CHECKLIST = 'id, veiculo_id, data, km_na_altura, itens, estado_geral, observacoes, foto_keys, condutor_id, criado_por, criado_em'

export async function listarChecklistsRecentes(limite = 40): Promise<ChecklistRow[]> {
  const { data, error } = await frotaDb.from('veiculo_checklists').select(SELECT_CHECKLIST)
    .order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(limite)
  if (error) throw error
  return data ?? []
}
