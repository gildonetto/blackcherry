/** Despesas (só a dona) e regras do "repetir as do mês passado". */

export interface Expense {
  id: string
  spentOn: string
  description: string
  category: string
  amountCents: number
}

export type ExpenseInput = Omit<Expense, 'id'>

/** Sugestões no campo categoria (ela pode digitar outra). */
export const EXPENSE_CATEGORIES = [
  'Aluguel',
  'Contas (luz, água, internet)',
  'Embalagem',
  'Frete',
  'Marketing',
  'Salários e comissões',
  'Impostos',
  'Sistema e maquininha',
  'Outros'
]

export function expenseProblem(e: ExpenseInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.spentOn)) return 'Informe a data.'
  if (!e.description.trim()) return 'Escreva a descrição (ex.: Aluguel de novembro).'
  if (e.description.trim().length > 200) return 'Descrição muito longa (até 200 letras).'
  if (!e.category.trim()) return 'Escolha ou escreva a categoria.'
  if (!Number.isInteger(e.amountCents) || e.amountCents <= 0) return 'Informe o valor.'
  return null
}

/** "2026-11" → primeiro e último dia do mês. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const mm = String(m).padStart(2, '0')
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` }
}

/** Mês anterior: "2026-01" → "2025-12". */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

const sameExpense = (a: ExpenseInput, b: ExpenseInput): boolean =>
  a.description.trim().toLowerCase() === b.description.trim().toLowerCase() &&
  a.category === b.category &&
  a.amountCents === b.amountCents

/**
 * Copia as despesas do mês passado para `month`, no mesmo dia (31 vira o último
 * dia de um mês mais curto). Pula as que já existem no mês (mesma descrição,
 * categoria e valor) — apertar o botão duas vezes não duplica.
 */
export function planRepeat(
  previous: ExpenseInput[],
  current: ExpenseInput[],
  month: string
): { add: ExpenseInput[]; skipped: number } {
  const { to } = monthRange(month)
  const lastDay = Number(to.slice(8, 10))
  const add: ExpenseInput[] = []
  let skipped = 0
  for (const e of previous) {
    if (current.some((c) => sameExpense(c, e)) || add.some((c) => sameExpense(c, e))) {
      skipped++
      continue
    }
    const day = Math.min(Number(e.spentOn.slice(8, 10)), lastDay)
    add.push({ ...e, spentOn: `${month}-${String(day).padStart(2, '0')}` })
  }
  return { add, skipped }
}
