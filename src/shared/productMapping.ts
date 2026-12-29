/**
 * Conversão entre o formato do banco (Supabase) e os tipos usados pelas telas.
 * Funções puras: testadas sem rede, e as telas continuam iguais.
 */
import { DEFAULT_COLORS, DEFAULT_SIZES } from './domain'
import type {
  Category,
  PhotoFiles,
  ProductDetail,
  ProductFormOptions,
  ProductListItem,
  Settings,
  VariantDetail
} from './domain'
import type { ProductData } from './schemas'
import { nextProductSku, variantSku } from './sku'
import { isStale, productStatus, variantStatus } from './stock-status'

// ─── Linhas como chegam do banco ────────────────────────────────────────────

/** Uma linha da visão product_list. */
export interface ProductListRow {
  id: string
  sku: string
  name: string
  category_id: string | null
  category_name: string | null
  archived: boolean
  created_at: string
  thumb: string | null
  total_quantity: number
  min_price_cents: number
  max_price_cents: number
  stock_cost_cents: number | null
  stock_value_cents: number
  last_sold_on: string | null
  variants: { color: string; size: string; sku: string; quantity: number }[]
}

/** Peça com variações, custos (se puder ver), fotos e contagem de vendas por variação. */
export interface ProductDetailRow {
  id: string
  sku: string
  name: string
  description: string
  brand: string
  category_id: string | null
  archived: boolean
  created_at: string
  updated_at: string
  categories: { name: string } | null
  product_photos: { file: string; thumb: string; is_primary: boolean; position: number }[]
  product_variants: {
    id: string
    color: string
    size: string
    sku: string
    barcode: string
    quantity: number
    price_cents: number
    position: number
    created_at: string
    variant_costs: { cost_cents: number } | null
    sale_items: { count: number }[]
  }[]
}

export interface SettingRow {
  key: string
  value: unknown
}

// ─── Banco → telas ──────────────────────────────────────────────────────────

export function toListItem(
  row: ProductListRow,
  settings: Settings,
  now = new Date()
): ProductListItem {
  const colors: string[] = []
  for (const v of row.variants) {
    if (!colors.some((c) => c.toLowerCase() === v.color.toLowerCase())) colors.push(v.color)
  }
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    thumb: row.thumb,
    totalQuantity: row.total_quantity,
    minPriceCents: row.min_price_cents,
    maxPriceCents: row.max_price_cents,
    stockCostCents: row.stock_cost_cents,
    stockValueCents: row.stock_value_cents,
    colors,
    sizesInStock: [...new Set(row.variants.filter((v) => v.quantity > 0).map((v) => v.size))],
    lowVariants: row.variants
      .filter((v) => v.quantity <= settings.lowStockThreshold)
      .map(({ color, size, quantity }) => ({ color, size, quantity }))
      .sort((a, b) => a.quantity - b.quantity),
    variantSkus: row.variants.map((v) => v.sku),
    archived: row.archived,
    status: productStatus({
      archived: row.archived,
      quantities: row.variants.map((v) => v.quantity),
      lowStockThreshold: settings.lowStockThreshold
    }),
    stale: isStale({
      archived: row.archived,
      totalQuantity: row.total_quantity,
      lastSoldOn: row.last_sold_on,
      createdAt: row.created_at,
      staleDays: settings.staleDays,
      now
    }),
    lastSoldOn: row.last_sold_on,
    createdAt: row.created_at
  }
}

export function toDetail(row: ProductDetailRow, settings: Settings): ProductDetail {
  const variants: VariantDetail[] = [...row.product_variants]
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map((v) => ({
      id: v.id,
      color: v.color,
      size: v.size,
      sku: v.sku,
      barcode: v.barcode,
      quantity: v.quantity,
      costCents: v.variant_costs?.cost_cents ?? null,
      priceCents: v.price_cents,
      hasSales: (v.sale_items[0]?.count ?? 0) > 0,
      status: variantStatus(v.quantity, settings.lowStockThreshold)
    }))
  const photos: PhotoFiles[] = [...row.product_photos]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.position - b.position)
    .map(({ file, thumb }) => ({ file, thumb }))
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    brand: row.brand,
    categoryId: row.category_id,
    categoryName: row.categories?.name ?? null,
    archived: row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    photos,
    variants,
    totalQuantity: variants.reduce((a, v) => a + v.quantity, 0),
    status: productStatus({
      archived: row.archived,
      quantities: variants.map((v) => v.quantity),
      lowStockThreshold: settings.lowStockThreshold
    }),
    hasSales: variants.some((v) => v.hasSales)
  }
}

const DEFAULT_SETTINGS: Settings = { lowStockThreshold: 2, staleDays: 60 }

export function toSettings(rows: SettingRow[]): Settings {
  const map = new Map(rows.map((r) => [r.key, Number(r.value)]))
  return {
    lowStockThreshold: map.get('lowStockThreshold') ?? DEFAULT_SETTINGS.lowStockThreshold,
    staleDays: map.get('staleDays') ?? DEFAULT_SETTINGS.staleDays
  }
}

export function toCategory(row: {
  id: string
  name: string
  products: { count: number }[]
}): Category {
  return { id: row.id, name: row.name, productCount: row.products[0]?.count ?? 0 }
}

const dedupe = (list: string[]): string[] => {
  const seen = new Set<string>()
  return list.filter((c) => !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()))
}

/** Sugestões do formulário: próximo código BC, cores usadas primeiro, tamanhos padrão + usados. */
export function toFormOptions(raw: {
  skus: string[]
  colors: string[]
  sizes: string[]
}): ProductFormOptions {
  return {
    nextSku: nextProductSku(raw.skus),
    colors: dedupe([...raw.colors, ...DEFAULT_COLORS]),
    sizes: dedupe([...DEFAULT_SIZES, ...raw.sizes])
  }
}

// ─── Telas → banco ──────────────────────────────────────────────────────────

/** Formato esperado pela função save_product do banco. */
export function toSavePayload(p: ProductData): Record<string, unknown> {
  return {
    id: p.id ?? null,
    sku: p.sku,
    name: p.name,
    description: p.description,
    brand: p.brand,
    category_id: p.categoryId,
    variants: p.variants.map((v) => ({
      color: v.color,
      size: v.size,
      sku: variantSku(p.sku, v.color, v.size),
      quantity: v.quantity,
      base_quantity: v.baseQuantity ?? null,
      cost_cents: v.costCents,
      price_cents: v.priceCents,
      barcode: v.barcode ?? null
    })),
    photos: p.photos
  }
}
