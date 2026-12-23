import { useState } from 'react'
import { Link } from 'react-router'
import { Wrench, ShieldAlert, AlertTriangle, CheckCircle2, MapPin } from 'lucide-react'
import { toast } from 'sonner'
import { formatarData } from '@/app/lib/prazoFrota'
import { useDefinirEstadoViatura, useOficinaEmCurso, useAtualizarEntradaOficina } from '../../hooks/useManutencao'
import type { EntradaOficina } from '../../services/manutencaoService'
import { MOTIVOS_OFICINA, rotuloMotivo, textoHaDias } from '../../lib/manutencao'
import type { MotivoOficina, ResumoViaturaRow } from '../../db'
import { Seccao, Vazio, botaoPrimario, botaoSecundario } from '../ui'
import { EntrarOficina } from './EntrarOficina'

// Desde quando, porquê e de que obra veio: o que o mecânico e a direção perguntam primeiro
function InfoEntrada({ e, nome, podeEditar }: { e: EntradaOficina; nome: string; podeEditar: boolean }) {
  const { atualizar, loading } = useAtualizarEntradaOficina()
  const indicar = async (motivo: MotivoOficina) => {
    if (await atualizar({ id: e.id, motivo, nota: e.nota })) toast.success('Motivo guardado.')
  }
  return (
    <div className="text-xs space-y-1" data-testid={`entrada-oficina-${e.veiculoId}`}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-foreground">{textoHaDias(e.dias)}</span>
        <span className="text-muted-foreground">desde {formatarData(e.entrada)}</span>
        {e.motivo
          ? <span className="px-2 py-0.5 rounded-full bg-muted font-medium">{rotuloMotivo(e.motivo)}</span>
          : podeEditar
            ? <select aria-label={`Motivo de ${nome}`} disabled={loading} defaultValue=""
                onChange={ev => { if (ev.target.value) void indicar(ev.target.value as MotivoOficina) }}
                className="px-2 py-1 rounded-lg border border-warning/50 bg-warning/10 text-xs font-medium">
                <option value="" disabled>Indicar o motivo…</option>
                {MOTIVOS_OFICINA.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
              </select>
            : <span className="px-2 py-0.5 rounded-full bg-warning/15 text-warning font-medium">{rotuloMotivo(null)}</span>}
        {e.obraNome && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <MapPin className="w-3 h-3" aria-hidden="true" /> veio da obra {e.obraNome}
          </span>
        )}
        <span className="text-muted-foreground">
          · {e.trabalhos === 0 ? 'nenhum trabalho registado' : e.trabalhos === 1 ? '1 trabalho registado' : `${e.trabalhos} trabalhos registados`}
        </span>
      </p>
      {e.nota && <p className="text-muted-foreground italic">“{e.nota}”</p>}
    </div>
  )
}

