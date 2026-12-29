import { describe, expect, it } from 'vitest'
import { createProduct, db, dona, freshScenario, product, variants, vendedora } from './cenario'
import { as, failure, rows, rpc } from './harness'

freshScenario()

// ─── Etapa 6: financeiro e início ────────────────────────────────────────────

describe('financeiro e início (etapa 6)', () => {
  type Sale = { id: string; number: number }
  type Item = { variant_id: string; quantity: number }
  type Summary = Record<string, unknown>
  type Dash = {
    today_sales: { sales_count: number; net_cents: number; by_method: object[] }
    low_stock: object[]
    owner: null | {
      stock: Record<string, number>
      counts: Record<string, number>
      month: Summary
      prev_month: Summary
      daily: { day: string; net_cents: number }[]
      stale: { name: string; idle_days: number }[]
    }
  }

  const sale = (user: string, items: Item[], extra: object = {}) =>
    as(db, user, (tx) => rpc<Sale>(tx, 'register_sale', { payment_method: 'pix', items, ...extra }))
  const firstItem = async (saleId: string) =>
    (await rows<{ id: string }>(db, 'select id from sale_items where sale_id = $1', [saleId]))[0]
  const summary = (from: string, to: string) =>
    as(db, dona, (tx) => rpc<Summary>(tx, 'finance_summary', from, to))
  const dashboard = (user: string) => as(db, user, (tx) => rpc<Dash>(tx, 'dashboard'))
  async function day(offset = 0) {
    const [r] = await rows<{ d: string }>(
      db,
      "select (((now() at time zone 'America/Sao_Paulo')::date) + $1::integer)::text as d",
      [offset]
    )
    return r.d
  }

  it('resultado do dia: venda, desconto, taxa, troca, cancelamento, perda, contagem e despesa', async () => {
    const [p, m] = await variants(await createProduct()) // custo 45,00 · preço 129,90
    await as(db, dona, (tx) =>
      tx.exec(
        "insert into payment_fees (payment_method, installments, rate_bp) values ('credito', 1, 349)"
      )
    )
    // A: 2 peças com R$ 20 de desconto (Pix). B: 1 peça no crédito (taxa 4,53).
    const a = await sale(dona, [{ variant_id: p.id, quantity: 2 }], { discount_cents: 2000 })
    await sale(vendedora, [{ variant_id: m.id, quantity: 1 }], { payment_method: 'credito' })
    // C: cancelada — não conta.
    const c = await sale(dona, [{ variant_id: m.id, quantity: 1 }])
    await as(db, dona, (tx) => rpc(tx, 'cancel_sale', c.id, 'lançada errado'))
    // Troca de 1 peça da venda A por outra: crédito 119,90; a cliente paga 10,00.
    const aItem = await firstItem(a.id)
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: a.id,
        items: [{ sale_item_id: aItem.id, quantity: 1 }],
        new_items: [{ variant_id: m.id, quantity: 1 }],
        payment_method: 'pix'
      })
    )
    // Perda de 1 peça e contagem que achou 1 a menos (cada uma 45,00 a custo).
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', m.id, 'avaria_perda', 1, 'manchada'))
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', p.id, 'ajuste', 1, 'contagem'))
    const d = await day()
    await as(db, dona, (tx) =>
      tx.query(
        "insert into expenses (spent_on, description, category, amount_cents) values ($1, 'Aluguel de novembro', 'Aluguel', 5000)",
        [d]
      )
    )

    const r = await summary(d, d)
    expect(r).toMatchObject({
      gross_cents: 51960, // 2×129,90 + 129,90 + 129,90 (peça nova da troca)
      discount_cents: 2000,
      returned_cents: 11990, // peça que voltou, com a parte do desconto
      net_revenue_cents: 37970,
      received_cents: 37970, // bate com o caixa: 239,80 + 129,90 + 10,00
      refund_cents: 0,
      cost_sold_cents: 18000,
      cost_returned_cents: 4500,
      cogs_cents: 13500,
      gross_profit_cents: 24470,
      fee_cents: 453,
      loss_cents: 9000,
      expense_cents: 5000,
      net_profit_cents: 10017,
      purchase_cents: 36000, // cadastro da peça: 8 peças a 45,00 — fora do lucro
      purchase_pieces: 8,
      sales_count: 3,
      returns_count: 1,
      pieces_sold: 4,
      pieces_returned: 1
    })
    expect(r.by_method).toEqual([
      { method: 'pix', sales_count: 2, received_cents: 24980, refund_cents: 0, fee_cents: 0 },
      { method: 'credito', sales_count: 1, received_cents: 12990, refund_cents: 0, fee_cents: 453 }
    ])
    expect(r.by_category).toEqual([
      {
        category_id: null,
        name: 'Sem categoria',
        pieces: 3,
        revenue_cents: 37970,
        cost_cents: 13500
      }
    ])
    expect(r.top_products).toMatchObject([
      { name: 'Legging Aurora', pieces: 3, revenue_cents: 37970 }
    ])
    expect(r.expenses_by_category).toEqual([{ category: 'Aluguel', amount_cents: 5000 }])
    // Dia sem nada: tudo zero.
    expect(await summary(await day(1), await day(1))).toMatchObject({
      net_revenue_cents: 0,
      net_profit_cents: 0,
      by_method: []
    })
  })

  it('compras de mercadoria ficam fora do lucro; mexer na quantidade pelo cadastro não é perda', async () => {
    const pid = await createProduct() // entra 8 peças a 45,00 (Preto P 3, Preto M 5)
    const [p] = await variants(pid)
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', p.id, 'reposicao', 4, null)) // +4
    // Pelo cadastro: Preto P 7 → 9 (+2) e Preto M 5 → 4 (−1, correção de digitação).
    const edited = product({
      id: pid,
      variants: [
        { color: 'Preto', size: 'P', quantity: 9, cost_cents: 4500, price_cents: 12990 },
        { color: 'Preto', size: 'M', quantity: 4, cost_cents: 4500, price_cents: 12990 },
        { color: 'Azul Marinho', size: 'GG', quantity: 0, cost_cents: 5000, price_cents: 13990 }
      ]
    })
    await as(db, dona, (tx) => rpc(tx, 'save_product', edited))
    // Perda e contagem de verdade (tela Movimentações): essas sim entram no lucro.
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', p.id, 'avaria_perda', 1, 'rasgou'))
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', p.id, 'ajuste', 10, 'contagem')) // achou 2
    const d = await day()
    expect(await summary(d, d)).toMatchObject({
      purchase_pieces: 13, // 8 + 4 + 2 − 1
      purchase_cents: 58500,
      loss_cents: -4500, // perdeu 1 e achou 2 na contagem
      net_profit_cents: 4500
    })
  })

  it('devolução de venda antiga entra no dia em que acontece, sem mudar o mês da venda', async () => {
    const [p] = await variants(await createProduct())
    const old = await day(-40)
    const s = await sale(dona, [{ variant_id: p.id, quantity: 1 }], { sold_on: old })
    const sItem = await firstItem(s.id)
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: s.id,
        items: [{ sale_item_id: sItem.id, quantity: 1 }],
        reason: 'defeito'
      })
    )
    const d = await day()
    expect(await summary(d, d)).toMatchObject({
      gross_cents: 0,
      returned_cents: 12990,
      net_revenue_cents: -12990,
      cogs_cents: -4500,
      gross_profit_cents: -8490,
      refund_cents: 12990,
      pieces_returned: 1,
      by_method: [
        { method: 'pix', sales_count: 0, received_cents: 0, refund_cents: 12990, fee_cents: 0 }
      ]
    })
    expect(await summary(old, old)).toMatchObject({
      gross_cents: 12990,
      returned_cents: 0,
      net_profit_cents: 8490
    })
    expect((await failure(summary(d, old))).code).toBe('BC400')
  })

  it('vendedora: sem financeiro; no início, só as vendas dela de hoje e o que está acabando', async () => {
    const pid = await createProduct()
    const [p, m] = await variants(pid)
    await sale(vendedora, [{ variant_id: m.id, quantity: 1 }])
    await sale(dona, [{ variant_id: p.id, quantity: 1 }])
    const d = await day()
    expect(
      await failure(as(db, vendedora, (tx) => rpc(tx, 'finance_summary', d, d)))
    ).toMatchObject({ code: 'BC403', message: 'Só a dona pode ver o financeiro.' })

    const mine = await dashboard(vendedora)
    expect(mine.owner).toBeNull()
    expect(mine.today_sales).toEqual({
      sales_count: 1,
      net_cents: 12990,
      by_method: [{ method: 'pix', net_cents: 12990 }]
    })
    // Preto P ficou com 2 (= limite) e Azul Marinho GG está zerada; Preto M (4) não aparece.
    expect(mine.low_stock).toEqual([
      {
        product_id: pid,
        name: 'Legging Aurora',
        thumb: 'produtos/a-p.webp',
        variants: [
          { color: 'Preto', size: 'P', quantity: 2 },
          { color: 'Azul Marinho', size: 'GG', quantity: 0 }
        ]
      }
    ])
    const all = await dashboard(dona)
    expect(all.today_sales).toMatchObject({ sales_count: 2, net_cents: 25980 })
  })

  it('início da dona: estoque potencial, contagens, mês realizado, dias e paradas', async () => {
    await createProduct() // 8 peças a custo 45,00 e preço 129,90 (GG zerada)
    await createProduct({
      sku: 'BC0002',
      name: 'Top Básico',
      variants: [{ color: 'Branco', size: 'U', quantity: 0, cost_cents: 1000, price_cents: 5000 }]
    })
    const archived = await createProduct({
      sku: 'BC0003',
      name: 'Antiga',
      variants: [{ color: 'Preto', size: 'U', quantity: 10, cost_cents: 1000, price_cents: 5000 }]
    })
    await as(db, dona, (tx) => rpc(tx, 'set_product_archived', archived, true))
    await db.query(
      "update products set created_at = now() - interval '61 days' where sku = 'BC0001'"
    )

    const before = await dashboard(dona)
    expect(before.owner?.stock).toEqual({
      pieces: 8,
      cost_cents: 36000,
      value_cents: 103920,
      profit_cents: 67920,
      without_cost: 0
    })
    expect(before.owner?.counts).toEqual({
      low_products: 1, // a legging tem a GG zerada
      soldout_products: 1, // o top
      low_variants: 0,
      soldout_variants: 2,
      stale_products: 1
    })
    expect(before.owner?.stale).toMatchObject([{ name: 'Legging Aurora', idle_days: 61 }])

    const [p] = await variants(
      (await rows<{ id: string }>(db, "select id from products where sku = 'BC0001'"))[0].id
    )
    await sale(vendedora, [{ variant_id: p.id, quantity: 1 }])
    const after = await dashboard(dona)
    expect(after.owner?.month).toMatchObject({ net_revenue_cents: 12990, pieces_sold: 1 })
    expect(after.owner?.prev_month).toMatchObject({ net_revenue_cents: 0 })
    expect(after.owner?.daily).toHaveLength(30)
    expect(after.owner?.daily.at(-1)).toEqual({ day: await day(), net_cents: 12990 })
    expect(after.owner?.counts.stale_products).toBe(0) // vendeu hoje
  })
})
