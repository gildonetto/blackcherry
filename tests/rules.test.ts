import { describe, expect, it } from 'vitest'
import { productInputSchema, type ProductInput } from '@shared/schemas'
import { nextProductSku, skuPart, variantSku } from '@shared/sku'
import { productStatus } from '@shared/stock-status'
import {
  centsFromDigits,
  formatBRL,
  formatPercent,
  marginOnPrice,
  markupOnCost,
  unitProfit
} from '@shared/money'

/** Regras puras (sem banco): dinheiro, SKU, situação e validação do cadastro. */

const photo = (n: number) => ({
  file: `grandes/0000000${n}-0000-0000-0000-000000000000.webp`,
  thumb: `miniaturas/0000000${n}-0000-0000-0000-000000000000.webp`
})

function input(overrides: Partial<ProductInput> = {}): ProductInput {
  return {
    sku: 'BC0001',
    name: 'Legging Aurora',
    description: 'Cintura alta',
    brand: 'Black Cherry',
    categoryId: null,
    variants: [
      { color: 'Preto', size: 'P', quantity: 3, costCents: 4500, priceCents: 12990 },
      { color: 'Preto', size: 'M', quantity: 5, costCents: 4500, priceCents: 12990 },
      { color: 'Azul Marinho', size: 'gg', quantity: 0, costCents: 5000, priceCents: 13990 }
    ],
    photos: [photo(1), photo(2)],
    ...overrides
  }
}

describe('dinheiro', () => {
  it('formata em reais', () => {
    expect(formatBRL(12990)).toBe('R$ 129,90')
    expect(formatBRL(129999)).toBe('R$ 1.299,99')
    expect(formatBRL(0)).toBe('R$ 0,00')
    expect(formatBRL(-0)).toBe('R$ 0,00') // zero negativo não vira "-R$ 0,00"
    expect(formatBRL(-500)).toBe('-R$ 5,00')
  })

  it('campo estilo app de banco: dígitos preenchem da direita', () => {
    expect(centsFromDigits('12990')).toBe(12990)
    expect(centsFromDigits('R$ 1.299,90')).toBe(129990)
    expect(centsFromDigits('')).toBe(0)
    expect(centsFromDigits('000')).toBe(0)
    expect(centsFromDigits('abc5')).toBe(5)
    expect(centsFromDigits('99999999999999')).toBe(9999999999) // limita a 10 dígitos
  })

  it('lucro, margem sobre a venda e lucro sobre o custo', () => {
    expect(unitProfit(5000, 10000)).toBe(5000)
    expect(marginOnPrice(5000, 10000)).toBe(0.5)
    expect(markupOnCost(5000, 10000)).toBe(1)
    expect(marginOnPrice(5000, 0)).toBeNull()
    expect(markupOnCost(0, 10000)).toBeNull()
    expect(marginOnPrice(12000, 10000)).toBe(-0.2) // vendendo com prejuízo
  })

  it('formata porcentagem', () => {
    expect(formatPercent(0.5)).toBe('50%')
    expect(formatPercent(0.4567)).toBe('45,7%')
    expect(formatPercent(null)).toBe('—')
  })
})

describe('SKU', () => {
  it('cor por extenso, sem acentos nem espaços', () => {
    expect(skuPart('Azul Marinho')).toBe('AZULMARINHO')
    expect(variantSku('bc0001', 'Bordô', 'gg')).toBe('BC0001-BORDO-GG')
    expect(variantSku('BC0001', 'Verde', 'P')).not.toBe(variantSku('BC0001', 'Vermelho', 'P'))
  })

  it('próximo SKU segue a numeração e ignora códigos manuais', () => {
    expect(nextProductSku([])).toBe('BC0001')
    expect(nextProductSku(['BC0001', 'bc0007', 'LEG-ESPECIAL'])).toBe('BC0008')
    expect(nextProductSku(['BC9999'])).toBe('BC10000')
  })
})

describe('status da peça', () => {
  const s = (quantities: number[], archived = false) =>
    productStatus({ archived, quantities, lowStockThreshold: 2 })
  it('classifica corretamente', () => {
    expect(s([5, 8])).toBe('disponivel')
    expect(s([5, 2])).toBe('baixo')
    expect(s([5, 0])).toBe('baixo') // acabou um tamanho: hora de repor
    expect(s([0, 0])).toBe('esgotado')
    expect(s([])).toBe('esgotado')
    expect(s([10], true)).toBe('arquivado')
  })
})

describe('validação do cadastro', () => {
  const issues = (i: ProductInput) =>
    productInputSchema.safeParse(i).error?.issues.map((x) => x.message) ?? []

  it('normaliza textos e tamanhos', () => {
    const p = productInputSchema.parse(input({ name: '  Legging   Aurora ', sku: ' bc0001 ' }))
    expect(p.name).toBe('Legging Aurora')
    expect(p.sku).toBe('BC0001')
    expect(p.variants[2].size).toBe('GG')
  })

  it('mensagens que dizem o que fazer', () => {
    expect(issues(input({ name: '' }))).toContain('Escreva o nome da peça.')
    expect(issues(input({ variants: [] }))).toContain(
      'Adicione pelo menos uma cor e um tamanho, com a quantidade.'
    )
    expect(
      issues(
        input({
          variants: [{ color: 'Preto', size: 'M', quantity: 1, costCents: 100, priceCents: 0 }]
        })
      )
    ).toContain('Informe o preço de venda.')
  })

  it('detecta cores que gerariam o mesmo código', () => {
    const v = { size: 'M', quantity: 1, costCents: 1, priceCents: 2 }
    expect(
      issues(
        input({
          variants: [
            { ...v, color: 'Off-white' },
            { ...v, color: 'Off white' }
          ]
        })
      )[0]
    ).toMatch(/mesmo código/)
    expect(
      issues(
        input({
          variants: [
            { ...v, color: 'Preto' },
            { ...v, color: 'preto' }
          ]
        })
      )[0]
    ).toMatch(/aparece duas vezes/)
  })

  it('recusa caminhos de foto que não são do app', () => {
    expect(
      issues(input({ photos: [{ file: '../../dados/blackcherry.db', thumb: 'x' }] }))[0]
    ).toMatch(/Foto inválida/)
  })
})
