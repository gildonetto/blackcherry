// npm run test:telas — abre o site compilado no Chrome (sem janela), ligado à demonstração,
// e confere as telas e os fluxos principais. Nada vai para a nuvem.
//   -- --out pasta   também salva uma foto de cada tela
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { startDemo } from './demo/servidor.mjs'
import { LOGINS } from './demo/dados.mjs'
import { fluxos, login } from './demo/fluxos.mjs'

const i = process.argv.indexOf('--out')
const out = i > 0 ? resolve(process.argv[i + 1]) : null
if (out) mkdirSync(out, { recursive: true })

const SIZES = { pc: { width: 1440, height: 900 }, celular: { width: 390, height: 844 } }
const COMMON = ['/', '/vender', '/vendas?p=30dias', '/troca', '/pecas', '/movimentacoes?p=30dias']
const ROUTES = {
  vendedora: [...COMMON, '/conta'],
  dona: [
    ...COMMON,
    '/pecas/:peca',
    '/pecas/:peca/editar',
    '/vendas/:venda',
    '/troca/1',
    '/cadastrar',
    '/financeiro',
    '/clientes',
    '/clientes/:cliente',
    '/relatorios',
    '/configuracoes',
    '/imprimir/financeiro',
    '/imprimir/estoque',
    '/imprimir/contagem'
  ]
}

const problems = []
let passed = 0
async function step(name, fn) {
  const start = Date.now()
  try {
    await fn()
    passed++
    if (process.argv.includes('--tempos')) console.log(`${Date.now() - start} ms  ${name}`)
  } catch (e) {
    problems.push(`✗ ${name}\n    ${String(e.message).split('\n').slice(0, 4).join('\n    ')}`)
  }
}

const demo = await startDemo({ port: 5181, built: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const one = async (sql) => (await demo.db.query(sql)).rows[0].id
const ids = {
  ':peca': await one("select id from public.products where sku = 'BC0001'"),
  ':venda': await one('select id from public.sales order by number limit 1'),
  ':cliente': await one("select id from public.customers where name = 'Ana Souza'")
}

/** Página nova já com login; erros do navegador viram falha do passo atual. */
async function open(role, size = SIZES.pc) {
  const context = await browser.newContext({ viewport: size, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(`erro na página: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  if (role) {
    await page.goto(demo.url)
    await page.getByLabel('E-mail').fill(LOGINS[role].email)
    await page.getByLabel('Senha', { exact: true }).fill(LOGINS[role].password)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await page.locator('.sidebar').waitFor()
  }
  const go = async (route) => {
    await page.goto(`${demo.url}#${route.replace(/:\w+/, (k) => ids[k] ?? k)}`)
    await page.locator('h1').first().waitFor()
    await page.waitForLoadState('networkidle')
  }
  const noErrors = () => {
    const found = errors.splice(0)
    if (found.length) throw new Error(found.join('\n'))
  }
  return { page, go, errors, noErrors, close: () => context.close() }
}

async function visit(role, sizeName) {
  const s = await open(role, SIZES[sizeName])
  for (const route of ROUTES[role]) {
    await step(`${role} · ${sizeName} · ${route}`, async () => {
      await s.go(route)
      s.noErrors()
      const wide = await s.page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
      if (wide > 1) throw new Error(`a tela passa ${wide}px da largura`)
      if (out) {
        const file = `${role}_${sizeName}_${route.replace(/\?.*/, '').replace(/[^\w]+/g, '-')}.png`
        await s.page.waitForTimeout(400) // espera a tela terminar de aparecer
        await s.page.screenshot({ path: join(out, file) })
      }
    })
  }
  await s.close()
}

try {
  // As voltas e o login só leem: andam junto com os fluxos, que gravam (um depois do outro).
  await Promise.all([
    ...Object.keys(ROUTES).flatMap((role) => Object.keys(SIZES).map((size) => visit(role, size))),
    login({ open, step, demo }),
    fluxos({ open, step, demo, sizes: SIZES })
  ])
} finally {
  await browser.close()
  await demo.close()
}
console.log(problems.length ? problems.join('\n') : 'Nenhum problema.')
console.log(`${passed} verificações certas, ${problems.length} com problema.`)
process.exit(problems.length ? 1 : 0)
