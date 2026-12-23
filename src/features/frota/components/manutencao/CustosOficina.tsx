import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Download, Euro } from 'lucide-react'
import { toast } from 'sonner'
import { FiltroChips } from '@/app/components/FiltroChips'
import { exportarXlsxMultiFolha } from '@/app/lib/exportXlsx'
import { formatarData } from '@/app/lib/prazoFrota'
import { useCustosOficina, useParagensOficina } from '../../hooks/useManutencao'
import { hojeIso } from '../../lib/frota'
import { PERIODOS_CUSTOS, folhasCustosOficina, periodoCustos, rotuloMotivo, type PeriodoCustos } from '../../lib/manutencao'
import { Seccao, Vazio, botaoSecundario, formatarEuros } from '../ui'

const LIMITE_LINHAS = 5

type Linha = { chave: string; rotulo: string; detalhe?: string; total: number; intervencoes: number; para?: string }

function ListaCustos({ titulo, linhas, maximo }: { titulo: string; linhas: Linha[]; maximo: number }) {
  const resto = linhas.length - LIMITE_LINHAS
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-muted-foreground">{titulo}</h3>
      <ul aria-label={titulo} className="space-y-2">
        {linhas.slice(0, LIMITE_LINHAS).map(l => {
          const conteudo = (
            <>
              <span className="flex items-baseline gap-2 text-sm">
                <span className="flex-1 min-w-0 truncate">
                  <strong>{l.rotulo}</strong>
                  {l.detalhe && <span className="text-muted-foreground"> {l.detalhe}</span>}
                </span>
                <span className="tabular-nums font-medium shrink-0">{formatarEuros(l.total)}</span>
                {l.para && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 self-center" aria-hidden="true" />}
              </span>
              <span className="flex items-center gap-2 mt-1">
                <span className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                  <span className="block h-full rounded-full bg-chart-1" style={{ width: `${maximo > 0 ? Math.max((l.total / maximo) * 100, 2) : 0}%` }} />
                </span>
                <span className="text-xs text-muted-foreground tabular-nums w-24 text-right">
                  {l.intervencoes} {l.intervencoes === 1 ? 'intervenção' : 'intervenções'}
                </span>
              </span>
            </>
          )
          return (
            <li key={l.chave}>
              {l.para ? <Link to={l.para} className="block hover:text-primary">{conteudo}</Link> : conteudo}
            </li>
          )
        })}
      </ul>
      {resto > 0 && <p className="text-xs text-muted-foreground">e mais {resto}</p>}
    </div>
  )
}

export function CustosOficina() {
  const [periodo, setPeriodo] = useState<PeriodoCustos>('MES')
  const intervalo = useMemo(() => periodoCustos(periodo, hojeIso()), [periodo])
  const { custos, loading, error, reload } = useCustosOficina(intervalo)
  const [aExportar, setAExportar] = useState(false)
  // null = BD sem as entradas na oficina: a linha dos dias parados não aparece
  const { paragens } = useParagensOficina(intervalo)

  // BD ainda sem a função (migration por aplicar): o bloco simplesmente não existe
  if (custos === null) return null

  const exportar = async () => {
    if (!custos) return
    setAExportar(true)
    try {
      await exportarXlsxMultiFolha(folhasCustosOficina(custos, intervalo, paragens), `custos_oficina_${intervalo.desde}_${intervalo.ate}`)
    } catch {
      toast.error('Não foi possível exportar o Excel.')
    } finally {
      setAExportar(false)
    }
  }

  const porViatura: Linha[] = (custos?.porViatura ?? []).map(v => ({
    chave: v.veiculoId, rotulo: v.identificacao ?? v.nome, detalhe: v.identificacao ? v.nome : undefined,
    total: v.total, intervencoes: v.intervencoes, para: `/frota/viatura/${v.veiculoId}`,
  }))
  const porTipo: Linha[] = (custos?.porTipo ?? []).map(t => ({
    chave: t.itemId ?? 'outros', rotulo: t.rotulo, total: t.total, intervencoes: t.intervencoes,
  }))

  return (
    <Seccao titulo="Custos da oficina" icone={<Euro className="w-4 h-4 text-primary" aria-hidden="true" />}
      acao={<Link to="/frota/manutencao" className="text-sm text-primary font-medium max-md:inline-flex max-md:items-center max-md:min-h-10 max-md:-my-2.5 max-md:px-2 max-md:-mx-2">Ver histórico</Link>}>
      <FiltroChips opcoes={PERIODOS_CUSTOS} valor={periodo} onChange={setPeriodo} ariaLabel="Período dos custos" />

      {error && !custos ? (
        <div className="py-2 space-y-2">
          <p className="text-sm text-destructive">{error}</p>
          <button type="button" onClick={reload} className={botaoSecundario}>Tentar de novo</button>
        </div>
      ) : !custos ? (
        <p className="text-sm text-muted-foreground py-2">{loading ? 'A carregar…' : ''}</p>
      ) : (
        <>
          <div>
            <p data-testid="custos-total" className="text-3xl font-bold tabular-nums">{formatarEuros(custos.total)}</p>
            <p className="text-sm text-muted-foreground">
              {custos.intervencoes} {custos.intervencoes === 1 ? 'intervenção' : 'intervenções'} · {formatarData(intervalo.desde)} a {formatarData(intervalo.ate)}
            </p>
            {custos.externo != null && custos.pecas != null && custos.intervencoes > 0 && (
              <p className="text-sm text-muted-foreground" data-testid="custos-divisao">
                Serviços externos {formatarEuros(custos.externo)} · Peças do armazém {formatarEuros(custos.pecas)}
              </p>
            )}
            {custos.faturasViatura != null && custos.faturasViatura > 0 && (
              <p className="text-xs text-muted-foreground mt-1" data-testid="custos-faturas">
                Para conferir: {formatarEuros(custos.faturasViatura)} em faturas classificadas para viaturas no mesmo período.
              </p>
            )}
            {paragens && paragens.entradas > 0 && (
              <p className="text-sm text-muted-foreground" data-testid="custos-paragens">
                <strong className="text-foreground">{paragens.dias} {paragens.dias === 1 ? 'dia' : 'dias'} de viaturas na oficina</strong>
                {' '}({paragens.entradas} {paragens.entradas === 1 ? 'entrada' : 'entradas'}
                {paragens.porMotivo.length > 0 && `: ${paragens.porMotivo.map(m => `${rotuloMotivo(m.motivo).toLowerCase()} ${m.dias}`).join(' · ')}`})
                {paragens.porViatura[0] && <> · mais parada: {paragens.porViatura[0].identificacao ?? paragens.porViatura[0].nome} ({paragens.porViatura[0].dias} {paragens.porViatura[0].dias === 1 ? 'dia' : 'dias'})</>}
              </p>
            )}
            {custos.semCusto > 0 && (
              <p className="text-xs text-warning mt-1">
                {custos.semCusto} sem custo indicado: o total real pode ser maior.
              </p>
            )}
          </div>
          {custos.intervencoes === 0 ? <Vazio>Sem manutenções neste período.</Vazio> : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ListaCustos titulo="Custo por viatura" linhas={porViatura} maximo={porViatura[0]?.total ?? 0} />
                <ListaCustos titulo="Custo por tipo de intervenção" linhas={porTipo} maximo={porTipo[0]?.total ?? 0} />
              </div>
              <button type="button" onClick={exportar} disabled={aExportar} className={botaoSecundario}>
                <Download className="w-4 h-4" aria-hidden="true" /> Exportar Excel
              </button>
            </>
          )}
        </>
      )}
    </Seccao>
  )
}
