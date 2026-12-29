import { describe, expect, it } from 'vitest'
import {
  autoBackupState,
  backupAge,
  backupProblem,
  backupSummary,
  type Backup
} from '@shared/backup'

const full: Backup = {
  programa: 'black-cherry-gestao',
  formato: 1,
  gerado_em: '2026-12-24T12:00:00Z',
  tabelas: { products: [{}], sales: [{}, {}], customers: [] }
}

describe('backup', () => {
  it('confere se o arquivo veio inteiro', () => {
    expect(backupProblem(full)).toBeNull()
    expect(backupProblem(null)).toMatch(/incompleto/)
    expect(backupProblem({ ...full, tabelas: {} })).toMatch(/incompleto/)
  })
  it('resume o que foi salvo', () => {
    expect(backupSummary(full)).toBe('1 peça · 2 vendas · 0 clientes')
  })
  it('diz há quanto tempo foi o último e avisa quando passou de 30 dias', () => {
    expect(backupAge('2026-12-24', '2026-12-24')).toEqual({
      text: 'Último backup neste aparelho: hoje.',
      late: false
    })
    expect(backupAge('2026-12-23', '2026-12-24').text).toMatch(/ontem/)
    expect(backupAge('2026-11-24', '2026-12-24').late).toBe(false)
    expect(backupAge('2026-11-23', '2026-12-24').late).toBe(true)
    expect(backupAge(null, '2026-12-24').late).toBe(true)
  })
})

describe('situação do backup automático', () => {
  const now = Date.parse('2026-12-24T12:00:00Z')
  const saved = (lastSavedAt: string | null) =>
    autoBackupState({ enabledAt: '2026-12-01T00:00:00Z', lastSavedAt }, now)
  it('avisa quando falta colar o script e quando parou de chegar', () => {
    expect(autoBackupState(null, now)).toEqual({ text: 'Desligado.', late: false })
    expect(saved(null).late).toBe(true)
    expect(saved('2026-12-23T06:00:00Z')).toMatchObject({ late: false })
    expect(saved('2026-12-21T06:00:00Z').text).toMatch(/^Parado/)
  })
})
