import { describe, expect, it } from 'vitest'
import { todaySP } from '@shared/format'
import {
  addToCart,
  changeDue,
  emptySaleForm,
  findByCode,
  installmentLabel,
  refreshCart,
  saleProblem,
  saleTotals,
  searchCatalog,
  setLinePrice,
  setLineQuantity,
  summarizeDay,
  toSalePayload,
  toSellCatalog,
  type CartLine,
  type SellProduct,
  type SummaryRow
} from '@shared/sale'

const legging: SellProduct = {
  id: 'p1',
  sku: 'BC0001',
  name: 'Legging Aurora',
  thumb: 't1',
  variants: [
    {
      id: 'v1',
      color: 'Preto',
      size: 'P',
      sku: 'BC0001-PRETO-P',
      barcode: '2000000000015',
      quantity: 2,
      priceCents: 12990
    },
    {
      id: 'v2',
      color: 'Bordô',
      size: 'M',
      sku: 'BC0001-BORDO-M',
      barcode: '2000000000022',
      quantity: 0,
      priceCents: 13990
    }
  ]
}
const top: SellProduct = {
  id: 'p2',
  sku: 'BC0002',
  name: 'Top Nadador',
  thumb: null,
  variants: [
    {
      id: 'v3',
      color: 'Branco',
      size: 'U',
      sku: 'BC0002-BRANCO-U',
      barcode: '7891234567895',
      quantity: 5,
      priceCents: 5000
    }
  ]
}
const catalog = [top, legging]

function cartWith(...adds: [SellProduct, number][]): CartLine[] {
  let cart: CartLine[] = []
  for (const [p, i] of adds) cart = addToCart(cart, p, p.variants[i]).cart
  return cart
}

describe('catálogo da venda', () => {
  it('monta a partir do banco: foto principal e variações na ordem', () => {
    const [p] = toSellCatalog([
      {
        id: 'p1',
        sku: 'BC0001',
        name: 'Legging',
        product_photos: [
          { thumb: 'b', is_primary: false, position: 0 },
          { thumb: 'a', is_primary: true, position: 1 }
        ],
        product_variants: [
          {
            id: 'v2',
            color: 'Preto',
            size: 'M',
            sku: 's2',
            barcode: 'b2',
            quantity: 1,
            price_cents: 100,
            position: 1
          },
          {
            id: 'v1',
            color: 'Preto',
            size: 'P',
            sku: 's1',
            barcode: 'b1',
            quantity: 0,
            price_cents: 100,
            position: 0
          }
        ]
      }
    ])
    expect(p.thumb).toBe('a')
    expect(p.variants.map((v) => v.id)).toEqual(['v1', 'v2'])
  })

  it('busca sem acento por nome, código ou cor; com estoque primeiro', () => {
    expect(searchCatalog(catalog, 'bordo').map((p) => p.id)).toEqual(['p1'])
    expect(searchCatalog(catalog, 'bc000').map((p) => p.id)).toEqual(['p1', 'p2'])
    // Quem tem o tamanho pedido em estoque vem primeiro; quem não tem o tamanho não aparece.
    expect(searchCatalog(catalog, 'legging gg')).toEqual([])
    expect(searchCatalog(catalog, 'legging p').map((p) => p.id)).toEqual(['p1'])
    const soldOut = {
      ...legging,
      id: 'p3',
      name: 'Aaa esgotada',
      variants: [{ ...legging.variants[1] }]
    }
    expect(searchCatalog([soldOut, top], '').map((p) => p.id)).toEqual(['p2', 'p3'])
  })

  it('leitor de código: acha pelo código de barras ou SKU exato', () => {
    expect(findByCode(catalog, '7891234567895')?.variant.id).toBe('v3')
    expect(findByCode(catalog, 'bc0001-preto-p')?.variant.id).toBe('v1')
    expect(findByCode(catalog, 'BC00')).toBeNull()
  })
})

