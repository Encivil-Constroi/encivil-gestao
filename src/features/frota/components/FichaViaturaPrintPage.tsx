import { useEffect, useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Printer } from 'lucide-react'
import { formatarData } from '@/app/lib/prazoFrota'
import { useFichaViatura, useCatalogo } from '../hooks/useFrota'
import { useCustoViatura, useHistoricoManutencoes } from '../hooks/useManutencao'
import { custoLinha, custoPorUnidade, periodoCustos, rotuloSemCusto, temCusto } from '../lib/manutencao'
import { prazosDaViatura, hojeIso, type Severidade } from '../lib/frota'
import { formatarEuros, formatarKm } from './ui'
import { PRINT, CabecalhoImpresso, RodapeImpresso, estiloPaginaImpressa } from '@/app/components/print'

const SEV_TXT: Record<string, string> = { URGENTE: 'URGENTE', ATENCAO: 'A vencer', OK: 'Em dia' }
const EST_TXT: Record<string, string> = { OK: 'OK', ATENCAO: 'Atenção', MAU: 'Mau' }

// Folha A4 da viatura: dados, condutor, prazos, manutenções e checklists recentes.
// Rota fora do MainLayout (sem menu) e impressão automática quando os dados chegam.
export function FichaViaturaPrintPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { ficha } = useFichaViatura(id)
  const { catalogo } = useCatalogo()
  // Histórico pela RPC: traz o custo das peças do armazém de cada manutenção
  const { linhas: manutencoes, loading: aCarregarManut } = useHistoricoManutencoes({ veiculoId: id ?? null, desde: '', ate: '' })
  const doze = useMemo(() => periodoCustos('12_MESES', hojeIso()), [])
  const { custo: c, loading: aCarregarCusto } = useCustoViatura(id ?? '', doze)

  const prazos = useMemo(() => {
    if (!ficha) return []
    const sev = new Map<string, Severidade>(ficha.alertas.map(a => [a.entidade_id, a.severidade]))
    return prazosDaViatura(catalogo, ficha.itens, sev, ficha.kmAtual)
  }, [ficha, catalogo])

  const pronto = !!ficha && catalogo.length > 0 && !aCarregarManut && !aCarregarCusto
  useEffect(() => {
    if (!pronto) return
    const t = setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => window.print())), 400)
    return () => clearTimeout(t)
  }, [pronto])

  if (!pronto) return <div className="p-8 text-center text-sm text-gray-500">A preparar a ficha…</div>

  const nome = (colabId: string | null) => (colabId ? ficha.colaboradores.get(colabId) ?? '—' : '—')
  const atual = ficha.atribuicoes.find(a => a.ate === null)
  const th = 'text-left font-semibold text-gray-600 py-1.5 pr-3 border-b border-gray-300'
  const td = 'py-1.5 pr-3 border-b border-gray-100 align-top'

  return (
    <div id="ficha-viatura-root" className="bg-white text-gray-900 min-h-screen p-6 print:p-0" style={{ fontFamily: PRINT.FONTE, color: PRINT.TINTA }}>
      <style>{estiloPaginaImpressa('ficha-viatura-root')}</style>
      <div className="print:hidden fixed top-4 right-4 flex gap-2">
        <button onClick={() => window.print()} className="flex items-center gap-2 px-4 py-2.5 bg-gray-900 text-white rounded-xl font-medium">
          <Printer className="w-4 h-4" aria-hidden="true" /> Imprimir / PDF
        </button>
        <button onClick={() => navigate(-1)} className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-medium">Fechar</button>
      </div>

      <div className="max-w-3xl mx-auto space-y-5 text-sm">
        <CabecalhoImpresso
          titulo="Ficha da viatura"
          subtitulo={`Frota · ${ficha.viatura.nome}`}
          direita={
            <div className="space-y-0.5">
              <p>{ficha.viatura.identificacao ?? '—'} · {ficha.viatura.codigo}</p>
              <p>Km atual: <strong>{formatarKm(ficha.kmAtual)}</strong></p>
              <p>Emitida em {formatarData(hojeIso())}</p>
            </div>
          }
        />

        <p>Condutor responsável: <strong>{atual ? nome(atual.colaborador_id) : 'sem condutor atribuído'}</strong>
          {atual && <span className="text-gray-600"> (desde {formatarData(atual.desde)})</span>}</p>

        <section>
          <h2 className="font-bold uppercase text-xs tracking-wide mb-1">Prazos</h2>
          {prazos.length === 0 ? <p className="text-gray-500">Nenhum prazo acompanhado.</p> : (
            <table className="w-full text-xs">
              <thead><tr><th className={th}>Item</th><th className={th}>Próximo prazo</th><th className={th}>Última vez</th><th className={th}>Estado</th></tr></thead>
              <tbody>
                {prazos.map(p => (
                  <tr key={p.config.id}>
                    <td className={td}>{p.item.rotulo}</td>
                    <td className={td}>{[p.textoKm, p.textoData].filter(Boolean).join(' · ') || '—'}</td>
                    <td className={td}>{p.config.ultima_data ? formatarData(p.config.ultima_data) : '—'}{p.config.ultima_km != null ? ` · ${formatarKm(p.config.ultima_km)}` : ''}</td>
                    <td className={`${td} font-semibold`}>{SEV_TXT[p.severidade ?? 'OK']}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <h2 className="font-bold uppercase text-xs tracking-wide mb-1">Últimas manutenções</h2>
          {c && (() => {
            const oficina = c.oficinaExterno + c.oficinaPecas
            const total = oficina + (c.combustivel ?? 0)
            const porUnidade = custoPorUnidade(total, c.leituraInicio, c.leituraFim)
            return (
              <p data-testid="custo-12-meses" className="mb-1">
                Custos dos últimos 12 meses: <strong>{formatarEuros(total)}</strong>
                <span className="text-gray-600">
                  {' '}(oficina {formatarEuros(oficina)}: serviço externo {formatarEuros(c.oficinaExterno)} · peças do armazém {formatarEuros(c.oficinaPecas)}
                  {c.combustivel != null && `; combustível ${formatarEuros(c.combustivel)}`})
                  {porUnidade != null && ` · ${formatarEuros(porUnidade)}/${c.unidade === 'horas' ? 'h' : 'km'}`}
                </span>
              </p>
            )
          })()}
          {manutencoes.length === 0 ? <p className="text-gray-500">Sem registos.</p> : (
            <table className="w-full text-xs" aria-label="Últimas manutenções">
              <thead><tr><th className={th}>Data</th><th className={th}>Trabalho</th><th className={th}>Km</th><th className={th}>Oficina</th><th className={th}>Custo</th></tr></thead>
              <tbody>
                {manutencoes.slice(0, 15).map(m => (
                  <tr key={m.id}>
                    <td className={td}>{formatarData(m.data)}</td>
                    <td className={td}>{m.item_id ? m.item_rotulo ?? 'Item' : m.descricao}{m.item_id && m.descricao ? ` — ${m.descricao}` : ''}</td>
                    <td className={td}>{formatarKm(m.km_na_altura)}</td>
                    <td className={td}>{m.oficina ?? '—'}</td>
                    <td className={td}>{temCusto(m) ? formatarEuros(custoLinha(m)) : rotuloSemCusto(m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <h2 className="font-bold uppercase text-xs tracking-wide mb-1">Últimos checklists</h2>
          {ficha.checklists.length === 0 ? <p className="text-gray-500">Sem registos.</p> : (
            <table className="w-full text-xs">
              <thead><tr><th className={th}>Data</th><th className={th}>Condutor</th><th className={th}>Estado</th><th className={th}>Problemas encontrados</th></tr></thead>
              <tbody>
                {ficha.checklists.slice(0, 5).map(c => (
                  <tr key={c.id}>
                    <td className={td}>{formatarData(c.data)}</td>
                    <td className={td}>{nome(c.condutor_id)}</td>
                    <td className={`${td} font-semibold`}>{EST_TXT[c.estado_geral]}</td>
                    <td className={td}>
                      {c.itens.filter(i => i.estado !== 'OK').map(i => `${i.rotulo} (${EST_TXT[i.estado]}${i.observacao ? `: ${i.observacao}` : ''})`).join('; ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <footer className="grid grid-cols-2 gap-10 pt-10">
          <div className="border-t border-gray-900 pt-1 text-xs text-center">Mecânico</div>
          <div className="border-t border-gray-900 pt-1 text-xs text-center">Condutor responsável</div>
        </footer>
        <RodapeImpresso nota="Ficha da viatura" />
      </div>
    </div>
  )
}
