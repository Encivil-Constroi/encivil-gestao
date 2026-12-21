// @vitest-environment node
// Reforma da oficina (20261221120000): oficinas em lista, foto/nº da fatura, peças do armazém
// com saída de stock para a viatura (custo automático), destino VIATURA nas faturas e custos
// da oficina = serviço externo + peças.
import { describe, it, expect, beforeAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { criarBanco, como } from './pg-harness.mjs'

let db, admin, gestor, mecanico, armazem, leitura, motorista, viatura, outraViatura, filtro, oleo, item, propria

async function utilizador(role, email) {
  const { rows } = await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [email])
  await db.query(`UPDATE public.profiles SET role = $1, nome = $2 WHERE id = $3`, [role, email.split('@')[0], rows[0].id])
  return rows[0].id
}
const u = (uid, fn) => como(db, { papel: 'authenticated', uid }, fn)
const q = async (uid, sql, p = []) => (await u(uid, tx => tx.query(sql, p))).rows

const passagem = (uid, o = {}) => q(uid,
  `SELECT public.frota_registar_passagem($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb) AS r`,
  [o.veiculo ?? viatura, o.data ?? '2026-12-10', o.km ?? 1000, o.oficina ?? null, o.faturaNumero ?? null,
   o.foto ?? null, o.obs ?? null,
   JSON.stringify(o.linhas ?? [{ descricao: 'Troca de pastilhas', custo: o.custo ?? null }]),
   JSON.stringify(o.pecas ?? [])]).then(r => r[0].r)

const stock = async id => Number((await db.query(`SELECT stock_atual FROM public.produtos WHERE id = $1`, [id])).rows[0].stock_atual)

beforeAll(async () => {
  db = await criarBanco()
  admin     = await utilizador('admin', 'admin@t.pt')
  gestor    = await utilizador('gestor', 'gestor@t.pt')
  mecanico  = await utilizador('mecanico', 'carlos@t.pt')
  armazem   = await utilizador('armazem', 'arm@t.pt')
  leitura   = await utilizador('leitura', 'lei@t.pt')
  motorista = await utilizador('motorista', 'mot@t.pt')
  viatura      = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Carrinha', '11-AA-11') RETURNING id`)).rows[0].id
  outraViatura = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Giratória', 'GIR-01') RETURNING id`)).rows[0].id
  filtro = (await db.query(`INSERT INTO public.produtos (codigo, nome, categoria, unidade, stock_atual, stock_minimo, custo_unitario)
                            VALUES ('FLT-1', 'Filtro de óleo', 'Oficina', 'un', 10, 0, 12.5) RETURNING id`)).rows[0].id
  oleo   = (await db.query(`INSERT INTO public.produtos (codigo, nome, categoria, unidade, stock_atual, stock_minimo, custo_unitario)
                            VALUES ('OLE-1', 'Óleo 5W30', 'Oficina', 'L', 20, 0, 6) RETURNING id`)).rows[0].id
  item = (await db.query(`SELECT id FROM public.frota_itens_catalogo ORDER BY ordem LIMIT 1`)).rows[0].id
  propria = (await db.query(`SELECT id FROM public.frota_oficinas WHERE interna`)).rows[0]?.id
}, 120_000)

describe('oficinas', () => {
  it('há uma "Oficina própria" interna de origem', () => {
    expect(propria).toBeTruthy()
  })

  it('quem escreve na frota cria oficinas; nome repetido (maiúsculas/espaços) é recusado', async () => {
    const [o] = await q(mecanico, `INSERT INTO public.frota_oficinas (nome) VALUES ('Auto Silva') RETURNING id, interna, ativo`)
    expect(o).toMatchObject({ interna: false, ativo: true })
    await expect(q(gestor, `INSERT INTO public.frota_oficinas (nome) VALUES ('  auto silva ')`)).rejects.toThrow(/duplicate|único|unique/i)
  })

  it('armazém e leitura não criam oficinas; motorista nem as vê', async () => {
    await expect(q(armazem, `INSERT INTO public.frota_oficinas (nome) VALUES ('X Lda')`)).rejects.toThrow(/row-level security/i)
    await expect(q(leitura, `INSERT INTO public.frota_oficinas (nome) VALUES ('Y Lda')`)).rejects.toThrow(/row-level security/i)
    expect((await q(leitura, `SELECT 1 FROM public.frota_oficinas`)).length).toBeGreaterThan(0)
    expect(await q(motorista, `SELECT 1 FROM public.frota_oficinas`)).toEqual([])
  })
})

