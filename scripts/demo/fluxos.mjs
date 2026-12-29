// Fluxos de uso real no navegador: vender, corrigir, trocar, cadastrar, contar estoque,
// cuidar das clientes e o que acontece quando a internet cai. Confere na tela e no banco.
import { readFileSync, statSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { restoreSql } from '../restaurar.mjs'
import { LOGINS } from './dados.mjs'

const execFileAsync = promisify(execFile)
const FIXTURES = resolve(import.meta.dirname, '..', '..', 'tests', 'fixtures')

function equal(got, want, what) {
  if (got !== want) throw new Error(`${what}: esperado ${want}, veio ${got}`)
}

const button = (page, name, options = {}) => page.getByRole('button', { name, ...options })

/** Entrar, errar a senha e ficar sem internet. Só leitura: pode andar junto com o resto. */
export const login = ({ open, step, demo }) =>
  Promise.all([
    step('login · senha errada explica e não entra; "Mostrar" revela a senha', async () => {
      const s = await open(null)
      await s.page.goto(demo.url)
      await s.page.getByLabel('E-mail').fill(LOGINS.dona.email)
      const password = s.page.getByLabel('Senha', { exact: true })
      await password.fill('senha-errada')
      await button(s.page, 'Mostrar o que foi digitado').click()
      equal(await password.getAttribute('type'), 'text', 'campo de senha revelado')
      await button(s.page, 'Entrar').click()
      await s.page.getByRole('alert').waitFor()
      equal(await s.page.locator('.sidebar').count(), 0, 'menus na tela')
      await s.close()
    }),
    step('login · sem internet: avisa, mantém o login e volta sozinho ao tentar', async () => {
      const s = await open('dona')
      const down = (route) => route.abort()
      await s.page.route(/\/(rest|auth)\/v1\//, down)
      await s.page.reload()
      await s.page.getByRole('heading', { name: 'Não foi possível abrir' }).waitFor()
      await s.page.unroute(/\/(rest|auth)\/v1\//, down)
      await button(s.page, 'Tentar de novo').click()
      await s.page.locator('.sidebar').waitFor()
      // Sair também precisa funcionar sem internet.
      await s.page.route(/\/(rest|auth)\/v1\//, down)
      await button(s.page, 'Sair').click()
      await button(s.page, 'Entrar').waitFor()
      await s.close()
    }),
    step(
      'login · aparelho desconectado: avisa na hora e entra quando a internet volta',
      async () => {
        const s = await open('dona')
        await s.page.addInitScript(() => {
          const connected = () => sessionStorage.getItem('desconectado') !== '1'
          Object.defineProperty(navigator, 'onLine', { get: connected })
        })
        await s.page.evaluate(() => sessionStorage.setItem('desconectado', '1'))
        await s.page.reload()
        await s.page.getByText('Sem conexão com a internet').waitFor({ timeout: 3000 })
        await s.page.evaluate(() => {
          sessionStorage.removeItem('desconectado')
          window.dispatchEvent(new Event('online'))
        })
        await s.page.locator('.sidebar').waitFor()
        s.noErrors()
        await s.close()
      }
    ),
    step('busca · corrigir uma letra no meio não embaralha; filtros continuam juntos', async () => {
      const s = await open('dona')
      for (const [route, label] of [
        ['/pecas', 'Buscar peças'],
        ['/movimentacoes', 'Buscar movimentações']
      ]) {
        await s.go(route)
        const field = s.page.getByLabel(label)
        await field.pressSequentially('lng preta')
        for (let i = 0; i < 8; i++) await field.press('ArrowLeft')
        await field.pressSequentially('eggi')
        equal(await field.inputValue(), 'legging preta', label)
      }
      await s.page.getByLabel('Tipo').selectOption('venda')
      await button(s.page, 'Este mês').click()
      await s.page.waitForURL(/p=mes/)
      equal(await s.page.getByLabel('Buscar movimentações').inputValue(), 'legging preta', 'busca')
      equal(await s.page.getByLabel('Tipo').inputValue(), 'venda', 'tipo')
      // "Limpar" vem de fora do campo: ele precisa acompanhar.
      await s.go('/pecas')
      const pieces = s.page.getByLabel('Buscar peças')
      await pieces.pressSequentially('zzz')
      await button(s.page, /^Limpar/)
        .last()
        .click()
      await s.page.waitForFunction((el) => el.value === '', await pieces.elementHandle())
      s.noErrors()
      await s.close()
    }),
    step('carregamento · cada parte que falha oferece "Tentar de novo" e volta', async () => {
      const s = await open('dona')
      const sale = (
        await demo.db.query("select number from public.sales where status = 'concluida' limit 1")
      ).rows[0].number
      const fail = (route) =>
        route.fulfill({ status: 500, json: { code: 'XX000', message: 'falha de teste' } })
      for (const [route, request, prepare] of [
        ['/configuracoes', /rest\/v1\/settings/],
        ['/configuracoes', /rest\/v1\/categories/],
        ['/configuracoes', /rest\/v1\/payment_fees/],
        ['/configuracoes', /rest\/v1\/profiles\?.*order=name/],
        ['/financeiro', /rest\/v1\/expenses/],
        ['/cadastrar', /rest\/v1\/categories/],
        [`/troca/${sale}`, /rest\/v1\/products/],
        ['/movimentacoes', /rest\/v1\/products/, 'Lançar entrada']
      ]) {
        await s.go('/vendas') // sai da tela: abrir a mesma de novo não recarrega nada
        await s.page.route(request, fail)
        await s.go(route)
        if (prepare) await button(s.page, new RegExp(prepare)).click()
        const retry = button(s.page, 'Tentar de novo')
        await retry
          .first()
          .waitFor()
          .catch(() => {
            throw new Error(`${route} (${request.source}): faltou "Tentar de novo"`)
          })
        await s.page.unroute(request, fail)
        await Promise.all([
          s.page.waitForResponse((r) => request.test(r.url()) && r.ok()),
          retry.first().click()
        ])
        await retry.first().waitFor({ state: 'detached' })
      }
      await s.close()
    })
  ])

export async function fluxos({ open, step, demo, sizes }) {
  const value = async (sql, args = []) => Object.values((await demo.db.query(sql, args)).rows[0])[0]
  const count = (table) => value(`select count(*)::int from public.${table}`)
  const stock = (sku) => value('select quantity from public.product_variants where sku = $1', [sku])
  /** Quantidades conferidas com a soma das movimentações: a regra mais importante do banco. */
  const stockMatches = async () =>
    equal(
      await value(`select count(*)::int from public.product_variants v
        where v.quantity <> (select coalesce(sum(m.quantity), 0) from public.stock_movements m where m.variant_id = v.id)`),
      0,
      'combinações com estoque diferente das movimentações'
    )

  /** Escolhe a peça na busca; `size` é o rótulo do botão, ex.: "Preto, tamanho M". */
  async function choose(page, query, size) {
    await page.getByLabel('Buscar peça').fill(query)
    await page.locator('.sell-item__head').first().click()
    await button(page, new RegExp(`^${size}:`)).click()
  }

  /** Pelo botão do menu, como no dia a dia: também abre venda nova depois de uma registrada. */
  const openSale = async (page) => {
    await page.locator('.sidebar__cta .btn').click()
    await page.getByLabel('Buscar peça').waitFor()
  }

  const dona = await open('dona')
  const vendedora = await open('vendedora', sizes.celular)

  // ─── Vender ────────────────────────────────────────────────────────────────
  await step(
    'venda · vendedora no celular; dois toques em confirmar viram uma venda só',
    async () => {
      const { page, go, noErrors } = vendedora
      const before = [await count('sales'), await stock('BC0004-ROSA-M')]
      await go('/vender')
      await choose(page, 'top alça m', 'Rosa, tamanho M')
      await button(page, 'Ver venda').click()
      await button(page, 'Pix').click()
      await button(page, 'Confirmar venda').dblclick()
      await page.getByRole('heading', { name: /^Venda nº \d+ registrada$/ }).waitFor()
      equal(await count('sales'), before[0] + 1, 'vendas')
      equal(await stock('BC0004-ROSA-M'), before[1] - 1, 'estoque da peça')
      await page.getByRole('link', { name: 'Ver ou corrigir esta venda' }).click()
      await page.getByText('Top Alça Fina').waitFor()
      noErrors()
    }
  )

  await step('venda · internet cai depois de gravar: tentar de novo não duplica', async () => {
    const { page, errors } = vendedora
    const before = [await count('sales'), await stock('BC0010-PRETO-G')]
    await openSale(page)
    await choose(page, 'regata g', 'Preto, tamanho G')
    await button(page, 'Ver venda').click()
    await button(page, 'Pix').click()
    // O banco grava, mas a resposta se perde no caminho.
    await page.route(
      '**/rpc/register_sale',
      async (route) => {
        await route.fetch()
        await route.abort()
      },
      { times: 1 }
    )
    await button(page, 'Confirmar venda').click()
    await page.getByRole('alert').waitFor()
    await button(page, 'Confirmar venda').click()
    await page.getByRole('heading', { name: /registrada$/ }).waitFor()
    equal(await count('sales'), before[0] + 1, 'vendas')
    equal(await stock('BC0010-PRETO-G'), before[1] - 1, 'estoque da peça')
    errors.length = 0
  })

  let saleId = ''
  await step('venda · dona com cliente e desconto, depois "Corrigir venda"', async () => {
    const { page, go, noErrors } = dona
    const before = await stock('BC0001-PRETO-M')
    await go('/vender')
    await choose(page, 'aurora preto m', 'Preto, tamanho M')
    await page.getByLabel('Desconto em reais').fill('1000')
    await button(page, 'Pix').click()
    await page.getByLabel('Buscar cliente por nome ou WhatsApp').fill('ana sou')
    await button(page, /Ana Souza/).click()
    await button(page, 'Confirmar venda').click()
    await page.getByText('R$ 119,90').first().waitFor()
    await page.getByRole('link', { name: 'Ver ou corrigir esta venda' }).click()
    await button(page, 'Corrigir venda').click()
    await button(page, 'Cancelar e refazer').click()
    await page.getByRole('heading', { name: 'Registrar venda' }).waitFor()
    await page.getByText('Ana Souza').waitFor() // a cliente continua na venda refeita
    await button(page, 'Confirmar venda').click()
    await page.getByRole('heading', { name: /registrada$/ }).waitFor()
    equal(await stock('BC0001-PRETO-M'), before - 1, 'estoque depois de corrigir')
    saleId = await value('select id from public.sales order by number desc limit 1')
    noErrors()
  })

  await step('venda · peça que acabou em outro aparelho: explica e não vende', async () => {
    const { page, go, errors } = dona
    await openSale(page) // a tela ainda mostra a venda anterior registrada
    await choose(page, 'jaqueta gg', 'Preto, tamanho GG')
    const left = await stock('BC0011-PRETO-GG')
    const reserved = `update public.product_variants set quantity = $1 where sku = 'BC0011-PRETO-GG'`
    await demo.db.exec('alter table public.product_variants disable trigger user')
    await demo.db.query(reserved, [0])
    const before = await count('sales')
    await button(page, 'Pix').click()
    await button(page, 'Confirmar venda').click()
    await page.getByRole('alert').first().waitFor()
    equal(await count('sales'), before, 'vendas')
    await demo.db.query(reserved, [left])
    await demo.db.exec('alter table public.product_variants enable trigger user')
    errors.length = 0
    await go('/')
    await go('/vender')
    if (await button(page, 'Limpar').count()) {
      await button(page, 'Limpar').click()
      await button(page, 'Limpar venda').click()
    }
  })

  await step('troca · devolve uma peça, leva outra mais cara e paga a diferença', async () => {
    const { page, go, noErrors } = dona
    const number = await value('select number from public.sales where id = $1', [saleId])
    const before = [await stock('BC0001-PRETO-M'), await stock('BC0002-ROSA-M')]
    await go(`/troca/${number}`)
    await page
      .getByRole('group', { name: /^Quantas Legging Aurora/ })
      .getByLabel('Aumentar')
      .click()
    await choose(page, 'empina m', 'Rosa, tamanho M')
    await page.getByText('A cliente paga').waitFor()
    await button(page, 'Pix').click()
    await button(page, 'Confirmar troca').click()
    await page.getByRole('heading', { name: /^Troca nº \d+ registrada$/ }).waitFor()
    equal(await stock('BC0001-PRETO-M'), before[0] + 1, 'peça que voltou')
    equal(await stock('BC0002-ROSA-M'), before[1] - 1, 'peça que saiu')
    noErrors()
  })

  await step('venda · cancelar pede motivo e devolve a peça ao estoque', async () => {
    const { page, go, noErrors } = dona
    const { rows } = await demo.db.query(`select s.id, v.sku, v.quantity
      from public.sales s join public.sale_items i on i.sale_id = s.id
      join public.product_variants v on v.id = i.variant_id
      where s.status = 'concluida' and s.id <> '${saleId}'
        and not exists (select 1 from public.sale_returns r where s.id in (r.sale_id, r.new_sale_id))
      order by s.number desc limit 1`)
    await go(`/vendas/${rows[0].id}`)
    await button(page, 'Cancelar venda').click()
    await button(page, 'Cancelar venda').click()
    await page.getByText('Escreva o motivo do cancelamento.').waitFor()
    await page.getByLabel('Motivo do cancelamento').fill('Teste da demonstração')
    await button(page, 'Cancelar venda').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar venda' }).click()
    await page.getByText('Cancelada: Teste da demonstração').waitFor()
    equal(await stock(rows[0].sku), rows[0].quantity + 1, 'estoque da peça')
    noErrors()
  })

  // ─── Peças ─────────────────────────────────────────────────────────────────
  await step('peça · cadastrar com foto girada e foto de iPhone', async () => {
    const { page, go, noErrors } = dona
    await go('/cadastrar')
    await page
      .locator('input[type=file]')
      .setInputFiles([join(FIXTURES, 'celular-girada.jpg'), join(FIXTURES, 'iphone.heic')])
    await page.getByLabel('Nome da peça').fill('Saia Teste')
    await page.getByLabel('Custo da peça').fill('3000')
    await page.getByLabel('Preço de venda').fill('8990')
    await page.getByLabel('Nome de outra cor').fill('Coral')
    await button(page, 'Adicionar cor').click()
    await page.getByLabel('Quantidade Coral tamanho M').fill('4')
    await page.getByAltText('Foto 2').waitFor({ timeout: 20000 })
    await button(page, 'Salvar peça').click()
    await page.getByRole('heading', { name: 'Saia Teste' }).waitFor()
    equal(
      await value(`select count(*)::int from public.product_photos f
        join public.products p on p.id = f.product_id where p.name = 'Saia Teste'`),
      2,
      'fotos gravadas'
    )
    noErrors()
  })

  await step('peça · venda feita durante a edição não é apagada ao salvar', async () => {
    const { page, go, noErrors } = dona
    const id = await value("select id from public.products where name = 'Saia Teste'")
    const sku = await value('select sku from public.product_variants where product_id = $1', [id])
    await go(`/pecas/${id}/editar`)
    const v = vendedora
    await openSale(v.page)
    await v.page.getByLabel('Buscar peça').fill('saia teste')
    await v.page.locator('.sell-item__head').first().click()
    const choice = button(v.page, /^Coral, tamanho M/)
    if (await choice.count()) await choice.click()
    await button(v.page, 'Ver venda').click()
    await button(v.page, 'Pix').click()
    await button(v.page, 'Confirmar venda').click()
    await v.page.getByRole('heading', { name: /registrada$/ }).waitFor()
    await page.getByLabel('Nome da peça').fill('Saia Teste Nova')
    await button(page, 'Salvar alterações').click()
    await page.getByRole('heading', { name: 'Saia Teste Nova' }).waitFor()
    equal(await stock(sku), 3, 'estoque (4 cadastradas, 1 vendida)')
    noErrors()
    v.noErrors()
  })

  await step(
    'peças · filtro "Sem categoria", busca por tamanho e o que está acabando',
    async () => {
      const { page, go, noErrors } = dona
      await go('/pecas')
      await page.getByLabel('Categoria').selectOption({ label: 'Sem categoria' })
      await page.getByText('Meia Cano Alto').waitFor()
      equal(await page.getByText('Legging Aurora').count(), 0, 'peças com categoria na lista')
      await go('/pecas?q=legging%20u')
      await page
        .getByText(/Nenhuma peça/)
        .first()
        .waitFor()
      noErrors()
    }
  )

  await step('peças · voltar da ficha mantém o ponto da lista', async () => {
    const { page, go, noErrors } = vendedora
    await go('/')
    await go('/pecas')
    const content = page.locator('#conteudo')
    // Só rola depois que as peças chegam: antes disso a tela é curta.
    await page.waitForFunction(() => {
      const el = document.querySelector('#conteudo')
      el.scrollTo({ top: 500, behavior: 'instant' })
      return el.scrollTop === 500
    })
    await page.waitForTimeout(100)
    // Clica numa peça que já está à vista, para o clique não rolar a lista.
    await page.evaluate(() => {
      const links = [...document.querySelectorAll('#conteudo a[href^="#/pecas/"]')]
      links.find((a) => a.getBoundingClientRect().top > 250).click()
    })
    await page.getByRole('heading', { name: 'Cores e tamanhos' }).waitFor()
    equal(await content.evaluate((el) => el.scrollTop), 0, 'topo da ficha')
    await page.goBack()
    await page.getByRole('heading', { name: 'Peças', exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('#conteudo').scrollTop === 500)
    noErrors()
  })

  // ─── Estoque ───────────────────────────────────────────────────────────────
  await step('estoque · perda exige motivo, muda o saldo e aparece na ficha da peça', async () => {
    const { page, go, noErrors } = dona
    const before = await stock('BC0003-LILAS-P')
    await go('/movimentacoes')
    await button(page, 'Lançar entrada, perda ou contagem').click()
    await choose(page, 'nadador p', 'Lilás, tamanho P')
    await button(page, /^Perda/).click()
    await page.getByLabel(/^Quantas/).fill('1')
    await button(page, 'Lançar', { exact: true }).click()
    await page.getByText('Escreva o motivo.').waitFor()
    await page.getByLabel(/^Motivo/).fill('peça manchada')
    await button(page, 'Lançar', { exact: true }).click()
    await page.getByText(/^Estoque de Top Nadador Fit/).waitFor()
    equal(await stock('BC0003-LILAS-P'), before - 1, 'estoque da peça')
    const id = await value("select id from public.products where sku = 'BC0003'")
    await go(`/pecas/${id}`)
    await page.getByRole('link', { name: 'Ver entradas e saídas desta peça' }).click()
    await page.getByText('peça manchada').waitFor()
    noErrors()
  })

  // ─── Clientes ──────────────────────────────────────────────────────────────
  await step('cliente · cadastrar pela tela, editar e apagar os dados', async () => {
    const { page, go, noErrors } = dona
    await go('/clientes')
    await button(page, 'Cadastrar cliente').click()
    await page.getByLabel('Nome', { exact: true }).fill('Zilda Teste')
    await page.getByLabel('WhatsApp com DDD').fill('(11) 90000-0099')
    await button(page, 'Cadastrar', { exact: true }).click()
    await page.getByRole('heading', { name: 'Zilda Teste' }).waitFor()
    await button(page, 'Editar').click()
    await page.getByLabel(/^Instagram/).fill('@zilda.teste')
    await button(page, 'Salvar').click()
    await page.getByRole('link', { name: '@zilda.teste' }).waitFor()
    await button(page, 'Apagar cliente').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Apagar cliente' }).click()
    await page.getByRole('heading', { name: 'Cliente apagada' }).waitFor()
    equal(
      await value("select count(*)::int from public.customers where name like 'Zilda%'"),
      0,
      'cadastros com o nome apagado'
    )
    noErrors()
  })

  // ─── Dinheiro e relatórios ─────────────────────────────────────────────────
  await step('financeiro · lançar despesa muda o resultado', async () => {
    const { page, go, noErrors } = dona
    const before = await count('expenses')
    await go('/financeiro')
    await button(page, /Lançar despesa/)
      .first()
      .click()
    await page.getByLabel('Descrição').fill('Conserto da vitrine')
    await page.getByRole('combobox', { name: 'Categoria', exact: true }).fill('Manutenção')
    await page.getByLabel('Valor', { exact: true }).fill('4500')
    await page.locator('.exp-form').getByRole('button', { name: 'Lançar despesa' }).click()
    await page.getByText('Conserto da vitrine').waitFor()
    equal(await count('expenses'), before + 1, 'despesas')
    noErrors()
  })

  await step('relatórios · baixar em Excel e em CSV', async () => {
    const { page, go, noErrors } = dona
    await go('/relatorios')
    for (const [kind, ext] of [
      ['Excel', '.xlsx'],
      ['CSV', '.csv']
    ]) {
      const [file] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        page
          .getByLabel(new RegExp(`^Baixar .* em ${kind}$`))
          .first()
          .click()
      ])
      if (!file.suggestedFilename().endsWith(ext)) throw new Error(file.suggestedFilename())
      if (statSync(await file.path()).size < 200) throw new Error(`${kind} vazio`)
    }
    noErrors()
  })

  await step('backup · baixa o arquivo com todos os dados', async () => {
    const { page, go, noErrors } = dona
    await go('/configuracoes')
    await page.getByText('Nenhum backup baixado neste aparelho.').waitFor()
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Baixar backup').click()
    ])
    const backup = JSON.parse(readFileSync(await file.path(), 'utf8'))
    equal(backup.tabelas.sales.length, await count('sales'), 'vendas no arquivo')
    restoreSql(backup) // o restaurador entende o arquivo que a tela baixou
    await page.getByText('Último backup neste aparelho: hoje.').waitFor()
    noErrors()
  })

  await step(
    'backup automático · liga, o script salva no Drive (de mentira) e desliga',
    async () => {
      const { page, go, noErrors } = dona
      await go('/configuracoes')
      await button(page, 'Ligar backup automático').click()
      const script = await page.getByLabel('Script do backup automático').inputValue()
      // Outro processo: no Google as chamadas são síncronas e travariam o servidor daqui.
      const run = async () => {
        const child = execFileAsync(process.execPath, [
          resolve(import.meta.dirname, 'google.mjs'),
          Buffer.from(script).toString('base64')
        ])
        return JSON.parse((await child).stdout)
      }
      const drive = await run()
      equal(drive.triggers.join(), 'fazerBackup', 'horário ligado')
      equal(drive.kept, 90, 'arquivos na pasta')
      equal(drive.stranger, true, 'arquivo alheio preservado')
      const backup = JSON.parse(drive.newest)
      equal(backup.tabelas.sales.length, await count('sales'), 'vendas no arquivo')
      restoreSql(backup)
      await page.reload()
      await page.getByText('Ligado. Último salvo no Drive em').waitFor()
      await button(page, 'Desligar backup automático').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Desligar' }).click()
      await button(page, 'Ligar backup automático').waitFor()
      const refused = await run().then(
        () => '',
        (e) => e.message
      )
      if (!refused.includes('Backup automático desligado'))
        throw new Error('script antigo funcionou')
      noErrors()
    }
  )

  // ─── O que a vendedora não vê ──────────────────────────────────────────────
  await step('vendedora · telas da dona fechadas e nenhum custo recebido', async () => {
    const { page, noErrors } = vendedora
    for (const route of ['financeiro', 'clientes', 'relatorios', 'configuracoes', 'cadastrar']) {
      await page.goto(`${demo.url}#/${route}`)
      await page.getByText('Só a dona acessa esta tela').waitFor()
    }
    const bodies = []
    page.on('response', async (r) => {
      if (r.url().includes('/rest/v1/')) bodies.push(await r.text().catch(() => ''))
    })
    const id = await value("select id from public.products where sku = 'BC0001'")
    for (const route of ['', 'pecas', `pecas/${id}`, 'vendas?p=30dias']) {
      await page.goto(`${demo.url}#/${route}`)
      await page.reload()
      await page.waitForLoadState('networkidle')
    }
    if (bodies.length === 0) throw new Error('nenhuma resposta conferida')
    if (bodies.some((b) => /"(cost_cents|stock_cost_cents|unit_cost_cents)":\s*\d/.test(b)))
      throw new Error('o banco mandou custo para a vendedora')
    noErrors()
  })

  await step('estoque · no fim de tudo, bate com a soma das movimentações', stockMatches)
  await Promise.all([dona.close(), vendedora.close()])
}
