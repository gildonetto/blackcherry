/** Cenário comum dos testes de banco: uma dona, uma vendedora e um banco novo por teste. */
import { afterEach, beforeEach } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { variantSku } from '@shared/sku'
import { as, createDb, createUser, rows, rpc } from './harness'

export type V = {
  color: string
  size: string
  quantity: number
  cost_cents: number
  price_cents: number
  barcode?: string
}

export function product(
  over: { id?: string; sku?: string; name?: string; variants?: V[]; photos?: object[] } = {}
) {
  const sku = over.sku ?? 'BC0001'
  const variants = over.variants ?? [
    { color: 'Preto', size: 'P', quantity: 3, cost_cents: 4500, price_cents: 12990 },
    { color: 'Preto', size: 'M', quantity: 5, cost_cents: 4500, price_cents: 12990 },
    { color: 'Azul Marinho', size: 'GG', quantity: 0, cost_cents: 5000, price_cents: 13990 }
  ]
  return {
    id: over.id,
    sku,
    name: over.name ?? 'Legging Aurora',
    description: '',
    brand: 'Black Cherry',
    category_id: null,
    // O código de cada variação vem da mesma função pura usada pela tela.
    variants: variants.map((v) => ({ ...v, sku: variantSku(sku, v.color, v.size) })),
    photos: over.photos ?? [{ file: 'produtos/a.webp', thumb: 'produtos/a-p.webp' }]
  }
}

/** Banco e usuárias do teste atual (trocados antes de cada teste). */
export let db: PGlite
export let dona: string
export let vendedora: string

export async function variants(pid: string) {
  return rows<{
    id: string
    color: string
    size: string
    sku: string
    quantity: number
    barcode: string
  }>(
    db,
    'select id, color, size, sku, quantity, barcode from product_variants where product_id = $1 order by position',
    [pid]
  )
}

/** Invariante do estoque: soma das movimentações = quantidade de cada variação. */
export async function ledgerMismatches() {
  return rows(
    db,
    `select pv.id from product_variants pv
      left join stock_movements m on m.variant_id = pv.id
      group by pv.id having pv.quantity <> coalesce(sum(m.quantity), 0)`
  )
}

export async function createProduct(over: Parameters<typeof product>[0] = {}) {
  const r = await as(db, dona, (tx) => rpc<{ id: string }>(tx, 'save_product', product(over)))
  return r.id
}

/** Chame no topo do arquivo de teste. */
export function freshScenario(): void {
  beforeEach(async () => {
    db = await createDb()
    dona = await createUser(db, 'dona@teste')
    vendedora = await createUser(db, 'vendedora@teste')
  })
  // Fecha o banco do teste: dezenas de bancos abertos deixam tudo lento.
  afterEach(() => db.close())
}