describe('frota_registar_passagem', () => {
  it('serviço externo: grava oficina (id e nome), nº e foto da fatura em todas as linhas', async () => {
    const [ofi] = await q(admin, `INSERT INTO public.frota_oficinas (nome) VALUES ('Pneus Norte') RETURNING id`)
    const foto = `viaturas/${viatura}/fatura_1734567890123.jpg`
    const r = await passagem(mecanico, {
      oficina: ofi.id, faturaNumero: 'FT 2026/155', foto,
      linhas: [{ item_id: item, custo: 80, atualiza: true }, { descricao: 'Alinhamento', custo: 35 }],
    })
    expect(r.ids).toHaveLength(2)
    const linhas = (await db.query(`SELECT oficina, oficina_id, fatura_numero, fatura_foto_path, custo FROM public.veiculo_manutencoes
                                    WHERE id = ANY($1::uuid[]) ORDER BY custo`, [r.ids])).rows
    expect(linhas.map(l => [l.oficina, l.oficina_id, l.fatura_numero, l.fatura_foto_path, Number(l.custo)])).toEqual([
      ['Pneus Norte', ofi.id, 'FT 2026/155', foto, 35],
      ['Pneus Norte', ofi.id, 'FT 2026/155', foto, 80],
    ])
  })

  it('peças do armazém: saída de stock VIATURA com o custo do artigo, ligada à 1.ª linha', async () => {
    const antes = [await stock(filtro), await stock(oleo)]
    const r = await passagem(mecanico, {
      oficina: propria, linhas: [{ descricao: 'Mudança de óleo' }],
      pecas: [{ produto_id: filtro, quantidade: 1 }, { produto_id: oleo, quantidade: 4.5 }],
    })
    expect([await stock(filtro), await stock(oleo)]).toEqual([antes[0] - 1, antes[1] - 4.5])
    const pecas = (await db.query(
      `SELECT p.manutencao_id, p.veiculo_id, p.quantidade, p.custo_unitario, m.tipo, m.subtipo, m.destino_obra, m.obra_id, m.created_by
         FROM public.veiculo_manutencao_pecas p JOIN public.movimentos_stock m ON m.id = p.movimento_id
        WHERE p.manutencao_id = $1 ORDER BY p.custo_unitario`, [r.ids[0]])).rows
    expect(pecas.map(p => [p.veiculo_id, Number(p.quantidade), Number(p.custo_unitario), p.tipo, p.subtipo, p.destino_obra, p.obra_id, p.created_by]))
      .toEqual([
        [viatura, 4.5, 6, 'saida', 'VIATURA', 'Viatura 11-AA-11', null, mecanico],
        [viatura, 1, 12.5, 'saida', 'VIATURA', 'Viatura 11-AA-11', null, mecanico],
      ])
  })

  it('stock insuficiente desfaz tudo (nem manutenção nem saídas)', async () => {
    const n = Number((await db.query(`SELECT count(*) FROM public.veiculo_manutencoes`)).rows[0].count)
    const s = await stock(filtro)
    await expect(passagem(mecanico, { pecas: [{ produto_id: filtro, quantidade: 1 }, { produto_id: oleo, quantidade: 9999 }] }))
      .rejects.toThrow(/Stock insuficiente/)
    expect(Number((await db.query(`SELECT count(*) FROM public.veiculo_manutencoes`)).rows[0].count)).toBe(n)
    expect(await stock(filtro)).toBe(s)
  })

  it('validações: sem trabalhos, quantidade inválida, oficina inexistente, foto de outra viatura', async () => {
    await expect(passagem(mecanico, { linhas: [] })).rejects.toThrow(/pelo menos um trabalho/i)
    await expect(passagem(mecanico, { pecas: [{ produto_id: filtro, quantidade: 0 }] })).rejects.toThrow(/quantidade/i)
    await expect(passagem(mecanico, { oficina: randomUUID() })).rejects.toThrow(/oficina/i)
    await expect(passagem(mecanico, { foto: `viaturas/${outraViatura}/fatura_1.jpg` })).rejects.toThrow(/foto/i)
  })

  it('armazém, leitura e motorista não registam', async () => {
    for (const uid of [armazem, leitura, motorista]) {
      await expect(passagem(uid)).rejects.toThrow(/permissão/i)
    }
  })

  it('a tabela das peças só se escreve pela função', async () => {
    const [m] = await q(admin, `SELECT id FROM public.veiculo_manutencoes LIMIT 1`)
    await expect(q(admin, `INSERT INTO public.veiculo_manutencao_pecas (manutencao_id, veiculo_id, produto_id, quantidade, custo_unitario)
                           VALUES ($1, $2, $3, 1, 0)`, [m.id, viatura, filtro])).rejects.toThrow(/permission denied/i)
  })
})

