import type { PaymentMethod } from './domain'

/** Resultado de um período (finance_summary). Só a dona. Valores em centavos. */
export interface FinanceSummary {
  from: string
  to: string
  grossCents: number
  discountCents: number
  returnedCents: number
  netRevenueCents: number
  costSoldCents: number
  costReturnedCents: number
  cogsCents: number
  grossProfitCents: number
  feeCents: number
  lossCents: number
  expenseCents: number
  netProfitCents: number
  /** Fora do lucro: mercadoria que entrou no estoque, a custo (pode ser negativa se houve correção). */
  purchaseCents: number
  purchasePieces: number
  receivedCents: number
  refundCents: number
  salesCount: number
  returnsCount: number
  piecesSold: number
  piecesReturned: number
  byMethod: {
    method: PaymentMethod
    salesCount: number
    receivedCents: number
    refundCents: number
    feeCents: number
  }[]
  byCategory: {
    categoryId: string | null
    name: string
    pieces: number
    revenueCents: number
    costCents: number
  }[]
  topProducts: { productId: string | null; name: string; pieces: number; revenueCents: number }[]
  expensesByCategory: { category: string; amountCents: number }[]
}

export interface LowStockItem {
  productId: string
  name: string
  thumb: string | null
  variants: { color: string; size: string; quantity: number }[]
}

export interface StaleItem {
  productId: string
  name: string
  quantity: number
  lastSoldOn: string | null
  idleDays: number
}

/** Início (dashboard). `owner` só vem para a dona. */
export interface Dashboard {
  today: string
  lowStockThreshold: number
  todaySales: {
    salesCount: number
    netCents: number
    byMethod: { method: PaymentMethod; netCents: number }[]
  }
  lowStock: LowStockItem[]
  owner: null | {
    /** POTENCIAL: o estoque de hoje, se tudo for vendido pelo preço cheio. */
    stock: {
      pieces: number
      costCents: number
      valueCents: number
      profitCents: number
      /** Combinações com estoque e sem custo cadastrado. */
      withoutCost: number
    }
    counts: {
      lowProducts: number
      soldoutProducts: number
      lowVariants: number
      soldoutVariants: number
      staleProducts: number
    }
    /** REALIZADO: do dia 1 até hoje, e o mesmo trecho do mês passado. */
    month: FinanceSummary
    prevMonth: FinanceSummary
    daily: { day: string; netCents: number }[]
    stale: StaleItem[]
  }
}

const camelKey = (k: string): string => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

/** O banco responde em snake_case (net_revenue_cents); a tela usa camelCase. */
export function camelize<T>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelize(v)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [camelKey(k), camelize(v)])
    ) as T
  }
  return value as T
}

/** Variação em relação ao período anterior: 0.12 = +12%. Sem base (≤ 0) → null. */
export function change(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return (current - previous) / previous
}

/** Lucro ÷ receita (margem sobre a venda). Sem receita → null. */
export function margin(profitCents: number, revenueCents: number): number | null {
  return revenueCents > 0 ? profitCents / revenueCents : null
}

/**
 * Frase curta quando o lucro do período fica negativo (null se não ficou).
 * Normalmente são as despesas; sem despesas, foram perdas e taxas.
 */
export function lossReason(s: FinanceSummary): string | null {
  if (s.netProfitCents >= 0) return null
  return s.expenseCents > 0
    ? 'As despesas do mês passaram o lucro das vendas'
    : 'As perdas e taxas do mês passaram o lucro das vendas'
}

/** Peças que de fato saíram: vendidas menos as que voltaram em trocas e devoluções. */
export const netPieces = (s: FinanceSummary): number => s.piecesSold - s.piecesReturned

/** "Preto P: 2 · Azul Marinho GG: acabou" */
export function lowStockLabel(variants: LowStockItem['variants']): string {
  return variants
    .map((v) => `${v.color} ${v.size}: ${v.quantity === 0 ? 'acabou' : v.quantity}`)
    .join(' · ')
}

/** Rótulo curto do eixo: R$ 850 · R$ 1,2 mil · R$ 15 mil. */
export function shortBRL(cents: number): string {
  const reais = cents / 100
  const abs = Math.abs(reais)
  if (abs < 1000) return `R$ ${Math.round(reais)}`
  const mil = reais / 1000
  const digits = Math.abs(mil) < 10 ? 1 : 0
  return `R$ ${mil.toLocaleString('pt-BR', { maximumFractionDigits: digits })} mil`
}

/** Nome do mês (minúsculo) de uma data AAAA-MM-DD: "outubro". */
export function monthName(date: string): string {
  const [y, m] = date.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })
}

/** "sábado, 29 de novembro" */
export function longDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  })
}
