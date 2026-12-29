/**
 * Troca e devolução na tela (testado em tests/returns.test.ts). A conta do crédito é
 * a MESMA do register_return no banco — a tela mostra a diferença antes de confirmar,
 * e o banco grava o valor oficial.
 */
import type { PaymentMethod } from './domain'
import type { Cents } from './money'
import { cartSubtotal, type CartLine } from './sale'

export interface ReturnableItem {
  saleItemId: string
  variantId: string | null
  productName: string
  sku: string
  color: string
  size: string
  quantity: number
  returned: number
  unitPriceCents: Cents
}

/** Venda como vem do sale_for_return. */
export interface SaleForReturn {
  id: string
  number: number
  soldOn: string
  paymentMethod: PaymentMethod
  installments: number
  customerName: string | null
  sellerName: string | null
  subtotalCents: Cents
  discountCents: Cents
  creditCents: Cents
  totalCents: Cents
  /** Crédito de trocas/devoluções anteriores desta venda. */
  creditedCents: Cents
  items: ReturnableItem[]
}

export interface SaleForReturnRow {
  id: string
  number: number
  sold_on: string
  payment_method: PaymentMethod
  installments: number
  customer_name: string | null
  seller_name: string | null
  subtotal_cents: number
  discount_cents: number
  credit_cents: number
  total_cents: number
  credited_cents: number
  items: {
    sale_item_id: string
    variant_id: string | null
    product_name: string
    sku: string
    color: string
    size: string
    quantity: number
    returned: number
    unit_price_cents: number
  }[]
}

export function toSaleForReturn(r: SaleForReturnRow): SaleForReturn {
  return {
    id: r.id,
    number: Number(r.number),
    soldOn: r.sold_on,
    paymentMethod: r.payment_method,
    installments: r.installments,
    customerName: r.customer_name,
    sellerName: r.seller_name,
    subtotalCents: Number(r.subtotal_cents),
    discountCents: Number(r.discount_cents),
    creditCents: Number(r.credit_cents),
    totalCents: Number(r.total_cents),
    creditedCents: Number(r.credited_cents),
    items: r.items.map((i) => ({
      saleItemId: i.sale_item_id,
      variantId: i.variant_id,
      productName: i.product_name,
      sku: i.sku,
      color: i.color,
      size: i.size,
      quantity: i.quantity,
      returned: i.returned,
      unitPriceCents: Number(i.unit_price_cents)
    }))
  }
}

export const returnable = (i: ReturnableItem): number => i.quantity - i.returned

/** Quantas de cada peça voltam: saleItemId → quantidade. */
export type ReturnSelection = Record<string, number>

/**
 * Crédito das peças que voltam: valor pago por elas, com a parte proporcional do
 * desconto. Se com estas voltar tudo, fecha exatamente o que falta da venda.
 */
export function returnCredit(sale: SaleForReturn, sel: ReturnSelection): Cents {
  const goods = sale.subtotalCents - sale.discountCents
  const left = goods - sale.creditedCents
  let gross = 0
  let back = 0
  let sold = 0
  for (const item of sale.items) {
    const q = sel[item.saleItemId] ?? 0
    gross += q * item.unitPriceCents
    back += item.returned + q
    sold += item.quantity
  }
  if (gross === 0) return 0
  if (back === sold) return left
  const share = sale.subtotalCents === 0 ? 0 : Math.round((gross * goods) / sale.subtotalCents)
  return Math.min(share, left)
}

export interface ExchangeBalance {
  credit: Cents
  newItems: Cents
  /** A cliente paga agora (troca por peça mais cara). */
  toPay: Cents
  /** Volta para a cliente (devolução, ou troca por peça mais barata). */
  toRefund: Cents
}

export function exchangeBalance(
  sale: SaleForReturn,
  sel: ReturnSelection,
  newCart: CartLine[]
): ExchangeBalance {
  const credit = returnCredit(sale, sel)
  const newItems = cartSubtotal(newCart)
  const used = Math.min(credit, newItems)
  return { credit, newItems, toPay: newItems - used, toRefund: credit - used }
}

export const selectedCount = (sel: ReturnSelection): number =>
  Object.values(sel).reduce((n, q) => n + q, 0)

/** O que impede confirmar; null se está tudo certo. */
export function returnProblem(input: {
  kind: 'troca' | 'devolucao'
  sel: ReturnSelection
  newCart: CartLine[]
  balance: ExchangeBalance
  paymentMethod: PaymentMethod | null
  reason: string
}): string | null {
  if (selectedCount(input.sel) === 0) return 'Escolha as peças que a cliente está devolvendo.'
  if (input.kind === 'troca') {
    if (input.newCart.length === 0) return 'Escolha a peça nova que a cliente vai levar.'
    if (input.balance.toPay > 0 && !input.paymentMethod) {
      return 'Escolha como a cliente vai pagar a diferença.'
    }
  } else if (!input.reason.trim()) {
    return 'Escreva o motivo da devolução.'
  }
  return null
}

export function toReturnPayload(input: {
  sale: SaleForReturn
  kind: 'troca' | 'devolucao'
  sel: ReturnSelection
  newCart: CartLine[]
  paymentMethod: PaymentMethod | null
  installments: number
  refundMethod: PaymentMethod
  reason: string
  isOwner: boolean
}): Record<string, unknown> {
  return {
    sale_id: input.sale.id,
    items: Object.entries(input.sel)
      .filter(([, q]) => q > 0)
      .map(([id, q]) => ({ sale_item_id: id, quantity: q })),
    new_items:
      input.kind === 'troca'
        ? input.newCart.map((l) => ({
            variant_id: l.variantId,
            quantity: l.quantity,
            unit_price_cents: input.isOwner ? l.unitPriceCents : l.catalogPriceCents
          }))
        : [],
    // Sem diferença a pagar, o banco não cobra nada; o método só identifica a venda nova.
    payment_method: input.paymentMethod ?? input.sale.paymentMethod,
    installments: input.paymentMethod === 'credito' ? input.installments : 1,
    refund_method: input.refundMethod,
    reason: input.reason.trim() || null
  }
}