describe('frota_pecas_disponiveis', () => {
  it('lista artigos ativos com stock, para quem escreve na frota', async () => {
    const r = await q(mecanico, `SELECT * FROM public.frota_pecas_disponiveis()`)
    expect(r.map(p => p.nome)).toEqual(expect.arrayContaining(['Filtro de óleo', 'Óleo 5W30']))
    expect(r.every(p => Number(p.stock_atual) > 0)).toBe(true)
    await expect(q(leitura, `SELECT * FROM public.frota_pecas_disponiveis()`)).rejects.toThrow(/permissão/i)
  })
})

describe('frota_editar_oficina_fatura', () => {
  it('muda a oficina e a fatura, e fica registado nas correções', async () => {
    const r = await passagem(mecanico, { custo: 50 })
    const [ofi] = await q(admin, `INSERT INTO public.frota_oficinas (nome) VALUES ('Oficina Central') RETURNING id`)
    await q(gestor, `SELECT public.frota_editar_oficina_fatura($1, $2, $3, NULL)`, [r.ids[0], ofi.id, 'FT 9'])
    const m = (await db.query(`SELECT oficina, oficina_id, fatura_numero FROM public.veiculo_manutencoes WHERE id = $1`, [r.ids[0]])).rows[0]
    expect(m).toEqual({ oficina: 'Oficina Central', oficina_id: ofi.id, fatura_numero: 'FT 9' })
    const e = (await db.query(`SELECT antes, depois, editado_por FROM public.veiculo_manutencao_edicoes WHERE manutencao_id = $1`, [r.ids[0]])).rows
    expect(e).toHaveLength(1)
    expect(e[0]).toMatchObject({ editado_por: gestor, depois: { oficina: 'Oficina Central', fatura_numero: 'FT 9' } })
    await expect(q(leitura, `SELECT public.frota_editar_oficina_fatura($1, NULL, NULL, NULL)`, [r.ids[0]])).rejects.toThrow(/permissão/i)
  })
})

