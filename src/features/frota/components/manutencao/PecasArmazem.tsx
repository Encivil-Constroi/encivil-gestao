import { useMemo, useState } from 'react'
import { Package, X } from 'lucide-react'
import { fmtQuantidade } from '@/app/lib/format'
import { usePecasDisponiveis } from '../../hooks/useManutencao'
import { numeroOuNulo } from '../../lib/frota'
import { semAcentos } from '../../lib/manutencao'
import type { PecaDisponivelRow } from '../../db'
import { formatarEuros, inputCls } from '../ui'

export type PecaEscolhida = { peca: PecaDisponivelRow; quantidade: string }

const MAX_SUGESTOES = 6

export function quantidadePeca(p: PecaEscolhida): number | null {
  const n = numeroOuNulo(p.quantidade)
  return n !== null && Number.isFinite(n) && n > 0 ? n : null
}

export function custoPecas(pecas: PecaEscolhida[]): number {
  return pecas.reduce((s, p) => s + (quantidadePeca(p) ?? 0) * p.peca.custo_unitario, 0)
}

// Peças tiradas do armazém para esta viatura: saem do stock ao gravar, com o custo do artigo
export function PecasArmazem({ escolhidas, onChange }: { escolhidas: PecaEscolhida[]; onChange: (p: PecaEscolhida[]) => void }) {
  const { pecas, loading, error } = usePecasDisponiveis(true)
  const [procura, setProcura] = useState('')

  const sugestoes = useMemo(() => {
    const t = semAcentos(procura.trim())
    if (!t) return []
    const ja = new Set(escolhidas.map(e => e.peca.id))
    return pecas.filter(p => !ja.has(p.id) && semAcentos(`${p.nome} ${p.codigo ?? ''}`).includes(t)).slice(0, MAX_SUGESTOES)
  }, [pecas, procura, escolhidas])

  const adicionar = (p: PecaDisponivelRow) => {
    onChange([...escolhidas, { peca: p, quantidade: '1' }])
    setProcura('')
  }
  const mudar = (id: string, quantidade: string) => onChange(escolhidas.map(e => e.peca.id === id ? { ...e, quantidade } : e))
  const remover = (id: string) => onChange(escolhidas.filter(e => e.peca.id !== id))

  return (
    <div className="space-y-3">
      <input value={procura} onChange={e => setProcura(e.target.value)} className={inputCls}
        placeholder={loading ? 'A carregar artigos…' : 'Procurar artigo do armazém (nome ou código)…'}
        aria-label="Procurar artigo do armazém" disabled={loading && pecas.length === 0} />
      {error && <p className="text-xs text-destructive">{error}</p>}

      {sugestoes.length > 0 && (
        <ul className="rounded-xl border border-border divide-y divide-border" aria-label="Artigos encontrados">
          {sugestoes.map(p => (
            <li key={p.id}>
              <button type="button" onClick={() => adicionar(p)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-accent min-h-11">
                <Package className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <span className="flex-1 min-w-0 truncate"><strong>{p.nome}</strong>{p.codigo && <span className="text-muted-foreground"> · {p.codigo}</span>}</span>
                <span className="text-xs text-muted-foreground shrink-0">{fmtQuantidade(p.stock_atual, p.unidade)} em stock</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {procura.trim() && sugestoes.length === 0 && !loading && (
        <p className="text-xs text-muted-foreground">Nenhum artigo com stock encontrado.</p>
      )}

      {escolhidas.length > 0 && (
        <ul className="rounded-2xl bg-muted/40 p-3 space-y-3" aria-label="Peças a tirar do armazém">
          {escolhidas.map(e => {
            const q = quantidadePeca(e)
            const excede = q !== null && q > e.peca.stock_atual
            return (
              <li key={e.peca.id} className="space-y-1">
                <div className="grid grid-cols-[1fr_6.5rem_auto] gap-2 items-center">
                  <span className="text-sm min-w-0">
                    <strong className="block truncate">{e.peca.nome}</strong>
                    <span className="text-xs text-muted-foreground">
                      {formatarEuros(e.peca.custo_unitario)}/{e.peca.unidade} · {q !== null ? formatarEuros(q * e.peca.custo_unitario) : '—'}
                    </span>
                  </span>
                  <input inputMode="decimal" value={e.quantidade} onChange={ev => mudar(e.peca.id, ev.target.value)}
                    className={inputCls} aria-label={`Quantidade — ${e.peca.nome}`} />
                  <button type="button" onClick={() => remover(e.peca.id)} aria-label={`Remover ${e.peca.nome}`}
                    className="p-2.5 text-muted-foreground hover:text-destructive"><X className="w-4 h-4" aria-hidden="true" /></button>
                </div>
                {excede && <p role="alert" className="text-xs text-destructive">Só há {fmtQuantidade(e.peca.stock_atual, e.peca.unidade)} em stock.</p>}
                {q === null && <p role="alert" className="text-xs text-destructive">Quantidade inválida.</p>}
              </li>
            )
          })}
          <li className="flex justify-between text-sm border-t border-border pt-2">
            <span className="text-muted-foreground">Peças do armazém</span>
            <strong>{formatarEuros(custoPecas(escolhidas))}</strong>
          </li>
        </ul>
      )}
      {escolhidas.some(e => e.peca.custo_unitario === 0) && (
        <p className="text-xs text-warning">Há artigos sem custo no armazém: o valor destas peças fica a zero.</p>
      )}
    </div>
  )
}
