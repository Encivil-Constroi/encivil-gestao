// @vitest-environment node
// Entradas e saídas da oficina (20261223090000): abrir/fechar com o estado da viatura, motivo e nota,
// devolução "para oficina", ligação das manutenções, dias parados e custo da oficina na obra.
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { criarBanco, como } from './pg-harness.mjs'

let db, admin, gestor, mecanico, leitura, motorista, armazem, colab, obra, hoje

async function utilizador(role, email) {
  const { rows } = await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [email])
  await db.query(`UPDATE public.profiles SET role = $1, nome = $2 WHERE id = $3`, [role, email.split('@')[0], rows[0].id])
  return rows[0].id
}
const u = (uid, fn) => como(db, { papel: 'authenticated', uid }, fn)
const q = async (uid, sql, p = []) => (await u(uid, tx => tx.query(sql, p))).rows
const r1 = async (uid, sql, p = []) => (await q(uid, sql, p))[0].r

const novaViatura = async (nome) => (await db.query(
  `INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ($1, $1) RETURNING id`, [nome])).rows[0].id
const entrar = (uid, v, motivo, nota = null) => r1(uid, `SELECT public.frota_entrar_oficina($1, $2, $3) AS r`, [v, motivo, nota])
const estado = (uid, v, e) => q(uid, `SELECT public.definir_estado_viatura($1, $2)`, [v, e])
const aberta = async v => (await db.query(
  `SELECT * FROM public.frota_oficina_entradas WHERE veiculo_id = $1 AND saida IS NULL`, [v])).rows[0]
const paragens = (uid, desde, ate, v = null) => r1(uid, `SELECT public.frota_paragens_oficina($1, $2, $3) AS r`, [desde, ate, v])
const manutencao = async (v, data, custo) => (await db.query(
  `INSERT INTO public.veiculo_manutencoes (veiculo_id, descricao, data, custo) VALUES ($1, 'Trabalho', $2, $3) RETURNING id, entrada_id`,
  [v, data, custo])).rows[0]
