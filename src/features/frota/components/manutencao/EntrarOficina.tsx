import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Button } from '@/app/components/ui/button'
import { useEntrarOficina } from '../../hooks/useManutencao'
import { MOTIVOS_OFICINA } from '../../lib/manutencao'
import type { MotivoOficina } from '../../db'
import { inputCls } from '../ui'

// Pôr uma viatura na oficina pede o motivo: é ele que mostra, no fim do ano, porque é que as viaturas pararam
export function EntrarOficina({ veiculoId, nome, aberto, aoFechar }: {
  veiculoId: string; nome: string; aberto: boolean; aoFechar: () => void
}) {
  const { entrar, loading } = useEntrarOficina()
  const [motivo, setMotivo] = useState<MotivoOficina | null>(null)
  const [nota, setNota] = useState('')

  const fechar = () => { setMotivo(null); setNota(''); aoFechar() }

  const confirmar = async () => {
    if (!motivo) return
    if (await entrar({ veiculoId, motivo, nota: nota.trim() || null })) {
      toast.success(`${nome} está agora na oficina.`)
      fechar()
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={a => { if (!a) fechar() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pôr {nome} na oficina</DialogTitle>
          <DialogDescription>Porque é que a viatura vai para a oficina?</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Motivo">
          {MOTIVOS_OFICINA.map(m => (
            <button key={m.valor} type="button" aria-pressed={motivo === m.valor} onClick={() => setMotivo(m.valor)}
              className={`min-h-11 rounded-xl border text-sm font-medium transition-colors ${
                motivo === m.valor ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent'}`}>
              {m.rotulo}
            </button>
          ))}
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Nota (opcional)</span>
          <textarea value={nota} onChange={e => setNota(e.target.value)} maxLength={500} rows={2}
            placeholder="Ex.: travões a chiar" className={inputCls} />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button onClick={confirmar} disabled={!motivo || loading}>Pôr na oficina</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
