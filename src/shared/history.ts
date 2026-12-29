/**
 * Histórico de vendas e movimentações: períodos, linhas do banco → telas, e
 * taxas da maquininha em porcentagem (testado em tests/history.test.ts).
 */
import type { MovementType, PaymentMethod } from './domain'
import type { Cents } from './money'
import { type SaleChannel } from './sale'
import { formatDate, formatDateTime, todaySP } from './format'

// ─── Períodos ────────────────────────────────────────────────────────────────

export const PERIODS = {
  hoje: 'Hoje',
  ontem: 'Ontem',
  '7dias': '7 dias',
  mes: 'Este mês',
  '30dias': '30 dias',
  mesPassado: 'Mês passado'
} as const
export type Period = keyof typeof PERIODS

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** `today` em AAAA-MM-DD (de todaySP). Devolve o intervalo com as duas pontas incluídas. */
export function periodRange(p: Period, today: string): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number)
  const day = (offset: number): string => iso(new Date(y, m - 1, d + offset))
  switch (p) {
    case 'hoje':
      return { from: today, to: today }
    case 'ontem':
      return { from: day(-1), to: day(-1) }
    case '7dias':
      return { from: day(-6), to: today }
    case '30dias':
      return { from: day(-29), to: today }
    case 'mes':
      return { from: iso(new Date(y, m - 1, 1)), to: today }
    case 'mesPassado':
      return { from: iso(new Date(y, m - 2, 1)), to: iso(new Date(y, m - 1, 0)) }
  }
}

// ─── Vendas ──────────────────────────────────────────────────────────────────

export interface SaleItemView {
  id: string
  productId: string | null
  variantId: string | null
  productName: string
  sku: string
  color: string
  size: string
  quantity: number
  unitPriceCents: Cents
  returned: number
}

export interface SaleReturnView {
  id: string
  number: number
  kind: 'troca' | 'devolucao'
  creditCents: Cents
  refundCents: Cents
  refundMethod: PaymentMethod | null
  newSaleId: string | null
  reason: string | null
  createdAt: string
  byName: string | null
  items: { saleItemId: string; quantity: number }[]
}

export interface SaleView {
  id: string
  number: number
  soldOn: string
  createdAt: string
  sellerId: string | null
  sellerName: string | null
  paymentMethod: PaymentMethod
  installments: number
  channel: SaleChannel
  /** Cliente cadastrada (vendas novas); vendas antigas têm só o nome digitado. */
  customerId: string | null
  customerName: string | null
  notes: string | null
  subtotalCents: Cents
  discountCents: Cents
  creditCents: Cents
  totalCents: Cents
  /** Só a dona vê; null para a vendedora. */
  feeCents: Cents | null
  status: 'concluida' | 'cancelada'
  cancelReason: string | null
  items: SaleItemView[]
  returns: SaleReturnView[]
  /** Venda nova criada por uma troca: de qual troca/venda veio. */
  fromExchange: { number: number; saleId: string } | null
}

export interface SaleRow {
  id: string
  number: number
  sold_on: string
  created_at: string
  created_by: string | null
  payment_method: PaymentMethod
  installments: number
  channel: SaleChannel
  customer_id: string | null
  customer_name: string | null
  notes: string | null
  subtotal_cents: number
  discount_cents: number
  credit_cents: number
  total_cents: number
  status: 'concluida' | 'cancelada'
  cancel_reason: string | null
  sale_financials: { fee_cents: number } | { fee_cents: number }[] | null
  sale_items: {
    id: string
    product_id: string | null
    variant_id: string | null
    product_name: string
    sku: string
    color: string
    size: string
    quantity: number
    unit_price_cents: number
  }[]
  returns: {
    id: string
    number: number
    kind: 'troca' | 'devolucao'
    credit_cents: number
    refund_cents: number
    refund_method: PaymentMethod | null
    new_sale_id: string | null
    reason: string | null
    created_at: string
    created_by: string | null
    sale_return_items: { sale_item_id: string; quantity: number }[]
  }[]
  from_exchange: { number: number; sale_id: string }[] | { number: number; sale_id: string } | null
}

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)