const inserirEntrada = (v, entrada, saida, motivo = 'AVARIA', obraId = null) => db.query(
  `INSERT INTO public.frota_oficina_entradas (veiculo_id, entrada, saida, motivo, obra_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
  [v, entrada, saida, motivo, obraId]).then(r => r.rows[0].id)

const INV = JSON.stringify({ colete: true, triangulo: true, documentos: true, macaco: true })
const entregar = (v, data) => q(gestor,
  `SELECT public.entregar_viatura($1, $2, $3, $4, 1000, 'METADE', 'OK', 'OK', 'OK', 'OK', 'OK', $5::jsonb, '[]'::jsonb, NULL) AS id`,
  [v, colab, obra, data, INV])
const devolver = (v, data, paraOficina, obs = null) => q(gestor,
  `SELECT public.devolver_viatura($1, $2, 1200, 'QUARTO', 'OK', 'OK', 'OK', 'OK', 'OK', $3::jsonb, '[]'::jsonb, $4, $5) AS id`,
  [v, data, INV, obs, paraOficina])
const custoObra = (uid, desde, ate) => r1(uid, `SELECT public.custos_consolidados_por_obra($1, $2, $3) AS r`, [obra, desde, ate])

beforeAll(async () => {
  db = await criarBanco()
  admin     = await utilizador('admin', 'admin@t.pt')
  gestor    = await utilizador('gestor', 'gestor@t.pt')
  mecanico  = await utilizador('mecanico', 'carlos@t.pt')
  leitura   = await utilizador('leitura', 'lei@t.pt')
  motorista = await utilizador('motorista', 'mot@t.pt')
  armazem   = await utilizador('armazem', 'arm@t.pt')
  colab = (await db.query(`INSERT INTO public.colaboradores (nome, numero_mecan, cargo) VALUES ('Rui', 'M1', 'Motorista') RETURNING id`)).rows[0].id
  obra  = (await db.query(`INSERT INTO public.obras (nome) VALUES ('Moradia Faro') RETURNING id`)).rows[0].id
  hoje  = (await db.query(`SELECT public._hoje_pt()::text AS d`)).rows[0].d
}, 120_000)

describe('entrar e sair da oficina', () => {
  it('entra com motivo e nota, aparece em curso e sai com a data de hoje', async () => {
    const v = await novaViatura('AA-01')
    const e = await entrar(mecanico, v, 'AVARIA', '  travões a chiar ')
    expect(e).toMatchObject({ veiculo_id: v, entrada: hoje, motivo: 'AVARIA', nota: 'travões a chiar' })
    const curso = await q(leitura, `SELECT veiculo_id, motivo, nota, dias, trabalhos FROM public.frota_oficina_em_curso() WHERE veiculo_id = $1`, [v])
    expect(curso).toEqual([{ veiculo_id: v, motivo: 'AVARIA', nota: 'travões a chiar', dias: 0, trabalhos: 0 }])

    await estado(mecanico, v, 'LIVRE')
    const { rows } = await db.query(`SELECT saida::text AS saida, fechado_por FROM public.frota_oficina_entradas WHERE id = $1`, [e.id])
    expect(rows[0]).toEqual({ saida: hoje, fechado_por: mecanico })
    expect(await aberta(v)).toBeUndefined()
  })

  it('o botão antigo abre a entrada com motivo por indicar; o mecânico indica-o depois', async () => {
    const v = await novaViatura('AA-02')
    await estado(gestor, v, 'OFICINA')
    const e = await aberta(v)
    expect(e.motivo).toBeNull()
    const r = await r1(mecanico, `SELECT public.frota_atualizar_entrada_oficina($1, 'REVISAO', 'revisão dos 100 mil') AS r`, [e.id])
    expect(r).toMatchObject({ motivo: 'REVISAO', nota: 'revisão dos 100 mil' })
  })

  it('validações: motivo, viatura já na oficina, viatura em uso, nota longa', async () => {
    const v = await novaViatura('AA-03')
    await expect(entrar(mecanico, v, null)).rejects.toThrow(/motivo/i)
    await expect(entrar(mecanico, v, 'FERIAS')).rejects.toThrow(/motivo/i)
    await expect(entrar(mecanico, v, 'OUTRO', 'x'.repeat(501))).rejects.toThrow(/500 caracteres/i)
    await entrar(mecanico, v, 'OUTRO')
    await expect(entrar(mecanico, v, 'OUTRO')).rejects.toThrow(/já está na oficina/i)
    const w = await novaViatura('AA-04')
    await entregar(w, hoje)
    await expect(entrar(mecanico, w, 'AVARIA')).rejects.toThrow(/em uso/i)
  })

  it('nunca há duas entradas abertas para a mesma viatura', async () => {
    const v = await novaViatura('AA-05')
    await entrar(mecanico, v, 'AVARIA')
    await expect(inserirEntrada(v, hoje, null)).rejects.toThrow(/duplicate|unique/i)
  })

  it('a devolução "para oficina" abre a entrada com a obra e as observações da devolução', async () => {
    const v = await novaViatura('AA-06')
    await entregar(v, hoje)
    await devolver(v, hoje, true, 'Embraiagem a patinar')
    const e = await aberta(v)
    expect(e).toMatchObject({ obra_id: obra, motivo: null, nota: 'Embraiagem a patinar' })
    expect(e.devolucao_id).not.toBeNull()
    const curso = await q(gestor, `SELECT obra_nome FROM public.frota_oficina_em_curso() WHERE veiculo_id = $1`, [v])
    expect(curso[0].obra_nome).toBe('Moradia Faro')
  })

  it('a devolução normal não abre entrada', async () => {
    const v = await novaViatura('AA-07')
    await entregar(v, hoje)
    await devolver(v, hoje, false)
    expect(await aberta(v)).toBeUndefined()
  })
})

describe('permissões', () => {
  it('armazém, leitura e motorista não põem na oficina; ninguém escreve direto na tabela', async () => {
    const v = await novaViatura('AA-08')
    for (const uid of [armazem, leitura, motorista]) {
      await expect(entrar(uid, v, 'AVARIA')).rejects.toThrow(/permissão/i)
    }
    await expect(q(mecanico, `INSERT INTO public.frota_oficina_entradas (veiculo_id, entrada) VALUES ($1, CURRENT_DATE)`, [v]))
      .rejects.toThrow(/permission denied/i)
    const e = await entrar(mecanico, v, 'AVARIA')
    await expect(r1(leitura, `SELECT public.frota_atualizar_entrada_oficina($1, 'OUTRO') AS r`, [e.id])).rejects.toThrow(/permissão/i)
  })

  it('o motorista não vê as entradas nem as paragens', async () => {
    expect(await q(motorista, `SELECT * FROM public.frota_oficina_entradas`)).toEqual([])
    expect(await q(motorista, `SELECT * FROM public.frota_oficina_em_curso()`)).toEqual([])
    await expect(paragens(motorista, '2026-01-01', '2026-12-31')).rejects.toThrow(/permissão/i)
  })
})

describe('manutenções ligadas à entrada', () => {
  it('liga à entrada que cobre a data; fora dela fica sem ligação', async () => {
    const v = await novaViatura('BB-01')
    const id = await inserirEntrada(v, '2026-03-10', '2026-03-12')
    expect((await manutencao(v, '2026-03-11', 80)).entrada_id).toBe(id)
    expect((await manutencao(v, '2026-03-12', 20)).entrada_id).toBe(id)
    expect((await manutencao(v, '2026-03-20', 10)).entrada_id).toBeNull()
  })
})

describe('frota_paragens_oficina', () => {
  it('conta dias de calendário: mesmo dia = 1, corta nas pontas do período, a aberta conta até hoje', async () => {
    const v = await novaViatura('CC-01')
    await inserirEntrada(v, '2026-05-04', '2026-05-04', 'REVISAO')
    await inserirEntrada(v, '2026-05-28', '2026-06-03', 'AVARIA')
    const maio = await paragens(gestor, '2026-05-01', '2026-05-31', v)
    expect(maio).toMatchObject({ dias: 5, entradas: 2 })
    expect(maio.por_motivo).toEqual([
      { motivo: 'AVARIA', entradas: 1, dias: 4 },
      { motivo: 'REVISAO', entradas: 1, dias: 1 },
    ])
    expect(maio.por_viatura).toEqual([{ veiculo_id: v, nome: 'CC-01', identificacao: 'CC-01', entradas: 2, dias: 5 }])

    const w = await novaViatura('CC-02')
    const ontem = (await db.query(`SELECT (public._hoje_pt() - 1)::text AS d`)).rows[0].d
    await inserirEntrada(w, ontem, null)
    expect((await paragens(leitura, ontem, '2099-12-31', w)).dias).toBe(2)
  })

  it('período inválido', async () => {
    await expect(paragens(gestor, '2026-05-02', '2026-05-01')).rejects.toThrow(/período inválido/i)
  })
})

describe('custo da oficina na obra', () => {
  it('conta a manutenção da viatura que veio da obra e a da viatura entregue nesse dia; não conta a viatura livre', async () => {
    const vindaDaObra = await novaViatura('DD-01')
    const ent = await inserirEntrada(vindaDaObra, '2026-08-03', '2026-08-05', 'AVARIA', obra)
    await db.query(`INSERT INTO public.veiculo_manutencoes (veiculo_id, descricao, data, custo, entrada_id) VALUES ($1, 'Embraiagem', '2026-08-04', 300, $2)`, [vindaDaObra, ent])

    const naObra = await novaViatura('DD-02')
    await entregar(naObra, '2026-08-01')
    await manutencao(naObra, '2026-08-10', 45.5)

    const livre = await novaViatura('DD-03')
    await manutencao(livre, '2026-08-10', 999)

    const c = await custoObra(admin, '2026-08-01', '2026-08-31')
    expect(Number(c.oficina)).toBe(345.5)
    expect(Number(c.total)).toBeGreaterThanOrEqual(345.5)
    const fora = await custoObra(admin, '2026-09-01', '2026-09-30')
    expect(Number(fora.oficina)).toBe(0)
  })

  it('soma as peças do armazém ao serviço externo', async () => {
    const v = await novaViatura('DD-04')
    const ent = await inserirEntrada(v, '2026-10-01', '2026-10-01', 'REVISAO', obra)
    const m = (await db.query(`INSERT INTO public.veiculo_manutencoes (veiculo_id, descricao, data, custo, entrada_id)
                                VALUES ($1, 'Óleo', '2026-10-01', NULL, $2) RETURNING id`, [v, ent])).rows[0].id
    const prod = (await db.query(`INSERT INTO public.produtos (codigo, nome, categoria, unidade, stock_atual, custo_unitario) VALUES ('OL-1', 'Óleo 5W30', 'Oficina', 'L', 0, 8) RETURNING id`)).rows[0].id
    await db.query(`INSERT INTO public.veiculo_manutencao_pecas (manutencao_id, veiculo_id, produto_id, quantidade, custo_unitario)
                    VALUES ($1, $2, $3, 5, 8)`, [m, v, prod])
    expect(Number((await custoObra(admin, '2026-10-01', '2026-10-01')).oficina)).toBe(40)
  })
})

describe('migration', () => {
  it('é idempotente e cria a entrada das viaturas que já estavam na oficina', async () => {
    const v = await novaViatura('EE-01')
    await db.query(`ALTER TABLE public.comb_veiculos DISABLE TRIGGER trg_frota_oficina_estado`)
    await db.query(`UPDATE public.comb_veiculos SET estado_operacional = 'OFICINA' WHERE id = $1`, [v])
    await db.query(`ALTER TABLE public.comb_veiculos ENABLE TRIGGER trg_frota_oficina_estado`)
    expect(await aberta(v)).toBeUndefined()

    const sql = readFileSync(new URL('../migrations/20261223090000_frota_oficina_entradas.sql', import.meta.url), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    const e = await aberta(v)
    expect(e).toMatchObject({ motivo: null, nota: 'Já estava na oficina antes deste registo.' })
    const { rows } = await db.query(`SELECT count(*)::int AS n FROM public.frota_oficina_entradas WHERE veiculo_id = $1`, [v])
    expect(rows[0].n).toBe(1)
  })
})
