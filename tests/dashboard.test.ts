import { describe, expect, it } from 'vitest'
import {
  camelize,
  change,
  lossReason,
  lowStockLabel,
  type FinanceSummary,
  margin,
  monthName,
  shortBRL
} from '../src/shared/dashboard'

describe('início: conversões e rótulos', () => {
  it('converte as chaves do banco para camelCase, inclusive dentro de listas', () => {
    expect(
      camelize({
        net_revenue_cents: 1,
        prev_month: { by_method: [{ received_cents: 2, method: 'pix' }] },
        owner: null
      })
    ).toEqual({
      netRevenueCents: 1,
      prevMonth: { byMethod: [{ receivedCents: 2, method: 'pix' }] },
      owner: null
    })
  })

  it('variação e margem sem dividir por zero', () => {
    expect(change(11200, 10000)).toBeCloseTo(0.12)
    expect(change(500, 0)).toBeNull()
    expect(change(500, -10)).toBeNull()
    expect(margin(2500, 10000)).toBe(0.25)
    expect(margin(100, 0)).toBeNull()
  })

  it('frase do lucro negativo', () => {
    const s = (netProfitCents: number, expenseCents: number): FinanceSummary =>
      ({ netProfitCents, expenseCents }) as FinanceSummary
    expect(lossReason(s(0, 5000))).toBeNull()
    expect(lossReason(s(-100, 5000))).toBe('As despesas do mês passaram o lucro das vendas')
    expect(lossReason(s(-100, 0))).toMatch(/perdas e taxas/)
  })

  it('lista do que está acabando', () => {
    expect(
      lowStockLabel([
        { color: 'Preto', size: 'P', quantity: 2 },
        { color: 'Azul Marinho', size: 'GG', quantity: 0 }
      ])
    ).toBe('Preto P: 2 · Azul Marinho GG: acabou')
  })

  it('valores curtos do gráfico e nome do mês', () => {
    expect(shortBRL(85000)).toBe('R$ 850')
    expect(shortBRL(123456)).toBe('R$ 1,2 mil')
    expect(shortBRL(1500000)).toBe('R$ 15 mil')
    expect(monthName('2026-10-15')).toBe('outubro')
  })
})