export function toSaleView(r: SaleRow, names: Map<string, string>): SaleView {
  const returned = new Map<string, number>()
  for (const ret of r.returns ?? []) {
    for (const ri of ret.sale_return_items) {
      returned.set(ri.sale_item_id, (returned.get(ri.sale_item_id) ?? 0) + ri.quantity)
    }
  }
  const fin = one(r.sale_financials)
  const from = one(r.from_exchange)
  return {
    id: r.id,
    number: Number(r.number),
    soldOn: r.sold_on,
    createdAt: r.created_at,
    sellerId: r.created_by,
    sellerName: r.created_by ? (names.get(r.created_by) ?? null) : null,
    paymentMethod: r.payment_method,
    installments: r.installments,
    channel: r.channel,
    customerId: r.customer_id ?? null,
    customerName: r.customer_name,
    notes: r.notes,
    subtotalCents: Number(r.subtotal_cents),
    discountCents: Number(r.discount_cents),
    creditCents: Number(r.credit_cents),
    totalCents: Number(r.total_cents),
    feeCents: fin ? Number(fin.fee_cents) : null,
    status: r.status,
    cancelReason: r.cancel_reason,
    items: [...r.sale_items]
      .sort((a, b) => a.product_name.localeCompare(b.product_name, 'pt-BR'))
      .map((i) => ({
        id: i.id,
        productId: i.product_id,
        variantId: i.variant_id,
        productName: i.product_name,
        sku: i.sku,
        color: i.color,
        size: i.size,
        quantity: i.quantity,
        unitPriceCents: Number(i.unit_price_cents),
        returned: returned.get(i.id) ?? 0
      })),
    returns: [...(r.returns ?? [])]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((x) => ({
        id: x.id,
        number: Number(x.number),
        kind: x.kind,
        creditCents: Number(x.credit_cents),
        refundCents: Number(x.refund_cents),
        refundMethod: x.refund_method,
        newSaleId: x.new_sale_id,
        reason: x.reason,
        createdAt: x.created_at,
        byName: x.created_by ? (names.get(x.created_by) ?? null) : null,
        items: x.sale_return_items.map((ri) => ({
          saleItemId: ri.sale_item_id,
          quantity: ri.quantity
        }))
      })),
    fromExchange: from ? { number: Number(from.number), saleId: from.sale_id } : null
  }
}

/** Data e hora da venda; venda lançada depois (outra data) mostra a data escolhida. */
export function saleWhen(s: Pick<SaleView, 'createdAt' | 'soldOn'>): string {
  return todaySP(new Date(s.createdAt)) === s.soldOn
    ? formatDateTime(s.createdAt)
    : `${formatDate(s.soldOn)} (lançada depois)`
}

/** "2× Legging Aurora, 1× Top Nadador" */
export function itemsLabel(items: SaleItemView[]): string {
  return items.map((i) => `${i.quantity}× ${i.productName}`).join(', ')
}

// ─── Resumo por vendedora ────────────────────────────────────────────────────

export interface SellerTotals {
  sellerId: string | null
  sellerName: string
  count: number
  discountCents: Cents
  netCents: Cents
  feeCents: Cents | null
}

export interface PeriodTotals {
  count: number
  discountCents: Cents
  /** Entrou (total das vendas) menos o que voltou para as clientes. */
  netCents: Cents
  refundCents: Cents
  feeCents: Cents | null
  bySeller: SellerTotals[]
}

export function periodTotals(
  rows: {
    seller_id: string | null
    seller_name: string | null
    sales_count: number
    discount_cents: number
    total_cents: number
    refund_cents: number
    fee_cents: number | null
  }[]
): PeriodTotals {
  const sellers = new Map<string, SellerTotals>()
  let fee: number | null = null
  for (const r of rows) {
    const key = r.seller_id ?? '?'
    const s = sellers.get(key) ?? {
      sellerId: r.seller_id,
      sellerName: r.seller_name ?? 'Usuária removida',
      count: 0,
      discountCents: 0,
      netCents: 0,
      feeCents: null
    }
    s.count += Number(r.sales_count)
    s.discountCents += Number(r.discount_cents)
    s.netCents += Number(r.total_cents) - Number(r.refund_cents)
    if (r.fee_cents !== null) {
      s.feeCents = (s.feeCents ?? 0) + Number(r.fee_cents)
      fee = (fee ?? 0) + Number(r.fee_cents)
    }
    sellers.set(key, s)
  }
  const bySeller = [...sellers.values()].sort((a, b) => b.netCents - a.netCents)
  return {
    count: bySeller.reduce((n, s) => n + s.count, 0),
    discountCents: bySeller.reduce((n, s) => n + s.discountCents, 0),
    netCents: bySeller.reduce((n, s) => n + s.netCents, 0),
    refundCents: rows.reduce((n, r) => n + Number(r.refund_cents), 0),
    feeCents: fee,
    bySeller
  }
}

// ─── Movimentações ───────────────────────────────────────────────────────────

export interface MovementView {
  id: string
  createdAt: string
  type: MovementType
  quantity: number
  balanceAfter: number
  reason: string | null
  productId: string | null
  productName: string
  sku: string
  color: string
  size: string
  saleId: string | null
  byName: string | null
}

// ─── Taxas da maquininha ─────────────────────────────────────────────────────

/** 349 → "3,49" */
export function bpToPercent(bp: number): string {
  return (bp / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** "3,49" ou "3.49" ou "3" → 349; vazio → null; inválido → NaN. */
export function percentToBp(text: string): number | null {
  const t = text.trim().replace('%', '').replace(',', '.')
  if (t === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return NaN
  const bp = Math.round(Number(t) * 100)
  return bp > 10000 ? NaN : bp
}

export interface FeeRow {
  paymentMethod: PaymentMethod
  installments: number
  rateBp: number
}
