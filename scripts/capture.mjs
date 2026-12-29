// Abre o app no Chrome (sem janela) para conferir telas e o processamento de fotos.
//
//   npm run capture -- --out pasta [--routes /,/configuracoes] [--sizes 1440x900,390x844]
//   npm run capture -- --fotos            (testa preparePhoto com tests/fixtures no navegador)
//
// Login automático (opcional): crie .env.test.local (fora do Git) com
//   BC_TEST_EMAIL=...   BC_TEST_PASSWORD=...
// Use uma conta de teste, nunca a senha da dona.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const flag = (name) => args.includes(`--${name}`)

function testEnv() {
  const file = join(root, '.env.test.local')
  if (!existsSync(file)) return {}
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]])
  )
}

const server = await createServer({
  configFile: join(root, 'vite.config.ts'),
  logLevel: 'error',
  // Porta própria: funciona mesmo com o npm run dev aberto.
  server: { port: 5199, strictPort: false }
})
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const problems = []
page.on('pageerror', (e) => problems.push(`erro na página: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`))

try {
  await page.goto(base)
  await page.waitForLoadState('networkidle')

  if (flag('fotos')) {
    const fixtures = ['celular-girada.jpg', 'grande.png', 'iphone.heic', 'nao-e-imagem.jpg']
    for (const name of fixtures) {
      const b64 = readFileSync(join(root, 'tests', 'fixtures', name)).toString('base64')
      const r = await page.evaluate(
        async ({ name, b64 }) => {
          const { preparePhoto } = await import('/src/lib/photos/prepare.ts')
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          const t = performance.now()
          try {
            const p = await preparePhoto(new File([bytes], name))
            const size = async (blob) => {
              const bm = await createImageBitmap(blob)
              return `${bm.width}×${bm.height} ${blob.type} ${Math.round(blob.size / 1024)}KB`
            }
            return `grande ${await size(p.large)} · miniatura ${await size(p.thumb)} · ${Math.round(performance.now() - t)}ms`
          } catch (e) {
            return `FALHOU: ${e.message}`
          }
        },
        { name, b64 }
      )
      console.log(`${name}: ${r}`)
    }
  } else {
    const env = testEnv()
    if (env.BC_TEST_EMAIL && env.BC_TEST_PASSWORD) {
      await page.fill('input[type=email]', env.BC_TEST_EMAIL)
      await page.fill('input[type=password]', env.BC_TEST_PASSWORD)
      await page.click('button[type=submit]')
      await page.waitForSelector('.sidebar', { timeout: 15000 })
    }
    const out = resolve(opt('out', join(root, 'capturas')))
    mkdirSync(out, { recursive: true })
    const routes = opt('routes', '/').split(',')
    const sizes = opt('sizes', '1440x900,390x844').split(',')
    for (const size of sizes) {
      const [width, height] = size.split('x').map(Number)
      await page.setViewportSize({ width, height })
      for (const route of routes) {
        await page.goto(`${base}#${route}`)
        await page.waitForLoadState('networkidle')
        await page.waitForTimeout(400)
        const file = join(out, `${size}_${route.replace(/[^\w]+/g, '-') || 'inicio'}.png`)
        await page.screenshot({ path: file, fullPage: flag('full') })
        console.log(file)
      }
    }
  }
} finally {
  if (problems.length) console.log(problems.join('\n'))
  await browser.close()
  await server.close()
}
