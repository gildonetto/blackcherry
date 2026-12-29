import { describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { restoreSql, TABLES } from '../../scripts/restaurar.mjs'
import {
  createProduct,
  db,
  dona,
  freshScenario,
  ledgerMismatches,
  variants,
  vendedora
} from './cenario'
import { as, createDb, createUser, failure, rows, rpc } from './harness'

freshScenario()

type Backup = {
  programa: string
  formato: number
  gerado_em: string
  codigo_de_barras: number
  tabelas: Record<string, Record<string, unknown>[]>
}
const exportAs = (target: PGlite, user: string) =>
  as(target, user, (tx) => rpc<Backup>(tx, 'export_backup'))

/** Loja com um pouco de tudo: peça, cliente, venda, troca, perda, despesa e venda cancelada. */
async function busyStore(): Promise<void> {
  const [p, m] = await variants(await createProduct())
  await as(db, dona, async (tx) => {
    const c = await rpc<{ customer: { id: string } }>(tx, 'create_customer', {
      name: "Ana d'Ávila; $bc$ \\ “aspas”",
      whatsapp: '11987654321'
    })
    const sale = await rpc<{ id: string }>(tx, 'register_sale', {
      payment_method: 'pix',
      customer_id: c.customer.id,
      items: [{ variant_id: p.id, quantity: 1, unit_price_cents: 12990 }]
    })
    const [item] = await rows<{ id: string }>(tx, 'select id from sale_items where sale_id = $1', [
      sale.id
    ])
    await rpc(tx, 'register_return', {
      sale_id: sale.id,
      payment_method: 'pix',
      items: [{ sale_item_id: item.id, quantity: 1 }],
      new_items: [{ variant_id: m.id, quantity: 1, unit_price_cents: 12990 }]
    })
    await rpc(tx, 'adjust_stock', m.id, 'avaria_perda', 1, 'manchada')
    await tx.query(
      "insert into expenses (spent_on, description, amount_cents) values ('2026-11-28', 'Sacolas', 3500)"
    )
    await tx.query(
      "insert into payment_fees (payment_method, installments, rate_bp) values ('debito', 1, 149) on conflict do nothing"
    )
  })
  const second = await as(db, vendedora, (tx) =>
    rpc<{ id: string }>(tx, 'register_sale', {
      payment_method: 'dinheiro',
      items: [{ variant_id: m.id, quantity: 1, unit_price_cents: 12990 }]
    })
  )
  await as(db, dona, (tx) => rpc(tx, 'cancel_sale', second.id, 'engano'))
}

/** Mesmo conteúdo, sem depender da ordem das linhas. */
const sorted = (b: Backup) =>
  Object.fromEntries(
    Object.entries(b.tabelas).map(([t, list]) => [t, list.map((r) => JSON.stringify(r)).sort()])
  )

describe('backup', () => {
  it('só a dona baixa', async () => {
    expect(await failure(exportAs(db, vendedora))).toMatchObject({ code: 'BC403' })
  })

  it('leva todas as tabelas, e o restaurador conhece todas', async () => {
    const all = await rows<{ t: string }>(
      db,
      "select tablename as t from pg_tables where schemaname = 'public' order by 1"
    )
    const names = all.map((x) => x.t)
    expect(Object.keys((await exportAs(db, dona)).tabelas).sort()).toEqual(names)
    // Tabela nova? Inclua em TABLES (scripts/restaurar.mjs), depois das que ela referencia.
    expect(['profiles', ...TABLES].sort()).toEqual(names)
  })

  it('restaura num banco vazio exatamente os mesmos dados, e a loja continua funcionando', async () => {
    await busyStore()
    const backup = await exportAs(db, dona)
    const copy = await createDb()
    try {
      for (const [id, email] of [
        [dona, 'dona@teste'],
        [vendedora, 'vendedora@teste']
      ])
        await copy.query('insert into auth.users (id, email) values ($1, $2)', [id, email])
      await copy.exec(restoreSql(backup))

      const again = await exportAs(copy, dona)
      expect(sorted(again)).toEqual(sorted(backup))
      expect(again.codigo_de_barras).toBe(backup.codigo_de_barras)

      // Próxima venda segue a numeração; próxima peça não repete código de barras.
      const [v] = await rows<{ id: string }>(
        copy,
        'select id from product_variants where quantity > 0 limit 1'
      )
      await as(copy, vendedora, (tx) =>
        rpc(tx, 'register_sale', {
          payment_method: 'pix',
          items: [{ variant_id: v.id, quantity: 1, unit_price_cents: 12990 }]
        })
      )
      expect(await rows(copy, 'select max(number)::int as n from sales')).toEqual([{ n: 4 }])
      await as(copy, dona, (tx) =>
        rpc(tx, 'save_product', {
          sku: 'BC0002',
          name: 'Top',
          description: '',
          brand: '',
          category_id: null,
          photos: [],
          variants: [
            {
              color: 'Rosa',
              size: 'P',
              sku: 'BC0002-ROSA-P',
              quantity: 1,
              cost_cents: 1,
              price_cents: 2
            }
          ]
        })
      )
      expect(
        await rows(copy, 'select count(distinct barcode)::int as n from product_variants')
      ).toEqual([{ n: 4 }])
    } finally {
      await copy.close()
    }
    expect(await ledgerMismatches()).toEqual([])
  })

  it('num projeto novo, com outros logins, os dados entram sem apontar para quem não existe', async () => {
    await busyStore()
    const backup = await exportAs(db, dona)
    const copy = await createDb()
    try {
      const other = await createUser(copy, 'nova-dona@teste')
      await copy.exec(restoreSql(backup))
      const again = await exportAs(copy, other)
      expect(again.tabelas.sales).toHaveLength(backup.tabelas.sales.length)
      expect(again.tabelas.sales.every((s) => s.created_by === null)).toBe(true)
      expect(again.tabelas.profiles).toHaveLength(1) // os papéis do projeto novo não mudam
    } finally {
      await copy.close()
    }
  })

  it('não restaura por cima de um banco que já tem dados', async () => {
    await busyStore()
    const sql = restoreSql(await exportAs(db, dona))
    expect((await failure(db.exec(sql))).message).toMatch(/já tem dados da loja/)
    await db.exec('rollback')
  })

  it.each([
    ['clientes', "insert into customers (name, whatsapp) values ('Ana', '11987654321')"],
    [
      'despesas',
      "insert into expenses (spent_on, description, amount_cents) values ('2026-12-01', 'Luz', 100)"
    ]
  ])('nem de um banco que só tem %s: elas não podem sumir', async (_, insert) => {
    const sql = restoreSql(await exportAs(db, dona))
    // Banco novo: o cenário comum já traz peça.
    const other = await createDb()
    try {
      await other.exec(insert)
      expect((await failure(other.exec(sql))).message).toMatch(/já tem dados da loja/)
    } finally {
      await other.close()
    }
  })

  it('recusa arquivo que não é backup deste programa', () => {
    expect(() => restoreSql({ oi: 1 })).toThrow(/não é um backup/)
  })
})

describe('backup automático', () => {
  const token = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  const turn = (value: string | null) => as(db, dona, (tx) => rpc(tx, 'set_auto_backup', value))
  const fetchWith = (value: string | null) =>
    as(db, null, (tx) => rpc<Backup>(tx, 'auto_backup_data', value))
  const status = () =>
    as(db, dona, (tx) => rpc<{ lastSavedAt: string | null } | null>(tx, 'auto_backup_status'))

  it('desligado, ninguém busca; nem com chave vazia', async () => {
    expect(await status()).toBeNull()
    for (const t of [null, '', token])
      expect(await failure(fetchWith(t))).toMatchObject({ code: 'BC403' })
  })

  it('com a chave certa, sem login, vem o mesmo conteúdo do backup manual', async () => {
    await busyStore()
    await turn(token)
    expect(sorted(await fetchWith(token))).toEqual(sorted(await exportAs(db, dona)))
    expect(await failure(fetchWith(other))).toMatchObject({ code: 'BC403' })
  })

  it('a data só muda quando o script confirma que salvou', async () => {
    await turn(token)
    await fetchWith(token)
    expect((await status())?.lastSavedAt).toBeNull()
    const saved = (t: string) => as(db, null, (tx) => rpc(tx, 'auto_backup_saved', t))
    expect(await failure(saved(other))).toMatchObject({ code: 'BC403' })
    await saved(token)
    expect((await status())?.lastSavedAt).toBeTruthy()
  })

  it('trocar a chave ou desligar corta o script antigo', async () => {
    await turn(token)
    await turn(other)
    expect(await failure(fetchWith(token))).toMatchObject({ code: 'BC403' })
    await fetchWith(other)
    await turn(null)
    expect(await failure(fetchWith(other))).toMatchObject({ code: 'BC403' })
  })

  it('só a dona liga, e só com chave forte; o banco não guarda a chave', async () => {
    const seller = as(db, vendedora, (tx) => rpc(tx, 'set_auto_backup', token))
    expect(await failure(seller)).toMatchObject({ code: 'BC403' })
    expect(await failure(turn('1234'))).toMatchObject({ code: 'BC400' })
    await turn(token)
    const [row] = await rows<{ t: string }>(db, 'select a::text as t from private.auto_backup a')
    expect(row.t).not.toContain(token)
    expect(JSON.stringify(await exportAs(db, dona))).not.toContain('token_hash')
  })
})
