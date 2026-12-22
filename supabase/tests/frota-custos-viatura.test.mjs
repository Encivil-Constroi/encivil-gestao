// @vitest-environment node
// Custos por viatura e gestão das oficinas (20261222090000):
//   frota_atualizar_oficina (renomear/desativar só pela função; a oficina própria não se desativa),
//   frota_historico_manutencoes com o nome atual da oficina e oficina_interna,
//   frota_custo_viatura (oficina + combustível, leituras do período e faturas VIATURA da viatura).
import { describe, it, expect, beforeAll } from 'vitest'
import { criarBanco, como } from './pg-harness.mjs'

let db, admin, gestor, mecanico, armazem, leitura, motorista, viatura, outra, propria, externa

async function utilizador(role, email) {
  const { rows } = await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [email])
  await db.query(`UPDATE public.profiles SET role = $1, nome = $2 WHERE id = $3`, [role, email.split('@')[0], rows[0].id])
  return rows[0].id
}
const u = (uid, fn) => como(db, { papel: 'authenticated', uid }, fn)
const q = async (uid, sql, p = []) => (await u(uid, tx => tx.query(sql, p))).rows
const atualizar = (uid, id, nome, ativo) => q(uid, `SELECT public.frota_atualizar_oficina($1, $2, $3) AS r`, [id, nome, ativo]).then(r => r[0].r)
const custo = (uid, v, desde, ate) => q(uid, `SELECT public.frota_custo_viatura($1, $2, $3) AS r`, [v, desde, ate]).then(r => r[0].r)

async function manutencao(o) {
  const { rows } = await db.query(
    `INSERT INTO public.veiculo_manutencoes (veiculo_id, descricao, data, km_na_altura, custo, oficina, oficina_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [o.veiculo ?? viatura, o.descricao ?? 'Trabalho', o.data, o.km ?? null, o.custo ?? null, o.oficinaNome ?? null, o.oficina ?? null])
  return rows[0].id
}
const abastecer = (o) => db.query(
  `INSERT INTO public.comb_abastecimentos (veiculo_id, data, litros, custo_total, contador, responsavel) VALUES ($1, $2, $3, $4, $5, 'x')`,
  [o.veiculo ?? viatura, o.data, o.litros, o.custo, o.contador ?? null])

beforeAll(async () => {
  db = await criarBanco()
  admin     = await utilizador('admin', 'admin@t.pt')
  gestor    = await utilizador('gestor', 'gestor@t.pt')
  mecanico  = await utilizador('mecanico', 'carlos@t.pt')
  armazem   = await utilizador('armazem', 'arm@t.pt')
  leitura   = await utilizador('leitura', 'lei@t.pt')
  motorista = await utilizador('motorista', 'mot@t.pt')
  viatura = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao, km_registo, created_at)
                             VALUES ('Carrinha', '11-AA-11', 1000, '2025-01-10') RETURNING id`)).rows[0].id
  outra   = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Giratória', 'GIR-01') RETURNING id`)).rows[0].id
  propria = (await db.query(`SELECT id FROM public.frota_oficinas WHERE interna`)).rows[0].id
  externa = (await db.query(`INSERT INTO public.frota_oficinas (nome) VALUES ('Bateria Messines') RETURNING id`)).rows[0].id
}, 120_000)

describe('frota_atualizar_oficina', () => {
  it('renomeia e o histórico mostra o nome atual (também nos registos antigos)', async () => {
    await manutencao({ data: '2026-10-05', custo: 50, oficina: externa, oficinaNome: 'Bateria Messines' })
    const r = await atualizar(mecanico, externa, '  Baterias Messines ', true)
    expect(r).toMatchObject({ id: externa, nome: 'Baterias Messines', ativo: true, interna: false })
    const h = await q(gestor, `SELECT oficina, oficina_interna FROM public.frota_historico_manutencoes($1, '2026-10-05', '2026-10-05')`, [viatura])
    expect(h).toEqual([{ oficina: 'Baterias Messines', oficina_interna: false }])
  })

  it('desativa e reativa uma oficina externa', async () => {
    expect((await atualizar(gestor, externa, 'Baterias Messines', false)).ativo).toBe(false)
    expect((await atualizar(gestor, externa, 'Baterias Messines', true)).ativo).toBe(true)
  })

  it('a oficina própria muda de nome mas não se desativa', async () => {
    await expect(atualizar(admin, propria, 'Oficina própria', false)).rejects.toThrow(/oficina própria não pode ser desativada/i)
    expect((await atualizar(admin, propria, 'Oficina ENCIVIL', true)).interna).toBe(true)
    await atualizar(admin, propria, 'Oficina própria', true)
  })

  it('validações: nome curto, nome repetido, oficina inexistente', async () => {
    await expect(atualizar(admin, externa, ' x ', true)).rejects.toThrow(/nome da oficina/i)
    await expect(atualizar(admin, externa, 'oficina PRÓPRIA', true)).rejects.toThrow(/duplicate|unique|único/i)
    await expect(atualizar(admin, '00000000-0000-0000-0000-000000000000', 'Nova', true)).rejects.toThrow(/oficina não encontrada/i)
  })

  it('armazém, leitura e motorista não alteram; UPDATE direto deixou de ser possível', async () => {
    for (const uid of [armazem, leitura, motorista]) {
      await expect(atualizar(uid, externa, 'Outra', true)).rejects.toThrow(/permissão/i)
    }
    await expect(q(mecanico, `UPDATE public.frota_oficinas SET interna = true WHERE id = $1`, [externa])).rejects.toThrow(/permission denied/i)
  })
})

