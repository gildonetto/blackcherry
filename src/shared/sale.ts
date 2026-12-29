/**
 * Regras da tela "Registrar venda", sem React nem banco (testadas em tests/sale.test.ts):
 * catálogo para vender, carrinho, desconto, troco e o pacote enviado ao register_sale.
 * O banco confere tudo de novo (preço, estoque, desconto); aqui é para avisar cedo e claro.
 */
import { normalizeBarcode } from './barcode'
import { PAYMENT_METHODS, type PaymentMethod } from './domain'
import { formatBRL, type Cents } from './money'
import { matchesWords } from './inventory'
import type { CustomerCard } from './customers'

export const SALE_CHANNELS = {
  loja: 'Loja',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  site: 'Site',
  outro: 'Outro'
} as const
export type SaleChannel = keyof typeof SALE_CHANNELS

export const MAX_INSTALLMENTS = 12

// ─── Catálogo ────────────────────────────────────────────────────────────────

export interface SellVariant {
  id: string
  color: string
  size: string
  sku: string
  barcode: string
  quantity: number
  priceCents: Cents
}

export interface SellProduct {
  id: string
  sku: string
  name: string
  thumb: string | null
  variants: SellVariant[]
}

/** Linha como vem do Supabase (products + fotos + variações). */
export interface SellProductRow {
  id: string
  sku: string
  name: string
  product_photos: { thumb: string; is_primary: boolean; position: number }[]
  product_variants: {
    id: string
    color: string
    size: string
    sku: string
    barcode: string
    quantity: number
    price_cents: number
    position: number
  }[]
}

export function toSellCatalog(rows: SellProductRow[]): SellProduct[] {
  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name,
    thumb:
      [...r.product_photos].sort(
        (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.position - b.position
      )[0]?.thumb ?? null,
    variants: [...r.product_variants]
      .sort((a, b) => a.position - b.position)
      .map((v) => ({
        id: v.id,
        color: v.color,
        size: v.size,
        sku: v.sku,
        barcode: v.barcode,
        quantity: v.quantity,
        priceCents: Number(v.price_cents)
      }))
  }))
}

export const stockOf = (p: SellProduct): number => p.variants.reduce((n, v) => n + v.quantity, 0)

/**
 * Busca da tela de venda: nome, código, cor e tamanho ("legging preta m").
 * Peças com estoque primeiro; dentro disso, por nome.
 */
export function searchCatalog(catalog: SellProduct[], q: string): SellProduct[] {
  const hits = catalog.filter((p) =>
    matchesWords(
      q,
      [p.name, p.sku, ...p.variants.map((v) => `${v.color} ${v.sku}`)].join(' '),
      p.variants.map((v) => v.size)
    )
  )
  return hits.sort(
    (a, b) =>
      Number(stockOf(b) > 0) - Number(stockOf(a) > 0) || a.name.localeCompare(b.name, 'pt-BR')
  )
}

/** Código lido pelo leitor (ou digitado): código de barras ou SKU exato da variação. */
export function findByCode(
  catalog: SellProduct[],
  input: string
): { product: SellProduct; variant: SellVariant } | null {
  const barcode = normalizeBarcode(input)
  const sku = input.trim().toUpperCase()
  if (sku.length < 4) return null
  for (const product of catalog) {
    const variant = product.variants.find((v) => v.barcode === barcode || v.sku === sku)
    if (variant) return { product, variant }
  }
  return null
}

// ─── Carrinho ────────────────────────────────────────────────────────────────

export interface CartLine {
  variantId: string
  productId: string
  productName: string
  color: string
  size: string
  sku: string
  thumb: string | null
  quantity: number
  /** Preço desta venda (a dona pode alterar). */
  unitPriceCents: Cents
  /** Preço do cadastro — é o que a vendedora sempre envia. */
  catalogPriceCents: Cents
  /** Estoque quando o catálogo foi carregado. */
  available: number
  /** Venda sendo refeita ("Corrigir venda"): mantém o preço dela até conferir o catálogo. */
  keepPrice?: boolean
}

const describe = (l: Pick<CartLine, 'productName' | 'color' | 'size'>): string =>
  `${l.productName} (${l.color}, ${l.size})`

const unitsLabel = (n: number): string => (n === 1 ? '1 unidade' : `${n} unidades`)

