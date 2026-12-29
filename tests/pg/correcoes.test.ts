/**
 * Correções da versão 2.20 (migração 20261224000001_correcoes.sql): estoque que muda
 * durante a edição, envio repetido, busca de clientes, peça arquivada e LGPD.
 */
import { randomUUID } from 'crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { variantSku } from '@shared/sku'
import { as, createDb, createUser, failure, rows, rpc } from './harness'

type Sale = { id: string; number: number; total_cents: number }
type Return = { id: string; number: number; new_sale: Sale | null }

let db: PGlite
let dona: string
let vendedora: string
let pid: string
let p: string // Preto P, 3 unidades
let m: string // Preto M, 5 unidades

const payload = (over: {
  id?: string
  p: { quantity: number; base_quantity?: number }
  m?: { quantity: number; base_quantity?: number }
}): object => ({
  id: over.id,
  sku: 'BC0001',
  name: 'Legging Aurora',
  description: '',
  brand: 'Black Cherry',
  category_id: null,
  variants: [
    { size: 'P', ...over.p },
    { size: 'M', ...(over.m ?? { quantity: 5 }) }
  ].map((v) => ({
    color: 'Preto',
    cost_cents: 4500,
    price_cents: 12990,
    sku: variantSku('BC0001', 'Preto', v.size),
    ...v
  })),
  photos: []
})

const save = (over: Parameters<typeof payload>[0]): Promise<{ id: string }> =>
  as(db, dona, (tx) => rpc<{ id: string }>(tx, 'save_product', payload(over)))

const sell = (who: string, over: Record<string, unknown> = {}): Promise<Sale> =>
  as(db, who, (tx) =>
    rpc<Sale>(tx, 'register_sale', {
      payment_method: 'pix',
      items: [{ variant_id: p, quantity: 1 }],
      ...over
    })
  )

const stock = async (variant: string): Promise<number> =>
  (
    await rows<{ quantity: number }>(db, 'select quantity from product_variants where id = $1', [
      variant
    ])
  )[0].quantity

const count = async (table: string): Promise<number> =>
  (await rows<{ n: number }>(db, `select count(*)::integer as n from ${table}`))[0].n

beforeEach(async () => {
  db = await createDb()
  dona = await createUser(db, 'dona@teste')
  vendedora = await createUser(db, 'vendedora@teste')
  pid = (await save({ p: { quantity: 3 } })).id
  const vs = await rows<{ id: string }>(
    db,
    'select id from product_variants where product_id = $1 order by position',
    [pid]
  )
  p = vs[0].id
  m = vs[1].id
})
afterEach(() => db.close())

describe('editar a peça enquanto outra pessoa vende', () => {
  it('salvar sem mexer na quantidade não desfaz a venda nem vira compra', async () => {
    await sell(vendedora) // a dona abriu o cadastro com 3; agora há 2
    await save({
      id: pid,
      p: { quantity: 3, base_quantity: 3 },
      m: { quantity: 5, base_quantity: 5 }
    })
    expect(await stock(p)).toBe(2)
    expect(await rows(db, "select 1 from stock_movements where type = 'ajuste'")).toEqual([])
  })

  it('a mudança feita na tela é somada ao estoque de agora', async () => {
    await sell(vendedora)
    await save({
      id: pid,
      p: { quantity: 5, base_quantity: 3 }, // chegaram 2
      m: { quantity: 4, base_quantity: 5 }
    })
    expect(await stock(p)).toBe(4)
    expect(await stock(m)).toBe(4)
    expect(
      await rows(
        db,
        "select quantity, reason from stock_movements where type = 'ajuste' order by quantity"
      )
    ).toEqual([
      { quantity: -1, reason: 'Quantidade alterada no cadastro da peça' },
      { quantity: 2, reason: 'Quantidade alterada no cadastro da peça' }
    ])
  })

  it('se tirar mais do que sobrou, recusa e explica; nada é gravado', async () => {
    await sell(vendedora, { items: [{ variant_id: p, quantity: 2 }] })
    const e = await failure(save({ id: pid, p: { quantity: 0, base_quantity: 3 } }))
    expect(e.code).toBe('BC409')
    expect(e.message).toMatch(/Preto.*P.*mudou/)
    expect(await stock(p)).toBe(1)
  })

  it('sem a quantidade de partida (versão antiga do app), vale o total enviado', async () => {
    await save({ id: pid, p: { quantity: 9 } })
    expect(await stock(p)).toBe(9)
  })
})