function Linha({ v, entrada, podeEditar, aMudar, aoTirar, aoPor }: {
  v: ResumoViaturaRow; entrada: EntradaOficina | undefined; podeEditar: boolean; aMudar: boolean
  aoTirar: () => void; aoPor: () => void
}) {
  const nome = v.identificacao ?? v.nome
  const naOficina = v.estado_operacional === 'OFICINA'
  return (
    <li className="py-3 space-y-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link to={`/frota/viatura/${v.id}`} className="text-sm font-semibold hover:underline">{nome}</Link>
          <p className="text-xs text-muted-foreground truncate">
            {[v.identificacao ? v.nome : null, [v.marca, v.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
            {v.data_ultima_revisao ? ` · última revisão ${formatarData(v.data_ultima_revisao)}` : ' · sem revisão registada'}
          </p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          {v.alertas_urgentes > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-destructive/10 text-destructive">
              <ShieldAlert className="w-3 h-3" aria-hidden="true" /> {v.alertas_urgentes} urgente{v.alertas_urgentes > 1 ? 's' : ''}
            </span>
          )}
          {v.alertas_atencao > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-warning/15 text-warning">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {v.alertas_atencao} atenção
            </span>
          )}
        </div>
      </div>
      {naOficina && entrada && <InfoEntrada e={entrada} nome={nome} podeEditar={podeEditar} />}
      {podeEditar && (
        <div className="flex gap-2 flex-wrap">
          <Link to={`/frota/manutencao/nova?viatura=${v.id}`} className={`${botaoPrimario} !py-2`}>
            <Wrench className="w-4 h-4" aria-hidden="true" /> {naOficina && entrada ? 'Registar o que foi feito' : 'Registar manutenção'}
          </Link>
          {naOficina && (
            <button type="button" disabled={aMudar} onClick={aoTirar} className={`${botaoSecundario} !py-2`}>
              Tirar da oficina
            </button>
          )}
          {v.estado_operacional === 'LIVRE' && (
            <button type="button" disabled={aMudar} onClick={aoPor} className={`${botaoSecundario} !py-2`}>
              Pôr em oficina
            </button>
          )}
        </div>
      )}
    </li>
  )
}

// Vista de trabalho do mecânico: o que está na oficina e o que está a chegar ao prazo
export function OficinaEVencer({ viaturas, podeEditar }: { viaturas: ResumoViaturaRow[]; podeEditar: boolean }) {
  const { definir, loading } = useDefinirEstadoViatura()
  const { entradas } = useOficinaEmCurso()
  const [emCurso, setEmCurso] = useState<string | null>(null)
  const [aPor, setAPor] = useState<ResumoViaturaRow | null>(null)

  const tirar = async (v: ResumoViaturaRow) => {
    setEmCurso(v.id)
    const ok = await definir(v.id, 'LIVRE')
    setEmCurso(null)
    if (ok) toast.success(`${v.identificacao ?? v.nome} saiu da oficina.`)
  }

  const porVeiculo = new Map((entradas ?? []).map(e => [e.veiculoId, e]))
  // Há mais tempo na oficina primeiro
  const naOficina = viaturas.filter(v => v.estado_operacional === 'OFICINA')
    .sort((a, b) => (porVeiculo.get(b.id)?.dias ?? -1) - (porVeiculo.get(a.id)?.dias ?? -1))
  const aVencer = viaturas
    .filter(v => v.alertas_urgentes > 0 || v.alertas_atencao > 0)
    .sort((a, b) => b.alertas_urgentes - a.alertas_urgentes || b.alertas_atencao - a.alertas_atencao)

  const renderLinhas = (lista: ResumoViaturaRow[]) => (
    <ul className="divide-y divide-border">
      {lista.map(v => (
        <Linha key={v.id} v={v} entrada={porVeiculo.get(v.id)} podeEditar={podeEditar} aMudar={loading && emCurso === v.id}
          aoTirar={() => tirar(v)} aoPor={() => setAPor(v)} />
      ))}
    </ul>
  )

  return (
    <div className="space-y-4">
      <Seccao titulo={`Na oficina (${naOficina.length})`} icone={<Wrench className="w-4 h-4 text-destructive" aria-hidden="true" />}>
        {naOficina.length === 0 ? <Vazio>Nenhuma viatura ou máquina na oficina.</Vazio> : renderLinhas(naOficina)}
      </Seccao>

      <Seccao titulo={`Prazos a vencer (${aVencer.length})`} icone={<AlertTriangle className="w-4 h-4 text-warning" aria-hidden="true" />}>
        {aVencer.length === 0
          ? <p className="text-sm text-muted-foreground py-2 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> Tudo em dia — nenhum prazo a vencer.
            </p>
          : renderLinhas(aVencer)}
      </Seccao>

      {aPor && (
        <EntrarOficina veiculoId={aPor.id} nome={aPor.identificacao ?? aPor.nome} aberto aoFechar={() => setAPor(null)} />
      )}
    </div>
  )
}
