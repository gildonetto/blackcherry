import { describe, expect, it } from 'vitest'
import {
  createProduct,
  db,
  dona,
  freshScenario,
  ledgerMismatches,
  product,
  variants,
  vendedora
} from './cenario'
import { as, failure, rows, rpc } from './harness'

freshScenario()

// ─── Estoque e vendas ────────────────────────────────────────────────────────

describe('vendas e estoque', () => {
  async function sell(user: string, items: { variant_id: string; quantity: number }[]) {
    return as(db, user, (tx) =>
      rpc<{ id: string; number: number }>(tx, 'register_sale', {
        payment_method: 'pix',
        channel: 'whatsapp',
        discount_cents: 990,
        fee_cents: 150,
        items // sem preço: vale o do cadastro
      })
    )
  }

  it('venda dá baixa, numera e guarda quem vendeu e o canal', async () => {
    const pid = await createProduct()
    const [p, m] = await variants(pid)
    const s = await sell(vendedora, [
      { variant_id: p.id, quantity: 2 },
      { variant_id: m.id, quantity: 1 }
    ])
    expect(s.number).toBe(1)
    expect((await variants(pid)).map((v) => v.quantity)).toEqual([1, 4, 0])
    expect(
      await rows(
        db,
        'select subtotal_cents, discount_cents, total_cents, channel, created_by from sales'
      )
    ).toEqual([
      {
        subtotal_cents: 38970,
        discount_cents: 990,
        total_cents: 37980,
        channel: 'whatsapp',
        created_by: vendedora
      }
    ])
    expect(
      await rows(db, "select created_by from stock_movements where type = 'venda' limit 1")
    ).toEqual([{ created_by: vendedora }])
    expect(await ledgerMismatches()).toEqual([])
  })

  it('estoque insuficiente: mensagem clara e NADA é gravado (nem os outros itens)', async () => {
    const pid = await createProduct()
    const [p, m] = await variants(pid)
    const e = await failure(
      sell(vendedora, [
        { variant_id: m.id, quantity: 1 },
        { variant_id: p.id, quantity: 4 }
      ])
    )
    expect(e).toEqual({
      code: 'BC400',
      message:
        'Estoque insuficiente de Legging Aurora (Preto, P): há 3 unidades e você tentou retirar 4.'
    })
    expect((await variants(pid)).map((v) => v.quantity)).toEqual([3, 5, 0])
    expect(await rows(db, 'select * from sales')).toEqual([])
  })

  it('a última peça: a segunda venda é recusada e o estoque nunca fica negativo', async () => {
    const pid = await createProduct({
      variants: [{ color: 'Preto', size: 'U', quantity: 1, cost_cents: 1, price_cents: 12990 }]
    })
    const [v] = await variants(pid)
    await sell(vendedora, [{ variant_id: v.id, quantity: 1 }])
    const e = await failure(sell(dona, [{ variant_id: v.id, quantity: 1 }]))
    expect(e.message).toMatch(/há 0 unidades/)
    expect((await variants(pid))[0].quantity).toBe(0)
  })

  it('cancelar devolve ao estoque; só a dona cancela; não cancela duas vezes', async () => {
    const pid = await createProduct()
    const [p] = await variants(pid)
    const s = await sell(vendedora, [{ variant_id: p.id, quantity: 2 }])
    const e = await failure(
      as(db, vendedora, (tx) => rpc(tx, 'cancel_sale', s.id, 'cliente desistiu'))
    )
    expect(e.code).toBe('BC403')

    await as(db, dona, (tx) => rpc(tx, 'cancel_sale', s.id, 'cliente desistiu'))
    expect((await variants(pid))[0].quantity).toBe(3)
    expect(await rows(db, 'select status, cancelled_by from sales')).toEqual([
      { status: 'cancelada', cancelled_by: dona }
    ])
    const again = await failure(as(db, dona, (tx) => rpc(tx, 'cancel_sale', s.id, 'de novo')))
    expect(again.message).toBe('Esta venda já foi cancelada.')
    expect(await ledgerMismatches()).toEqual([])
  })

  it('combinação vendida não sai do cadastro; peça vendida não é excluída', async () => {
    const pid = await createProduct()
    const [p] = await variants(pid)
    await sell(vendedora, [{ variant_id: p.id, quantity: 1 }])
    const e = await failure(
      as(db, dona, (tx) =>
        rpc(
          tx,
          'save_product',
          product({
            id: pid,
            variants: [
              { color: 'Preto', size: 'M', quantity: 5, cost_cents: 4500, price_cents: 12990 }
            ]
          })
        )
      )
    )
    expect(e.message).toBe(
      'A combinação Preto / P já foi vendida e não pode ser removida. Deixe a quantidade em 0 para ela aparecer como esgotada.'
    )
    const d = await failure(as(db, dona, (tx) => rpc(tx, 'delete_product', pid)))
    expect(d.message).toMatch(/Use “Arquivar”/)
  })

  it('excluir peça sem vendas apaga tudo e devolve as fotos', async () => {
    const pid = await createProduct()
    const photos = await as(db, dona, (tx) => rpc(tx, 'delete_product', pid))
    expect(photos).toEqual([{ file: 'produtos/a.webp', thumb: 'produtos/a-p.webp' }])
    expect(await rows(db, 'select * from products')).toEqual([])
    expect(await rows(db, 'select * from stock_movements')).toEqual([])
  })

  it('ajustes manuais da dona', async () => {
    const pid = await createProduct()
    const [p] = await variants(pid)
    const adjust = (type: string, q: number, reason: string | null) =>
      as(db, dona, (tx) => rpc<number>(tx, 'adjust_stock', p.id, type, q, reason))
    expect(await adjust('reposicao', 2, null)).toBe(5)
    expect((await failure(adjust('avaria_perda', 1, null))).message).toMatch(/motivo da perda/)
    expect(await adjust('avaria_perda', 1, 'manchada')).toBe(4)
    expect(await adjust('ajuste', 10, 'contagem')).toBe(10)
    expect((await failure(adjust('ajuste', 10, 'contagem'))).message).toMatch(/igual à atual/)
    expect(await ledgerMismatches()).toEqual([])
  })

  it('movimentações não podem ser alteradas', async () => {
    await createProduct()
    const e = await failure(db.query('update stock_movements set quantity = 100'))
    expect(e.message).toMatch(/não podem ser alteradas/)
  })
})

