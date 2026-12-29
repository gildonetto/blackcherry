import { describe, expect, it } from 'vitest'
import type { ProductListItem } from '@shared/domain'
import {
  DEFAULT_FILTERS,
  NO_CATEGORY,
  applyFilters,
  countByStatus,
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  matchesSearch,
  matchesWords,
  summarize,
  type InventoryFilters
} from '@shared/inventory'
import { daysSince, isStale } from '@shared/stock-status'

/** Peça de exemplo; `n` vira o id "p1", "p2"… e define o código e a data de cadastro. */
function item({
  n,
  ...o
}: Partial<ProductListItem> & { n: number; name: string }): ProductListItem {
  return {
    id: `p${n}`,
    sku: `BC000${n}`,
    categoryId: 'cat-legging',
    categoryName: 'Legging',
    thumb: null,
    totalQuantity: 5,
    minPriceCents: 10000,
    maxPriceCents: 10000,
    stockCostCents: 0,
    stockValueCents: 0,
    lowVariants: [],
    colors: ['Preto'],
    sizesInStock: ['M'],
    variantSkus: [],
    archived: false,
    status: 'disponivel',
    stale: false,
    lastSoldOn: null,
    createdAt: `2026-11-0${n} 10:00:00`,
    ...o
  }
}

const items = [
  item({
    n: 1,
    name: 'Legging Aurora',
    colors: ['Bordô', 'Preto'],
    variantSkus: ['BC0001-BORDO-GG']
  }),
  item({
    n: 2,
    name: 'Top Nadador',
    categoryId: 'cat-top',
    categoryName: 'Top',
    totalQuantity: 1,
    status: 'baixo',
    minPriceCents: 7990,
    maxPriceCents: 7990,
    sizesInStock: ['P']
  }),
  item({
    n: 3,
    name: 'Shorts Run',
    categoryId: null,
    categoryName: null,
    totalQuantity: 0,
    status: 'esgotado',
    sizesInStock: []
  }),
  item({ n: 4, name: 'Conjunto Antigo', archived: true, status: 'arquivado' }),
  item({ n: 5, name: 'Macaquinho Lia', stale: true, minPriceCents: 15990, maxPriceCents: 18990 })
]
const run = (f: Partial<InventoryFilters>) =>
  applyFilters(items, { ...DEFAULT_FILTERS, ...f }).map((p) => Number(p.id.slice(1)))

describe('busca', () => {
  it('ignora acentos e maiúsculas, e exige todas as palavras', () => {
    expect(matchesSearch(items[0], 'bordo')).toBe(true)
    expect(matchesSearch(items[0], 'LEGGING bordô')).toBe(true)
    expect(matchesSearch(items[0], 'legging azul')).toBe(false)
  })
  it('encontra pelo código da peça ou da combinação', () => {
    expect(run({ q: 'bc0002' })).toEqual([2])
    expect(run({ q: 'bordo-gg' })).toEqual([1])
  })
  it('tamanho digitado vale como tamanho, não como letra perdida no nome', () => {
    // "legging" contém "gg": sem a regra, "gg" traria toda legging, mesmo sem o tamanho.
    expect(matchesWords('legging gg', 'Legging Aurora Preto', ['P', 'M'])).toBe(false)
    expect(matchesWords('legging gg', 'Legging Aurora Preto', ['P', 'GG'])).toBe(true)
    expect(matchesWords('legging m preto', 'Legging Aurora Preto', ['m'])).toBe(true)
    expect(matchesWords('único', 'Meia', ['ÚNICO'])).toBe(true)
    expect(matchesWords('38', 'Calça', ['38'])).toBe(true)
    expect(matchesWords('0038', 'BC0038 Calça', ['P'])).toBe(true)
  })
  it('hífen digitado vale como espaço; busca vazia aceita tudo', () => {
    expect(matchesWords('corta-vento', 'Jaqueta corta vento', [])).toBe(true)
    expect(matchesWords(' - ', 'Top', [])).toBe(true)
  })
  it('busca vazia mostra tudo que está à venda', () => {
    expect(run({ q: '   ' })).toEqual([5, 3, 2, 1])
  })
})

describe('filtros', () => {
  it('situação: "todas" esconde arquivadas; arquivadas só no filtro próprio', () => {
    expect(run({ status: 'arquivado' })).toEqual([4])
    expect(run({ status: 'baixo' })).toEqual([2])
    expect(run({ status: 'parada' })).toEqual([5])
  })
  it('categoria, incluindo "sem categoria"', () => {
    expect(run({ categoryId: 'cat-top' })).toEqual([2])
    expect(run({ categoryId: NO_CATEGORY })).toEqual([3])
  })
  it('tamanho: só peças com estoque naquele tamanho', () => {
    expect(run({ size: 'p' })).toEqual([2])
  })
  it('contagem por situação e totais', () => {
    expect(countByStatus(items)).toEqual({
      todas: 4,
      disponivel: 2,
      baixo: 1,
      esgotado: 1,
      parada: 1,
      arquivado: 1
    })
    expect(summarize(applyFilters(items, DEFAULT_FILTERS))).toMatchObject({
      products: 4,
      units: 11
    })
  })
})

describe('ordenação', () => {
  it('por nome, estoque e preço', () => {
    expect(run({ sort: 'nome' })).toEqual([1, 5, 3, 2])
    expect(run({ sort: 'menor-estoque' })).toEqual([3, 2, 1, 5])
    expect(run({ sort: 'maior-preco' })).toEqual([5, 1, 3, 2]) // empate em preço: por nome
  })
})

describe('filtros no endereço da tela', () => {
  it('ida e volta', () => {
    const f: InventoryFilters = {
      q: 'top',
      status: 'baixo',
      categoryId: '3f2b6a1e-8c1d-4b7a-9f00-2d5c8e7a1b44',
      size: 'GG',
      sort: 'nome'
    }
    expect(filtersFromParams(filtersToParams(f))).toEqual(f)
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe('')
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, sort: 'nome' })).toBe(false)
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, size: 'M' })).toBe(true)
  })
  it('valores estranhos no endereço voltam ao padrão', () => {
    expect(
      filtersFromParams(new URLSearchParams('situacao=xyz&ordem=abc&categoria=%3Cscript%3E'))
    ).toEqual(DEFAULT_FILTERS)
  })
})

describe('peça parada', () => {
  const now = new Date('2026-11-28T18:00:00Z')
  it('conta dias pelo calendário da loja', () => {
    expect(daysSince('2026-11-28', now)).toBe(0)
    expect(daysSince('2026-09-29', now)).toBe(60)
  })
  it('regras', () => {
    const base = {
      archived: false,
      totalQuantity: 3,
      lastSoldOn: null,
      createdAt: '2026-08-01',
      staleDays: 60,
      now
    }
    expect(isStale(base)).toBe(true) // nunca vendeu, cadastrada há 119 dias
    expect(isStale({ ...base, lastSoldOn: '2026-11-01' })).toBe(false)
    expect(isStale({ ...base, totalQuantity: 0 })).toBe(false) // sem estoque não está "parada"
    expect(isStale({ ...base, createdAt: '2026-11-20' })).toBe(false) // recém-cadastrada
    expect(isStale({ ...base, archived: true })).toBe(false)
  })
})
