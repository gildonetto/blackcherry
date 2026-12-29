/**
 * Busca, filtros e ordenação do inventário. Funções puras: a tela chama a cada
 * tecla digitada e os testes conferem as regras sem abrir o app.
 */
import type { ProductListItem } from './domain'

/** "Todas" mostra o que está à venda (sem as arquivadas). */
export const STATUS_FILTERS = {
  todas: 'Todas',
  disponivel: 'Disponíveis',
  baixo: 'Estoque baixo',
  esgotado: 'Esgotadas',
  parada: 'Paradas',
  arquivado: 'Arquivadas'
} as const
export type StatusFilter = keyof typeof STATUS_FILTERS

export const SORTS = {
  recentes: 'Mais recentes',
  nome: 'Nome (A–Z)',
  'menor-estoque': 'Menor estoque',
  'maior-estoque': 'Maior estoque',
  'menor-preco': 'Menor preço',
  'maior-preco': 'Maior preço'
} as const
export type Sort = keyof typeof SORTS

export interface InventoryFilters {
  q: string
  status: StatusFilter
  /** id da categoria, NO_CATEGORY = "sem categoria", null = todas */
  categoryId: string | null
  /** Só peças com estoque neste tamanho. */
  size: string | null
  sort: Sort
}

/** Valor do filtro para peças sem categoria. */
export const NO_CATEGORY = 'sem'

export const DEFAULT_FILTERS: InventoryFilters = {
  q: '',
  status: 'todas',
  categoryId: null,
  size: null,
  sort: 'recentes'
}

/** Minúsculas e sem acentos: "Bordô" encontra "bordo" e vice-versa. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

/** Palavras que são tamanho: procuradas nos tamanhos, não no meio do nome ("leGGing"). */
const SIZE_WORDS = new Set(['pp', 'p', 'm', 'g', 'gg', 'xg', 'xgg', 'eg', 'egg', 'u', 'unico'])

/**
 * Regra única de busca de peças (estoque, venda, movimentações): todas as palavras
 * digitadas precisam aparecer no texto. Hífen vale como espaço ("bc0001-gg").
 */
export function matchesWords(q: string, text: string, sizes: string[]): boolean {
  const words = normalize(q)
    .split(/[\s-]+/)
    .filter(Boolean)
  if (words.length === 0) return true
  const has = new Set(sizes.map(normalize))
  const haystack = normalize(text).replace(/-/g, ' ')
  return words.every((w) => has.has(w) || (!SIZE_WORDS.has(w) && haystack.includes(w)))
}

/** Busca do inventário: nome, códigos, cores, categoria e tamanhos da peça. */
export function matchesSearch(p: ProductListItem, q: string): boolean {
  // O código da combinação termina no tamanho: BC0001-PRETO-GG.
  const sizes = p.variantSkus.map((s) => s.slice(s.lastIndexOf('-') + 1))
  const text = [p.name, p.sku, p.categoryName ?? '', ...p.colors, ...p.variantSkus].join(' ')
  return matchesWords(q, text, sizes)
}

export function matchesStatus(p: ProductListItem, status: StatusFilter): boolean {
  switch (status) {
    case 'todas':
      return !p.archived
    case 'parada':
      return p.stale
    default:
      return p.status === status
  }
}

export function applyFilters(items: ProductListItem[], f: InventoryFilters): ProductListItem[] {
  const size = f.size?.toLowerCase()
  const out = items.filter(
    (p) =>
      matchesStatus(p, f.status) &&
      (f.categoryId === null || (p.categoryId ?? NO_CATEGORY) === f.categoryId) &&
      (!size || p.sizesInStock.some((s) => s.toLowerCase() === size)) &&
      matchesSearch(p, f.q)
  )
  return sortItems(out, f.sort)
}

const byName = (a: ProductListItem, b: ProductListItem): number =>
  a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })

export function sortItems(items: ProductListItem[], sort: Sort): ProductListItem[] {
  const list = [...items]
  switch (sort) {
    case 'recentes':
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    case 'nome':
      return list.sort(byName)
    case 'menor-estoque':
      return list.sort((a, b) => a.totalQuantity - b.totalQuantity || byName(a, b))
    case 'maior-estoque':
      return list.sort((a, b) => b.totalQuantity - a.totalQuantity || byName(a, b))
    case 'menor-preco':
      return list.sort((a, b) => a.minPriceCents - b.minPriceCents || byName(a, b))
    case 'maior-preco':
      return list.sort((a, b) => b.maxPriceCents - a.maxPriceCents || byName(a, b))
  }
}

/** Quantas peças cairiam em cada filtro de situação (os números ao lado dos botões). */
export function countByStatus(items: ProductListItem[]): Record<StatusFilter, number> {
  const counts = { todas: 0, disponivel: 0, baixo: 0, esgotado: 0, parada: 0, arquivado: 0 }
  for (const p of items) {
    for (const k of Object.keys(counts) as StatusFilter[]) {
      if (matchesStatus(p, k)) counts[k]++
    }
  }
  return counts
}

/** Totais do que está na tela: modelos, unidades e valor do estoque. */
export function summarize(items: ProductListItem[]): {
  products: number
  units: number
  /** null quando quem está vendo não pode ver custos (vendedora). */
  costCents: number | null
  valueCents: number
} {
  return items.reduce<{
    products: number
    units: number
    costCents: number | null
    valueCents: number
  }>(
    (s, p) => ({
      products: s.products + 1,
      units: s.units + p.totalQuantity,
      costCents:
        s.costCents === null || p.stockCostCents === null ? null : s.costCents + p.stockCostCents,
      valueCents: s.valueCents + p.stockValueCents
    }),
    { products: 0, units: 0, costCents: 0, valueCents: 0 }
  )
}

/** Filtros <-> endereço da tela (?q=…&situacao=…), para "voltar" manter a busca. */
export function filtersFromParams(p: URLSearchParams): InventoryFilters {
  const status = p.get('situacao') as StatusFilter | null
  const sort = p.get('ordem') as Sort | null
  const cat = p.get('categoria')
  return {
    q: p.get('q') ?? '',
    status: status && status in STATUS_FILTERS ? status : 'todas',
    categoryId: cat && /^[\w-]{1,40}$/.test(cat) ? cat : null,
    size: p.get('tamanho') || null,
    sort: sort && sort in SORTS ? sort : 'recentes'
  }
}

export function filtersToParams(f: InventoryFilters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q) p.set('q', f.q)
  if (f.status !== 'todas') p.set('situacao', f.status)
  if (f.categoryId !== null) p.set('categoria', f.categoryId)
  if (f.size) p.set('tamanho', f.size)
  if (f.sort !== 'recentes') p.set('ordem', f.sort)
  return p
}

export function hasActiveFilters(f: InventoryFilters): boolean {
  return filtersToParams({ ...f, sort: 'recentes' }).toString() !== ''
}
