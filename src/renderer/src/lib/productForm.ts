/**
 * Estado e regras do formulário de peça — sem React, para ser testável.
 *
 * A grade cor × tamanho: cada célula com número vira uma variação;
 * célula vazia significa "essa combinação não existe" (0 = existe, mas esgotou).
 */
import {
  DEFAULT_SIZES,
  type PhotoFiles,
  type ProductDetail,
  type ProductFormOptions
} from '@shared/domain'
import type { ProductInput } from '@shared/schemas'

export interface Cell {
  quantity: number | null
  /** Só usados com "preços diferentes por cor/tamanho"; vazio = usa o padrão. */
  costCents?: number
  priceCents?: number
}

export interface FormState {
  sku: string
  name: string
  description: string
  brand: string
  categoryId: string | null
  costCents: number
  priceCents: number
  perVariantPrice: boolean
  colors: string[]
  sizes: string[]
  cells: Record<string, Cell>
  /** Edição: estoque de cada combinação quando a tela abriu (chave = cellKey). */
  baseQuantities?: Record<string, number>
  /** A primeira é a principal. */
  photos: PhotoFiles[]
}

export const cellKey = (color: string, size: string): string =>
  `${color.trim().toLowerCase()}|${size.trim().toLowerCase()}`

const SIZE_ORDER = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'EG', 'EGG']

/** Ordena tamanhos como na arara: PP, P, M, G, GG…, depois números, depois o resto. */
export function sortSizes(sizes: string[]): string[] {
  const rank = (s: string): number => {
    const i = SIZE_ORDER.indexOf(s.toUpperCase())
    if (i >= 0) return i
    const n = Number(s)
    return Number.isFinite(n) ? 100 + n : 10_000
  }
  return [...sizes].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'pt-BR'))
}

export function emptyForm(options: ProductFormOptions): FormState {
  return {
    sku: options.nextSku,
    name: '',
    description: '',
    brand: 'Black Cherry',
    categoryId: null,
    costCents: 0,
    priceCents: 0,
    perVariantPrice: false,
    colors: [],
    sizes: [...DEFAULT_SIZES],
    cells: {},
    photos: []
  }
}

function mostCommon(values: number[]): number {
  const count = new Map<number, number>()
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}

export function formFromProduct(p: ProductDetail): FormState {
  const colors: string[] = []
  for (const v of p.variants) {
    if (!colors.some((c) => c.toLowerCase() === v.color.toLowerCase())) colors.push(v.color)
  }
  const sizes = sortSizes([...new Set(p.variants.map((v) => v.size))])
  // O formulário é só da dona, que sempre vê o custo; null vira 0 por segurança.
  const costOf = (v: ProductDetail['variants'][number]): number => v.costCents ?? 0
  const costCents = mostCommon(p.variants.map(costOf))
  const priceCents = mostCommon(p.variants.map((v) => v.priceCents))
  const perVariantPrice = p.variants.some(
    (v) => costOf(v) !== costCents || v.priceCents !== priceCents
  )
  const cells: Record<string, Cell> = {}
  const baseQuantities: Record<string, number> = {}
  for (const v of p.variants) {
    baseQuantities[cellKey(v.color, v.size)] = v.quantity
    cells[cellKey(v.color, v.size)] = {
      quantity: v.quantity,
      ...(perVariantPrice ? { costCents: costOf(v), priceCents: v.priceCents } : {})
    }
  }
  return {
    sku: p.sku,
    name: p.name,
    description: p.description,
    brand: p.brand,
    categoryId: p.categoryId,
    costCents,
    priceCents,
    perVariantPrice,
    colors,
    sizes,
    cells,
    baseQuantities,
    photos: p.photos
  }
}

/** Combinações que existem (célula preenchida), na ordem da grade. */
export function activeVariants(
  s: FormState
): { color: string; size: string; key: string; cell: Cell }[] {
  const out: { color: string; size: string; key: string; cell: Cell }[] = []
  for (const color of s.colors) {
    for (const size of s.sizes) {
      const key = cellKey(color, size)
      const cell = s.cells[key]
      if (cell && cell.quantity !== null) out.push({ color, size, key, cell })
    }
  }
  return out
}

