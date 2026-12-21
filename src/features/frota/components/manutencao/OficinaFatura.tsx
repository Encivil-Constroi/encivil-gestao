import { useState } from 'react'
import { toast } from 'sonner'
import { CampoSelect } from '@/app/components/CampoSelect'
import { useCriarOficina } from '../../hooks/useManutencao'
import type { OficinaRow } from '../../db'
import { FotoDocumento } from '../FotoDocumento'
import { inputCls } from '../ui'

const NOVA = '__nova'

// Onde foi feito o trabalho. Oficina externa: número e foto da fatura (o comprovativo do valor).
// Na oficina própria o mecânico é fixo: só as peças do armazém têm custo.
export function OficinaFatura({ oficinas, veiculoId, oficinaId, onOficina, onCriada, faturaNumero, onFaturaNumero, fotoPath, onFoto }: {
  oficinas: OficinaRow[]
  veiculoId: string | null
  oficinaId: string
  onOficina: (id: string) => void
  onCriada: (o: OficinaRow) => void
  faturaNumero: string
  onFaturaNumero: (v: string) => void
  fotoPath: string | null
  onFoto: (caminho: string | null) => void
}) {
  const { criar, loading } = useCriarOficina()
  const [novaAberta, setNovaAberta] = useState(false)
  const [nome, setNome] = useState('')
  const escolhida = oficinas.find(o => o.id === oficinaId)
  const ativas = oficinas.filter(o => o.ativo || o.id === oficinaId)

  const escolher = (v: string) => {
    if (v === NOVA) { setNovaAberta(true); return }
    setNovaAberta(false)
    onOficina(v)
  }

  const gravarNova = async () => {
    if (nome.trim().length < 2) { toast.error('Escreva o nome da oficina.'); return }
    const o = await criar(nome)
    if (o) {
      toast.success(`Oficina "${o.nome}" adicionada.`)
      setNome('')
      setNovaAberta(false)
      onCriada(o)
      onOficina(o.id)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium space-y-2">
        <span>Oficina <span className="text-muted-foreground font-normal text-xs">(opcional)</span></span>
        <CampoSelect value={novaAberta ? NOVA : oficinaId} onChange={e => escolher(e.target.value)}>
          <option value="">— Escolher —</option>
          {ativas.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
          <option value={NOVA}>+ Nova oficina…</option>
        </CampoSelect>
      </label>

      {novaAberta && (
        <div className="flex gap-2 items-end">
          <label className="block text-xs font-medium space-y-1 flex-1">
            Nome da nova oficina
            <input value={nome} onChange={e => setNome(e.target.value)} className={inputCls} placeholder="Ex: Auto Silva, Lda." autoFocus
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void gravarNova() } }} />
          </label>
          <button type="button" onClick={() => void gravarNova()} disabled={loading}
            className="min-h-11 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60">
            {loading ? 'A gravar…' : 'Adicionar'}
          </button>
        </div>
      )}

      {escolhida?.interna && (
        <p className="text-xs text-muted-foreground">
          Oficina própria: o trabalho do mecânico não tem custo. Registe as peças tiradas do armazém abaixo.
        </p>
      )}

      {escolhida && !escolhida.interna && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-sm font-medium space-y-2">
            <span>Nº da fatura <span className="text-muted-foreground font-normal text-xs">(opcional)</span></span>
            <input value={faturaNumero} onChange={e => onFaturaNumero(e.target.value)} className={inputCls} placeholder="Ex: FT 2026/155" />
          </label>
          {veiculoId && (
            <FotoDocumento viaturaId={veiculoId} documento="fatura" valor={fotoPath} onChange={onFoto} rotulo="Foto da fatura" />
          )}
        </div>
      )}
    </div>
  )
}