describe('frota_historico_manutencoes: oficina_interna', () => {
  it('marca as manutenções da oficina própria', async () => {
    await manutencao({ data: '2026-10-06', oficina: propria, oficinaNome: 'Oficina própria' })
    const h = await q(gestor, `SELECT oficina, oficina_interna, custo FROM public.frota_historico_manutencoes($1, '2026-10-06', '2026-10-06')`, [viatura])
    expect(h).toEqual([{ oficina: 'Oficina própria', oficina_interna: true, custo: null }])
  })
})

describe('frota_custo_viatura', () => {
  beforeAll(async () => {
    // Antes do período: conta para a leitura inicial, não para os custos
    await abastecer({ data: '2026-08-30', litros: 40, custo: 70, contador: 20000 })
    await manutencao({ data: '2026-08-30', custo: 999, km: 20000 })
    // No período (setembro)
    await abastecer({ data: '2026-09-05', litros: 50, custo: 85.5, contador: 20400 })
    await abastecer({ data: '2026-09-25', litros: 30, custo: 51, contador: 21000 })
    await manutencao({ data: '2026-09-15', custo: 120, km: 20700 })
    // Outra viatura no mesmo período não conta
    await abastecer({ veiculo: outra, data: '2026-09-10', litros: 99, custo: 999, contador: 5 })
    // Fatura com uma linha VIATURA desta viatura e outra de outra viatura
    const f = (await db.query(`INSERT INTO public.faturas_fornecedor (fornecedor, numero_fatura, estado, data_fatura)
                               VALUES ('Pneus Norte', 'FT 9/2026', 'CLASSIFICADA', '2026-09-16') RETURNING id`)).rows[0].id
    await db.query(`INSERT INTO public.linhas_fatura (fatura_id, descricao, total_linha, destino, veiculo_id) VALUES
                    ($1, 'Pneu', 100, 'VIATURA', $2), ($1, 'Válvula', 20, 'VIATURA', $2), ($1, 'Pneu GIR', 500, 'VIATURA', $3)`, [f, viatura, outra])
  })

  it('soma oficina e combustível do período, com as leituras de início e fim', async () => {
    const r = await custo(gestor, viatura, '2026-09-01', '2026-09-30')
    expect(Number(r.oficina_externo)).toBe(120)
    expect(Number(r.oficina_pecas)).toBe(0)
    expect(r.intervencoes).toBe(1)
    expect(Number(r.combustivel)).toBe(136.5)
    expect(Number(r.litros)).toBe(80)
    expect(r.abastecimentos).toBe(2)
    expect(Number(r.leitura_inicio)).toBe(20000)
    expect(Number(r.leitura_fim)).toBe(21000)
    expect(r.unidade).toBe('km')
  })

  it('traz as faturas VIATURA desta viatura, somadas por fatura', async () => {
    const r = await custo(gestor, viatura, '2026-09-01', '2026-09-30')
    expect(r.faturas).toHaveLength(1)
    expect(r.faturas[0]).toMatchObject({ fornecedor: 'Pneus Norte', numero: 'FT 9/2026', data: '2026-09-16' })
    expect(Number(r.faturas[0].total)).toBe(120)
  })

  it('sem leituras antes do período, o início é a primeira leitura dentro dele', async () => {
    const r = await custo(gestor, viatura, '2025-01-10', '2025-01-31')
    expect(Number(r.leitura_inicio)).toBe(1000)
    expect(Number(r.leitura_fim)).toBe(1000)
    expect(Number(r.combustivel)).toBe(0)
    expect(r.faturas).toEqual([])
  })

  it('mecânico e leitura veem; motorista e período inválido são recusados', async () => {
    expect((await custo(mecanico, viatura, '2026-09-01', '2026-09-30')).intervencoes).toBe(1)
    expect((await custo(leitura, viatura, '2026-09-01', '2026-09-30')).intervencoes).toBe(1)
    await expect(custo(motorista, viatura, '2026-09-01', '2026-09-30')).rejects.toThrow(/permissão/i)
    await expect(custo(gestor, viatura, '2026-09-30', '2026-09-01')).rejects.toThrow(/período inválido/i)
  })
})
