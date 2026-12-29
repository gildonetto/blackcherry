import { describe, expect, it } from 'vitest'
import {
  addColor,
  addSize,
  emptyForm,
  fillAll,
  formFromProduct,
  isDirty,
  makePrimary,
  piecesIn,
  removeColor,
  setCell,
  sortSizes,
  toInput,
  totals
} from '../src/renderer/src/lib/productForm'
import type { ProductDetail } from '@shared/domain'

const opts = { nextSku: 'BC0003', colors: [], sizes: [] }
const ph = (n: number) => ({ file: `grandes/${n}`, thumb: `miniaturas/${n}` })

describe('formulário de peça', () => {
  it('começa com SKU sugerido e tamanhos padrão', () => {
    const s = emptyForm(opts)
    expect(s.sku).toBe('BC0003')
    expect(s.sizes).toEqual(['PP', 'P', 'M', 'G', 'GG'])
  })

  it('célula vazia = combinação não existe; 0 = existe esgotada', () => {
    let s = { ...emptyForm(opts), costCents: 4500, priceCents: 12990 }
    s = addColor(s, 'Preto')
    s = addColor(s, ' preto ') // repetida, ignorada
    s = addColor(s, 'Vinho')
    s = setCell(s, 'Preto', 'M', { quantity: 3 })
    s = setCell(s, 'Vinho', 'P', { quantity: 0 })
    expect(s.colors).toEqual(['Preto', 'Vinho'])
    expect(toInput(s).variants).toEqual([
      { color: 'Preto', size: 'M', quantity: 3, costCents: 4500, priceCents: 12990 },
      { color: 'Vinho', size: 'P', quantity: 0, costCents: 4500, priceCents: 12990 }
    ])
    expect(totals(s)).toMatchObject({ pieces: 3, combos: 2, byColor: { preto: 3, vinho: 0 } })
  })

  it('preço por variação só vale quando a opção está ligada', () => {
    let s = { ...emptyForm(opts), costCents: 4500, priceCents: 12990 }
    s = addColor(s, 'Preto')
    s = setCell(s, 'Preto', 'GG', { quantity: 1, priceCents: 14990 })
    expect(toInput(s).variants[0].priceCents).toBe(12990)
    s = { ...s, perVariantPrice: true }
    expect(toInput(s).variants[0]).toMatchObject({ priceCents: 14990, costCents: 4500 })
  })

  it('preencher todas e remover cor', () => {
    let s = addColor(addColor(emptyForm(opts), 'Preto'), 'Nude')
    s = fillAll(s, 2)
    expect(totals(s).pieces).toBe(20)
    expect(piecesIn(s, { color: 'Nude' })).toBe(10)
    s = removeColor(s, 'Nude')
    expect(totals(s)).toMatchObject({ pieces: 10, combos: 5 })
  })

  it('tamanhos extras entram na ordem da arara', () => {
    let s = emptyForm(opts)
    s = addSize(s, 'xg')
    s = addSize(s, 'único')
    s = addSize(s, 'xg')
    expect(s.sizes).toEqual(['PP', 'P', 'M', 'G', 'GG', 'XG', 'ÚNICO'])
    expect(sortSizes(['40', 'G', '36', 'Único', 'PP'])).toEqual(['PP', 'G', '36', '40', 'Único'])
  })

  it('tornar principal leva a foto para o início', () => {
    const s = { ...emptyForm(opts), photos: [ph(1), ph(2), ph(3)] }
    expect(makePrimary(s, 2).photos).toEqual([ph(3), ph(1), ph(2)])
    expect(makePrimary(s, 0)).toBe(s)
  })

  it('abre peça existente e detecta preço por variação', () => {
    const v = (color: string, size: string, quantity: number, priceCents: number) => ({
      id: `v-${color}-${size}`,
      color,
      size,
      sku: '',
      barcode: '2000000000015',
      quantity,
      costCents: 4500,
      priceCents,
      hasSales: false,
      status: 'disponivel' as const
    })
    const p = {
      id: 'p-7',
      sku: 'BC0001',
      name: 'Top',
      description: '',
      brand: 'Black Cherry',
      categoryId: 'cat-2',
      categoryName: 'Top',
      archived: false,
      createdAt: '',
      updatedAt: '',
      photos: [ph(1)],
      variants: [v('Preto', 'G', 1, 9990), v('Preto', 'P', 2, 9990), v('Preto', 'GG', 1, 10990)],
      totalQuantity: 4,
      status: 'disponivel',
      hasSales: false
    } satisfies ProductDetail
    const s = formFromProduct(p)
    expect(s.sizes).toEqual(['P', 'G', 'GG'])
    expect(s.priceCents).toBe(9990) // o preço mais comum vira o padrão
    // Manda junto quanto havia ao abrir: o banco soma só a diferença ao estoque de agora.
    const changed = setCell(s, 'Preto', 'P', { quantity: 6 })
    expect(toInput(changed, 'p-7').variants).toMatchObject([
      { size: 'P', quantity: 6, baseQuantity: 2 },
      { size: 'G', quantity: 1, baseQuantity: 1 },
      { size: 'GG', quantity: 1, baseQuantity: 1 }
    ])
    // Tirar a cor e pôr de volta não perde a quantidade de partida; tamanho novo não tem.
    let again = addColor(removeColor(s, 'Preto'), 'preto')
    again = setCell(setCell(again, 'preto', 'P', { quantity: 1 }), 'preto', 'G', { quantity: 0 })
    expect(toInput(again).variants).toMatchObject([
      { size: 'P', quantity: 1, baseQuantity: 2 },
      { size: 'G', quantity: 0, baseQuantity: 1 }
    ])
    const extra = setCell(addSize(s, 'M'), 'Preto', 'M', { quantity: 1 })
    expect(toInput(extra).variants.find((x) => x.size === 'M')).not.toHaveProperty('baseQuantity')
    expect(s.perVariantPrice).toBe(true)
    expect(toInput(s, 'p-7').variants.map((x) => x.priceCents)).toEqual([9990, 9990, 10990])
    expect(isDirty(s, formFromProduct(p))).toBe(false)
    expect(isDirty(s, setCell(s, 'Preto', 'P', { quantity: 3 }))).toBe(true)
  })
})
