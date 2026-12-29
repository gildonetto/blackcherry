import { describe, expect, it } from 'vitest'
import type { Transaction } from '@electric-sql/pglite'
import { createProduct, db, dona, freshScenario, product, variants, vendedora } from './cenario'
import { as, createDb, createUser, failure, rows, rpc } from './harness'

freshScenario()

// ─── Usuários e papéis ───────────────────────────────────────────────────────

describe('usuários', () => {
  it('o primeiro usuário vira dona; os seguintes, vendedora', async () => {
    const perfis = await rows<{ role: string }>(db, 'select role from profiles order by created_at')
    expect(perfis.map((p) => p.role)).toEqual(['dona', 'vendedora'])
  })

  it('usuário criado antes da migração também ganha perfil (o primeiro é dona)', async () => {
    const pre = await createDb({
      beforeMigrations:
        "insert into auth.users (email, created_at) values ('noah@teste', '2026-11-01'); insert into auth.users (email, created_at) values ('outra@teste', '2026-11-02')"
    })
    const perfis = await rows<{ role: string }>(
      pre,
      'select p.role from profiles p join auth.users u on u.id = p.id order by u.created_at'
    )
    expect(perfis.map((p) => p.role)).toEqual(['dona', 'vendedora'])
  })

  it('a dona não pode tirar o próprio acesso', async () => {
    const e = await failure(as(db, dona, (tx) => rpc(tx, 'set_user_role', dona, 'vendedora', true)))
    expect(e.message).toMatch(/próprio acesso de dona/)
  })

  it('vendedora não pode se promover', async () => {
    const e = await failure(
      as(db, vendedora, (tx) => rpc(tx, 'set_user_role', vendedora, 'dona', true))
    )
    expect(e).toMatchObject({ code: 'BC403' })
  })
})

// ─── Segurança (RLS) ─────────────────────────────────────────────────────────

