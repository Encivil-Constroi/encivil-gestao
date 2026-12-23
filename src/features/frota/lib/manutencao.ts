import { formatarData } from '@/app/lib/prazoFrota'
import { hojeIso } from './frota'
import type { HistoricoManutencaoRow, MotivoOficina } from '../db'

// Valor do filtro/seleção para trabalhos avulsos (sem item do catálogo)
export const TIPO_OUTRO = '__outro'

export type FiltrosLocais = { tipo: string; texto: string }

export function semAcentos(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export type Periodo = { desde: string; ate: string }

export function periodoMes(hoje: Date = new Date()): Periodo {
  return periodoCustos('MES', hojeIso(hoje))
}

export function periodoAno(hoje: Date = new Date()): Periodo {
  return periodoCustos('ANO', hojeIso(hoje))
}

export type PeriodoCustos = 'MES' | 'MES_ANTERIOR' | 'ANO' | '12_MESES'

export const PERIODOS_CUSTOS: readonly { valor: PeriodoCustos; rotulo: string }[] = [
  { valor: 'MES', rotulo: 'Este mês' },
  { valor: 'MES_ANTERIOR', rotulo: 'Mês anterior' },
  { valor: 'ANO', rotulo: 'Este ano' },
  { valor: '12_MESES', rotulo: 'Últimos 12 meses' },
]

const pad2 = (n: number) => String(n).padStart(2, '0')
const diaIso = (ano: number, mes: number, dia: number) => `${ano}-${pad2(mes)}-${pad2(dia)}`
const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate()

// hoje = AAAA-MM-DD de Lisboa; contas só com datas de calendário (sem horas nem fuso)
export function periodoCustos(periodo: PeriodoCustos, hoje: string): Periodo {
  const [ano, mes, dia] = hoje.split('-').map(Number)
  switch (periodo) {
    case 'MES': return { desde: diaIso(ano, mes, 1), ate: hoje }
    case 'ANO': return { desde: diaIso(ano, 1, 1), ate: hoje }
    case 'MES_ANTERIOR': {
      const [a, m] = mes === 1 ? [ano - 1, 12] : [ano, mes - 1]
      return { desde: diaIso(a, m, 1), ate: diaIso(a, m, diasNoMes(a, m)) }
    }
    case '12_MESES': {
      const umAnoAntes = new Date(Date.UTC(ano - 1, mes - 1, Math.min(dia, diasNoMes(ano - 1, mes))))
      umAnoAntes.setUTCDate(umAnoAntes.getUTCDate() + 1)
      return { desde: umAnoAntes.toISOString().slice(0, 10), ate: hoje }
    }
  }
}

export function tituloManutencao(l: Pick<HistoricoManutencaoRow, 'item_rotulo' | 'descricao'>): string {
  return l.item_rotulo ?? l.descricao ?? 'Manutenção'
}

export function formatarLeitura(n: number | null | undefined, unidade: string): string {
  if (n == null) return '—'
  return `${Number(n).toLocaleString('pt-PT')} ${unidade === 'horas' ? 'h' : 'km'}`
}

// Filtros que o Postgres não faz: tipo (item do catálogo) e pesquisa livre
export function filtrarHistorico(linhas: HistoricoManutencaoRow[], { tipo, texto }: FiltrosLocais): HistoricoManutencaoRow[] {
  const termo = semAcentos(texto.trim())
  return linhas.filter(l => {
    if (tipo === TIPO_OUTRO && l.item_id !== null) return false
    if (tipo && tipo !== TIPO_OUTRO && l.item_id !== tipo) return false
    if (!termo) return true
    const palheiro = semAcentos([
      l.veiculo_nome, l.identificacao, l.item_rotulo, l.descricao, l.oficina, l.observacoes, l.registado_por, l.editado_por,
    ].filter(Boolean).join(' '))
    return palheiro.includes(termo)
  })
}

export type GrupoDia = { data: string; linhas: HistoricoManutencaoRow[]; custo: number }

// Custo de uma intervenção: serviço externo (fatura) + peças do armazém
export function custoLinha(l: { custo: number | null; custo_pecas?: number | null }): number {
  return Number(l.custo ?? 0) + Number(l.custo_pecas ?? 0)
}

export function temCusto(l: { custo: number | null; custo_pecas?: number | null }): boolean {
  return l.custo != null || Number(l.custo_pecas ?? 0) > 0
}

export function totalCusto(linhas: { custo: number | null; custo_pecas?: number | null }[]): number {
  return linhas.reduce((s, l) => s + custoLinha(l), 0)
}

export type ResumoCustos = { total: number; externo: number; pecas: number; intervencoes: number }

export function resumoCustos(
  linhas: { data: string; custo: number | null; custo_pecas?: number | null }[],
  periodo?: Periodo,
): ResumoCustos {
  const r: ResumoCustos = { total: 0, externo: 0, pecas: 0, intervencoes: 0 }
  for (const l of linhas) {
    if (periodo && (l.data < periodo.desde || l.data > periodo.ate)) continue
    r.externo += Number(l.custo ?? 0)
    r.pecas += Number(l.custo_pecas ?? 0)
    r.intervencoes++
  }
  r.total = r.externo + r.pecas
  return r
}

// O trabalho do mecânico fixo não tem custo: "—" ali pareceria um valor esquecido
export function rotuloSemCusto(l: { oficina_interna?: boolean }): string {
  return l.oficina_interna ? 'Sem custo (oficina própria)' : '—'
}

// Custo por km (ou hora) no período; null quando não há leituras ou a viatura não andou
export function custoPorUnidade(total: number, inicio: number | null, fim: number | null): number | null {
  if (inicio == null || fim == null || fim <= inicio) return null
  return total / (fim - inicio)
}

export const MOTIVOS_OFICINA: readonly { valor: MotivoOficina; rotulo: string }[] = [
  { valor: 'AVARIA', rotulo: 'Avaria' },
  { valor: 'REVISAO', rotulo: 'Revisão' },
  { valor: 'ACIDENTE', rotulo: 'Acidente' },
  { valor: 'OUTRO', rotulo: 'Outro' },
]

// Devolução "para oficina" e site antigo abrem a entrada sem motivo: o mecânico indica-o depois
export function rotuloMotivo(m: MotivoOficina | null): string {
  return MOTIVOS_OFICINA.find(x => x.valor === m)?.rotulo ?? 'Motivo por indicar'
}

export function textoHaDias(dias: number): string {
  if (dias <= 0) return 'entrou hoje'
  return dias === 1 ? 'há 1 dia' : `há ${dias} dias`
}

type ParagensParaExcel = {
  dias: number
  porViatura: { nome: string; identificacao: string | null; entradas: number; dias: number }[]
}

type CustosParaExcel = {
  total: number; intervencoes: number; semCusto: number
  externo: number | null; pecas: number | null; faturasViatura: number | null
  porViatura: { veiculoId?: string; nome: string; identificacao: string | null; total: number; intervencoes: number }[]
  porTipo: { itemId?: string | null; rotulo: string; total: number; intervencoes: number }[]
}

export function folhasCustosOficina(
  c: CustosParaExcel, p: Periodo, paragens?: ParagensParaExcel | null,
): { nome: string; linhas: Record<string, unknown>[] }[] {
  const resumo: { Indicador: string; Valor: unknown }[] = [
    { Indicador: 'Período', Valor: `${formatarData(p.desde)} a ${formatarData(p.ate)}` },
    { Indicador: 'Total (€)', Valor: c.total },
  ]
  if (c.externo != null && c.pecas != null) {
    resumo.push({ Indicador: 'Serviços externos (€)', Valor: c.externo }, { Indicador: 'Peças do armazém (€)', Valor: c.pecas })
  }
  resumo.push({ Indicador: 'Intervenções', Valor: c.intervencoes }, { Indicador: 'Sem custo indicado', Valor: c.semCusto })
  if (c.faturasViatura != null) resumo.push({ Indicador: 'Faturas classificadas para viaturas (€)', Valor: c.faturasViatura })
  if (paragens) resumo.push({ Indicador: 'Dias na oficina', Valor: paragens.dias })
  const folhas: { nome: string; linhas: Record<string, unknown>[] }[] = [
    { nome: 'Resumo', linhas: resumo },
    { nome: 'Por viatura', linhas: c.porViatura.map(v => ({
      'Matrícula': v.identificacao ?? '', 'Viatura/Máquina': v.nome, 'Intervenções': v.intervencoes, 'Custo (€)': v.total,
    })) },
    { nome: 'Por tipo', linhas: c.porTipo.map(t => ({ 'Tipo de intervenção': t.rotulo, 'Intervenções': t.intervencoes, 'Custo (€)': t.total })) },
  ]
  if (paragens) {
    folhas.push({ nome: 'Dias na oficina', linhas: paragens.porViatura.map(v => ({
      'Matrícula': v.identificacao ?? '', 'Viatura/Máquina': v.nome, 'Entradas': v.entradas, 'Dias na oficina': v.dias,
    })) })
  }
  return folhas
}

// Dias do mais recente para o mais antigo; dentro do dia, a ordem recebida (mais recente primeiro)
export function agruparPorDia(linhas: HistoricoManutencaoRow[]): GrupoDia[] {
  const mapa = new Map<string, HistoricoManutencaoRow[]>()
  for (const l of linhas) mapa.set(l.data, [...(mapa.get(l.data) ?? []), l])
  return [...mapa.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([data, ls]) => ({ data, linhas: ls, custo: totalCusto(ls) }))
}

export function nomeDoDia(dataIso: string): string {
  const [a, m, d] = dataIso.split('-').map(Number)
  return new Date(a, m - 1, d).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatarDataHora(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('pt-PT')} às ${d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`
}

export function linhasExportacao(linhas: HistoricoManutencaoRow[]): Record<string, unknown>[] {
  return linhas.map(l => ({
    'Data': formatarData(l.data),
    'Viatura/Máquina': l.veiculo_nome,
    'Matrícula': l.identificacao ?? '',
    'Tipo': l.item_rotulo ?? 'Outro',
    'Descrição': l.descricao ?? '',
    'Km/Horas': l.km_na_altura ?? '',
    'Unidade': l.unidade_contador === 'horas' ? 'h' : 'km',
    'Serviço externo (€)': l.custo ?? '',
    'Peças do armazém (€)': l.custo_pecas ? Number(l.custo_pecas) : '',
    'Total (€)': temCusto(l) ? custoLinha(l) : l.oficina_interna ? 0 : '',
    'Oficina': l.oficina ?? '',
    'Nº da fatura': l.fatura_numero ?? '',
    'Observações': l.observacoes ?? '',
    'Registado por': l.registado_por,
    'Registado em': formatarDataHora(l.registado_em),
    'Editado por': l.editado_por ?? '',
    'Editado em': l.editado_em ? formatarDataHora(l.editado_em) : '',
  }))
}

export type Diferenca = { campo: string; antes: string; depois: string }

const CAMPOS: { chave: string; rotulo: string }[] = [
  { chave: 'item_id', rotulo: 'Tipo' },
  { chave: 'descricao', rotulo: 'Descrição' },
  { chave: 'data', rotulo: 'Data' },
  { chave: 'km_na_altura', rotulo: 'Km/Horas' },
  { chave: 'custo', rotulo: 'Custo (€)' },
  { chave: 'oficina', rotulo: 'Oficina' },
  { chave: 'observacoes', rotulo: 'Observações' },
  { chave: 'fatura_numero', rotulo: 'Nº da fatura' },
  { chave: 'fatura_foto_path', rotulo: 'Foto da fatura' },
]

// O que mudou numa correção (antes → depois), só nos campos editáveis
export function diferencas(
  antes: Record<string, unknown>, depois: Record<string, unknown>, rotuloItem: (id: string) => string,
): Diferenca[] {
  const texto = (chave: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') return '—'
    if (chave === 'item_id') return rotuloItem(String(v))
    if (chave === 'data') return formatarData(String(v))
    if (chave === 'fatura_foto_path') return 'com foto'
    return String(v)
  }
  return CAMPOS
    .filter(c => String(antes[c.chave] ?? '') !== String(depois[c.chave] ?? ''))
    .map(c => ({ campo: c.rotulo, antes: texto(c.chave, antes[c.chave]), depois: texto(c.chave, depois[c.chave]) }))
}
