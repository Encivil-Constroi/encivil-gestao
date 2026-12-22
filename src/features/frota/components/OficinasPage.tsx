import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useRole } from '@/features/auth/useRole'
import { PageHeader, LARGURA_FORMULARIO } from '@/app/components/PageHeader'
import { useAtualizarOficina, useCriarOficina, useOficinas } from '../hooks/useManutencao'
import type { OficinaRow } from '../db'
import { Seccao, Vazio, inputCls, botaoPrimario, botaoSecundario } from './ui'

const nomeValido = (n: string) => n.trim().length >= 2 && n.trim().length <= 120

function Etiqueta({ children, tom }: { children: string; tom: 'primary' | 'muted' }) {
  return (
    <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${tom === 'primary' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
      {children}
    </span>
  )
}

function LinhaOficina({ o, podeEditar, aGuardar, onGuardar }: {
  o: OficinaRow; podeEditar: boolean; aGuardar: boolean; onGuardar: (nome: string, ativo: boolean) => Promise<boolean>
}) {
  const [nome, setNome] = useState<string | null>(null)

  const guardarNome = async (e: React.FormEvent) => {
    e.preventDefault()
    if (nome != null && nomeValido(nome) && await onGuardar(nome.trim(), o.ativo)) setNome(null)
  }

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      {nome != null ? (
        <form onSubmit={guardarNome} className="flex flex-wrap items-center gap-2">
          <input value={nome} onChange={e => setNome(e.target.value)} aria-label={`Novo nome de ${o.nome}`}
            className={`${inputCls} flex-1 min-w-48`} maxLength={120} autoFocus />
          <button type="submit" disabled={aGuardar || !nomeValido(nome)} className={botaoPrimario}>Guardar</button>
          <button type="button" onClick={() => setNome(null)} className={botaoSecundario}>Cancelar</button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-medium flex-1 min-w-0 ${o.ativo ? '' : 'text-muted-foreground'}`}>{o.nome}</span>
          {o.interna && <Etiqueta tom="primary">Própria</Etiqueta>}
          {!o.ativo && <Etiqueta tom="muted">Desativada</Etiqueta>}
          {podeEditar && (
            <span className="flex gap-2">
              <button type="button" onClick={() => setNome(o.nome)} className={botaoSecundario} aria-label={`Renomear ${o.nome}`}>
                Renomear
              </button>
              {!o.interna && (
                <button type="button" disabled={aGuardar} onClick={() => onGuardar(o.nome, !o.ativo)} className={botaoSecundario}
                  aria-label={`${o.ativo ? 'Desativar' : 'Reativar'} ${o.nome}`}>
                  {o.ativo ? 'Desativar' : 'Reativar'}
                </button>
              )}
            </span>
          )}
        </div>
      )}
    </li>
  )
}

// Lista de oficinas: um nome por oficina, para os custos não ficarem divididos por nomes parecidos
export function OficinasPage() {
  const { podeFrota } = useRole()
  const { oficinas, loading, error } = useOficinas()
  const { atualizar, loading: aGuardar } = useAtualizarOficina()
  const { criar, loading: aCriar } = useCriarOficina()
  const [nova, setNova] = useState('')

  const guardar = (o: OficinaRow) => async (nome: string, ativo: boolean) => {
    const r = await atualizar({ id: o.id, nome, ativo })
    if (r) toast.success('Oficina guardada.')
    return !!r
  }

  const adicionar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nomeValido(nova)) return
    if (await criar(nova.trim())) {
      toast.success('Oficina acrescentada.')
      setNova('')
    }
  }

  return (
    <div className={`${LARGURA_FORMULARIO} space-y-4 pb-24`}>
      <PageHeader titulo="Oficinas" voltar="/frota/configuracao"
        descricao="Onde se fazem as manutenções. Uma oficina desativada deixa de aparecer no registo, mas fica no histórico." />

      {oficinas === null ? (
        <Vazio>A lista de oficinas ainda não está disponível: falta atualizar a base de dados.</Vazio>
      ) : (
        <>
          {podeFrota && (
            <Seccao titulo="Nova oficina">
              <form onSubmit={adicionar} className="flex flex-wrap gap-2">
                <input value={nova} onChange={e => setNova(e.target.value)} aria-label="Nome da nova oficina"
                  placeholder="Ex: Pneus Norte" className={`${inputCls} flex-1 min-w-48`} maxLength={120} />
                <button type="submit" disabled={aCriar || !nomeValido(nova)} className={botaoPrimario}>
                  <Plus className="w-4 h-4" aria-hidden="true" /> Adicionar
                </button>
              </form>
            </Seccao>
          )}
          <Seccao titulo="Todas as oficinas">
            {error && !oficinas ? <p className="text-sm text-destructive">{error}</p>
              : !oficinas ? <Vazio>{loading ? 'A carregar…' : ''}</Vazio>
              : oficinas.length === 0 ? <Vazio>Ainda não há oficinas.</Vazio>
              : (
                <ul className="divide-y divide-border">
                  {oficinas.map(o => (
                    <LinhaOficina key={o.id} o={o} podeEditar={podeFrota} aGuardar={aGuardar} onGuardar={guardar(o)} />
                  ))}
                </ul>
              )}
          </Seccao>
        </>
      )}
    </div>
  )
}