// ─── Etapa 5: preço, taxa, quem vê, resumo, troca e devolução ────────────────

describe('vendas: regras da etapa 5', () => {
  type Sale = { id: string; number: number; total_cents: number; credit_cents: number }
  type Item = { variant_id: string; quantity: number; unit_price_cents?: number }
  type Ret = { number: number; credit_cents: number; refund_cents: number; new_sale: Sale | null }

  const sale = (user: string, items: Item[], extra: object = {}) =>
    as(db, user, (tx) => rpc<Sale>(tx, 'register_sale', { payment_method: 'pix', items, ...extra }))
  const giveBack = (user: string, payload: object) =>
    as(db, user, (tx) => rpc<Ret>(tx, 'register_return', payload))
  const saleItems = (saleId: string) =>
    rows<{ id: string; variant_id: string }>(
      db,
      'select id, variant_id from sale_items where sale_id = $1 order by sku',
      [saleId]
    )
  const daysAgo = (n: number) =>
    db.query('update sales set sold_on = sold_on - $1::integer where true', [n])
  async function today() {
    const [r] = await rows<{ d: string }>(
      db,
      "select ((now() at time zone 'America/Sao_Paulo')::date)::text as d"
    )
    return r.d
  }

  it('preço vem do cadastro; só a dona muda o preço e a data da venda', async () => {
    const [p] = await variants(await createProduct())
    expect((await sale(vendedora, [{ variant_id: p.id, quantity: 1 }])).total_cents).toBe(12990)
    const cheaper = await failure(
      sale(vendedora, [{ variant_id: p.id, quantity: 1, unit_price_cents: 100 }])
    )
    expect(cheaper).toMatchObject({ code: 'BC400' })
    expect(cheaper.message).toMatch(/preço de Legging Aurora \(Preto, P\) mudou/)
    const past = await rows<{ d: string }>(db, 'select (current_date - 5)::text as d')
    expect(
      await failure(sale(vendedora, [{ variant_id: p.id, quantity: 1 }], { sold_on: past[0].d }))
    ).toMatchObject({ code: 'BC403' })
    const byOwner = await sale(dona, [{ variant_id: p.id, quantity: 1, unit_price_cents: 10000 }], {
      sold_on: past[0].d
    })
    expect(byOwner.total_cents).toBe(10000)
  })

  it('taxa calculada no banco por forma de pagamento e parcelas; a tela não manda taxa', async () => {
    const [, p] = await variants(await createProduct()) // Preto M: 5 em estoque
    await as(db, dona, (tx) =>
      tx.exec(`insert into payment_fees (payment_method, installments, rate_bp) values
                 ('debito', 1, 199), ('credito', 1, 349), ('credito', 3, 699)`)
    )
    // Vendedora não lê nem altera as taxas.
    expect(await as(db, vendedora, (tx) => rows(tx, 'select * from payment_fees'))).toEqual([])
    expect(
      (
        await failure(
          as(db, vendedora, (tx) => tx.exec("insert into payment_fees values ('pix', 1, 100)"))
        )
      ).message
    ).toMatch(/row-level security/)

    const one = [{ variant_id: p.id, quantity: 1 }]
    const fee = async (extra: object) => {
      const s = await sale(vendedora, one, { fee_cents: 1, ...extra })
      const [f] = await rows<{ fee_cents: number }>(
        db,
        'select fee_cents from sale_financials where sale_id = $1',
        [s.id]
      )
      return Number(f.fee_cents)
    }
    expect(await fee({ payment_method: 'credito', installments: 3 })).toBe(908) // 6,99%
    expect(await fee({ payment_method: 'credito', installments: 2 })).toBe(453) // sem 2x: vale 1x
    expect(await fee({ payment_method: 'debito' })).toBe(259)
    expect(await fee({ payment_method: 'pix' })).toBe(0) // fee_cents da tela ignorado
    expect(
      await failure(sale(vendedora, one, { payment_method: 'debito', installments: 2 }))
    ).toMatchObject({ code: 'BC400', message: 'Parcelamento só no cartão de crédito.' })
  })

  it('vendedora vê só as vendas dela dos últimos 30 dias', async () => {
    const [p] = await variants(await createProduct())
    const one = [{ variant_id: p.id, quantity: 1 }]
    await sale(vendedora, one)
    await daysAgo(40) // essa venda dela fica antiga
    await sale(vendedora, one)
    await sale(dona, one)
    const seen = await as(db, vendedora, (tx) =>
      rows<{ number: number }>(tx, 'select number from sales')
    )
    expect(seen.map((s) => Number(s.number))).toEqual([2])
    expect(await as(db, vendedora, (tx) => rows(tx, 'select 1 from sale_items'))).toHaveLength(1)
    expect(await as(db, dona, (tx) => rows(tx, 'select 1 from sales'))).toHaveLength(3)
  })

  it('resumo: caixa do dia da vendedora; descontos de cada vendedora para a dona', async () => {
    const [p] = await variants(await createProduct())
    const one = [{ variant_id: p.id, quantity: 1 }]
    await sale(vendedora, one, { discount_cents: 990 })
    await sale(vendedora, one, { payment_method: 'dinheiro' })
    await sale(dona, one, { discount_cents: 500 })
    const d = await today()
    const pick = (r: Record<string, unknown>) => ({
      seller: r.seller_name,
      method: r.payment_method,
      n: Number(r.sales_count),
      discount: Number(r.discount_cents),
      total: Number(r.total_cents),
      fee: r.fee_cents === null ? null : Number(r.fee_cents)
    })
    const mine = await as(db, vendedora, (tx) =>
      rows<Record<string, unknown>>(tx, 'select * from sales_summary($1, $1)', [d])
    )
    expect(mine.map(pick)).toEqual([
      { seller: 'vendedora', method: 'dinheiro', n: 1, discount: 0, total: 12990, fee: null },
      { seller: 'vendedora', method: 'pix', n: 1, discount: 990, total: 12000, fee: null }
    ])
    const all = await as(db, dona, (tx) =>
      rows<Record<string, unknown>>(tx, 'select * from sales_summary($1, $1)', [d])
    )
    expect(all.map(pick)).toEqual([
      { seller: 'dona', method: 'pix', n: 1, discount: 500, total: 12490, fee: 0 },
      { seller: 'vendedora', method: 'dinheiro', n: 1, discount: 0, total: 12990, fee: 0 },
      { seller: 'vendedora', method: 'pix', n: 1, discount: 990, total: 12000, fee: 0 }
    ])
  })

  it('troca: devolve uma peça, leva outra e acerta a diferença (a pagar ou a devolver)', async () => {
    const pid = await createProduct()
    const [p, , gg] = await variants(pid)
    await as(db, dona, (tx) => rpc(tx, 'adjust_stock', gg.id, 'reposicao', 2, null))
    const cheap = await createProduct({
      sku: 'BC0002',
      name: 'Top Básico',
      variants: [{ color: 'Branco', size: 'U', quantity: 5, cost_cents: 1000, price_cents: 5000 }]
    })
    const [top] = await variants(cheap)

    // 2 leggings de 129,90 com 20,00 de desconto: pagou 239,80.
    const s = await sale(vendedora, [{ variant_id: p.id, quantity: 2 }], { discount_cents: 2000 })
    const [item] = await saleItems(s.id)
    const found = await as(db, vendedora, (tx) =>
      rpc<{ items: { returned: number; quantity: number }[] }>(tx, 'sale_for_return', s.number)
    )
    expect(found.items).toMatchObject([{ quantity: 2, returned: 0 }])

    // Troca 1: devolve 1 legging (vale 119,90 com o desconto) e leva a de 139,90 → paga 20,00.
    const t1 = await giveBack(vendedora, {
      sale_id: s.id,
      items: [{ sale_item_id: item.id, quantity: 1 }],
      new_items: [{ variant_id: gg.id, quantity: 1 }],
      payment_method: 'pix'
    })
    expect(t1).toMatchObject({ number: 1, credit_cents: 11990, refund_cents: 0 })
    expect(t1.new_sale).toMatchObject({ credit_cents: 11990, total_cents: 2000 })

    // Troca 2: devolve a outra (fecha o valor pago) e leva um top de 50,00 → volta 69,90.
    const t2 = await giveBack(vendedora, {
      sale_id: s.id,
      items: [{ sale_item_id: item.id, quantity: 1 }],
      new_items: [{ variant_id: top.id, quantity: 1 }]
    })
    expect(t2).toMatchObject({ credit_cents: 11990, refund_cents: 6990 })
    expect(t2.new_sale).toMatchObject({ credit_cents: 5000, total_cents: 0 })
    expect(await rows(db, 'select refund_method from sale_returns where number = 2')).toEqual([
      { refund_method: 'pix' }
    ])

    // Estoque: as duas leggings voltaram; saíram a GG e o top. Cada lado tem sua movimentação.
    expect((await variants(pid)).map((v) => v.quantity)).toEqual([3, 5, 1])
    expect((await variants(cheap))[0].quantity).toBe(4)
    expect(
      await rows(
        db,
        `select type, quantity, reason from stock_movements
          where type in ('devolucao', 'venda') and reason like '%roca%' order by created_at, type`
      )
    ).toEqual([
      { type: 'devolucao', quantity: 1, reason: 'Troca nº 1 (venda nº 1)' },
      { type: 'venda', quantity: -1, reason: 'Venda nº 2 (troca nº 1)' },
      { type: 'devolucao', quantity: 1, reason: 'Troca nº 2 (venda nº 1)' },
      { type: 'venda', quantity: -1, reason: 'Venda nº 3 (troca nº 2)' }
    ])
    expect(await ledgerMismatches()).toEqual([])

    // Não devolve mais do que foi vendido; venda com troca não é cancelada.
    const again = await failure(
      giveBack(vendedora, {
        sale_id: s.id,
        items: [{ sale_item_id: item.id, quantity: 1 }],
        new_items: [{ variant_id: top.id, quantity: 1 }]
      })
    )
    expect(again.message).toMatch(/foram vendidas 2 e já voltaram 2/)
    const cancel = await failure(as(db, dona, (tx) => rpc(tx, 'cancel_sale', s.id, 'erro')))
    expect(cancel.message).toMatch(/troca ou devolução/)
  })

  it('devolução: só a dona, com motivo; devolver tudo devolve exatamente o que foi pago', async () => {
    const pid = await createProduct()
    const [p, m] = await variants(pid)
    const s = await sale(
      vendedora,
      [
        { variant_id: p.id, quantity: 1 },
        { variant_id: m.id, quantity: 2 }
      ],
      { discount_cents: 1000 }
    )
    const items = await saleItems(s.id)
    const itemM = items.find((i) => i.variant_id === m.id)!
    const itemP = items.find((i) => i.variant_id === p.id)!
    const back = (user: string, list: object[], reason?: string) =>
      giveBack(user, { sale_id: s.id, items: list, reason })

    expect(
      await failure(back(vendedora, [{ sale_item_id: itemM.id, quantity: 1 }], 'defeito'))
    ).toMatchObject({ code: 'BC403' })
    expect(await failure(back(dona, [{ sale_item_id: itemM.id, quantity: 1 }]))).toMatchObject({
      message: 'Escreva o motivo da devolução.'
    })

    const r1 = await back(dona, [{ sale_item_id: itemM.id, quantity: 1 }], 'defeito')
    expect(r1).toMatchObject({ credit_cents: 12657, refund_cents: 12657, new_sale: null })
    const r2 = await back(
      dona,
      [
        { sale_item_id: itemP.id, quantity: 1 },
        { sale_item_id: itemM.id, quantity: 1 }
      ],
      'desistiu'
    )
    expect(r1.credit_cents + r2.credit_cents).toBe(38970 - 1000) // exatamente o total pago
    expect((await variants(pid)).map((v) => v.quantity)).toEqual([3, 5, 0])
    expect(await ledgerMismatches()).toEqual([])

    // O dinheiro devolvido aparece no caixa de quem devolveu.
    const d = await today()
    const [mine] = await as(db, dona, (tx) =>
      rows<Record<string, unknown>>(
        tx,
        'select * from sales_summary($1, $1) where seller_id = $2',
        [d, dona]
      )
    )
    expect(Number(mine.refund_cents)).toBe(37970)
  })

  it('consulta para troca informa o crédito já usado (prévia exata na tela)', async () => {
    const [p] = await variants(await createProduct())
    const s = await sale(vendedora, [{ variant_id: p.id, quantity: 2 }], { discount_cents: 2000 })
    const [item] = await saleItems(s.id)
    await giveBack(dona, {
      sale_id: s.id,
      items: [{ sale_item_id: item.id, quantity: 1 }],
      reason: 'x'
    })
    const found = await as(db, vendedora, (tx) =>
      rpc<{ credited_cents: number; items: { returned: number }[] }>(
        tx,
        'sale_for_return',
        s.number
      )
    )
    expect(Number(found.credited_cents)).toBe(11990)
    expect(found.items[0].returned).toBe(1)
  })

  it('troca de venda com mais de 30 dias só com a dona', async () => {
    const [p] = await variants(await createProduct())
    const s = await sale(dona, [{ variant_id: p.id, quantity: 1 }])
    await daysAgo(31)
    expect(
      await failure(as(db, vendedora, (tx) => rpc(tx, 'sale_for_return', s.number)))
    ).toMatchObject({ code: 'BC403' })
    const found = await as(db, dona, (tx) =>
      rpc<{ number: number }>(tx, 'sale_for_return', s.number)
    )
    expect(Number(found.number)).toBe(1)
  })
})
