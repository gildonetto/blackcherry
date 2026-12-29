// Importa as peças do banco antigo (SQLite do app Electron) para o Supabase.
//
//   npm run importar                 só mostra o que seria importado (não grava nada)
//   npm run importar -- --gravar     entra como a dona e grava
//   npm run importar -- --banco "C:\caminho\blackcherry.db"   outro arquivo
//
// Segurança: usa só a chave pública do .env.local e o login da dona (pedido aqui
// no terminal, a senha não aparece). Nada de chave secreta. As regras do banco
// valem normalmente: o estoque inicial entra como movimentação, como num cadastro.
// Peças cujo código (SKU) já existe no Supabase são puladas — rodar duas vezes não duplica.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import Database from 'better-sqlite3'
import { createClient } from '@supabase/supabase-js'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const write = args.includes('--gravar')
const dbArg = args.indexOf('--banco')
const dbPath =
  dbArg >= 0
    ? args[dbArg + 1]
    : join(process.env.APPDATA ?? '', 'Black Cherry Gestão', 'dados', 'blackcherry.db')

const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function readEnv() {
  const file = join(root, '.env.local')
  if (!existsSync(file)) throw new Error('Falta o arquivo .env.local com as chaves do Supabase.')
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')])
  )
}

function ask(question, hidden = false) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  if (hidden) {
    // Não mostra a senha enquanto ela digita.
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s)
    }
  }
  return new Promise((done) =>
    rl.question(question, (answer) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      done(answer.trim())
    })
  )
}

// ─── 1. Ler o banco antigo ──────────────────────────────────────────────────
if (!existsSync(dbPath)) throw new Error(`Banco antigo não encontrado: ${dbPath}`)
const old = new Database(dbPath, { readonly: true, fileMustExist: true })
const products = old
  .prepare(
    `SELECT p.*, c.name AS category_name FROM products p
       LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.id`
  )
  .all()
const variantsOf = old.prepare(
  'SELECT * FROM product_variants WHERE product_id = ? ORDER BY position, id'
)
const photoCount = old.prepare('SELECT count(*) AS n FROM product_photos WHERE product_id = ?')
const salesCount = old.prepare('SELECT count(*) AS n FROM sales').get().n

console.log(`Banco antigo: ${dbPath}`)
console.log(`${products.length} peça(s), ${salesCount} venda(s)\n`)
if (salesCount > 0)
  console.log('Atenção: vendas antigas NÃO são importadas (só peças e estoque).\n')

const plan = products.map((p) => {
  const variants = variantsOf.all(p.id)
  const photos = photoCount.get(p.id).n
  console.log(`• ${p.sku} — ${p.name}${p.archived ? ' (arquivada)' : ''}`)
  console.log(`  categoria: ${p.category_name ?? 'sem categoria'} · fotos: ${photos}`)
  for (const v of variants) {
    console.log(
      `  ${v.color} ${v.size}: ${v.quantity} un · custo ${brl(v.cost_cents)} · preço ${brl(v.price_cents)}`
    )
  }
  if (photos > 0) console.log('  Atenção: as fotos não são importadas; adicione de novo no app.')
  return { p, variants }
})
old.close()

if (!write) {
  console.log('\nNada foi gravado. Para importar: npm run importar -- --gravar')
  process.exit(0)
}

// ─── 2. Entrar como a dona ──────────────────────────────────────────────────
const env = readEnv()
const key = env.VITE_SUPABASE_ANON_KEY ?? ''
if (key.startsWith('sb_secret_'))
  throw new Error('A chave do .env.local é a SECRETA. Use a pública.')
const sb = createClient(env.VITE_SUPABASE_URL, key, { auth: { persistSession: false } })

console.log('\nEntre com o login da DONA:')
const email = await ask('E-mail: ')
const password = await ask('Senha (não aparece ao digitar): ', true)
const { data: auth, error: loginError } = await sb.auth.signInWithPassword({ email, password })
if (loginError) throw new Error(`Não foi possível entrar: ${loginError.message}`)
const { data: profile } = await sb.from('profiles').select('role').eq('id', auth.user.id).single()
if (profile?.role !== 'dona') throw new Error('Esse usuário não é a dona. Nada foi gravado.')

// ─── 3. Gravar ──────────────────────────────────────────────────────────────
const { data: categories } = await sb.from('categories').select('id, name')
const categoryId = (name) =>
  name ? (categories.find((c) => c.name.toLowerCase() === name.toLowerCase())?.id ?? null) : null

let imported = 0
for (const { p, variants } of plan) {
  const { data: exists } = await sb.from('products').select('id').eq('sku', p.sku).maybeSingle()
  if (exists) {
    console.log(`= ${p.sku} já existe no Supabase — pulada.`)
    continue
  }
  const payload = {
    id: null,
    sku: p.sku,
    name: p.name,
    description: p.description ?? '',
    brand: p.brand ?? 'Black Cherry',
    category_id: categoryId(p.category_name),
    variants: variants.map((v) => ({
      color: v.color,
      size: v.size,
      sku: v.sku,
      quantity: v.quantity,
      cost_cents: v.cost_cents,
      price_cents: v.price_cents,
      barcode: null // o banco gera o código de barras interno
    })),
    photos: []
  }
  const { data: saved, error } = await sb.rpc('save_product', { payload })
  if (error) {
    console.log(`✗ ${p.sku}: ${error.message}`)
    continue
  }
  if (p.archived) await sb.rpc('set_product_archived', { p_id: saved.id, p_archived: true })
  imported++
  console.log(`✓ ${p.sku} importada.`)
}

// ─── 4. Conferir ────────────────────────────────────────────────────────────
const { data: list } = await sb
  .from('product_list')
  .select('sku, name, total_quantity, stock_cost_cents, stock_value_cents')
  .in(
    'sku',
    plan.map(({ p }) => p.sku)
  )
console.log('\nNo Supabase agora:')
for (const r of list ?? []) {
  console.log(
    `  ${r.sku} — ${r.name}: ${r.total_quantity} un · custo ${brl(r.stock_cost_cents ?? 0)} · venda ${brl(r.stock_value_cents)}`
  )
}
console.log(`\n${imported} peça(s) importada(s).`)
await sb.auth.signOut()
