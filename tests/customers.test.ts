import { describe, expect, it } from 'vitest'
import {
  ageBand,
  ageOn,
  birthdayLabel,
  birthdayMessage,
  dayMonth,
  firstName,
  inputFromCustomer,
  missYouMessage,
  birthdayOn,
  customerProblem,
  formatWhatsapp,
  maskWhatsapp,
  normalizeInstagram,
  normalizeWhatsapp,
  whatsappLink,
  type CustomerInput
} from '@shared/customers'

const base: CustomerInput = {
  name: 'Ana Souza',
  whatsapp: '(11) 98765-4321',
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  instagram: '',
  notes: '',
  acceptsMarketing: false
}

describe('clientes: WhatsApp', () => {
  it('guarda só os números com DDD', () => {
    expect(normalizeWhatsapp('+55 (11) 98765-4321')).toBe('11987654321')
    expect(normalizeWhatsapp('011 98765 4321')).toBe('11987654321')
    expect(normalizeWhatsapp('11 8765-4321')).toBe('11987654321') // celular antigo ganha o 9
    expect(normalizeWhatsapp('(21) 3333-4444')).toBe('2133334444') // fixo
    expect(normalizeWhatsapp('98765-4321')).toBeNull() // sem DDD
    expect(normalizeWhatsapp('')).toBeNull()
  })

  it('mostra, mascara e monta o link', () => {
    expect(formatWhatsapp('11987654321')).toBe('(11) 98765-4321')
    expect(formatWhatsapp('2133334444')).toBe('(21) 3333-4444')
    expect(formatWhatsapp('(11) 9••••-4321')).toBe('(11) 9••••-4321')
    expect(maskWhatsapp('11987654321')).toBe('(11) 9••••-4321')
    expect(maskWhatsapp('2133334444')).toBe('(21) ••••-4444')
    expect(whatsappLink('11987654321', 'Feliz aniversário!')).toBe(
      'https://wa.me/5511987654321?text=Feliz%20anivers%C3%A1rio!'
    )
  })
})

describe('clientes: Instagram, aniversário e idade', () => {
  it('Instagram vira só o nome de usuária', () => {
    expect(normalizeInstagram('@Ana.Souza')).toBe('ana.souza')
    expect(normalizeInstagram('https://www.instagram.com/ana_s/')).toBe('ana_s')
    expect(normalizeInstagram('  ')).toBeNull()
    expect(normalizeInstagram('ana souza!')).toBeUndefined()
  })

  it('29/02 aparece em 28/02 nos anos não bissextos', () => {
    expect(birthdayOn(2027, 2, 29)).toBe('2027-02-28')
    expect(birthdayOn(2028, 2, 29)).toBe('2028-02-29')
    expect(birthdayLabel(5, 3)).toBe('05/03')
    expect(birthdayLabel(5, 3, 1990)).toBe('05/03/1990')
  })

  it('idade e faixa etária, incluindo menos de 18', () => {
    expect(ageOn('2026-11-29', 30, 11, 2000)).toBe(25) // aniversário amanhã
    expect(ageOn('2026-11-29', 29, 11, 2000)).toBe(26) // hoje
    expect(ageOn('2026-11-29', 1, 1, null)).toBeNull()
    expect(ageBand(17)).toBe('menos_18')
    expect(ageBand(18)).toBe('18_24')
    expect(ageBand(34)).toBe('25_34')
    expect(ageBand(55)).toBe('55_mais')
    expect(ageBand(null)).toBe('sem_ano')
  })
})

describe('clientes: validação do cadastro', () => {
  const problem = (over: Partial<CustomerInput>) => customerProblem({ ...base, ...over }, 2026)

  it('aceita o cadastro rápido (nome + WhatsApp)', () => {
    expect(problem({})).toBeNull()
    expect(problem({ birthDay: 29, birthMonth: 2 })).toBeNull() // sem ano, 29/02 vale
  })

  it('recusa com a mesma mensagem do banco', () => {
    expect(problem({ name: ' A ' })).toMatch(/nome/)
    expect(problem({ whatsapp: '98765-4321' })).toMatch(/DDD/)
    expect(problem({ birthDay: 5 })).toMatch(/dia e o mês/)
    expect(problem({ birthYear: 1990 })).toMatch(/dia e o mês/)
    expect(problem({ birthDay: 31, birthMonth: 4 })).toMatch(/aniversário inválida/)
    expect(problem({ birthDay: 29, birthMonth: 2, birthYear: 2023 })).toMatch(
      /aniversário inválida/
    )
    expect(problem({ birthDay: 1, birthMonth: 1, birthYear: 2030 })).toMatch(/Ano/)
    expect(problem({ instagram: 'ana souza!' })).toMatch(/Instagram/)
    expect(problem({ notes: 'x'.repeat(501) })).toMatch(/500/)
  })
})

describe('clientes: painel e ficha', () => {
  it('mensagens prontas usam o primeiro nome', () => {
    expect(firstName('  Ana Paula Souza ')).toBe('Ana')
    expect(birthdayMessage('Ana Paula')).toMatch(/^Oi, Ana! .*feliz aniversário/)
    expect(missYouMessage('Bia')).toMatch(/^Oi, Bia!/)
    expect(dayMonth('2026-12-03')).toBe('03/12')
  })

  it('ficha → formulário de edição', () => {
    expect(
      inputFromCustomer({
        id: 'c1',
        name: 'Ana',
        whatsapp: '11987654321',
        birthDay: 29,
        birthMonth: 2,
        birthYear: null,
        instagram: 'ana.souza',
        notes: null,
        acceptsMarketing: true,
        anonymized: false,
        createdAt: '2026-11-29T10:00:00-03:00',
        createdByName: null
      })
    ).toEqual({
      name: 'Ana',
      whatsapp: '(11) 98765-4321',
      birthDay: 29,
      birthMonth: 2,
      birthYear: null,
      instagram: '@ana.souza',
      notes: '',
      acceptsMarketing: true
    })
    // O que sai do formulário volta igual para o banco.
    expect(normalizeWhatsapp('(11) 98765-4321')).toBe('11987654321')
    expect(normalizeInstagram('@ana.souza')).toBe('ana.souza')
  })
})