describe('carrinho', () => {
  it('soma unidades da mesma variação e respeita o estoque', () => {
    let cart = cartWith([legging, 0], [legging, 0])
    expect(cart).toHaveLength(1)
    expect(cart[0].quantity).toBe(2)
    const r = addToCart(cart, legging, legging.variants[0])
    expect(r.problem).toBe('Só há 2 unidades de Legging Aurora (Preto, P).')
    expect(addToCart(cart, legging, legging.variants[1]).problem).toBe(
      'Legging Aurora (Bordô, M) está esgotada.'
    )
    cart = setLineQuantity(cart, 'v1', 9)
    expect(cart[0].quantity).toBe(2) // não passa do estoque
    expect(setLineQuantity(cart, 'v1', 0)).toEqual([])
  })

  it('totais, desconto em reais ou porcentagem, e o que impede confirmar', () => {
    const cart = cartWith([legging, 0], [top, 0]) // 129,90 + 50,00
    const form = { ...emptySaleForm(), discount: { mode: 'percentual' as const, percent: 10 } }
    expect(saleTotals(cart, form)).toEqual({
      count: 2,
      subtotal: 17990,
      discount: 1799,
      total: 16191
    })
    expect(saleProblem([], form)).toBe('Escolha pelo menos uma peça.')
    expect(saleProblem(cart, form)).toBe('Escolha a forma de pagamento.')
    const tooMuch = {
      ...form,
      paymentMethod: 'pix' as const,
      discount: { mode: 'valor' as const, cents: 20000 }
    }
    expect(saleProblem(cart, tooMuch)).toBe('O desconto não pode ser maior que o valor da venda.')
    expect(saleProblem(cart, { ...form, paymentMethod: 'pix', installments: 3 })).toBe(
      'Parcelamento só no cartão de crédito.'
    )
    expect(saleProblem(cart, { ...form, paymentMethod: 'credito', installments: 3 })).toBeNull()
  })

  it('pacote do banco: vendedora manda o preço do cadastro; dona, o preço alterado', () => {
    const cart = setLinePrice(cartWith([legging, 0]), 'v1', 9990)
    const form = {
      ...emptySaleForm(),
      paymentMethod: 'pix' as const,
      soldOn: '2026-11-20',
      customer: { id: 'c1', name: 'Ana', whatsapp: null, masked: true, anonymized: false }
    }
    const seller = toSalePayload(cart, form, false)
    expect(seller).toMatchObject({
      payment_method: 'pix',
      installments: 1,
      customer_id: 'c1',
      items: [{ variant_id: 'v1', quantity: 1, unit_price_cents: 12990 }]
    })
    expect(seller).not.toHaveProperty('sold_on')
    const owner = toSalePayload(cart, form, true)
    expect(owner).toMatchObject({ sold_on: '2026-11-20', items: [{ unit_price_cents: 9990 }] })
  })

  it('rascunho recuperado acompanha estoque e preço novos', () => {
    const cart = cartWith([legging, 0], [legging, 0], [top, 0])
    const now: SellProduct[] = [
      { ...legging, variants: [{ ...legging.variants[0], quantity: 1, priceCents: 11990 }] },
      { ...top, variants: [{ ...top.variants[0], quantity: 0 }] }
    ]
    const r = refreshCart(cart, now)
    expect(r.cart).toMatchObject([
      { variantId: 'v1', quantity: 1, unitPriceCents: 11990, available: 1 }
    ])
    expect(r.notes).toEqual([
      'Legging Aurora (Preto, P): só há 1 unidade; a quantidade foi ajustada.',
      'Legging Aurora (Preto, P): o preço mudou para R$ 119,90.',
      'Top Nadador (Branco, U) saiu da venda: esgotou.'
    ])
  })

  it('venda refeita mantém o preço que a dona tinha dado; no preço do cadastro, não avisa', () => {
    const [line] = cartWith([legging, 0])
    const redo = { ...line, unitPriceCents: 9900, catalogPriceCents: 9900, keepPrice: true }
    const r = refreshCart([redo], [legging])
    expect(r.cart).toEqual([
      { ...line, unitPriceCents: 9900, catalogPriceCents: legging.variants[0].priceCents }
    ])
    expect(r.notes).toHaveLength(1)
    expect(r.notes[0]).toMatch(/mantivemos o preço da venda original, R\$\s99,00/)
    // Já conferida: na próxima atualização do catálogo não repete o aviso.
    expect(refreshCart(r.cart, [legging])).toEqual({ cart: r.cart, notes: [] })
    expect(refreshCart([{ ...line, keepPrice: true }], [legging]).notes).toEqual([])
  })
})

describe('pagamento e caixa', () => {
  it('troco e parcelas', () => {
    expect(changeDue(16191, 0)).toBeNull()
    expect(changeDue(16191, 20000)).toBe(3809)
    expect(installmentLabel(12990, 3)).toBe('3x de R$ 43,30')
    expect(installmentLabel(12990, 1)).toBe('à vista')
  })

  it('caixa do dia: só da pessoa, entradas menos devoluções', () => {
    const row = (
      seller: string,
      method: SummaryRow['payment_method'],
      total: number,
      refund = 0
    ): SummaryRow => ({
      seller_id: seller,
      seller_name: seller,
      payment_method: method,
      sales_count: 1,
      subtotal_cents: total,
      discount_cents: 0,
      credit_cents: 0,
      total_cents: total,
      refund_cents: refund,
      fee_cents: null
    })
    const day = summarizeDay(
      [row('ana', 'pix', 10000, 2000), row('ana', 'dinheiro', 5000), row('bia', 'pix', 9999)],
      'ana'
    )
    expect(day).toEqual({
      count: 2,
      netCents: 13000,
      byMethod: [
        { method: 'pix', netCents: 8000 },
        { method: 'dinheiro', netCents: 5000 }
      ]
    })
  })

  it('hoje no horário de São Paulo', () => {
    expect(todaySP(new Date('2026-11-30T01:30:00Z'))).toBe('2026-11-29') // 22h30 em SP
  })
})