/** Põe uma unidade na venda. Devolve o motivo se não couber no estoque. */
export function addToCart(
  cart: CartLine[],
  product: SellProduct,
  variant: SellVariant
): { cart: CartLine[]; problem: string | null } {
  const line = cart.find((l) => l.variantId === variant.id)
  const inCart = line?.quantity ?? 0
  if (inCart + 1 > variant.quantity) {
    const what = describe({ productName: product.name, color: variant.color, size: variant.size })
    return {
      cart,
      problem:
        variant.quantity === 0
          ? `${what} está esgotada.`
          : `Só há ${unitsLabel(variant.quantity)} de ${what}.`
    }
  }
  if (line) {
    return {
      cart: cart.map((l) => (l === line ? { ...l, quantity: l.quantity + 1 } : l)),
      problem: null
    }
  }
  return {
    cart: [
      ...cart,
      {
        variantId: variant.id,
        productId: product.id,
        productName: product.name,
        color: variant.color,
        size: variant.size,
        sku: variant.sku,
        thumb: product.thumb,
        quantity: 1,
        unitPriceCents: variant.priceCents,
        catalogPriceCents: variant.priceCents,
        available: variant.quantity
      }
    ],
    problem: null
  }
}

/** Quantidade entre 1 e o estoque; 0 tira a peça da venda. */
export function setLineQuantity(cart: CartLine[], variantId: string, quantity: number): CartLine[] {
  if (quantity <= 0) return cart.filter((l) => l.variantId !== variantId)
  return cart.map((l) =>
    l.variantId === variantId ? { ...l, quantity: Math.min(quantity, l.available) } : l
  )
}

export function setLinePrice(cart: CartLine[], variantId: string, cents: Cents): CartLine[] {
  return cart.map((l) => (l.variantId === variantId ? { ...l, unitPriceCents: cents } : l))
}

export const cartCount = (cart: CartLine[]): number => cart.reduce((n, l) => n + l.quantity, 0)

export const cartSubtotal = (cart: CartLine[]): Cents =>
  cart.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0)

/**
 * Atualiza a venda em andamento com o catálogo novo (rascunho recuperado, ou
 * depois de outra venda): estoque, preço do cadastro e peças que sumiram.
 * `notes` explica em português o que mudou.
 */
export function refreshCart(
  cart: CartLine[],
  catalog: SellProduct[]
): { cart: CartLine[]; notes: string[] } {
  const notes: string[] = []
  const next: CartLine[] = []
  for (const line of cart) {
    const product = catalog.find((p) => p.id === line.productId)
    const variant = product?.variants.find((v) => v.id === line.variantId)
    if (!product || !variant) {
      notes.push(`${describe(line)} saiu da venda: foi arquivada ou excluída do cadastro.`)
      continue
    }
    if (variant.quantity === 0) {
      notes.push(`${describe(line)} saiu da venda: esgotou.`)
      continue
    }
    let updated: CartLine = { ...line, available: variant.quantity, thumb: product.thumb }
    if (line.quantity > variant.quantity) {
      notes.push(
        `${describe(line)}: só há ${unitsLabel(variant.quantity)}; a quantidade foi ajustada.`
      )
      updated = { ...updated, quantity: variant.quantity }
    }
    if (line.keepPrice) {
      delete updated.keepPrice
      updated.catalogPriceCents = variant.priceCents
      if (line.unitPriceCents !== variant.priceCents) {
        notes.push(
          `${describe(line)}: mantivemos o preço da venda original, ${formatBRL(line.unitPriceCents)}. O preço do cadastro é ${formatBRL(variant.priceCents)}.`
        )
      }
    } else if (variant.priceCents !== line.catalogPriceCents) {
      notes.push(`${describe(line)}: o preço mudou para ${formatBRL(variant.priceCents)}.`)
      // Preço que a dona alterou à mão continua; senão acompanha o cadastro.
      const custom = line.unitPriceCents !== line.catalogPriceCents
      updated = {
        ...updated,
        catalogPriceCents: variant.priceCents,
        unitPriceCents: custom ? line.unitPriceCents : variant.priceCents
      }
    }
    next.push(updated)
  }
  return { cart: next, notes }
}

// ─── Desconto, pagamento e troco ─────────────────────────────────────────────

/** Desconto em reais (centavos) ou em porcentagem inteira (10 = 10%). */
export type Discount = { mode: 'valor'; cents: Cents } | { mode: 'percentual'; percent: number }

export function discountCents(subtotal: Cents, d: Discount): Cents {
  if (d.mode === 'valor') return d.cents
  return Math.round((subtotal * d.percent) / 100)
}

/** Troco do dinheiro: null enquanto ela não digitou o valor recebido. */
export function changeDue(total: Cents, received: Cents): Cents | null {
  return received > 0 ? received - total : null
}

