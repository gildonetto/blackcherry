import { describe, expect, it } from 'vitest'
import { newUserProblem, passwordProblem } from '../src/shared/users'

describe('senha e nova usuária', () => {
  it('exige 8+ caracteres com letras e números', () => {
    expect(passwordProblem('abc123')).toMatch(/8 caracteres/)
    expect(passwordProblem('abcdefgh')).toMatch(/letras e números/)
    expect(passwordProblem('12345678')).toMatch(/letras e números/)
    expect(passwordProblem('loja2026')).toBeNull()
  })
  it('confere nome e e-mail', () => {
    expect(newUserProblem({ name: ' ', email: 'a@b.co', password: 'loja2026' })).toMatch(/nome/)
    expect(newUserProblem({ name: 'Júlia', email: 'julia', password: 'loja2026' })).toMatch(
      /e-mail/
    )
    expect(
      newUserProblem({ name: 'Júlia', email: 'julia@loja.com', password: 'loja2026' })
    ).toBeNull()
  })
})