describe('permissões no banco', () => {
  it('sem login não se lê nada', async () => {
    await createProduct()
    const e = await failure(as(db, null, (tx) => rows(tx, 'select * from products')))
    expect(e.message).toMatch(/permission denied/)
  })

  it('vendedora vê peças, estoque e preço — mas nenhum custo', async () => {
    await createProduct()
    await as(db, vendedora, async (tx) => {
      expect(
        await rows(tx, 'select sku, price_cents, quantity from product_variants')
      ).toHaveLength(3)
      expect(await rows(tx, 'select * from variant_costs')).toEqual([])
      expect(await rows(tx, 'select * from stock_movement_costs')).toEqual([])
      expect(await rows(tx, 'select * from expenses')).toEqual([])
    })
    // A dona vê os custos.
    await as(db, dona, async (tx) => {
      expect(await rows(tx, 'select * from variant_costs')).toHaveLength(3)
    })
  })

  it('vendedora não vê custo nem lucro das vendas que ela mesma registra', async () => {
    const pid = await createProduct()
    const [v] = await variants(pid)
    await as(db, vendedora, (tx) =>
      rpc(tx, 'register_sale', {
        payment_method: 'pix',
        items: [{ variant_id: v.id, quantity: 1, unit_price_cents: 12990 }]
      })
    )
    await as(db, vendedora, async (tx) => {
      expect(await rows(tx, 'select total_cents from sales')).toEqual([{ total_cents: 12990 }])
      expect(await rows(tx, 'select * from sale_financials')).toEqual([])
      expect(await rows(tx, 'select * from sale_item_costs')).toEqual([])
    })
    const fin = await as(db, dona, (tx) =>
      rows(tx, 'select fee_cents, cost_cents from sale_financials')
    )
    expect(fin).toEqual([{ fee_cents: 0, cost_cents: 4500 }])
  })

  it('ninguém altera o estoque direto — nem a dona', async () => {
    const pid = await createProduct()
    const [v] = await variants(pid)
    for (const user of [dona, vendedora]) {
      const e = await failure(
        as(db, user, (tx) =>
          tx.query('update product_variants set quantity = 99 where id = $1', [v.id])
        )
      )
      expect(e.message).toMatch(/permission denied/)
      const e2 = await failure(
        as(db, user, (tx) => rpc(tx, 'apply_stock_change', v.id, 10, 'ajuste', null, null))
      )
      expect(e2.message).toMatch(/permission denied/)
    }
  })

  it('vendedora não cadastra, ajusta, cancela nem exclui', async () => {
    const pid = await createProduct()
    const [v] = await variants(pid)
    const tries: ((tx: Transaction) => Promise<unknown>)[] = [
      (tx) => rpc(tx, 'save_product', product({ sku: 'BC0099' })),
      (tx) => rpc(tx, 'adjust_stock', v.id, 'reposicao', 5, null),
      (tx) => rpc(tx, 'delete_product', pid),
      (tx) => rpc(tx, 'set_product_archived', pid, true),
      (tx) => tx.query("insert into categories (name) values ('Nova')")
    ]
    for (const t of tries) {
      const e = await failure(as(db, vendedora, t))
      expect(e.code === 'BC403' || /row-level security|permission denied/.test(e.message)).toBe(
        true
      )
    }
    // Atualização bloqueada pela RLS não dá erro: simplesmente não altera nada.
    await as(db, vendedora, (tx) =>
      tx.query("update settings set value = '5' where key = 'lowStockThreshold'")
    )
    expect(await rows(db, "select value from settings where key = 'lowStockThreshold'")).toEqual([
      { value: 2 }
    ])
  })

  it('vendedora não duplica peças nem muda o papel de outra pessoa', async () => {
    const pid = await createProduct()
    const outra = await createUser(db, 'outra@teste')
    const tries: ((tx: Transaction) => Promise<unknown>)[] = [
      (tx) => rpc(tx, 'duplicate_product', pid, 'BC0050', {}, []),
      (tx) => rpc(tx, 'set_user_role', outra, 'dona', true),
      (tx) => rpc(tx, 'cancel_sale', pid, 'teste')
    ]
    for (const t of tries)
      expect(await failure(as(db, vendedora, t))).toMatchObject({ code: 'BC403' })
  })

  // Catálogo do Postgres: vale para TODA função, inclusive as que vierem depois.
  // Se uma migração nova esquecer o REVOKE, este teste falha.
  const fns = `select p.proname as name, p.oid::regprocedure::text as sig, p.proconfig as config,
                      has_function_privilege('anon', p.oid, 'execute') as anon,
                      has_function_privilege('authenticated', p.oid, 'execute') as logged
                 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private') order by 1`
  type Fn = { name: string; sig: string; config: string[] | null; anon: boolean; logged: boolean }

  it('visitante sem login (anon) só alcança o backup automático, que exige a chave', async () => {
    const all = await rows<Fn>(db, fns)
    expect(all.length).toBeGreaterThan(15)
    expect(all.filter((f) => f.anon).map((f) => f.name)).toEqual([
      'auto_backup_data',
      'auto_backup_saved'
    ])
  })

  it('visitante sem login é barrado ao chamar cada função do app', async () => {
    const pid = await createProduct()
    const calls: ((tx: Transaction) => Promise<unknown>)[] = [
      (tx) => rpc(tx, 'save_product', product({ sku: 'BC0099' })),
      (tx) => rpc(tx, 'duplicate_product', pid, 'BC0050', {}, []),
      (tx) => rpc(tx, 'set_product_archived', pid, true),
      (tx) => rpc(tx, 'delete_product', pid),
      (tx) => rpc(tx, 'register_sale', { payment_method: 'pix', items: [] }),
      (tx) => rpc(tx, 'cancel_sale', pid, 'x'),
      (tx) => rpc(tx, 'adjust_stock', pid, 'reposicao', 1, null),
      (tx) => rpc(tx, 'set_user_role', dona, 'vendedora', true),
      (tx) => rpc(tx, 'is_owner'),
      (tx) => rpc(tx, 'is_staff'),
      (tx) => rpc(tx, 'orphan_photos', 30),
      (tx) => rpc(tx, 'product_form_options'),
      (tx) => rpc(tx, 'sale_for_return', 1),
      (tx) => rpc(tx, 'register_return', { sale_id: pid, items: [] }),
      (tx) => rpc(tx, 'sales_summary', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'finance_summary', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'dashboard'),
      (tx) => rpc(tx, 'report_sales', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'report_stock'),
      (tx) => rpc(tx, 'report_movements', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'report_performance', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'search_customers', 'ana'),
      (tx) => rpc(tx, 'create_customer', { name: 'Ana', whatsapp: '11987654321' }),
      (tx) => rpc(tx, 'update_customer', pid, {}),
      (tx) => rpc(tx, 'anonymize_customer', pid),
      (tx) => rpc(tx, 'sale_customer', pid),
      (tx) => rpc(tx, 'customers_panel', '2026-01-01', '2026-12-31', 60),
      (tx) => rpc(tx, 'customer_detail', pid),
      (tx) => rpc(tx, 'report_customers', '2026-01-01', '2026-12-31'),
      (tx) => rpc(tx, 'export_backup'),
      (tx) => rpc(tx, 'set_auto_backup', null),
      (tx) => rpc(tx, 'auto_backup_status')
    ]
    for (const c of calls) {
      expect((await failure(as(db, null, c))).message).toMatch(/permission denied/)
    }
  })

  it('usuária logada só executa as funções que o app chama', async () => {
    const logged = (await rows<Fn>(db, fns)).filter((f) => f.logged).map((f) => f.name)
    expect(logged).toEqual([
      'adjust_stock',
      'anonymize_customer',
      'auto_backup_status',
      'cancel_sale',
      'create_customer',
      'customer_card', // esquema private: cartão da cliente (mascara para a vendedora)
      'customer_detail',
      'customers_panel',
      'dashboard',
      'delete_product',
      'duplicate_product',
      'export_backup',
      'finance_summary',
      'gs1_check_digit',
      'is_owner',
      'is_staff',
      'is_valid_barcode',
      'last_sold_on', // esquema private (fora da API), usada pela lista de peças
      'orphan_photos',
      'product_form_options',
      'register_return',
      'register_sale',
      'report_customers',
      'report_movements',
      'report_performance',
      'report_sales',
      'report_stock',
      'sale_customer',
      'sale_for_return',
      'sales_summary',
      'save_product',
      'search_customers',
      'set_auto_backup',
      'set_product_archived',
      'set_user_role',
      'units',
      'update_customer'
    ])
  })

  it('toda função tem search_path fixo', async () => {
    const loose = (await rows<Fn>(db, fns)).filter(
      (f) => !f.config?.some((c) => c.startsWith('search_path='))
    )
    expect(loose.map((f) => f.sig)).toEqual([])
  })

  it('despesas: só a dona registra e vê', async () => {
    await as(db, dona, (tx) =>
      tx.query(
        "insert into expenses (spent_on, description, amount_cents) values ('2026-11-28', 'Sacolas', 3500)"
      )
    )
    expect(await as(db, dona, (tx) => rows(tx, 'select amount_cents from expenses'))).toEqual([
      { amount_cents: 3500 }
    ])
    const e = await failure(
      as(db, vendedora, (tx) =>
        tx.query(
          "insert into expenses (spent_on, description, amount_cents) values ('2026-11-28', 'X', 1)"
        )
      )
    )
    expect(e.message).toMatch(/row-level security/)
  })

  it('a dona gerencia categorias e configurações', async () => {
    await as(db, dona, async (tx) => {
      await tx.query("insert into categories (name) values ('Body')")
      await tx.query("update settings set value = '3' where key = 'lowStockThreshold'")
    })
    expect(await rows(db, "select value from settings where key = 'lowStockThreshold'")).toEqual([
      { value: 3 }
    ])
    const e = await failure(
      as(db, dona, (tx) => tx.query("insert into categories (name) values ('body')"))
    )
    expect(e.message).toMatch(/duplicate key/) // nome repetido, sem diferenciar maiúsculas
  })
})
