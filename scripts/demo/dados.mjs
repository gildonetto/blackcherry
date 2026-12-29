// Dados inventados da demonstração: peças, vendas dos últimos 75 dias, clientes e despesas.
// Tudo entra pelas mesmas funções do banco que o app usa. Nomes e telefones são fictícios.
import { randomUUID } from 'node:crypto'
import { as, rpc } from '../../tests/pg/harness.ts'
import { variantSku } from '../../src/shared/sku.ts'

export const LOGINS = {
  dona: { email: 'dona@demo.com', password: 'demo1234', name: 'Marina Demonstração' },
  vendedora: { email: 'vendedora@demo.com', password: 'demo1234', name: 'Bia Demonstração' }
}

const HEX = {
  Preto: '#2a2a2e',
  Branco: '#f1efec',
  'Azul Marinho': '#27355c',
  Rosa: '#e58fa8',
  Vinho: '#6d1f35',
  'Verde Militar': '#5b6647',
  Lilás: '#b9a5d6'
}
const G = ['P', 'M', 'G', 'GG']
// nome, categoria, custo, preço, cores, tamanhos, quantidade por combinação
const PIECES = [
  ['Legging Aurora cintura alta', 'Legging', 4500, 12990, ['Preto', 'Azul Marinho', 'Vinho'], G, 6],
  ['Legging Empina Bumbum', 'Legging', 5200, 14990, ['Preto', 'Rosa'], G, 5],
  ['Top Nadador Fit', 'Top', 2200, 7990, ['Preto', 'Branco', 'Lilás'], G, 5],
  ['Top Alça Fina', 'Top', 1900, 6990, ['Rosa', 'Preto'], ['P', 'M', 'G'], 4],
  ['Conjunto Fênix', 'Conjunto', 8900, 24990, ['Vinho', 'Preto'], G, 3],
  ['Shorts Corrida Leve', 'Shorts', 2600, 8990, ['Preto', 'Verde Militar'], G, 4],
  ['Bermuda Ciclista', 'Bermuda', 3100, 9990, ['Preto', 'Azul Marinho'], G, 4],
  ['Macaquinho Sprint', 'Macaquinho', 7400, 19990, ['Preto', 'Lilás'], ['P', 'M', 'G'], 2],
  ['Camiseta Dry Fresh', 'Camiseta', 2300, 7490, ['Branco', 'Preto', 'Rosa'], G, 4],
  ['Regata Cavada', 'Regata', 1800, 5990, ['Branco', 'Preto'], G, 5],
  ['Jaqueta Corta-Vento', 'Jaqueta', 9800, 27990, ['Preto'], G, 2],
  ['Meia Cano Alto', null, 700, 2490, ['Branco', 'Preto'], ['U'], 12]
]
const CUSTOMERS = [
  ['Ana Souza', '(11) 90000-0001', 12, 3, 1994, true],
  ['Beatriz Lima', '(11) 90000-0002', 24, 12, 1988, true],
  ['Carla Mendes', '(11) 90000-0003', 27, 12, 2001, true],
  ['Daniela Rocha', '(21) 90000-0004', 5, 7, 1979, false],
  ['Elisa Prado', '(21) 90000-0005', null, null, null, true],
  ['Fernanda Dias', '(31) 90000-0006', 30, 1, 1997, false],
  ['Gabriela Nunes', '(31) 90000-0007', 18, 9, 1992, true],
  ['Helena Castro', '(41) 90000-0008', null, null, null, false]
]

/** Sorteio repetível: a demonstração é sempre igual. */
function dice(seed) {
  let s = seed
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return Math.floor((s / 2147483648) * n)
  }
}

/** Desenho simples da peça na cor dela, no lugar da foto. */
function drawing(category, color) {
  const shapes = {
    Legging: 'M150 90h100l14 220h-44l-20-150-20 150h-44z',
    Shorts: 'M130 130h140l16 120h-66l-20-60-20 60h-66z',
    Bermuda: 'M140 110h120l12 180h-50l-22-110-22 110h-50z',
    Jaqueta: 'M140 90h120l60 60-26 40-24-18v140H130V172l-24 18-26-40z',
    Camiseta: 'M145 100h110l55 40-26 38-24-16v138H140V162l-24 16-26-38z',
    Conjunto: 'M160 60h80v70h-80zM150 160h100l12 170h-42l-20-110-20 110h-42z',
    Macaquinho: 'M160 70h80v110l20 90h-46l-14-50-14 50h-46l20-90z'
  }
  const path = shapes[category] ?? 'M150 110h30l20 30 20-30h30v130H150z'
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#efe9e6"/><path d="${path}" fill="${HEX[color]}" stroke="#0002" stroke-width="3" stroke-linejoin="round"/></svg>`
  )
}

