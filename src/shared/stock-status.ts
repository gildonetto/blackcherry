import type { StockStatus } from './domain'
import { storeDay, todaySP } from './format'

/**
 * Status de uma peça a partir das quantidades de cada cor × tamanho.
 *  - Arquivada vence tudo.
 *  - Esgotado: não sobrou nenhuma unidade em nenhuma variação.
 *  - Estoque baixo: alguma variação está no limite ou zerada (ex.: acabou o M),
 *    mesmo que outras ainda tenham peças — é quando vale repor.
 */
export function productStatus(input: {
  archived: boolean
  quantities: number[]
  lowStockThreshold: number
}): StockStatus {
  if (input.archived) return 'arquivado'
  const total = input.quantities.reduce((a, b) => a + b, 0)
  if (total === 0) return 'esgotado'
  if (input.quantities.some((q) => q <= input.lowStockThreshold)) return 'baixo'
  return 'disponivel'
}

export function variantStatus(quantity: number, lowStockThreshold: number): StockStatus {
  if (quantity === 0) return 'esgotado'
  if (quantity <= lowStockThreshold) return 'baixo'
  return 'disponivel'
}

const DAY_MS = 86_400_000

/** Dias de calendário entre uma data (ou momento com fuso) e hoje, no horário da loja. */
export function daysSince(date: string, now: Date = new Date()): number {
  return Math.round((Date.parse(todaySP(now)) - Date.parse(storeDay(date))) / DAY_MS)
}

/**
 * Peça "parada": tem estoque, não está arquivada e não vende há mais de `staleDays` dias.
 * Se nunca vendeu, conta a partir do cadastro — peça recém-cadastrada não é parada.
 */
export function isStale(input: {
  archived: boolean
  totalQuantity: number
  lastSoldOn: string | null
  createdAt: string
  staleDays: number
  now?: Date
}): boolean {
  if (input.archived || input.totalQuantity === 0) return false
  return daysSince(input.lastSoldOn ?? input.createdAt, input.now) > input.staleDays
}
