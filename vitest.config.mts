import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// Relógio dos testes em UTC: pega qualquer conta que use o fuso do aparelho por engano.
process.env.TZ = 'UTC'

const resolveShared = { alias: { '@shared': resolve('src/shared') } }

export default defineConfig({
  test: {
    projects: [
      {
        resolve: resolveShared,
        test: { name: 'regras', include: ['tests/*.test.ts'], environment: 'node' }
      },
      {
        resolve: resolveShared,
        test: {
          name: 'banco',
          include: ['tests/pg/*.test.ts'],
          environment: 'node',
          globalSetup: ['tests/pg/globalSetup.ts'],
          // Ligar o Postgres embutido é a parte cara: cada processo liga uma vez e atende
          // vários arquivos. Poucos processos rendem mais que um por arquivo.
          isolate: false,
          maxWorkers: 4,
          sequence: { groupOrder: 1 },
          testTimeout: 20_000,
          hookTimeout: 20_000
        }
      }
    ]
  }
})
