/**
 * Dinheiro é sempre um número inteiro de centavos.
 * R$ 129,90  ->  12990
 */
export type Cents = number

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})

const pct = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  minimumFractionDigits: 0,
  maximumFractionDigits: 1
})

const int = new Intl.NumberFormat('pt-BR')

/** 12990 -> "R$ 129,90" (com espaço comum, não o inseparável do Intl). */
export function formatBRL(cents: Cents): string {
  // "+ 0" troca o zero negativo (−0, que sairia "-R$ 0,00") pelo zero comum.
  return brl.format(cents / 100 + 0).replace(/\s/g, ' ')
}

/** 0.5 -> "50%"; null -> "—" */
export function formatPercent(ratio: number | null): string {
  return ratio === null || !Number.isFinite(ratio) ? '—' : pct.format(ratio)
}

export function formatInt(n: number): string {
  return int.format(n)
}

/**
 * Campo de dinheiro estilo app de banco: os dígitos digitados preenchem da direita.
 * "12990" -> 12990 (R$ 129,90). Ignora tudo que não for dígito.
 */
export function centsFromDigits(input: string): Cents {
  const digits = input.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10)
  return digits === '' ? 0 : Number(digits)
}

export function isValidCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Lucro por unidade. */
export function unitProfit(costCents: Cents, priceCents: Cents): Cents {
  return priceCents - costCents
}

/**
 * Margem sobre a venda: que parte do preço é lucro.
 * Custo 50, preço 100 -> 0.5 (50%). Sem preço -> null.
 */
export function marginOnPrice(costCents: Cents, priceCents: Cents): number | null {
  return priceCents > 0 ? (priceCents - costCents) / priceCents : null
}

/**
 * Lucro sobre o custo (markup): quanto o preço está acima do custo.
 * Custo 50, preço 100 -> 1 (100%). Sem custo -> null.
 */
export function markupOnCost(costCents: Cents, priceCents: Cents): number | null {
  return costCents > 0 ? (priceCents - costCents) / costCents : null
}
