// No Windows, se o terminal estiver em "c:\..." (minúsculo), o Vitest carrega o
// próprio módulo duas vezes ("c:" e "C:") e todos os testes falham com
// "failed to find the current suite". Normaliza a letra do drive e executa.
import { spawnSync } from 'node:child_process'

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase())
const r = spawnSync('npx', ['vitest', ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
  shell: true
})
process.exit(r.status ?? 1)
