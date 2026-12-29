import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, todaySP } from '@shared/format'
import { daysSince } from '@shared/stock-status'

// Os testes rodam com o relógio em UTC (vitest.config.mts): se alguma conta usar o
// fuso do aparelho em vez do horário de Brasília, ela falha aqui.
describe('datas no horário de Brasília, em qualquer aparelho', () => {
  it('o teste roda mesmo fora do fuso de Brasília', () => {
    expect(new Date('2026-11-30T01:30:00Z').getHours()).toBe(1)
  })
  it('momento com fuso vira a data e a hora da loja', () => {
    expect(formatDateTime('2026-11-30T01:30:00Z')).toBe('29/11/2026 22:30')
    expect(formatDateTime('2026-11-30T01:30:00.123456+00:00')).toBe('29/11/2026 22:30')
    expect(formatDate('2026-11-30T01:30:00Z')).toBe('29/11/2026')
  })
  it('data de calendário não muda de dia', () => {
    expect(formatDate('2026-11-30')).toBe('30/11/2026')
    expect(formatDate('2026-01-01')).toBe('01/01/2026')
  })
  it('hoje é o dia da loja', () => {
    expect(todaySP(new Date('2026-11-30T01:30:00Z'))).toBe('2026-11-29')
  })
  it('dias desde o cadastro: conta pelo dia da loja, não pelo dia em UTC', () => {
    // Cadastrada às 22h30 do dia 28 (já é dia 29 em UTC); hoje é dia 29, 9h.
    const now = new Date('2026-11-29T12:00:00Z')
    expect(daysSince('2026-11-29T01:30:00.123+00:00', now)).toBe(1)
    expect(daysSince('2026-11-29', now)).toBe(0)
    // 23h do dia 29 na loja = dia 30 em UTC: ainda é "hoje".
    expect(daysSince('2026-11-29', new Date('2026-11-30T02:00:00Z'))).toBe(0)
  })
})
