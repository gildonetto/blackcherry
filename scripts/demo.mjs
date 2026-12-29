// npm run demo — abre o app com dados inventados, na memória. Nada vai para a nuvem;
// ao fechar (Ctrl+C), tudo some. Bom para treinar a vendedora e testar sem medo.
import { startDemo } from './demo/servidor.mjs'
import { LOGINS } from './demo/dados.mjs'

const { url } = await startDemo()
console.log(`
  Black Cherry — demonstração (dados inventados, nada é gravado de verdade)

  Abra:       ${url}
  Dona:       ${LOGINS.dona.email}  ·  ${LOGINS.dona.password}
  Vendedora:  ${LOGINS.vendedora.email}  ·  ${LOGINS.vendedora.password}

  Para fechar: Ctrl+C
`)
