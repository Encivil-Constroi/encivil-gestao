// @vitest-environment node
// Custos da oficina (20261221090000): resumo agregado no servidor por período, viatura e tipo.
import { describe, it, expect, beforeAll } from 'vitest'
import { criarBanco, como } from './pg-harness.mjs'

let db, admin, mecanico, leitura, motorista, carrinha, giratoria, item

async function utilizador(role, email) {
  const { rows } = await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [email])
  await db.query(`UPDATE public.profiles SET role = $1, nome = $2 WHERE id = $3`, [role, email.split('@')[0], rows[0].id])
  return rows[0].id
}

const resumo = (uid, desde, ate) =>
  como(db, { papel: 'authenticated', uid }, tx => tx.query(`SELECT public.frota_custos_oficina($1, $2) AS r`, [desde, ate]))
    .then(res => res.rows[0].r)

const manutencao = (veiculo, data, custo, o = {}) => db.query(
  `INSERT INTO public.veiculo_manutencoes (veiculo_id, item_id, descricao, data, custo, atualiza_proxima)
   VALUES ($1, $2, $3, $4, $5, false)`,
  [veiculo, o.item ?? null, o.item ? null : (o.descricao ?? 'Trabalho avulso'), data, custo])

beforeAll(async () => {
  db = await criarBanco()
  admin     = await utilizador('admin', 'admin@t.pt')
  mecanico  = await utilizador('mecanico', 'carlos@t.pt')
  leitura   = await utilizador('leitura', 'lei@t.pt')
  motorista = await utilizador('motorista', 'mot@t.pt')
  carrinha  = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Carrinha', '11-AA-11') RETURNING id`)).rows[0].id
  giratoria = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Giratória', 'GIR-01') RETURNING id`)).rows[0].id
  item = (await db.query(`SELECT id, rotulo FROM public.frota_itens_catalogo ORDER BY ordem, rotulo LIMIT 1`)).rows[0]

  await manutencao(carrinha, '2026-11-30', 999)             // fora do período (antes)
  await manutencao(carrinha, '2026-12-01', 100.5, { item: item.id })
  await manutencao(carrinha, '2026-12-15', 49.5, { item: item.id })
  await manutencao(giratoria, '2026-12-31', 300, { descricao: 'Mangueira hidráulica' })
  await manutencao(giratoria, '2026-12-20', null, { descricao: 'Afinação sem fatura' })
  await manutencao(giratoria, '2027-01-01', 777)            // fora do período (depois)
}, 120_000)

describe('frota_custos_oficina', () => {
  it('soma o período com os limites incluídos e separa as intervenções sem custo', async () => {
    const r = await resumo(admin, '2026-12-01', '2026-12-31')
    expect(Number(r.total)).toBe(450)
    expect(r.intervencoes).toBe(4)
    expect(r.sem_custo).toBe(1)
  })

  it('agrupa por viatura, da mais cara para a mais barata', async () => {
    const r = await resumo(admin, '2026-12-01', '2026-12-31')
    expect(r.por_viatura.map(v => [v.identificacao, Number(v.total), v.intervencoes])).toEqual([
      ['GIR-01', 300, 2],
      ['11-AA-11', 150, 2],
    ])
    expect(r.por_viatura[0].veiculo_id).toBe(giratoria)
  })

  it('agrupa por tipo do catálogo; o trabalho avulso fica em "Outros trabalhos"', async () => {
    const r = await resumo(admin, '2026-12-01', '2026-12-31')
    expect(r.por_tipo.map(t => [t.rotulo, Number(t.total), t.intervencoes])).toEqual([
      ['Outros trabalhos', 300, 2],
      [item.rotulo, 150, 2],
    ])
  })

  it('período sem manutenções devolve zeros e listas vazias (nunca null)', async () => {
    const r = await resumo(admin, '2020-01-01', '2020-12-31')
    // 20261221120000 acrescenta externo, pecas e faturas_viatura: também a zero
    expect(r).toEqual({ total: 0, intervencoes: 0, sem_custo: 0, por_viatura: [], por_tipo: [], externo: 0, pecas: 0, faturas_viatura: 0 })
  })

  it('soma tudo, sem o corte de 1000 linhas da API', async () => {
    await db.query(
      `INSERT INTO public.veiculo_manutencoes (veiculo_id, descricao, data, custo, atualiza_proxima)
       SELECT $1, 'Lote', DATE '2025-06-01', 2, false FROM generate_series(1, 1001)`, [carrinha])
    const r = await resumo(admin, '2025-06-01', '2025-06-01')
    expect(r.intervencoes).toBe(1001)
    expect(Number(r.total)).toBe(2002)
  }, 60_000)

  it('mecânico e leitura consultam; o motorista não vê custos', async () => {
    expect(Number((await resumo(mecanico, '2026-12-01', '2026-12-31')).total)).toBe(450)
    expect(Number((await resumo(leitura, '2026-12-01', '2026-12-31')).total)).toBe(450)
    await expect(resumo(motorista, '2026-12-01', '2026-12-31')).rejects.toThrow(/sem permissão/i)
  })

  it('anónimo não executa a função', async () => {
    await expect(como(db, { papel: 'anon' }, tx => tx.query(`SELECT public.frota_custos_oficina('2026-12-01', '2026-12-31')`)))
      .rejects.toThrow(/permission denied/i)
  })

  it('recusa período invertido ou em falta', async () => {
    await expect(resumo(admin, '2026-12-31', '2026-12-01')).rejects.toThrow(/período inválido/i)
    await expect(resumo(admin, null, '2026-12-01')).rejects.toThrow(/período inválido/i)
  })
})