describe('envio repetido (internet caiu depois de gravar)', () => {
  it('venda: a mesma chave devolve a mesma venda e baixa o estoque uma vez só', async () => {
    const request_id = randomUUID()
    const first = await sell(vendedora, { request_id })
    const again = await sell(vendedora, { request_id })
    expect(again).toEqual(first)
    expect(await count('sales')).toBe(1)
    expect(await stock(p)).toBe(2)
  })

  it('venda: mesma chave com outro conteúdo é recusada, com o número da que já existe', async () => {
    const request_id = randomUUID()
    const first = await sell(vendedora, { request_id })
    const e = await failure(
      sell(vendedora, { request_id, items: [{ variant_id: p, quantity: 2 }] })
    )
    expect(e.code).toBe('BC409')
    expect(e.message).toContain(`nº ${first.number}`)
    expect(await stock(p)).toBe(2)
  })

  it('a chave de uma pessoa não serve para outra ver a venda', async () => {
    const request_id = randomUUID()
    await sell(dona, { request_id })
    const e = await failure(sell(vendedora, { request_id }))
    expect(e.code).toBe('BC409')
    expect(e.message).not.toMatch(/nº/)
  })

  it('venda recusada não gasta a chave: dá para corrigir e tentar de novo', async () => {
    const request_id = randomUUID()
    await failure(sell(vendedora, { request_id, items: [{ variant_id: p, quantity: 99 }] }))
    await sell(vendedora, { request_id })
    expect(await count('sales')).toBe(1)
  })

  it('sem chave (versão antiga do app) continua funcionando', async () => {
    await sell(vendedora)
    await sell(vendedora)
    expect(await count('sales')).toBe(2)
  })

  it('troca: a mesma chave não devolve a peça duas vezes', async () => {
    const s = await sell(dona, { items: [{ variant_id: p, quantity: 2 }] })
    const [item] = await rows<{ id: string }>(db, 'select id from sale_items where sale_id = $1', [
      s.id
    ])
    const send = (over: object = {}): Promise<Return> =>
      as(db, dona, (tx) =>
        rpc<Return>(tx, 'register_return', {
          sale_id: s.id,
          items: [{ sale_item_id: item.id, quantity: 1 }],
          new_items: [{ variant_id: m, quantity: 1 }],
          request_id,
          ...over
        })
      )
    const request_id = randomUUID()
    const first = await send()
    expect(await send()).toEqual(first)
    expect(await count('sale_returns')).toBe(1)
    expect(await stock(p)).toBe(2) // 3 − 2 + 1
    expect(await stock(m)).toBe(4)
    const e = await failure(send({ reason: 'outra coisa' }))
    expect(e).toMatchObject({ code: 'BC409' })
    expect(e.message).toContain(`nº ${first.number}`)
  })

  it('ninguém lê a tabela de chaves pela API', async () => {
    const e = await failure(as(db, dona, (tx) => tx.query('select * from private.requests')))
    expect(e.code).toBe('42501')
  })
})

describe('peça arquivada', () => {
  it('não entra em venda nem em troca', async () => {
    const s = await sell(dona)
    const [item] = await rows<{ id: string }>(db, 'select id from sale_items')
    await as(db, dona, (tx) => rpc(tx, 'set_product_archived', pid, true))
    const e = await failure(sell(vendedora))
    expect(e.code).toBe('BC400')
    expect(e.message).toMatch(/Legging Aurora.*arquivada/)
    const t = await failure(
      as(db, dona, (tx) =>
        rpc(tx, 'register_return', {
          sale_id: s.id,
          items: [{ sale_item_id: item.id, quantity: 1 }],
          new_items: [{ variant_id: m, quantity: 1 }]
        })
      )
    )
    expect(t.message).toMatch(/arquivada/)
    // Devolver o dinheiro de uma peça arquivada continua possível.
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: s.id,
        items: [{ sale_item_id: item.id, quantity: 1 }],
        reason: 'defeito'
      })
    )
    expect(await stock(p)).toBe(3)
  })
})

describe('clientes', () => {
  const mk = (name: string, whatsapp: string): Promise<{ customer: { id: string } }> =>
    as(db, dona, (tx) => rpc(tx, 'create_customer', { name, whatsapp }))
  const search = (q: string): Promise<{ name: string }[]> =>
    as(db, vendedora, (tx) => rpc(tx, 'search_customers', q))

  it('zeros não contam nos 3 números da busca', async () => {
    await mk('Ana', '11987654321')
    await mk('Bia', '21912345678')
    for (const q of ['000', '001', '00 1', '0-0-0', '0011']) expect(await search(q)).toEqual([])
    expect((await search('0119')).map((c) => c.name)).toEqual(['Ana'])
    expect((await search('987')).map((c) => c.name)).toEqual(['Ana'])
  })

  it('apagar cliente limpa também o que foi escrito nas vendas e trocas dela', async () => {
    const ana = (await mk('Ana', '11987654321')).customer.id
    const s = await sell(dona, { customer_id: ana, notes: 'Ana pediu para entregar na rua X' })
    const c = await sell(dona, { customer_id: ana })
    const other = await sell(dona, { notes: 'sem cliente' })
    const [item] = await rows<{ id: string }>(db, 'select id from sale_items where sale_id = $1', [
      s.id
    ])
    const t = await as(db, dona, (tx) =>
      rpc<Return>(tx, 'register_return', {
        sale_id: s.id,
        items: [{ sale_item_id: item.id, quantity: 1 }],
        new_items: [{ variant_id: m, quantity: 1 }],
        reason: 'Ana engordou'
      })
    )
    await as(db, dona, (tx) => rpc(tx, 'cancel_sale', c.id, 'Ana desistiu'))
    await as(db, dona, (tx) => rpc(tx, 'anonymize_customer', ana))
    const sales = await rows(
      db,
      'select id, notes, cancel_reason, customer_name from sales order by number'
    )
    expect(sales).toEqual([
      { id: s.id, notes: null, cancel_reason: null, customer_name: null },
      { id: c.id, notes: null, cancel_reason: null, customer_name: null },
      { id: other.id, notes: 'sem cliente', cancel_reason: null, customer_name: null },
      {
        id: t.new_sale!.id,
        notes: `Troca nº ${t.number} da venda nº ${s.number}`, // escrito pelo sistema: fica
        cancel_reason: null,
        customer_name: null
      }
    ])
    expect(await rows(db, 'select reason from sale_returns')).toEqual([{ reason: null }])
  })
})

describe('id que não existe avisa em vez de fingir que deu certo', () => {
  it('arquivar peça e mudar papel', async () => {
    const ghost = randomUUID()
    expect(
      await failure(as(db, dona, (tx) => rpc(tx, 'set_product_archived', ghost, true)))
    ).toMatchObject({ code: 'BC400' })
    expect(
      await failure(as(db, dona, (tx) => rpc(tx, 'set_user_role', ghost, 'vendedora', true)))
    ).toMatchObject({ code: 'BC400' })
  })
})
