import { describe, expect, it } from 'vitest'
import type { Transaction } from '@electric-sql/pglite'
import { isValidBarcode } from '@shared/barcode'
import { variantSku } from '@shared/sku'
import {
  createProduct,
  db,
  dona,
  freshScenario,
  ledgerMismatches,
  product,
  variants,
  vendedora
} from './cenario'
import { as, failure, rows, rpc } from './harness'

freshScenario()

// ─── Cadastro de peças ───────────────────────────────────────────────────────

describe('cadastro de peças', () => {
  it('cria variações com código, código de barras interno e entrada de estoque', async () => {
    const pid = await createProduct()
    const vs = await variants(pid)
    expect(vs.map((v) => [v.sku, v.quantity])).toEqual([
      ['BC0001-PRETO-P', 3],
      ['BC0001-PRETO-M', 5],
      ['BC0001-AZULMARINHO-GG', 0]
    ])
    for (const v of vs) {
      expect(v.barcode).toMatch(/^2\d{12}$/)
      expect(isValidBarcode(v.barcode)).toBe(true) // regra do banco = regra da tela
    }
    expect(new Set(vs.map((v) => v.barcode)).size).toBe(3)
    const mov = await rows(
      db,
      "select count(*)::int n, sum(quantity)::int q from stock_movements where type = 'entrada'"
    )
    expect(mov).toEqual([{ n: 2, q: 8 }]) // quantidade zero não gera movimentação
    expect(await ledgerMismatches()).toEqual([])
  })

  it('aceita o código de barras do fornecedor e recusa código errado ou repetido', async () => {
    const v = { size: 'M', quantity: 1, cost_cents: 100, price_cents: 200 }
    const pid = await createProduct({
      variants: [{ ...v, color: 'Preto', barcode: '789-1234-567895' }]
    })
    expect((await variants(pid))[0].barcode).toBe('7891234567895')

    const wrong = await failure(
      createProduct({
        sku: 'BC0002',
        variants: [{ ...v, color: 'Preto', barcode: '7891234567890' }]
      })
    )
    expect(wrong.message).toMatch(/não confere/)
    const dup = await failure(
      createProduct({
        sku: 'BC0003',
        variants: [{ ...v, color: 'Preto', barcode: '7891234567895' }]
      })
    )
    expect(dup.message).toMatch(/duplicate key/)
  })

  it('edição: ajusta quantidades, adiciona e remove combinações, troca fotos', async () => {
    const pid = await createProduct({
      photos: [
        { file: 'f1', thumb: 't1' },
        { file: 'f2', thumb: 't2' }
      ]
    })
    const before = await variants(pid)
    const r = await as(db, dona, (tx) =>
      rpc<{ removed_photos: object[] }>(
        tx,
        'save_product',
        product({
          id: pid,
          variants: [
            { color: 'preto', size: 'P', quantity: 1, cost_cents: 4800, price_cents: 13990 },
            { color: 'Preto', size: 'G', quantity: 4, cost_cents: 4800, price_cents: 13990 }
          ],
          photos: [{ file: 'f2', thumb: 't2' }]
        })
      )
    )
    const vs = await variants(pid)
    expect(vs.map((v) => [v.sku, v.color, v.quantity])).toEqual([
      ['BC0001-PRETO-P', 'preto', 1],
      ['BC0001-PRETO-G', 'Preto', 4]
    ])
    expect(vs[0].barcode).toBe(before[0].barcode) // a mesma combinação mantém o código de barras
    expect(r.removed_photos).toEqual([{ file: 'f1', thumb: 't1' }])
    expect(
      await rows(
        db,
        "select quantity, reason from stock_movements where type = 'ajuste' order by created_at, quantity"
      )
    ).toEqual([
      { quantity: -5, reason: 'Combinação removida do cadastro da peça' },
      { quantity: -2, reason: 'Quantidade alterada no cadastro da peça' }
    ])
    const costs = await rows(db, 'select cost_cents from variant_costs where variant_id = $1', [
      vs[0].id
    ])
    expect(costs).toEqual([{ cost_cents: 4800 }])
    expect(await ledgerMismatches()).toEqual([])
  })

  it('trocar o código da peça atualiza o das variações', async () => {
    const pid = await createProduct()
    await as(db, dona, (tx) => rpc(tx, 'save_product', product({ id: pid, sku: 'LEG-AURORA' })))
    expect((await variants(pid))[0].sku).toBe('LEGAURORA-PRETO-P')
  })

  it('código repetido entre peças é recusado', async () => {
    await createProduct()
    const e = await failure(createProduct({ name: 'Outra' }))
    expect(e.message).toMatch(/duplicate key/)
  })

  it('duplicar: novo código, estoque zerado, novos códigos de barras, custo copiado', async () => {
    const pid = await createProduct()
    const src = await variants(pid)
    const skus = Object.fromEntries(src.map((v) => [v.id, variantSku('BC0002', v.color, v.size)]))
    const copy = await as(db, dona, (tx) =>
      rpc<string>(tx, 'duplicate_product', pid, 'BC0002', skus, [{ file: 'c', thumb: 'ct' }])
    )
    const vs = await variants(copy)
    expect(vs.map((v) => [v.sku, v.quantity])).toEqual([
      ['BC0002-PRETO-P', 0],
      ['BC0002-PRETO-M', 0],
      ['BC0002-AZULMARINHO-GG', 0]
    ])
    expect(vs.some((v) => src.some((s) => s.barcode === v.barcode))).toBe(false)
    expect(await rows(db, 'select name from products where id = $1', [copy])).toEqual([
      { name: 'Legging Aurora (cópia)' }
    ])
  })
})

