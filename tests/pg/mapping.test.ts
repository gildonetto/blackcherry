import { describe, expect, it } from 'vitest'
import { productInputSchema } from '@shared/schemas'
import {
  toCategory,
  toDetail,
  toFormOptions,
  toListItem,
  toSavePayload,
  toSettings,
  type ProductDetailRow,
  type ProductListRow
} from '@shared/productMapping'
import { friendlyDbError, GENERIC_ERROR, OFFLINE_ERROR } from '@shared/dbErrors'
import { as, createDb, createUser, rows, rpc } from './harness'

const settings = { lowStockThreshold: 2, staleDays: 60 }

/**
 * Mesmo formato que o supabase-js devolve para:
 *   products.select('*, categories(name), product_photos(...), product_variants(..., variant_costs(cost_cents), sale_items(count))')
 */
const DETAIL_SQL = `
  select to_jsonb(p) || jsonb_build_object(
    'categories', (select jsonb_build_object('name', c.name) from categories c where c.id = p.category_id),
    'product_photos', coalesce((select jsonb_agg(jsonb_build_object('file', file, 'thumb', thumb,
        'is_primary', is_primary, 'position', position)) from product_photos where product_id = p.id), '[]'),
    'product_variants', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object(
        'variant_costs', (select jsonb_build_object('cost_cents', vc.cost_cents) from variant_costs vc where vc.variant_id = v.id),
        'sale_items', jsonb_build_array(jsonb_build_object('count', (select count(*) from sale_items si where si.variant_id = v.id)))
      )) from product_variants v where v.product_id = p.id), '[]')
  ) as row
  from products p where p.id = $1`

describe('ida e volta: tela → banco → tela', () => {
  it('o que a tela salva volta igual na lista e na ficha; vendedora recebe custo vazio', async () => {
    const db = await createDb()
    const dona = await createUser(db, 'dona@teste')
    const vendedora = await createUser(db, 'vendedora@teste')
    const [cat] = await rows<{ id: string }>(db, "select id from categories where name = 'Top'")

    const data = productInputSchema.parse({
      sku: 'bc0007',
      name: '  Top   Nadador ',
      categoryId: cat.id,
      variants: [
        { color: 'Off-white', size: 'p', quantity: 3, costCents: 2500, priceCents: 7990 },
        {
          color: 'Off-white',
          size: 'M',
          quantity: 0,
          costCents: 2500,
          priceCents: 7990,
          barcode: '789 1234 567895'
        }
      ],
      photos: []
    })
    const { id } = await as(db, dona, (tx) =>
      rpc<{ id: string }>(tx, 'save_product', toSavePayload(data))
    )

    const [listRow] = await as(db, dona, (tx) =>
      rows<ProductListRow>(
        tx,
        'select *, created_at::text as created_at, last_sold_on::text as last_sold_on from product_list'
      )
    )
    expect(toListItem(listRow, settings)).toMatchObject({
      id,
      sku: 'BC0007',
      name: 'Top Nadador',
      categoryName: 'Top',
      totalQuantity: 3,
      colors: ['Off-white'],
      sizesInStock: ['P'],
      variantSkus: ['BC0007-OFFWHITE-P', 'BC0007-OFFWHITE-M'],
      stockCostCents: 7500,
      status: 'baixo', // o M está zerado
      stale: false
    })

    const detailAs = async (user: string) => {
      const [r] = await as(db, user, (tx) => rows<{ row: ProductDetailRow }>(tx, DETAIL_SQL, [id]))
      return toDetail(r.row, settings)
    }
    const owner = await detailAs(dona)
    expect(owner.variants.map((v) => [v.size, v.costCents, v.barcode.startsWith('2')])).toEqual([
      ['P', 2500, true],
      ['M', 2500, false]
    ])
    expect(owner.variants[1].barcode).toBe('7891234567895')
    const seller = await detailAs(vendedora)
    expect(seller.variants.map((v) => v.costCents)).toEqual([null, null])
    expect(seller.variants.map((v) => v.priceCents)).toEqual([7990, 7990])
  })
})

describe('conversões simples', () => {
  it('configurações, categorias e opções do formulário', () => {
    expect(toSettings([{ key: 'lowStockThreshold', value: 3 }])).toEqual({
      lowStockThreshold: 3,
      staleDays: 60
    })
    expect(toCategory({ id: 'c', name: 'Top', products: [{ count: 4 }] })).toEqual({
      id: 'c',
      name: 'Top',
      productCount: 4
    })
    const o = toFormOptions({
      skus: ['BC0001', 'BC0009'],
      colors: ['Lilás', 'preto'],
      sizes: ['ÚNICO']
    })
    expect(o.nextSku).toBe('BC0010')
    expect(o.colors.slice(0, 3)).toEqual(['Lilás', 'preto', 'Branco']) // "Preto" padrão não repete
    expect(o.sizes).toEqual(['PP', 'P', 'M', 'G', 'GG', 'ÚNICO'])
  })
})

describe('mensagens de erro', () => {
  it('regras do banco passam direto; o resto é traduzido', () => {
    expect(friendlyDbError({ code: 'BC400', message: 'Estoque insuficiente de X.' })).toBe(
      'Estoque insuficiente de X.'
    )
    expect(
      friendlyDbError({ code: 'BC409', message: 'Esse WhatsApp já é de outra cliente.' })
    ).toBe('Esse WhatsApp já é de outra cliente.')
    expect(friendlyDbError({ message: 'TypeError: Failed to fetch' })).toBe(OFFLINE_ERROR)
    expect(
      friendlyDbError({ code: 'invalid_credentials', message: 'Invalid login credentials' })
    ).toBe('E-mail ou senha incorretos.')
    expect(
      friendlyDbError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "products_sku_unique"'
      })
    ).toMatch(/código \(SKU\)/)
    expect(
      friendlyDbError({
        code: '23505',
        message: 'duplicate key ... "product_variants_barcode_unique"'
      })
    ).toMatch(/código de barras/)
    expect(friendlyDbError({ code: '42501', message: 'permission denied' })).toMatch(/permissão/)
    expect(friendlyDbError({ code: 'XX000', message: 'internal' })).toBe(GENERIC_ERROR)
    expect(friendlyDbError({ code: 'PGRST202' })).toMatch(/banco de dados ainda não foi atualizado/)
  })
})