/** "3x de R$ 43,30" (arredondado para cima, como a maquininha mostra). */
export function installmentLabel(total: Cents, n: number): string {
  return n <= 1 ? 'à vista' : `${n}x de ${formatBRL(Math.ceil(total / n))}`
}

export interface SaleForm {
  discount: Discount
  paymentMethod: PaymentMethod | null
  installments: number
  channel: SaleChannel
  /** Cliente cadastrada (opcional). A vendedora recebe o WhatsApp mascarado. */
  customer: CustomerCard | null
  notes: string
  /** Só a dona: AAAA-MM-DD; vazio = hoje. */
  soldOn: string
  /** Dinheiro: quanto a cliente entregou (para calcular o troco). Não vai para o banco. */
  receivedCents: Cents
}

export const emptySaleForm = (): SaleForm => ({
  discount: { mode: 'valor', cents: 0 },
  paymentMethod: null,
  installments: 1,
  channel: 'loja',
  customer: null,
  notes: '',
  soldOn: '',
  receivedCents: 0
})

export interface SaleTotals {
  count: number
  subtotal: Cents
  discount: Cents
  total: Cents
}

export function saleTotals(cart: CartLine[], form: SaleForm): SaleTotals {
  const subtotal = cartSubtotal(cart)
  const discount = discountCents(subtotal, form.discount)
  return { count: cartCount(cart), subtotal, discount, total: subtotal - discount }
}

/** O que impede confirmar a venda, em português; null se está tudo certo. */
export function saleProblem(cart: CartLine[], form: SaleForm): string | null {
  if (cart.length === 0) return 'Escolha pelo menos uma peça.'
  const { subtotal, discount } = saleTotals(cart, form)
  if (discount < 0) return 'O desconto não pode ser negativo.'
  if (discount > subtotal) return 'O desconto não pode ser maior que o valor da venda.'
  if (!form.paymentMethod) return 'Escolha a forma de pagamento.'
  if (form.installments > 1 && form.paymentMethod !== 'credito') {
    return 'Parcelamento só no cartão de crédito.'
  }
  return null
}

/** Pacote do register_sale. A vendedora manda o preço do cadastro (o banco confere). */
export function toSalePayload(
  cart: CartLine[],
  form: SaleForm,
  isOwner: boolean
): Record<string, unknown> {
  const { discount } = saleTotals(cart, form)
  return {
    payment_method: form.paymentMethod,
    installments: form.paymentMethod === 'credito' ? form.installments : 1,
    channel: form.channel,
    discount_cents: discount,
    ...(form.customer ? { customer_id: form.customer.id } : {}),
    notes: form.notes.trim() || null,
    ...(isOwner && form.soldOn ? { sold_on: form.soldOn } : {}),
    items: cart.map((l) => ({
      variant_id: l.variantId,
      quantity: l.quantity,
      unit_price_cents: isOwner ? l.unitPriceCents : l.catalogPriceCents
    }))
  }
}

/** Rótulo curto para botões e resumos. */
export const SHORT_PAYMENT: Record<PaymentMethod, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  credito: 'Crédito',
  debito: 'Débito',
  outro: 'Outro'
}

export const paymentLabel = (m: PaymentMethod, installments = 1): string =>
  m === 'credito' && installments > 1
    ? `${PAYMENT_METHODS[m]} em ${installments}x`
    : PAYMENT_METHODS[m]

// ─── Caixa do dia ────────────────────────────────────────────────────────────

export interface SummaryRow {
  seller_id: string | null
  seller_name: string | null
  payment_method: PaymentMethod
  sales_count: number
  subtotal_cents: number
  discount_cents: number
  credit_cents: number
  total_cents: number
  refund_cents: number
  fee_cents: number | null
}

export interface DaySummary {
  count: number
  /** Dinheiro que entrou menos o que foi devolvido. */
  netCents: Cents
  byMethod: { method: PaymentMethod; netCents: Cents }[]
}

/** Resumo do dia de UMA pessoa (as linhas vêm do sales_summary). */
export function summarizeDay(rows: SummaryRow[], userId: string): DaySummary {
  const mine = rows.filter((r) => r.seller_id === userId)
  const byMethod = new Map<PaymentMethod, Cents>()
  let count = 0
  for (const r of mine) {
    count += Number(r.sales_count)
    const net = Number(r.total_cents) - Number(r.refund_cents)
    byMethod.set(r.payment_method, (byMethod.get(r.payment_method) ?? 0) + net)
  }
  const list = [...byMethod].map(([method, netCents]) => ({ method, netCents }))
  return { count, netCents: list.reduce((s, m) => s + m.netCents, 0), byMethod: list }
}