export async function seed(db, fake) {
  const dona = await fake.addUser(LOGINS.dona) // a primeira usuária vira a dona
  const vendedora = await fake.addUser(LOGINS.vendedora)
  const roll = dice(7)
  const call = (who, fn, ...args) => as(db, who, (tx) => rpc(tx, fn, ...args))
  const { rows: cats } = await db.query('select id, name from public.categories')

  await as(db, dona, (tx) =>
    tx.query(`insert into public.payment_fees (payment_method, installments, rate_bp)
      values ('debito', 1, 149), ('credito', 1, 319), ('credito', 2, 459), ('credito', 3, 529)
      on conflict do nothing`)
  )

  for (const [i, [name, cat, cost, price, colors, sizes, qty]] of PIECES.entries()) {
    const sku = `BC${String(i + 1).padStart(4, '0')}`
    const photos = colors.map((color) => {
      const id = randomUUID()
      const photo = { file: `grandes/${id}.webp`, thumb: `miniaturas/${id}.webp` }
      const art = { type: 'image/svg+xml', data: drawing(cat, color) }
      fake.files.set(photo.file, art)
      fake.files.set(photo.thumb, art)
      return photo
    })
    await call(dona, 'save_product', {
      sku,
      name,
      description: i % 3 === 0 ? 'Tecido com compressão leve, não fica transparente.' : '',
      brand: 'Black Cherry',
      category_id: cats.find((c) => c.name === cat)?.id ?? null,
      variants: colors.flatMap((color) =>
        sizes.map((size) => ({
          color,
          size,
          sku: variantSku(sku, color, size),
          quantity: qty + 3,
          cost_cents: cost,
          price_cents: price
        }))
      ),
      photos
    })
  }

  const customers = []
  for (const [name, whatsapp, day, month, year, ok] of CUSTOMERS) {
    const r = await call(dona, 'create_customer', {
      name,
      whatsapp,
      birth_day: day,
      birth_month: month,
      birth_year: year,
      accepts_marketing: ok
    })
    customers.push(r.customer.id)
  }

  // A última peça e o macaquinho ficam sem vender, para aparecer em "Paradas".
  const { rows: variants } = await db.query(
    `select v.id, v.price_cents from public.product_variants v join public.products p on p.id = v.product_id
      where p.sku not in ('BC0008', 'BC0012') order by v.sku`
  )
  const methods = ['pix', 'pix', 'credito', 'credito', 'debito', 'dinheiro']
  const sales = []
  for (let n = 0; n < 72; n++) {
    const daysAgo = n < 5 ? 0 : 1 + roll(74)
    const method = methods[roll(methods.length)]
    const items = [...new Set([roll(variants.length), roll(variants.length)])]
      .slice(0, 1 + roll(2))
      .map((i) => ({ variant_id: variants[i].id, quantity: 1 }))
    const { rows } = await db.query(
      `select ((now() at time zone 'America/Sao_Paulo')::date - $1::integer)::text as d`,
      [daysAgo]
    )
    try {
      const s = await call(n % 3 === 0 ? vendedora : dona, 'register_sale', {
        payment_method: method,
        installments: method === 'credito' ? 1 + roll(3) : 1,
        channel: ['loja', 'loja', 'whatsapp', 'instagram'][roll(4)],
        discount_cents: roll(4) === 0 ? 500 : 0,
        customer_id: roll(5) < 3 ? customers[roll(customers.length)] : undefined,
        items
      })
      sales.push({ id: s.id, number: s.number, day: rows[0].d })
    } catch (e) {
      if (e.code !== 'BC400') throw e // sem estoque: pula esta venda sorteada
    }
  }
  // Datas do passado: só a demonstração mexe nisso direto, com o banco "de administrador".
  await db.exec('alter table public.stock_movements disable trigger user')
  for (const [i, s] of sales.entries()) {
    const at = `${s.day} ${String(9 + (i % 10)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00-03`
    const when = i < 5 ? 'least($2::timestamptz, now())' : '$2::timestamptz'
    await db.query(
      `update public.sales set sold_on = $3::date, created_at = ${when} where id = $1`,
      [s.id, at, s.day]
    )
    await db.query(`update public.stock_movements set created_at = ${when} where sale_id = $1`, [
      s.id,
      at
    ])
  }
  await db.exec(`
    update public.stock_movements set created_at = now() - interval '90 days' where type = 'entrada';
    update public.products set created_at = now() - interval '90 days';
    update public.customers set created_at = now() - interval '90 days';
    alter table public.stock_movements enable trigger user;`)

  await as(db, dona, (tx) =>
    tx.query(`insert into public.expenses (spent_on, description, category, amount_cents)
      select (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => m) + interval '4 days')::date,
             d, c, v
        from (values ('Aluguel', 'Aluguel', 180000), ('Internet', 'Contas (luz, água, internet)', 9990),
                     ('Sacolas', 'Embalagem', 12500)) e (d, c, v), generate_series(0, 2) m`)
  )
}
