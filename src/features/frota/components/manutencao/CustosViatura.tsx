import { useMemo } from 'react'
import { Link } from 'react-router'
import { Euro } from 'lucide-react'
import { formatarData } from '@/app/lib/prazoFrota'
import { useCustoViatura, useParagensOficina } from '../../hooks/useManutencao'
import { hojeIso } from '../../lib/frota'
import { custoPorUnidade, periodoCustos } from '../../lib/manutencao'
import { textoLeitura } from '../../lib/viaturas'
import { Seccao, Vazio, formatarEuros } from '../ui'

const LIMITE_FATURAS = 5

function eurosPorUnidade(n: number, unidade: string | null): string {
  const valor = n.toLocaleString('pt-PT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 3 })
  return `${valor}/${unidade === 'horas' ? 'h' : 'km'}`
}

function Linha({ rotulo, testid, children }: { rotulo: string; testid?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0" data-testid={testid}>
      <dt className="text-sm text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm text-right">{children}</dd>
    </div>
  )
}

// Quanto custou esta viatura nos últimos 12 meses: oficina (serviço externo + peças) + combustível
export function CustosViatura({ veiculoId }: { veiculoId: string }) {
  const intervalo = useMemo(() => periodoCustos('12_MESES', hojeIso()), [])
  const { custo: c, loading, error } = useCustoViatura(veiculoId, intervalo)
  const { paragens } = useParagensOficina({ ...intervalo, veiculoId })

  const oficina = c ? c.oficinaExterno + c.oficinaPecas : 0
  const total = oficina + (c?.combustivel ?? 0)
  const porUnidade = c ? custoPorUnidade(total, c.leituraInicio, c.leituraFim) : null
  const vazio = !!c && c.intervencoes === 0 && !c.abastecimentos && c.faturas.length === 0 && !paragens?.entradas

  return (
    <Seccao titulo="Custos dos últimos 12 meses" icone={<Euro className="w-4 h-4 text-primary" aria-hidden="true" />}
      acao={<Link to="/frota/manutencao" className="text-sm text-primary font-medium max-md:inline-flex max-md:items-center max-md:min-h-10 max-md:-my-2.5 max-md:px-2 max-md:-mx-2">Ver histórico</Link>}>
      {error && !c ? <p className="text-sm text-destructive">{error}</p>
        : !c ? <Vazio>{loading ? 'A carregar…' : ''}</Vazio>
        : vazio ? <Vazio>Sem custos nos últimos 12 meses.</Vazio>
        : (
          <>
            <div>
              <p data-testid="custo-viatura-total" className="text-2xl font-bold tabular-nums">{formatarEuros(total)}</p>
              <p className="text-xs text-muted-foreground">{formatarData(intervalo.desde)} a {formatarData(intervalo.ate)}</p>
            </div>
            <dl className="divide-y divide-border">
              <Linha rotulo="Oficina">
                <span className="font-medium tabular-nums">{formatarEuros(oficina)}</span>
                <span className="block text-xs text-muted-foreground" data-testid="custo-viatura-divisao">
                  {c.intervencoes} {c.intervencoes === 1 ? 'intervenção' : 'intervenções'} · Serviço externo {formatarEuros(c.oficinaExterno)} · Peças do armazém {formatarEuros(c.oficinaPecas)}
                </span>
              </Linha>
              {c.combustivel != null && (
                <Linha rotulo="Combustível" testid="custo-viatura-combustivel">
                  <span className="font-medium tabular-nums">{formatarEuros(c.combustivel)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {Number(c.litros ?? 0).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} litros
                  </span>
                </Linha>
              )}
              {porUnidade != null && c.leituraInicio != null && c.leituraFim != null && (
                <Linha rotulo={c.unidade === 'horas' ? 'Custo por hora' : 'Custo por km'} testid="custo-viatura-unidade">
                  <span className="font-medium tabular-nums">{eurosPorUnidade(porUnidade, c.unidade)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.unidade === 'horas' ? 'trabalhou' : 'percorreu'} {textoLeitura(c.leituraFim - c.leituraInicio, c.unidade ?? 'km')}
                  </span>
                </Linha>
              )}
              {paragens && paragens.entradas > 0 && (
                <Linha rotulo="Dias na oficina" testid="custo-viatura-paragens">
                  <span className="font-medium tabular-nums">{paragens.dias} {paragens.dias === 1 ? 'dia' : 'dias'}</span>
                  <span className="block text-xs text-muted-foreground">
                    {paragens.entradas} {paragens.entradas === 1 ? 'entrada' : 'entradas'}
                  </span>
                </Linha>
              )}
            </dl>
            {c.faturas.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-muted-foreground">Faturas de fornecedor para esta viatura (para conferir)</h3>
                <ul aria-label="Faturas para esta viatura" className="space-y-1 text-sm">
                  {c.faturas.slice(0, LIMITE_FATURAS).map(f => (
                    <li key={f.faturaId} className="flex items-baseline gap-2">
                      <span className="flex-1 min-w-0 truncate">
                        <strong>{f.fornecedor}</strong>
                        <span className="text-muted-foreground"> · {f.numero ?? 'sem nº'} · {formatarData(f.data)}</span>
                      </span>
                      <span className="tabular-nums shrink-0">{formatarEuros(f.total)}</span>
                    </li>
                  ))}
                </ul>
                {c.faturas.length > LIMITE_FATURAS && <p className="text-xs text-muted-foreground">e mais {c.faturas.length - LIMITE_FATURAS}</p>}
              </div>
            )}
          </>
        )}
    </Seccao>
  )
}
