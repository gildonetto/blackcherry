import { describe, expect, it } from 'vitest'
import {
  exchangeBalance,
  returnCredit,
  returnProblem,
  toReturnPayload,
  type ReturnableItem,
  type SaleForReturn
} from '@shared/returns'
import { bpToPercent, percentToBp, periodRange, periodTotals } from '@shared/history'
import type { CartLine } from '@shared/sale'

const item = (id: string, quantity: number, returned = 0, price = 12990): ReturnableItem => ({
  saleItemId: id,
  variantId: `v-${id}`,
  productName: 'Legging',
  sku: id,
  color: 'Preto',
  size: id,
  quantity,
  returned,
  unitPriceCents: price
})

function sale(items: ReturnableItem[], discount: number, credited = 0): SaleForReturn {
  const subtotal = items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0)
  return {
    id: 's1',
    number: 1,
    soldOn: '2026-11-29',
    paymentMethod: 'pix',
    installments: 1,
    customerName: null,
    sellerName: 'Ana',
    subtotalCents: subtotal,
    discountCents: discount,
    creditCents: 0,
    totalCents: subtotal - discount,
    creditedCents: credited,
    items
  }
}

const newLine = (price: number, quantity = 1): CartLine => ({
  variantId: 'n1',
  productId: 'p9',
  productName: 'Nova',
  color: 'Rosa',
  size: 'M',
  sku: 'N',
  thumb: null,
  quantity,
  unitPriceCents: price,
  catalogPriceCents: price,
  available: 5
})

// Mesmos números dos testes do banco (tests/pg): a tela prevê o que o banco grava.
describe('crédito da troca/devolução (igual ao banco)', () => {
  it('desconto proporcional; a última peça fecha o valor pago', () => {
    const first = sale([item('P', 2)], 2000)
    expect(returnCredit(first, { P: 1 })).toBe(11990)
    const second = sale([item('P', 2, 1)], 2000, 11990)
    expect(returnCredit(second, { P: 1 })).toBe(11990)
  })

  it('arredondamento como no banco, e devolver tudo soma exatamente o total', () => {
    const s = sale([item('P', 1), item('M', 2)], 1000)
    expect(returnCredit(s, { M: 1 })).toBe(12657)
    const rest = sale([item('P', 1), item('M', 2, 1)], 1000, 12657)
    expect(returnCredit(rest, { P: 1, M: 1 })).toBe(25313)
    expect(12657 + 25313).toBe(38970 - 1000)
  })

  it('diferença: a pagar ou a devolver', () => {
    const s = sale([item('P', 2)], 2000)
    expect(exchangeBalance(s, { P: 1 }, [newLine(13990)])).toEqual({
      credit: 11990,
      newItems: 13990,
      toPay: 2000,
      toRefund: 0
    })
    expect(exchangeBalance(s, { P: 1 }, [newLine(5000)])).toMatchObject({
      toPay: 0,
      toRefund: 6990
    })
    expect(exchangeBalance(s, {}, [])).toMatchObject({ credit: 0, toPay: 0, toRefund: 0 })
  })

  it('o que falta para confirmar, e o pacote do banco', () => {
    const s = sale([item('P', 2)], 0)
    const base = {
      kind: 'troca' as const,
      sel: { P: 1 },
      newCart: [newLine(20000)],
      paymentMethod: null,
      reason: ''
    }
    const balance = exchangeBalance(s, base.sel, base.newCart)
    expect(returnProblem({ ...base, sel: {}, balance })).toMatch(/peças que a cliente/)
    expect(returnProblem({ ...base, newCart: [], balance })).toMatch(/peça nova/)
    expect(returnProblem({ ...base, balance })).toMatch(/pagar a diferença/)
    expect(returnProblem({ ...base, kind: 'devolucao', balance })).toMatch(/motivo/)
    const payload = toReturnPayload({
      sale: s,
      ...base,
      sel: { P: 1, M: 0 },
      paymentMethod: 'credito',
      installments: 2,
      refundMethod: 'pix',
      isOwner: false
    })
    expect(payload).toMatchObject({
      sale_id: 's1',
      items: [{ sale_item_id: 'P', quantity: 1 }],
      new_items: [{ variant_id: 'n1', quantity: 1, unit_price_cents: 20000 }],
      payment_method: 'credito',
      installments: 2,
      reason: null
    })
  })
})

describe('histórico', () => {
  it('períodos', () => {
    expect(periodRange('hoje', '2026-11-29')).toEqual({ from: '2026-11-29', to: '2026-11-29' })
    expect(periodRange('ontem', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(periodRange('7dias', '2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' })
    expect(periodRange('mes', '2026-11-29')).toEqual({ from: '2026-11-01', to: '2026-11-29' })
    expect(periodRange('mesPassado', '2026-01-15')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31'
    })
  })

  it('totais por vendedora: descontos e caixa (entrou − devolvido)', () => {
    const t = periodTotals([
      {
        seller_id: 'a',
        seller_name: 'Ana',
        sales_count: 2,
        discount_cents: 500,
        total_cents: 20000,
        refund_cents: 0,
        fee_cents: 300
      },
      {
        seller_id: 'a',
        seller_name: 'Ana',
        sales_count: 1,
        discount_cents: 0,
        total_cents: 5000,
        refund_cents: 1000,
        fee_cents: 0
      },
      {
        seller_id: 'b',
        seller_name: 'Bia',
        sales_count: 1,
        discount_cents: 1000,
        total_cents: 9000,
        refund_cents: 0,
        fee_cents: 100
      }
    ])
    expect(t).toMatchObject({
      count: 4,
      discountCents: 1500,
      netCents: 33000,
      refundCents: 1000,
      feeCents: 400
    })
    expect(t.bySeller.map((s) => [s.sellerName, s.count, s.discountCents, s.netCents])).toEqual([
      ['Ana', 3, 500, 24000],
      ['Bia', 1, 1000, 9000]
    ])
  })

  it('taxas em porcentagem', () => {
    expect(bpToPercent(349)).toBe('3,49')
    expect(percentToBp('3,49')).toBe(349)
    expect(percentToBp('2')).toBe(200)
    expect(percentToBp('')).toBeNull()
    expect(percentToBp('abc')).toBeNaN()
    expect(percentToBp('101')).toBeNaN()
  })
})
