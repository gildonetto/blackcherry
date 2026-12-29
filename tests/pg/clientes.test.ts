import { describe, expect, it } from 'vitest'
import type { Transaction } from '@electric-sql/pglite'
import { birthdayOn, maskWhatsapp, normalizeWhatsapp } from '@shared/customers'
import { createProduct, db, dona, freshScenario, variants, vendedora } from './cenario'
import { as, createUser, failure, rows, rpc } from './harness'

freshScenario()

// ─── Clientes (etapa 8) ──────────────────────────────────────────────────────

describe('clientes (etapa 8)', () => {
  const pid0 = '00000000-0000-0000-0000-000000000000'
  type Card = { id: string; name: string; whatsapp: string | null; masked: boolean }
  type Created = { status: 'created' | 'exists'; customer: Card }
  type Sale = { id: string; number: number }

  const create = (user: string, payload: object) =>
    as(db, user, (tx) => rpc<Created>(tx, 'create_customer', payload))
  const search = (user: string, q: string) =>
    as(db, user, (tx) => rpc<Card[]>(tx, 'search_customers', q))
  const ana = { name: 'Ana  Souza ', whatsapp: '(11) 98765-4321', accepts_marketing: true }
  async function day(offset = 0) {
    const [r] = await rows<{ d: string }>(
      db,
      "select (((now() at time zone 'America/Sao_Paulo')::date) + $1::integer)::text as d",
      [offset]
    )
    return r.d
  }

  it('WhatsApp num formato só: banco e app normalizam igual', async () => {
    const cases = [
      '(11) 98765-4321',
      '+55 11 98765-4321',
      '011 98765 4321',
      '5511987654321',
      '11 8765-4321', // celular antigo: ganha o 9
      '(21) 3333-4444', // fixo
      '98765-4321', // sem DDD
      '(11) 1234-5678', // fixo inválido
      'abc',
      ''
    ]
    for (const c of cases) {
      const [r] = await rows<{ v: string | null }>(
        db,
        'select private.normalize_whatsapp($1) as v',
        [c]
      )
      expect(r.v, c).toBe(normalizeWhatsapp(c))
    }
    expect(normalizeWhatsapp('+55 (11) 98765-4321')).toBe('11987654321')
    const [m] = await rows<{ v: string }>(db, "select private.mask_whatsapp('11987654321') as v")
    expect(m.v).toBe('(11) 9••••-4321')
    expect(maskWhatsapp('11987654321')).toBe(m.v)
  })

  it('cadastro: campos limpos, sem duplicar WhatsApp escrito de outro jeito', async () => {
    const a = await create(vendedora, {
      ...ana,
      instagram: '@Ana.Souza',
      birth_day: 29,
      birth_month: 2
    })
    expect(a.status).toBe('created')
    expect(a.customer).toMatchObject({
      name: 'Ana Souza',
      whatsapp: '(11) 9••••-4321',
      masked: true
    })
    const [row] = await rows(
      db,
      'select whatsapp, instagram, birth_day, birth_month, created_by from customers'
    )
    expect(row).toEqual({
      whatsapp: '11987654321',
      instagram: 'ana.souza',
      birth_day: 29,
      birth_month: 2,
      created_by: vendedora
    })
    // Mesmo número com +55: não cria outra, devolve a que existe.
    const again = await create(dona, { name: 'Ana S.', whatsapp: '+55 11 98765 4321' })
    expect(again).toMatchObject({
      status: 'exists',
      customer: { id: a.customer.id, name: 'Ana Souza' }
    })
    expect(await rows(db, 'select id from customers')).toHaveLength(1)

    const bad = async (payload: object) => (await failure(create(dona, payload))).message
    expect(await bad({ name: 'A', whatsapp: '11987654321' })).toMatch(/nome/)
    expect(await bad({ name: 'Bia', whatsapp: '98765-4321' })).toMatch(/DDD/)
    expect(
      await bad({ name: 'Bia', whatsapp: '11912345678', birth_day: 30, birth_month: 2 })
    ).toMatch(/aniversário inválida/)
    expect(
      await bad({
        name: 'Bia',
        whatsapp: '11912345678',
        birth_day: 29,
        birth_month: 2,
        birth_year: 2023
      })
    ).toMatch(/aniversário inválida/)
    expect(await bad({ name: 'Bia', whatsapp: '11912345678', birth_day: 5 })).toMatch(/dia e o mês/)
    expect(await bad({ name: 'Bia', whatsapp: '11912345678', instagram: 'bia souza!' })).toMatch(
      /Instagram/
    )
  })

  it('vendedora: busca com 3+ letras, no máximo 8 resultados e WhatsApp mascarado', async () => {
    for (let i = 0; i < 10; i++) {
      await create(dona, { name: `Mariana ${i}`, whatsapp: `1199999000${i}` })
    }
    await create(dona, { name: 'Márcia Lima', whatsapp: '21987650000' })
    expect(await search(vendedora, 'ma')).toEqual([]) // menos de 3 letras: nada
    expect(await search(vendedora, '  ')).toEqual([])
    const many = await search(vendedora, 'mar')
    expect(many).toHaveLength(8)
    expect(many.every((c) => c.masked && /^\(\d\d\) 9••••-\d{4}$/.test(c.whatsapp ?? ''))).toBe(
      true
    )
    expect(JSON.stringify(many.map((c) => c.whatsapp))).not.toMatch(/\d{5}/) // nenhum número inteiro
    // Sem acento acha com acento; pelo número acha também (mascarado).
    expect((await search(vendedora, 'marcia')).map((c) => c.name)).toEqual(['Márcia Lima'])
    expect(await search(vendedora, '(21) 98765')).toMatchObject([
      { name: 'Márcia Lima', whatsapp: '(21) 9••••-0000' }
    ])
    // A dona vê o número inteiro.
    expect(await search(dona, 'márcia')).toMatchObject([{ whatsapp: '21987650000', masked: false }])
    // Curingas digitados não viram "listar tudo".
    expect(await search(vendedora, '%%%')).toEqual([])
    expect(await search(vendedora, '___')).toEqual([])
  })

  it('vendedora: sem acesso à tabela, ao painel, à ficha, ao relatório, a editar e a apagar', async () => {
    const { customer } = await create(dona, ana)
    const d = await day()
    expect(
      (await failure(as(db, vendedora, (tx) => tx.query('select * from customers')))).message
    ).toMatch(/permission denied/)
    for (const call of [
      (tx: Transaction) => rpc(tx, 'customers_panel', d, d, 60),
      (tx: Transaction) => rpc(tx, 'customer_detail', customer.id),
      (tx: Transaction) => rpc(tx, 'report_customers', d, d),
      (tx: Transaction) => rpc(tx, 'update_customer', customer.id, ana),
      (tx: Transaction) => rpc(tx, 'anonymize_customer', customer.id)
    ]) {
      expect((await failure(as(db, vendedora, call))).code).toBe('BC403')
    }
    // A função interna do cartão não é chamável pela API (esquema private fora da API),
    // e a dona também não lê a tabela direto.
    expect(
      (await failure(as(db, dona, (tx) => tx.query('select * from customers')))).message
    ).toMatch(/permission denied/)
  })

  it('venda com cliente: vínculo, nome na venda, troca herda e a vendedora vê o número mascarado', async () => {
    const [p, m] = await variants(await createProduct())
    const { customer } = await create(vendedora, ana)
    const s = await as(db, vendedora, (tx) =>
      rpc<Sale>(tx, 'register_sale', {
        payment_method: 'pix',
        customer_id: customer.id,
        items: [{ variant_id: p.id, quantity: 1 }]
      })
    )
    expect(
      await rows(db, 'select customer_id, customer_name from sales where id = $1', [s.id])
    ).toEqual([{ customer_id: customer.id, customer_name: 'Ana Souza' }])
    // Detalhe da venda: a vendedora vê o número mascarado; a dona, inteiro.
    expect(await as(db, vendedora, (tx) => rpc(tx, 'sale_customer', s.id))).toMatchObject({
      name: 'Ana Souza',
      whatsapp: '(11) 9••••-4321'
    })
    expect(await as(db, dona, (tx) => rpc(tx, 'sale_customer', s.id))).toMatchObject({
      whatsapp: '11987654321'
    })
    // Venda de outra vendedora não aparece para ela.
    const outra = await createUser(db, 'outra@teste')
    expect(await as(db, outra, (tx) => rpc(tx, 'sale_customer', s.id))).toBeNull()
    // Venda sem cliente continua valendo.
    await as(db, vendedora, (tx) =>
      rpc(tx, 'register_sale', {
        payment_method: 'pix',
        items: [{ variant_id: p.id, quantity: 1 }]
      })
    )
    // Cliente que não existe é recusada.
    expect(
      (
        await failure(
          as(db, dona, (tx) =>
            rpc(tx, 'register_sale', {
              payment_method: 'pix',
              customer_id: pid0,
              items: [{ variant_id: p.id, quantity: 1 }]
            })
          )
        )
      ).message
    ).toMatch(/Cliente não encontrada/)
    // Troca: a venda nova herda a cliente.
    const [item] = await rows<{ id: string }>(db, 'select id from sale_items where sale_id = $1', [
      s.id
    ])
    await as(db, dona, (tx) =>
      rpc(tx, 'register_return', {
        sale_id: s.id,
        items: [{ sale_item_id: item.id, quantity: 1 }],
        new_items: [{ variant_id: m.id, quantity: 1 }],
        payment_method: 'pix'
      })
    )
    expect(
      await rows(
        db,
        'select n.customer_id from sale_returns r join sales n on n.id = r.new_sale_id where r.sale_id = $1',
        [s.id]
      )
    ).toEqual([{ customer_id: customer.id }])
  })

  it('painel e ficha: ranking, ABC, novas × recorrentes, sumidas, incompletas e idade', async () => {
    const [p, m] = await variants(await createProduct()) // 129,90 cada; P 3 e M 5 peças
    const today = await day()
    const thisYear = Number(today.slice(0, 4))
    const mk = async (name: string, whatsapp: string, extra: object = {}) =>
      (await create(dona, { name, whatsapp, ...extra })).customer.id
    const bia = await mk('Bia', '11911111111', {
      birth_day: Number(today.slice(8)),
      birth_month: Number(today.slice(5, 7)),
      birth_year: thisYear - 30,
      instagram: 'bia',
      accepts_marketing: true
    })
    const carla = await mk('Carla', '11922222222', {
      birth_day: 1,
      birth_month: ((Number(today.slice(5, 7)) + 5) % 12) + 1, // longe de hoje: fora dos aniversários da semana
      birth_year: thisYear - 16
    })
    const dani = await mk('Dani', '11933333333')
    const sell = (customer: string, qty: number, sold_on?: string, variant = p.id) =>
      as(db, dona, (tx) =>
        rpc<Sale>(tx, 'register_sale', {
          payment_method: 'pix',
          customer_id: customer,
          sold_on,
          items: [{ variant_id: variant, quantity: qty }]
        })
      )
    await sell(dani, 1, await day(-100), m.id) // Dani: comprou há 100 dias e sumiu
    await sell(bia, 1, await day(-20)) // Bia: já era cliente
    await sell(bia, 2) // hoje: 259,80
    await sell(carla, 1, undefined, m.id) // Carla: primeira compra hoje, 129,90
    const from = await day(-10)

    const panel = await as(db, dona, (tx) =>
      rpc<
        Record<string, unknown> & {
          totals: Record<string, number>
          ranking: Record<string, unknown>[]
        }
      >(tx, 'customers_panel', from, today, 60)
    )
    expect(panel.customers_total).toBe(3)
    expect(panel.ranking).toMatchObject([
      { name: 'Bia', revenue_cents: 25980, purchases: 1, abc: 'A' },
      { name: 'Carla', revenue_cents: 12990, purchases: 1, abc: 'A' } // entra com 66,7% acumulado: cruza os 80%, ainda é A
    ])
    expect(panel.totals).toMatchObject({
      revenue_cents: 38970,
      with_customer_cents: 38970,
      buyers: 2,
      new_count: 1, // Carla
      new_cents: 12990,
      returning_count: 1, // Bia
      returning_cents: 25980
    })
    expect(panel.birthdays_week).toMatchObject([
      { name: 'Bia', date: today, turning: 30, accepts_marketing: true }
    ])
    expect(panel.idle).toMatchObject([{ name: 'Dani', idle_days: 100, total_cents: 12990 }])
    expect(panel.idle_count).toBe(1)
    expect(panel.incomplete_count).toBe(2) // Carla sem Instagram; Dani sem nada
    expect(panel.incomplete).toMatchObject([
      { name: 'Carla', missing: ['instagram'] },
      { name: 'Dani', missing: ['aniversario', 'instagram'] }
    ])
    const ages = Object.fromEntries(
      (panel.ages as { band: string; customers: number }[]).map((a) => [a.band, a.customers])
    )
    expect(ages).toMatchObject({ menos_18: 1, '25_34': 1, sem_ano: 1, '55_mais': 0 })
    // Com 120 dias, Dani não conta como sumida.
    const p120 = await as(db, dona, (tx) =>
      rpc<{ idle_count: number }>(tx, 'customers_panel', from, today, 120)
    )
    expect(p120.idle_count).toBe(0)

    const detail = await as(db, dona, (tx) =>
      rpc<{ stats: Record<string, unknown>; sizes: unknown[]; sales: unknown[] }>(
        tx,
        'customer_detail',
        bia
      )
    )
    expect(detail.stats).toMatchObject({
      total_cents: 38970,
      purchases: 2,
      ticket_cents: 19485,
      last_purchase: today
    })
    expect(detail.sizes).toEqual([{ size: 'P', pieces: 3 }])
    expect(detail.sales).toHaveLength(2)

    // Relatório: só a dona, uma linha por cliente.
    const report = await as(db, dona, (tx) =>
      rpc<{ name: string; revenue_cents: number; abc: string | null }[]>(
        tx,
        'report_customers',
        from,
        today
      )
    )
    expect(report.map((r) => [r.name, r.revenue_cents, r.abc])).toEqual([
      ['Bia', 25980, 'A'],
      ['Carla', 12990, 'A'],
      ['Dani', 0, null]
    ])
  })

  it('aniversário em 29/02 aparece em 28/02 nos anos não bissextos', async () => {
    const [r] = await rows<{ a: string; b: string }>(
      db,
      'select private.birthday_on(2027, 2, 29)::text as a, private.birthday_on(2028, 2, 29)::text as b'
    )
    expect(r).toEqual({ a: '2027-02-28', b: '2028-02-29' })
    expect(birthdayOn(2027, 2, 29)).toBe('2027-02-28')
    expect(birthdayOn(2028, 2, 29)).toBe('2028-02-29')
  })

  it('editar (só a dona): nome acompanha nas vendas; WhatsApp de outra cliente é recusado', async () => {
    const [p] = await variants(await createProduct())
    const a = (await create(dona, ana)).customer.id
    await create(dona, { name: 'Bia', whatsapp: '11911111111' })
    await as(db, dona, (tx) =>
      rpc(tx, 'register_sale', {
        payment_method: 'pix',
        customer_id: a,
        items: [{ variant_id: p.id, quantity: 1 }]
      })
    )
    await as(db, dona, (tx) => rpc(tx, 'update_customer', a, { ...ana, name: 'Ana Souza Lima' }))
    expect(await rows(db, 'select customer_name from sales')).toEqual([
      { customer_name: 'Ana Souza Lima' }
    ])
    const e = await failure(
      as(db, dona, (tx) => rpc(tx, 'update_customer', a, { ...ana, whatsapp: '(11) 91111-1111' }))
    )
    expect(e.code).toBe('BC409')
    expect(e.message).toMatch(/Bia/)
  })

  it('apagar cliente (LGPD): dados pessoais somem, vendas ficam; não aparece mais na busca', async () => {
    const [p] = await variants(await createProduct())
    const a = (
      await create(dona, {
        ...ana,
        instagram: 'ana',
        notes: 'prefere M',
        birth_day: 3,
        birth_month: 4
      })
    ).customer.id
    const s = await as(db, dona, (tx) =>
      rpc<Sale>(tx, 'register_sale', {
        payment_method: 'pix',
        customer_id: a,
        items: [{ variant_id: p.id, quantity: 1 }]
      })
    )
    await as(db, dona, (tx) => rpc(tx, 'anonymize_customer', a))
    expect(
      await rows(
        db,
        'select name, whatsapp, birth_day, birth_month, birth_year, instagram, notes, accepts_marketing from customers'
      )
    ).toEqual([
      {
        name: 'Cliente apagada',
        whatsapp: null,
        birth_day: null,
        birth_month: null,
        birth_year: null,
        instagram: null,
        notes: null,
        accepts_marketing: false
      }
    ])
    expect(
      await rows(db, 'select customer_id, customer_name, total_cents from sales where id = $1', [
        s.id
      ])
    ).toEqual([{ customer_id: a, customer_name: null, total_cents: 12990 }])
    expect(await search(dona, 'ana')).toEqual([])
    expect(await search(dona, '98765')).toEqual([])
    // O número fica livre para um cadastro novo, se ela voltar.
    expect((await create(dona, ana)).status).toBe('created')
    expect((await failure(as(db, dona, (tx) => rpc(tx, 'anonymize_customer', a)))).code).toBe(
      'BC400'
    )
    // Venda com cliente apagada é recusada.
    expect(
      (
        await failure(
          as(db, dona, (tx) =>
            rpc(tx, 'register_sale', {
              payment_method: 'pix',
              customer_id: a,
              items: [{ variant_id: p.id, quantity: 1 }]
            })
          )
        )
      ).message
    ).toMatch(/Cliente não encontrada/)
  })
})
