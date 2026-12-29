// Sobe o app ligado ao Supabase de mentira (nada vai para a nuvem).
import { resolve } from 'node:path'
import { build, createServer, preview } from 'vite'
import { createDb, prepareTemplate } from '../../tests/pg/harness.ts'
import { createFakeSupabase } from './supabase.mjs'
import { seed } from './dados.mjs'

const root = resolve(import.meta.dirname, '..', '..')

/** `built`: serve o site compilado (como o publicado) em vez do modo de desenvolvimento. */
export async function startDemo({ port = 5180, built = false } = {}) {
  // Valem mais que o .env.local: a demonstração nunca fala com o banco de verdade.
  process.env.VITE_SUPABASE_URL = `http://localhost:${port}`
  process.env.VITE_SUPABASE_ANON_KEY = 'demonstracao'

  await prepareTemplate()
  const db = await createDb()
  const fake = await createFakeSupabase(db)
  await seed(db, fake)

  const configFile = resolve(root, 'vite.config.ts')
  const plugins = [
    {
      name: 'supabase-de-mentira',
      configureServer: (s) => void s.middlewares.use(fake.handle),
      configurePreviewServer: (s) => void s.middlewares.use(fake.handle)
    }
  ]
  let server
  if (built) {
    // O mesmo build que vai para o Cloudflare, numa pasta à parte (não mexe em dist/).
    const outDir = resolve(root, 'node_modules/.cache/bc-demo')
    const common = { configFile, logLevel: 'error', plugins }
    await build({ ...common, build: { outDir, reportCompressedSize: false } })
    server = await preview({
      ...common,
      build: { outDir },
      preview: { port, strictPort: true }
    })
  } else {
    server = await createServer({
      configFile,
      cacheDir: resolve(root, 'node_modules/.vite-demo'),
      logLevel: 'silent',
      server: { port, strictPort: true },
      plugins
    })
    await server.listen()
  }
  return {
    db,
    url: `http://localhost:${port}/`,
    close: async () => {
      await server.close()
      await db.close()
    }
  }
}
