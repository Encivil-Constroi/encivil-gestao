import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router'
import {
  ArrowLeft, FileText, Loader2, AlertCircle,
  CheckCircle, ExternalLink, Tag, Bot,
  Package, Hammer, Wrench, CircleHelp, Send, Truck,
  ChevronDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAsync }   from '@/app/lib/useAsync'
import { useFormGuard } from '@/app/lib/useFormGuard'
import { useMutation } from '@/app/lib/useMutation'
import type { LinhaFatura, DestinoLinha, EstadoFatura } from '@/app/types'
import { DadosFiscaisForm } from './DadosFiscaisForm'
import {
  buscarFatura,
  lancarFatura,
  classificarFatura,
  listarViaturasSimples,
  type ClassificarLinhaInput,
  type ViaturaSimples,
} from '../services/faturasService'

// ── Produtos disponíveis para selecionar ─────────────────────────────────────
// Importamos diretamente o serviço de produtos para o autocomplete
import { supabase } from '@/integrations/supabase/client'

async function listarProdutosSimples(): Promise<{ id: string; nome: string; codigo: string }[]> {
  const { data, error } = await supabase
    .from('produtos')
    .select('id, nome, codigo')
    .eq('ativo', true)
    .order('nome', { ascending: true })
  if (error) throw error
  return (data as { id: string; nome: string; codigo: string }[])
}

// ── Destino badge/select ──────────────────────────────────────────────────────

const DESTINO_META: Record<DestinoLinha, { label: string; icon: typeof Package; cls: string }> = {
  ARMAZEM:     { label: 'Armazém',     icon: Package,     cls: 'text-info'   },
  OBRA:        { label: 'Obra',        icon: Hammer,      cls: 'text-warning' },
  SERVICO:     { label: 'Serviço',     icon: Wrench,      cls: 'text-muted-foreground' },
  VIATURA:     { label: 'Viatura',     icon: Truck,       cls: 'text-info' },
  DESCONHECIDO:{ label: 'Desconhecido',icon: CircleHelp,  cls: 'text-muted-foreground'              },
}

const ESTADO_ROTULO: Record<EstadoFatura, string> = { RECEBIDA: 'Recebida', EXTRAIDA: 'Extraída', CLASSIFICADA: 'Classificada', LANCADA: 'Lançada' }

// ── Estado local de cada linha editável ──────────────────────────────────────

type LinhaState = {
  id:       string
  destino:  DestinoLinha
  artigoId: string
  veiculoId: string
  confianca: number
}

const rotuloViatura = (v: ViaturaSimples) => (v.identificacao ? `${v.identificacao} · ${v.nome}` : v.nome)

function confiancaLabel(c?: number): { label: string; cls: string } {
  if (c == null)  return { label: 'Sem regra',   cls: 'text-muted-foreground' }
  if (c >= 0.8)   return { label: 'Alta',         cls: 'text-success'          }
  if (c >= 0.5)   return { label: 'Média',        cls: 'text-warning' }
  return            { label: 'Baixa',        cls: 'text-destructive'      }
}

// ── Linha individual ──────────────────────────────────────────────────────────

