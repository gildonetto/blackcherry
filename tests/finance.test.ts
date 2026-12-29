import { describe, expect, it } from 'vitest'
import {
  expenseProblem,
  monthRange,
  planRepeat,
  previousMonth,
  type ExpenseInput
} from '../src/shared/finance'

const e = (
  spentOn: string,
  description: string,
  amountCents: number,
  category = 'Aluguel'
): ExpenseInput => ({
  spentOn,
  description,
  category,
  amountCents
})

describe('despesas', () => {
  it('meses: intervalo e mês anterior', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(previousMonth('2026-01')).toBe('2025-12')
    expect(previousMonth('2026-11')).toBe('2026-10')
  })

  it('repetir as do mês passado: mesmo dia, sem duplicar', () => {
    const prev = [
      e('2026-10-05', 'Aluguel da loja', 150000),
      e('2026-10-31', 'Internet', 9990, 'Contas (luz, água, internet)'),
      e('2026-10-12', 'Embalagens', 4500, 'Embalagem')
    ]
    const current = [e('2026-11-05', 'aluguel da loja', 150000)]
    const plan = planRepeat(prev, current, '2026-11')
    expect(plan.skipped).toBe(1)
    expect(plan.add).toEqual([
      e('2026-11-30', 'Internet', 9990, 'Contas (luz, água, internet)'), // 31 → 30
      e('2026-11-12', 'Embalagens', 4500, 'Embalagem')
    ])
    // Apertar de novo depois de copiar não acrescenta nada.
    expect(planRepeat(prev, [...current, ...plan.add], '2026-11').add).toEqual([])
  })

  it('validação da despesa', () => {
    expect(expenseProblem(e('2026-11-05', 'Aluguel', 150000))).toBeNull()
    expect(expenseProblem(e('', 'Aluguel', 1))).toMatch(/data/)
    expect(expenseProblem(e('2026-11-05', '  ', 1))).toMatch(/descrição/)
    expect(expenseProblem(e('2026-11-05', 'Aluguel', 0))).toMatch(/valor/)
    expect(expenseProblem({ ...e('2026-11-05', 'Aluguel', 1), category: '' })).toMatch(/categoria/)
  })
})