export function variantPrice(s: FormState, cell: Cell): { costCents: number; priceCents: number } {
  return s.perVariantPrice
    ? { costCents: cell.costCents ?? s.costCents, priceCents: cell.priceCents ?? s.priceCents }
    : { costCents: s.costCents, priceCents: s.priceCents }
}

export function toInput(s: FormState, id?: string): ProductInput {
  return {
    ...(id !== undefined ? { id } : {}),
    sku: s.sku,
    name: s.name,
    description: s.description.trim(),
    brand: s.brand,
    categoryId: s.categoryId,
    variants: activeVariants(s).map(({ color, size, key, cell }) => ({
      color,
      size,
      quantity: cell.quantity ?? 0,
      ...(s.baseQuantities?.[key] !== undefined ? { baseQuantity: s.baseQuantities[key] } : {}),
      ...variantPrice(s, cell)
    })),
    photos: s.photos
  }
}

export function totals(s: FormState): {
  pieces: number
  combos: number
  byColor: Record<string, number>
  bySize: Record<string, number>
} {
  const byColor: Record<string, number> = {}
  const bySize: Record<string, number> = {}
  let pieces = 0
  let combos = 0
  for (const { color, size, cell } of activeVariants(s)) {
    const q = cell.quantity ?? 0
    pieces += q
    combos += 1
    byColor[color.toLowerCase()] = (byColor[color.toLowerCase()] ?? 0) + q
    bySize[size.toLowerCase()] = (bySize[size.toLowerCase()] ?? 0) + q
  }
  return { pieces, combos, byColor, bySize }
}

// ── Operações (retornam um novo estado) ─────────────────────────────────────

export function addColor(s: FormState, raw: string): FormState {
  const color = raw.trim().replace(/\s+/g, ' ')
  if (!color || s.colors.some((c) => c.toLowerCase() === color.toLowerCase())) return s
  return { ...s, colors: [...s.colors, color] }
}

export function removeColor(s: FormState, color: string): FormState {
  const cells = { ...s.cells }
  for (const size of s.sizes) delete cells[cellKey(color, size)]
  return { ...s, colors: s.colors.filter((c) => c !== color), cells }
}

export function addSize(s: FormState, raw: string): FormState {
  const size = raw.trim().toUpperCase()
  if (!size || s.sizes.some((x) => x.toUpperCase() === size)) return s
  return { ...s, sizes: sortSizes([...s.sizes, size]) }
}

export function removeSize(s: FormState, size: string): FormState {
  const cells = { ...s.cells }
  for (const color of s.colors) delete cells[cellKey(color, size)]
  return { ...s, sizes: s.sizes.filter((x) => x !== size), cells }
}

export function setCell(
  s: FormState,
  color: string,
  size: string,
  patch: Partial<Cell>
): FormState {
  const key = cellKey(color, size)
  const current = s.cells[key] ?? { quantity: null }
  return { ...s, cells: { ...s.cells, [key]: { ...current, ...patch } } }
}

/** "Mesma quantidade em todas": preenche todas as combinações da grade. */
export function fillAll(s: FormState, quantity: number): FormState {
  let next = s
  for (const color of s.colors)
    for (const size of s.sizes) next = setCell(next, color, size, { quantity })
  return next
}

/** Combinações com estoque que sumiriam ao remover a cor/tamanho (para confirmar antes). */
export function piecesIn(s: FormState, by: { color?: string; size?: string }): number {
  return activeVariants(s)
    .filter(
      (v) => (by.color ? v.color === by.color : true) && (by.size ? v.size === by.size : true)
    )
    .reduce((a, v) => a + (v.cell.quantity ?? 0), 0)
}

export function makePrimary(s: FormState, index: number): FormState {
  if (index <= 0 || index >= s.photos.length) return s
  const photos = [...s.photos]
  const [p] = photos.splice(index, 1)
  return { ...s, photos: [p, ...photos] }
}

export function isDirty(a: FormState, b: FormState): boolean {
  return JSON.stringify(toInput(a)) !== JSON.stringify(toInput(b))
}

/** O formulário tem algo digitado (para decidir se vale guardar rascunho). */
export function hasContent(s: FormState): boolean {
  return !!(
    s.name.trim() ||
    s.description.trim() ||
    s.photos.length ||
    s.colors.length ||
    s.priceCents
  )
}
