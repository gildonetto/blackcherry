import { describe, expect, it } from 'vitest'
import type { Transaction } from '@electric-sql/pglite'
import { createProduct, db, dona, freshScenario, variants, vendedora } from './cenario'
import { as, failure, rows, rpc } from './harness'

freshScenario()

// ─── Relatórios (etapa 7) ────────────────────────────────────────────────────

describe('relatórios (etapa 7)', () => {
  type Sale = { id: string; number: number }
  type Item = { variant_id: string; quantity: number }
  type Line = Record<string, unknown> & {
    kind: string
    quantity: number
    gross_cents: number
    discount_cents: number
    net_cents: number
    cost_cents: number
    sale_number: number
  }
  type SalesReport = {
    items: Line[]
    sales: Record<string, unknown>[]
    returns: Record<string, unknown>[]
  }
  type Summary = Record<string, number>

  const sale = (user: string, items: Item[], extra: object = {}) =>
    as(db, user, (tx) => rpc<Sale>(tx, 'register_sale', { payment_method: 'pix', items, ...extra }))
  const report = (from: string, to: string) =>
    as(db, dona, (tx) => rpc<SalesReport>(tx, 'report_sales', from, to))
  const summary = (from: string, to: string) =>
    as(db, dona, (tx) => rpc<Summary>(tx, 'finance_summary', from, to))
  const sum = (xs: Line[], k: keyof Line) => xs.reduce((a, x) => a + Number(x[k]), 0)
  const itemIds = async (saleId: string) =>
    rows<{ id: string }>(db, 'select id from sale_items where sale_id = $1 order by id', [saleId])
  async function day(offset = 0) {
    const [r] = await rows<{ d: string }>(
      db,
      "select (((now() at time zone 'America/Sao_Paulo')::date) + $1::integer)::text as d",
      [offset]
    )
    return r.d
  }
  const three = () =>
    createProduct({
      sku: 'BC0002',
      name: 'Top Trio',
      variants: ['Preto', 'Branco', 'Rosa'].map((color) => ({
        color,
        size: 'U',
        quantity: 5,
        cost_cents: 2000,
        price_cents: 12990
      }))
    })

  it('vendas: uma linha por peça, canal, sem canceladas, e os totais batem com o Financeiro', async () => {
    const [p, m] = await variants(await createProduct()) // custo 45,00 · preço 129,90
    const a = await sale(dona, [{ variant_id: p.id, quantity: 2 }], { discount_cents: 2000 })
    await sale(vendedora, [{ variant_id: m.id, quantity: 1 }], { channel: 'instagram' })
    const c = await sale(dona, [{ variant_id: m.id, quantity: 1 }])
    await as(db, dona, (tx) => rpc(tx, 'cancel_sale', c.id, 'lançada errado'))
    const [aItem] = await itemIds(a.id)
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: a.id,
        items: [{ sale_item_id: aItem.id, quantity: 1 }],
        new_items: [{ variant_id: m.id, quantity: 1 }],
        payment_method: 'pix'
      })
    )
    const d = await day()
    const r = await report(d, d)
    const f = await summary(d, d)

    // Linhas: venda A (2 peças), venda B, peça nova da troca e a peça que voltou (−1).
    expect(r.items.map((l) => [l.kind, l.quantity])).toEqual([
      ['venda', 2],
      ['venda', 1],
      ['venda', 1],
      ['troca', -1]
    ])
    expect(r.items.some((l) => l.sale_number === c.number)).toBe(false) // cancelada
    expect(r.items[1]).toMatchObject({ channel: 'instagram', payment_method: 'pix' })
    expect(r.items[0]).toMatchObject({
      gross_cents: 25980,
      discount_cents: 2000,
      net_cents: 23980,
      cost_cents: 9000,
      profit_cents: 14980
    })
    expect(r.items[3]).toMatchObject({
      net_cents: -11990,
      cost_cents: -4500,
      sale_number: a.number
    })
    // Mesmos números do Financeiro.
    expect(sum(r.items, 'net_cents')).toBe(f.net_revenue_cents)
    expect(sum(r.items, 'cost_cents')).toBe(f.cogs_cents)
    expect(sum(r.items, 'quantity')).toBe(f.pieces_sold - f.pieces_returned)

    // Resumo por venda e por troca.
    expect(r.sales).toHaveLength(3)
    const [vend] = await rows<{ name: string }>(db, 'select name from profiles where id = $1', [
      vendedora
    ])
    expect(r.sales[1]).toMatchObject({ channel: 'instagram', user_name: vend.name, pieces: 1 })
    expect(r.sales[2]).toMatchObject({ credit_cents: 11990, total_cents: 1000 }) // troca: pagou 10,00
    expect(r.returns).toMatchObject([
      { kind: 'troca', sale_number: a.number, pieces: 1, credit_cents: 11990, cost_cents: 4500 }
    ])
  })

  it('desconto e crédito repartidos entre as peças sem sobrar nem faltar centavo', async () => {
    const vs = await variants(await three())
    // 3 × 129,90 = 389,70 − 10,00 = 379,70 → 126,56⅔ cada: duas linhas levam o centavo a mais.
    const s = await sale(
      dona,
      vs.map((v) => ({ variant_id: v.id, quantity: 1 })),
      { discount_cents: 1000 }
    )
    const items = await itemIds(s.id)
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: s.id,
        items: items.slice(0, 2).map((i) => ({ sale_item_id: i.id, quantity: 1 })),
        reason: 'não serviu'
      })
    )
    const d = await day()
    const r = await report(d, d)
    const sold = r.items.filter((l) => l.kind === 'venda')
    expect(sold.map((l) => l.net_cents).sort()).toEqual([12656, 12657, 12657])
    expect(sum(sold, 'net_cents')).toBe(37970)
    const back = r.items.filter((l) => l.kind === 'devolucao')
    expect(back).toHaveLength(2)
    expect(-sum(back, 'net_cents')).toBe(r.returns[0].credit_cents)
    for (const l of r.items) expect(l.gross_cents - l.discount_cents).toBe(l.net_cents)
    expect(sum(r.items, 'net_cents')).toBe((await summary(d, d)).net_revenue_cents)
  })

  it('período no fuso de São Paulo: devolução às 22h30 entra no dia dela, não no seguinte', async () => {
    const [p] = await variants(await createProduct())
    const yesterday = await day(-1)
    const today = await day()
    const s = await sale(dona, [{ variant_id: p.id, quantity: 1 }], { sold_on: yesterday })
    const [item] = await itemIds(s.id)
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: s.id,
        items: [{ sale_item_id: item.id, quantity: 1 }],
        reason: 'defeito'
      })
    )
    // 01:30 em UTC de hoje = 22:30 de ontem em São Paulo.
    await db.query(
      "update sale_returns set created_at = ($1::date + time '01:30') at time zone 'UTC'",
      [today]
    )
    // A trava que impede alterar movimentações fica desligada só para ajustar a hora.
    await db.exec('set session_replication_role = replica')
    await db.query(
      "update stock_movements set created_at = ($1::date + time '01:30') at time zone 'UTC' where type = 'devolucao'",
      [today]
    )
    await db.exec('set session_replication_role = origin')
    expect((await report(yesterday, yesterday)).returns).toHaveLength(1)
    expect((await report(today, today)).returns).toHaveLength(0)
    expect(sum((await report(yesterday, yesterday)).items, 'net_cents')).toBe(
      (await summary(yesterday, yesterday)).net_revenue_cents
    )
    const moves = await as(db, dona, (tx) =>
      rpc<{ type: string; at: string }[]>(tx, 'report_movements', yesterday, yesterday)
    )
    expect(moves.find((m) => m.type === 'devolucao')?.at).toBe(`${yesterday}T22:30`)
  })

  it('estoque e movimentações: totais iguais ao Início, com custo e quem fez', async () => {
    const [p] = await variants(await createProduct())
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', p.id, 'avaria_perda', 1, 'manchada'))
    const stock = await as(db, dona, (tx) =>
      rpc<{ quantity: number; unit_cost_cents: number; price_cents: number }[]>(tx, 'report_stock')
    )
    expect(stock).toHaveLength(3)
    expect(stock[0]).toMatchObject({ product_name: 'Legging Aurora', product_sku: 'BC0001' })
    const dash = await as(db, dona, (tx) =>
      rpc<{ owner: { stock: Record<string, number> } }>(tx, 'dashboard')
    )
    expect(stock.reduce((a, v) => a + v.quantity, 0)).toBe(dash.owner.stock.pieces)
    expect(stock.reduce((a, v) => a + v.quantity * v.unit_cost_cents, 0)).toBe(
      dash.owner.stock.cost_cents
    )
    expect(stock.reduce((a, v) => a + v.quantity * v.price_cents, 0)).toBe(
      dash.owner.stock.value_cents
    )

    const d = await day()
    const moves = await as(db, dona, (tx) =>
      rpc<Record<string, unknown>[]>(tx, 'report_movements', d, d)
    )
    const [me] = await rows<{ name: string }>(db, 'select name from profiles where id = $1', [dona])
    expect(moves.at(-1)).toMatchObject({
      type: 'avaria_perda',
      quantity: -1,
      reason: 'manchada',
      unit_cost_cents: 4500,
      user_name: me.name
    })
  })

  it('desempenho das peças: mais vendidas primeiro e paradas marcadas', async () => {
    const [p] = await variants(await createProduct())
    await three()
    await createProduct({
      sku: 'BC0003',
      name: 'Short Parado',
      variants: [{ color: 'Preto', size: 'M', quantity: 2, cost_cents: 1000, price_cents: 5000 }]
    })
    await db.query(
      "update products set created_at = now() - interval '90 days' where sku = 'BC0003'"
    )
    await sale(dona, [{ variant_id: p.id, quantity: 2 }])
    const d = await day()
    const perf = await as(db, dona, (tx) =>
      rpc<Record<string, unknown>[]>(tx, 'report_performance', d, d)
    )
    expect(perf.map((x) => x.product_name)).toEqual(['Legging Aurora', 'Short Parado', 'Top Trio'])
    expect(perf[0]).toMatchObject({
      pieces: 2,
      revenue_cents: 25980,
      cost_cents: 9000,
      stock: 6,
      stale: false
    })
    expect(perf[1]).toMatchObject({ pieces: 0, stale: true, idle_days: 90, last_sold_on: null })
    expect(perf[2]).toMatchObject({ pieces: 0, stale: false }) // nova: ainda não está parada
  })

  it('só a dona: a vendedora não acessa nenhum relatório; período invertido é recusado', async () => {
    const d = await day()
    for (const call of [
      (tx: Transaction) => rpc(tx, 'report_sales', d, d),
      (tx: Transaction) => rpc(tx, 'report_stock'),
      (tx: Transaction) => rpc(tx, 'report_movements', d, d),
      (tx: Transaction) => rpc(tx, 'report_performance', d, d)
    ]) {
      const e = await failure(as(db, vendedora, call))
      expect(e.code).toBe('BC403')
      expect(e.message).toBe('Só a dona pode ver os relatórios.')
    }
    expect((await failure(report(d, await day(-1)))).code).toBe('BC400')
    // A função interna não é chamável de fora, nem pela dona.
    const inner = await failure(
      as(db, dona, (tx) => tx.query('select * from private.report_sale_lines($1, $1)', [d]))
    )
    expect(inner.message).toMatch(/permission denied/)
  })
})