function LinhaRow({ linha, state, produtos, viaturas, suportaViatura, onChange, readonly }: {
  linha:    LinhaFatura
  state:    LinhaState
  produtos: { id: string; nome: string; codigo: string }[]
  viaturas: ViaturaSimples[]
  suportaViatura: boolean
  onChange: (patch: Partial<LinhaState>) => void
  readonly: boolean
}) {
  const metaDest = DESTINO_META[state.destino]
  const DestIcon = metaDest.icon
  const conf     = confiancaLabel(linha.confianca)

  return (
    <div className={`bg-card border rounded-xl p-3.5 transition-all ${
      linha.lancado ? 'border-success/30 bg-success/3' : 'border-border'
    }`}>
      {/* Descrição + confiança */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{linha.descricao}</p>
          <p className="text-sm text-muted-foreground mt-0.5">
            {linha.quantidade != null && `${linha.quantidade} ${linha.unidade ?? ''}`}
            {linha.totalLinha != null && (
              <span className="ml-2 font-medium text-foreground">
                {new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(linha.totalLinha)}
              </span>
            )}
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-1.5">
          {linha.lancado && <CheckCircle className="w-4 h-4 text-success" />}
          <span className={`text-xs font-medium ${conf.cls}`}>{conf.label}</span>
        </div>
      </div>

      {/* Controlos de classificação */}
      {!readonly && (
        <div className="flex gap-2">
          {/* Destino */}
          <div className="relative">
            <select
              value={state.destino}
              onChange={e => onChange({ destino: e.target.value as DestinoLinha })}
              aria-label={`Destino — ${linha.descricao}`}
              className="appearance-none pl-7 pr-6 py-1.5 text-sm border border-input rounded-lg bg-input-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              {(Object.keys(DESTINO_META) as DestinoLinha[]).filter(d => d !== 'VIATURA' || suportaViatura || state.destino === d).map(d => (
                <option key={d} value={d}>{DESTINO_META[d].label}</option>
              ))}
            </select>
            <DestIcon className={`absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none ${metaDest.cls}`} />
            <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none text-muted-foreground" />
          </div>

          {/* Viatura — custo da oficina dessa viatura (não entra nos custos da obra) */}
          {state.destino === 'VIATURA' && (
            <select
              value={state.veiculoId}
              onChange={e => onChange({ veiculoId: e.target.value })}
              aria-label={`Viatura — ${linha.descricao}`}
              className="flex-1 min-w-0 px-2 py-1.5 text-sm border border-input rounded-lg bg-input-background focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">— Selecionar viatura —</option>
              {viaturas.map(v => <option key={v.id} value={v.id}>{rotuloViatura(v)}</option>)}
            </select>
          )}

          {/* Artigo — só quando ARMAZEM */}
          {state.destino === 'ARMAZEM' && (
            <select
              value={state.artigoId}
              onChange={e => onChange({ artigoId: e.target.value })}
              className="flex-1 min-w-0 px-2 py-1.5 text-sm border border-input rounded-lg bg-input-background focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">— Selecionar artigo —</option>
              {produtos.map(p => (
                <option key={p.id} value={p.id}>[{p.codigo}] {p.nome}</option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Artigo selecionado (só leitura quando lançado) */}
      {readonly && state.artigoId && (
        <p className="text-sm text-muted-foreground mt-1">
          {DESTINO_META[state.destino].label}
          {state.artigoId && ` · ${produtos.find(p => p.id === state.artigoId)?.nome ?? state.artigoId}`}
        </p>
      )}
      {readonly && state.veiculoId && (
        <p className="text-sm text-muted-foreground mt-1">
          Viatura · {(() => { const v = viaturas.find(x => x.id === state.veiculoId); return v ? rotuloViatura(v) : state.veiculoId })()}
        </p>
      )}
    </div>
  )
}

// ── Painel lateral de linhas ──────────────────────────────────────────────────

function LinhasPanel({ fatura, produtos, viaturas, states, onChange, onGuardar, onLancar, guardando, lancando, erro }: {
  fatura:     Awaited<ReturnType<typeof buscarFatura>>
  produtos:   { id: string; nome: string; codigo: string }[]
  viaturas:   ViaturaSimples[]
  states:     LinhaState[]
  onChange:   (id: string, patch: Partial<LinhaState>) => void
  onGuardar:  () => void
  onLancar:   () => void
  guardando:  boolean
  lancando:   boolean
  erro:       string | null
}) {
  const readonly = fatura.estado === 'LANCADA'
  const linhas   = fatura.linhas ?? []

  const nDesconhecidas = states.filter(s => s.destino === 'DESCONHECIDO').length
  const nArmazemSemArtigo = states.filter(s => s.destino === 'ARMAZEM' && !s.artigoId).length
  const nViaturaSemViatura = states.filter(s => s.destino === 'VIATURA' && !s.veiculoId).length
  const porGuardar = linhas.some(l => {
    const s = states.find(x => x.id === l.id)
    return !!s && (s.destino !== l.destino || s.artigoId !== (l.artigoId ?? '') || s.veiculoId !== (l.veiculoId ?? ''))
  })
  const canLancar = fatura.estado === 'CLASSIFICADA' && nDesconhecidas === 0 && nArmazemSemArtigo === 0 && nViaturaSemViatura === 0 && !porGuardar

  // Estatísticas rápidas
  const contagens = states.reduce<Record<DestinoLinha, number>>(
    (a, s) => { a[s.destino]++; return a },
    { ARMAZEM: 0, OBRA: 0, SERVICO: 0, VIATURA: 0, DESCONHECIDO: 0 }
  )

  return (
    <div className="flex flex-col h-full">
      {/* Resumo */}
      <div className="p-4 border-b border-border bg-accent/30">
        <div className="flex flex-wrap gap-2 text-xs">
          {(Object.entries(contagens) as [DestinoLinha, number][]).filter(([,n]) => n > 0).map(([dest, n]) => {
            const m = DESTINO_META[dest]
            const I = m.icon
            return (
              <span key={dest} className={`flex items-center gap-1 font-medium ${m.cls}`}>
                <I className="w-3 h-3" />{n} {m.label}
              </span>
            )
          })}
        </div>
        {nDesconhecidas > 0 && (
          <p className="text-xs text-warning mt-1.5">
            {nDesconhecidas} linha{nDesconhecidas !== 1 ? 's' : ''} por classificar
          </p>
        )}
      </div>

      {/* Lista de linhas */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {linhas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Bot className="w-8 h-8 text-muted-foreground/40 mb-2" />
            <p className="text-sm text-muted-foreground">Nenhuma linha extraída</p>
          </div>
        ) : (
          linhas.map(l => {
            const s = states.find(x => x.id === l.id)
            if (!s) return null
            return (
              <LinhaRow
                key={l.id}
                linha={l}
                state={s}
                produtos={produtos}
                viaturas={viaturas}
                suportaViatura={!!fatura.suportaViatura}
                onChange={patch => onChange(l.id, patch)}
                readonly={readonly}
              />
            )
          })
        )}
      </div>

      {/* Acções */}
      {!readonly && linhas.length > 0 && (
        <div className="p-4 border-t border-border space-y-2">
          {nViaturaSemViatura > 0 && (
            <p className="text-xs text-warning text-center">
              {nViaturaSemViatura} linha{nViaturaSemViatura !== 1 ? 's' : ''} Viatura sem viatura escolhida
            </p>
          )}
          {nArmazemSemArtigo > 0 && (
            <p className="text-xs text-warning text-center">
              {nArmazemSemArtigo} linha{nArmazemSemArtigo !== 1 ? 's' : ''} ARMAZEM sem artigo selecionado
            </p>
          )}
          {erro && (
            <p role="alert" className="flex items-start gap-2 p-2.5 bg-destructive/10 border border-destructive/20 rounded-lg text-xs text-destructive">
              <AlertCircle className="w-4 h-4 shrink-0" />{erro}
            </p>
          )}
          <button
            onClick={onGuardar}
            disabled={guardando || lancando}
            className="w-full flex items-center justify-center gap-2 py-2.5 border border-border rounded-xl text-sm font-medium hover:bg-accent transition-colors disabled:opacity-50"
          >
            {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Tag className="w-4 h-4" />}
            {guardando ? 'A guardar…' : 'Guardar Classificação'}
          </button>
          {fatura.estado === 'CLASSIFICADA' && (
            <button
              onClick={onLancar}
              disabled={lancando || !canLancar}
              title={
                nDesconhecidas > 0 ? 'Classifica todas as linhas antes de lançar'
                : nArmazemSemArtigo > 0 ? 'Seleciona o artigo das linhas ARMAZEM antes de lançar'
                : nViaturaSemViatura > 0 ? 'Escolhe a viatura das linhas Viatura antes de lançar'
                : porGuardar ? 'Guarda a classificação antes de lançar'
                : undefined
              }
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-success text-success-foreground rounded-xl text-sm font-medium hover:bg-success/90 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {lancando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {lancando ? 'A lançar em stock…' : 'Lançar em Stock'}
            </button>
          )}
        </div>
      )}

      {readonly && (
        <div className="p-4 border-t border-border">
          <div className="flex items-center gap-2 justify-center text-sm text-success">
            <CheckCircle className="w-4 h-4" />
            Fatura lançada em stock
          </div>
        </div>
      )}
    </div>
  )
}

// ── Painel de PDF/imagem ──────────────────────────────────────────────────────

function DocumentPanel({ url, path }: { url?: string; path?: string }) {
  const ext = path?.split('.').pop()?.toLowerCase()
  const isImage = ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)

  if (!url) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <div className="text-center">
          <FileText className="w-10 h-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm">Documento não disponível</p>
        </div>
      </div>
    )
  }

  return (
    <div className="relative h-full">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 bg-black/60 hover:bg-black/80 text-white rounded-lg text-xs transition-colors"
      >
        <ExternalLink className="w-3 h-3" /> Abrir
      </a>
      {isImage ? (
        <img
          src={url}
          alt="Fatura"
          className="w-full h-full object-contain bg-muted/30"
        />
      ) : (
        <iframe
          src={url}
          title="Fatura PDF"
          className="w-full h-full border-0"
          allow="fullscreen"
        />
      )}
    </div>
  )
}

// ── Página principal ──────────────────────────────────────────────────────────

export function ClassificarFaturaPage() {
  const { id }   = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [mobileTab, setMobileTab] = useState<'doc' | 'linhas'>('linhas')
  const [linhaStates, setLinhaStates] = useState<LinhaState[]>([])
  const [faturaCached, setFaturaCached] = useState<string | null>(null)

  const { data: fatura, loading, error, reload: reloadFatura } = useAsync(
    () => buscarFatura(id!),
    [id],
    { enabled: !!id, errorMsg: 'Erro ao carregar fatura' }
  )

  const { data: produtos } = useAsync(
    listarProdutosSimples, [],
    { errorMsg: 'Erro ao carregar produtos' }
  )

  const { data: viaturas } = useAsync(
    listarViaturasSimples, [],
    { enabled: !!fatura?.suportaViatura, errorMsg: 'Erro ao carregar viaturas' }
  )

  const { mutate: guardarMut, loading: guardando, error: erroGuardar } = useMutation(
    (linhas: ClassificarLinhaInput[]) => classificarFatura(id!, linhas),
    'Erro ao guardar classificação'
  )

  const { mutate: lancarMut, loading: lancandoMut, error: erroLancar } = useMutation(
    (responsavel: string) => lancarFatura(id!, responsavel),
    'Erro ao lançar fatura'
  )

  // Cobre também o getUser() antes da mutação, que o loading do useMutation não vê.
  const [aLancar, setALancar] = useState(false)
  const lancando = aLancar || lancandoMut

  // Inicializar estado local apenas quando carrega uma fatura diferente (fatura.id muda).
  // Não re-inicializa em reloads do mesmo id — preserva edições locais não guardadas.
  useEffect(() => {
    if (!fatura?.linhas || fatura.id === faturaCached) return
    setLinhaStates(fatura.linhas.map(l => ({
      id:        l.id,
      destino:   l.destino,
      artigoId:  l.artigoId ?? '',
      veiculoId: l.veiculoId ?? '',
      confianca: l.confianca ?? 0,
    })))
    setFaturaCached(fatura.id)
  }, [fatura, faturaCached])

  const handleChange = (id: string, patch: Partial<LinhaState>) => {
    setLinhaStates(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s))
  }

  const handleGuardar = async () => {
    if (linhaStates.some(s => s.destino === 'VIATURA' && !s.veiculoId)) {
      toast.error('Escolha a viatura das linhas com destino Viatura.')
      return
    }
    const linhas: ClassificarLinhaInput[] = linhaStates.map(s => ({
      id:         s.id,
      destino:    s.destino,
      artigo_id:  s.artigoId || undefined,
      veiculo_id: s.destino === 'VIATURA' ? s.veiculoId : undefined,
      confianca:  s.destino !== 'DESCONHECIDO' ? 0.9 : 0.1,
    }))
    const result = await guardarMut(linhas)
    if (result !== null) {
      toast.success('Classificação guardada e regras de aprendizagem actualizadas.')
      reloadFatura()
    }
  }

  const handleLancar = useFormGuard(async () => {
    if (!confirm('Lançar as linhas ARMAZEM em stock? Esta acção cria movimentos de entrada e não pode ser desfeita.')) return
    setALancar(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const responsavel = user?.email ?? 'Sistema'
      const result = await lancarMut(responsavel)
      if (result !== null) {
        toast.success('Fatura lançada em stock com sucesso!')
        navigate('/faturas')
      }
    } finally {
      setALancar(false)
    }
  })

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    )
  }

  if (error || !fatura) {
    return (
      <div className="space-y-4">
        <Link to="/faturas" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" /> Voltar às faturas
        </Link>
        <div className="flex items-center gap-2 p-4 bg-destructive/10 border border-destructive/20 rounded-xl text-destructive">
          <AlertCircle className="w-5 h-5 shrink-0" />
          {error ?? 'Fatura não encontrada'}
        </div>
      </div>
    )
  }

  const estadoMeta = {
    RECEBIDA:     'bg-info/10 text-info',
    EXTRAIDA:     'bg-warning/10 text-warning',
    CLASSIFICADA: 'bg-muted text-foreground',
    LANCADA:      'bg-success/15 text-success',
  }[fatura.estado]

  const produtosLista = produtos ?? []

  return (
    <div className="flex flex-col h-[calc(100dvh-8rem)] md:h-[calc(100dvh-7rem)] -m-4 md:-m-6">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-3 border-b border-border bg-background shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to="/faturas" aria-label="Voltar às faturas" className="size-10 inline-flex items-center justify-center rounded-lg hover:bg-accent transition-colors shrink-0">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-semibold truncate text-base md:text-lg">{fatura.fornecedor}</h1>
              <span className={`hidden sm:inline text-xs font-medium px-2 py-0.5 rounded-full shrink-0 ${estadoMeta}`}>
                {ESTADO_ROTULO[fatura.estado]}
              </span>
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {fatura.numeroFatura && `Nº ${fatura.numeroFatura} · `}
              {fatura.totalFatura != null && new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(fatura.totalFatura)}
            </p>
          </div>
        </div>

        {/* Tabs mobile */}
        <div className="flex md:hidden gap-1 shrink-0">
          <button
            onClick={() => setMobileTab('doc')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              mobileTab === 'doc' ? 'bg-primary text-primary-foreground' : 'bg-accent text-foreground'
            }`}
          >
            PDF
          </button>
          <button
            onClick={() => setMobileTab('linhas')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
              mobileTab === 'linhas' ? 'bg-primary text-primary-foreground' : 'bg-accent text-foreground'
            }`}
          >
            Linhas
            {linhaStates.filter(s => s.destino === 'DESCONHECIDO').length > 0 && (
              <span className="size-5 bg-warning text-warning-foreground rounded-full text-xs flex items-center justify-center leading-none">
                {linhaStates.filter(s => s.destino === 'DESCONHECIDO').length}
              </span>
            )}
          </button>
        </div>
      </div>

      <DadosFiscaisForm fatura={fatura} onSaved={reloadFatura} />

      {/* Corpo: split-view */}
      <div className="flex flex-1 min-h-0">
        {/* Painel PDF — desktop: sempre visível; mobile: tab 'doc' */}
        <div className={`${mobileTab === 'doc' ? 'flex' : 'hidden'} md:flex flex-col md:w-[55%] border-r border-border`}>
          <DocumentPanel url={fatura.ficheiroUrl} path={fatura.ficheiroPatch} />
        </div>

        {/* Painel linhas — desktop: sempre visível; mobile: tab 'linhas' */}
        <div className={`${mobileTab === 'linhas' ? 'flex' : 'hidden'} md:flex flex-col flex-1 min-h-0`}>
          {fatura.estado === 'RECEBIDA' ? (
            <div className="flex items-center justify-center h-full p-6 text-center">
              <div>
                <Bot className="w-10 h-10 mx-auto mb-2 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  Esta fatura ainda não foi extraída. Usa o botão "Extrair com IA" na lista de faturas.
                </p>
              </div>
            </div>
          ) : (
            <LinhasPanel
              fatura={fatura}
              produtos={produtosLista}
              viaturas={viaturas ?? []}
              states={linhaStates}
              onChange={handleChange}
              onGuardar={handleGuardar}
              onLancar={handleLancar}
              guardando={guardando}
              lancando={lancando}
              erro={erroLancar ?? erroGuardar}
            />
          )}
        </div>
      </div>
    </div>
  )
}