describe('custos da oficina com peças', () => {
  it('total = serviço externo + peças; oficina interna sem custo não conta como "sem custo"', async () => {
    const v = (await db.query(`INSERT INTO public.comb_veiculos (nome, identificacao) VALUES ('Dumper', 'DMP-9') RETURNING id`)).rows[0].id
    await passagem(mecanico, { veiculo: v, data: '2026-10-02', linhas: [{ descricao: 'Embraiagem', custo: 400 }] })
    await passagem(mecanico, { veiculo: v, data: '2026-10-05', oficina: propria, linhas: [{ descricao: 'Filtro' }],
      pecas: [{ produto_id: filtro, quantidade: 2 }] })
    await passagem(mecanico, { veiculo: v, data: '2026-10-06', oficina: propria, linhas: [{ descricao: 'Aperto geral' }] })
    await passagem(mecanico, { veiculo: v, data: '2026-10-07', linhas: [{ descricao: 'Sem valor ainda' }] })
    const r = (await q(admin, `SELECT public.frota_custos_oficina('2026-10-01', '2026-10-31') AS r`))[0].r
    expect(Number(r.total)).toBe(425)
    expect(Number(r.externo)).toBe(400)
    expect(Number(r.pecas)).toBe(25)
    expect(r.intervencoes).toBe(4)
    expect(r.sem_custo).toBe(1)
    expect(r.por_viatura.map(x => [x.identificacao, Number(x.total)])).toEqual([['DMP-9', 425]])
  })

  it('o histórico traz o custo das peças de cada linha', async () => {
    const rows = await q(admin, `SELECT descricao, custo, custo_pecas FROM public.frota_historico_manutencoes(NULL, '2026-10-05', '2026-10-05', 10)`)
    expect(rows.map(x => [x.descricao, x.custo, Number(x.custo_pecas)])).toEqual([['Filtro', null, 25]])
  })
})

describe('faturas: destino VIATURA', () => {
  let fatura, linhaA, linhaB

  beforeAll(async () => {
    fatura = (await db.query(`INSERT INTO public.faturas_fornecedor (fornecedor, estado, data_fatura) VALUES ('Auto Silva', 'EXTRAIDA', '2026-10-10') RETURNING id`)).rows[0].id
    linhaA = (await db.query(`INSERT INTO public.linhas_fatura (fatura_id, descricao, descricao_norm, total_linha) VALUES ($1, 'Mão de obra', 'mao de obra', 120) RETURNING id`, [fatura])).rows[0].id
    linhaB = (await db.query(`INSERT INTO public.linhas_fatura (fatura_id, descricao, descricao_norm, total_linha) VALUES ($1, 'Pastilhas', 'pastilhas', 80) RETURNING id`, [fatura])).rows[0].id
  })

  const classificar = (uid, linhas) => q(uid, `SELECT public.classificar_e_aprender($1, $2::jsonb)`, [fatura, JSON.stringify(linhas)])

  it('VIATURA sem viatura escolhida é recusada', async () => {
    await expect(classificar(admin, [{ id: linhaA, destino: 'VIATURA', confianca: 0.9 }])).rejects.toThrow(/viatura/i)
  })

  it('VIATURA com viatura grava a viatura; outro destino limpa-a; a regra aprende o destino', async () => {
    await classificar(admin, [
      { id: linhaA, destino: 'VIATURA', veiculo_id: viatura, confianca: 0.9 },
      { id: linhaB, destino: 'SERVICO', veiculo_id: viatura, confianca: 0.9 },
    ])
    const l = (await db.query(`SELECT id, destino, veiculo_id FROM public.linhas_fatura WHERE fatura_id = $1 ORDER BY total_linha DESC`, [fatura])).rows
    expect(l.map(x => [x.destino, x.veiculo_id])).toEqual([['VIATURA', viatura], ['SERVICO', null]])
    const regra = (await db.query(`SELECT destino FROM public.regras_classificacao WHERE fornecedor = 'Auto Silva' AND descricao_norm = 'mao de obra'`)).rows[0]
    expect(regra.destino).toBe('VIATURA')
  })

  it('linhas VIATURA não entram nos custos da obra e aparecem na conferência da frota', async () => {
    const r = (await q(admin, `SELECT public.frota_custos_oficina('2026-10-01', '2026-10-31') AS r`))[0].r
    expect(Number(r.faturas_viatura)).toBe(120)
  })
})