// ─── Consultas do app ────────────────────────────────────────────────────────

describe('consultas do app', () => {
  it('lista de peças: totais, faixa de preço, cores — custo só para a dona', async () => {
    const pid = await createProduct()
    const [p] = await variants(pid)
    // Venda da DONA com data passada: a vendedora não lê essa venda, mas a
    // "última venda" da peça (para o status parada) aparece para ela também.
    await as(db, dona, (tx) =>
      rpc(tx, 'register_sale', {
        payment_method: 'pix',
        sold_on: '2026-11-20',
        items: [{ variant_id: p.id, quantity: 1, unit_price_cents: 12990 }]
      })
    )
    const sql =
      'select total_quantity, min_price_cents, max_price_cents, stock_cost_cents, stock_value_cents, last_sold_on::text as last_sold_on, thumb, variants from product_list'
    const [asOwner] = await as(db, dona, (tx) => rows<Record<string, unknown>>(tx, sql))
    expect(asOwner).toMatchObject({
      total_quantity: 7,
      min_price_cents: 12990,
      max_price_cents: 13990,
      stock_cost_cents: 7 * 4500,
      stock_value_cents: 7 * 12990,
      thumb: 'produtos/a-p.webp'
    })
    expect(asOwner.last_sold_on).toBe('2026-11-20')
    expect((asOwner.variants as { color: string }[]).map((v) => v.color)).toEqual([
      'Preto',
      'Preto',
      'Azul Marinho'
    ])
    const [asSeller] = await as(db, vendedora, (tx) => rows<Record<string, unknown>>(tx, sql))
    expect(asSeller.stock_cost_cents).toBeNull()
    expect(asSeller.stock_value_cents).toBe(7 * 12990)
    expect(asSeller.last_sold_on).toBe('2026-11-20')
    expect(await as(db, vendedora, (tx) => rows(tx, 'select 1 from sales'))).toEqual([])
  })

  it('opções do formulário: códigos BC, cores mais usadas primeiro, tamanhos', async () => {
    await createProduct()
    await createProduct({
      sku: 'LEG-X',
      variants: [{ color: 'preto', size: 'único', quantity: 0, cost_cents: 1, price_cents: 2 }]
    })
    const o = await as(db, dona, (tx) =>
      rpc<{ skus: string[]; colors: string[]; sizes: string[] }>(tx, 'product_form_options')
    )
    expect(o.skus).toEqual(['BC0001'])
    expect(o.colors).toEqual(['Preto', 'Azul Marinho'])
    expect([...o.sizes].sort()).toEqual(['GG', 'M', 'P', 'ÚNICO'])
  })
})

describe('fotos no Storage', () => {
  const name = (dir: string, n: number, ext = 'webp'): string =>
    `${dir}/0000000${n}-0000-4000-8000-000000000000.${ext}`
  const upload = (tx: Transaction, path: string): Promise<unknown> =>
    tx.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [path])

  it('bucket público, só imagens leves', async () => {
    const [b] = await rows<{ public: boolean; allowed_mime_types: string[] }>(
      db,
      "select public, allowed_mime_types from storage.buckets where id = 'fotos'"
    )
    expect(b.public).toBe(true)
    expect(b.allowed_mime_types).toEqual(['image/webp', 'image/jpeg'])
  })

  it('só a dona envia e apaga; nomes fora do padrão são recusados', async () => {
    await as(db, dona, (tx) => upload(tx, name('grandes', 1)))
    await as(db, dona, (tx) => upload(tx, name('miniaturas', 1, 'jpg')))
    expect(await failure(as(db, dona, (tx) => upload(tx, 'outra-pasta/x.webp')))).toMatchObject({
      code: '42501'
    })
    expect(await failure(as(db, vendedora, (tx) => upload(tx, name('grandes', 2))))).toMatchObject({
      code: '42501'
    })
    expect(await failure(as(db, null, (tx) => upload(tx, name('grandes', 3))))).toMatchObject({
      code: '42501'
    })

    // vendedora vê a lista, mas o apagar dela não remove nada
    const seen = await as(db, vendedora, (tx) =>
      rows(tx, "select name from storage.objects where bucket_id = 'fotos'")
    )
    expect(seen).toHaveLength(2)
    await as(db, vendedora, (tx) =>
      tx.query("delete from storage.objects where bucket_id = 'fotos'")
    )
    expect(await rows(db, 'select 1 from storage.objects')).toHaveLength(2)
    await as(db, dona, (tx) => tx.query("delete from storage.objects where bucket_id = 'fotos'"))
    expect(await rows(db, 'select 1 from storage.objects')).toHaveLength(0)
  })

  it('fotos órfãs: só as antigas e sem peça; só a dona consulta', async () => {
    const used = await createProduct()
    const [ph] = await rows<{ file: string; thumb: string }>(
      db,
      'select file, thumb from public.product_photos where product_id = $1 limit 1',
      [used]
    )
    const old = "now() - interval '40 days'"
    await db.exec(`
      insert into storage.objects (bucket_id, name, created_at) values
        ('fotos', '${ph.file}', ${old}),
        ('fotos', '${ph.thumb}', ${old}),
        ('fotos', '${name('grandes', 7)}', ${old}),
        ('fotos', '${name('grandes', 8)}', now())
    `)
    const orphans = await as(db, dona, (tx) =>
      rows<{ name: string }>(tx, 'select public.orphan_photos() as name')
    )
    expect(orphans.map((o) => o.name)).toEqual([name('grandes', 7)])
    const forSeller = await as(db, vendedora, (tx) =>
      rows(tx, 'select public.orphan_photos() as name')
    )
    expect(forSeller).toEqual([])
  })
})
