import { useMemo } from 'react'
import { Link } from 'react-router'
import { Euro } from 'lucide-react'
import { formatarData } from '@/app/lib/prazoFrota'
import { useHistoricoManutencoes } from '../../hooks/useManutencao'
import { hojeIso } from '../../lib/frota'
import { periodoCustos, resumoCustos } from '../../lib/manutencao'
import { Seccao, Vazio, formatarEuros } from '../ui'

// Custo da oficina desta viatura nos últimos 12 meses: serviço externo + peças do armazém
export function CustosViatura({ veiculoId }: { veiculoId: string }) {
  const intervalo = useMemo(() => periodoCustos('12_MESES', hojeIso()), [])
  const { linhas, loading, error } = useHistoricoManutencoes({ veiculoId, desde: intervalo.desde, ate: intervalo.ate })
  const r = useMemo(() => resumoCustos(linhas), [linhas])

  return (
    <Seccao titulo="Custos da oficina" icone={<Euro className="w-4 h-4 text-primary" aria-hidden="true" />}
      acao={<Link to="/frota/manutencao" className="text-sm text-primary font-medium max-md:inline-flex max-md:items-center max-md:min-h-10 max-md:-my-2.5 max-md:px-2 max-md:-mx-2">Ver histórico</Link>}>
      {error ? <p className="text-sm text-destructive">{error}</p>
        : loading && linhas.length === 0 ? <Vazio>A carregar…</Vazio>
        : r.intervencoes === 0 ? <Vazio>Sem manutenções nos últimos 12 meses.</Vazio>
        : (
          <div>
            <p data-testid="custo-viatura-total" className="text-2xl font-bold tabular-nums">{formatarEuros(r.total)}</p>
            <p className="text-sm text-muted-foreground">
              {r.intervencoes} {r.intervencoes === 1 ? 'intervenção' : 'intervenções'} · {formatarData(intervalo.desde)} a {formatarData(intervalo.ate)}
            </p>
            <p data-testid="custo-viatura-divisao" className="text-sm text-muted-foreground">
              Serviço externo {formatarEuros(r.externo)} · Peças do armazém {formatarEuros(r.pecas)}
            </p>
          </div>
        )}
    </Seccao>
  )
}
