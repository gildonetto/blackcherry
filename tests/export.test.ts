import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  csvMoney,
  excelSerial,
  fileBase,
  makeSheet,
  safeText,
  toCSV,
  toXLSX,
  type Column
} from '../src/shared/export'
import {
  customersSheets,
  financeSheets,
  groupStock,
  performanceSheets,
  performanceStatus,
  salesSheets,
  stockSheet,
  type CustomerReportRow,
  type PerformanceRow,
  type SaleLine,
  type SalesReport
} from '../src/shared/reports'
import type { FinanceSummary } from '../src/shared/dashboard'

type Row = { name: string; when: string | null; qty: number; cents: number }
const cols: Column<Row>[] = [
  { label: 'Peça', type: 'text', value: (r) => r.name },
  { label: 'Data', type: 'date', value: (r) => r.when },
  { label: 'Qtd', type: 'int', value: (r) => r.qty, total: true },
  { label: 'Valor', type: 'money', value: (r) => r.cents, total: true }
]
const ATTACKS = ['=HYPERLINK("http://x","clique")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']

async function readBack(buf: ArrayBuffer) {
  return XLSX.read(new Uint8Array(buf), { type: 'array', cellNF: true })
}

describe('proteção contra fórmula no CSV e no Excel', () => {
  it('texto que começa com = + - @ tab ou quebra de linha ganha apóstrofo', () => {
    for (const t of ATTACKS) expect(safeText(t)).toBe(`'${t}`)
    expect(safeText('Legging Aurora')).toBe('Legging Aurora')
    expect(safeText('Top 2=1')).toBe('Top 2=1') // "=" no meio não é fórmula
    expect(safeText('')).toBe('')
  })

  it('CSV: textos perigosos escapados; números negativos continuam números', () => {
    const sheet = makeSheet(
      'X',
      cols,
      ATTACKS.map((name) => ({ name, when: null, qty: -1, cents: -11990 }))
    )
    const lines = toCSV(sheet).replace('﻿', '').split('\r\n')
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"",""clique"")";;-1;-119,90`)
    expect(lines[2].startsWith("'+1+1;")).toBe(true)
    expect(lines[3].startsWith("'-2+3;")).toBe(true)
    expect(lines[4].startsWith("'@SUM(A1);")).toBe(true)
    expect(lines[5].startsWith("'\t=1;")).toBe(true)
    expect(lines[6].startsWith(`"'\r=1";`)).toBe(true)
    // Nenhuma célula de texto começa com caractere de fórmula.
    for (const l of lines.slice(1, -1)) expect(l.replace(/^"/, '')).toMatch(/^'/)
  })

  it('Excel: textos perigosos viram texto com apóstrofo, nunca fórmula', async () => {
    const sheet = makeSheet(
      'X',
      cols,
      ATTACKS.map((name) => ({ name, when: null, qty: 1, cents: 100 }))
    )
    const wb = await readBack(await toXLSX([sheet]))
    const ws = wb.Sheets.X
    ATTACKS.forEach((t, i) => {
      const cell = ws[`A${i + 2}`]
      expect(cell.t).toBe('s')
      expect(cell.v).toBe(`'${t}`)
      expect(cell.f).toBeUndefined()
    })
    // Nenhuma célula do arquivo tem fórmula.
    expect(Object.values(ws).some((c) => typeof c === 'object' && c && 'f' in c)).toBe(false)
  })
})

describe('CSV no formato do Excel brasileiro', () => {
  it('BOM, ponto e vírgula, vírgula nos centavos, datas dd/mm/aaaa e CRLF', () => {
    const csv = toCSV(
      makeSheet('Vendas', cols, [
        { name: 'Legging; Preta "nova"', when: '2026-11-05', qty: 2, cents: 123456 },
        { name: 'Top', when: null, qty: 0, cents: 5 }
      ])
    )
    expect(csv.startsWith('﻿Peça;Data;Qtd;Valor\r\n')).toBe(true)
    expect(csv).toContain('"Legging; Preta ""nova""";05/11/2026;2;1234,56\r\n')
    expect(csv).toContain('Top;;0;0,05\r\n')
    expect(csv.endsWith('\r\n')).toBe(true)
  })

  it('dinheiro em centavos vira texto sem erro de arredondamento', () => {
    expect(csvMoney(12990)).toBe('129,90')
    expect(csvMoney(-5)).toBe('-0,05')
    expect(csvMoney(0)).toBe('0,00')
    expect(csvMoney(100000000)).toBe('1000000,00')
  })

  it('nome de arquivo com o período', () => {
    expect(fileBase('vendas', '2026-11-01', '2026-11-30')).toBe('vendas_2026-11-01_a_2026-11-30')
    expect(fileBase('vendas', '2026-11-05', '2026-11-05')).toBe('vendas_2026-11-05')
    expect(fileBase('estoque')).toBe('estoque')
  })
})

describe('Excel (.xlsx)', () => {
  it('números como números (dá para somar), datas como datas e linha de total', async () => {
    const sheet = makeSheet('Vendas', cols, [
      { name: 'Legging', when: '2026-11-05', qty: 2, cents: 25980 },
      { name: 'Top', when: '2026-11-06', qty: 1, cents: 5990 }
    ])
    const wb = await readBack(await toXLSX([sheet]))
    const ws = wb.Sheets.Vendas
    expect(ws.A1.v).toBe('Peça')
    expect(ws.D2).toMatchObject({ t: 'n', v: 259.8 })
    expect(ws.D2.z).toContain('R$')
    expect(ws.B2).toMatchObject({ t: 'n', v: excelSerial('2026-11-05'), z: 'dd/mm/yyyy' })
    expect(ws.A4.v).toBe('Total')
    expect(ws.C4.v).toBe(3)
    expect(ws.D4.v).toBeCloseTo(319.7)
    expect(ws['!autofilter']).toEqual({ ref: 'A1:D3' })
  })

  it('data do Excel sem depender do fuso do computador', () => {
    expect(excelSerial('1900-03-01')).toBe(61)
    expect(excelSerial('2026-11-05T12:00') % 1).toBeCloseTo(0.5)
  })

  it('várias abas, com nomes que o Excel aceita', async () => {
    const a = makeSheet('Lucro x caixa', cols, [])
    const b = makeSheet('Um nome de aba muito comprido demais: [teste]', cols, [])
    const wb = await readBack(await toXLSX([a, b]))
    expect(wb.SheetNames).toEqual(['Lucro x caixa', 'Um nome de aba muito comprido d'])
  })
})

describe('relatórios', () => {
  const line = (over: Partial<SaleLine> = {}): SaleLine => ({
    kind: 'venda',
    day: '2026-11-05',
    saleNumber: 12,
    returnNumber: null,
    channel: 'instagram',
    paymentMethod: 'credito',
    installments: 3,
    userName: 'Júlia',
    customerName: '=cmd|calc',
    productName: 'Legging Aurora',
    category: 'Legging',
    sku: 'BC0001-PRETO-M',
    color: 'Preto',
    size: 'M',
    quantity: 1,
    unitPriceCents: 12990,
    grossCents: 12990,
    discountCents: 990,
    netCents: 12000,
    unitCostCents: 4500,
    costCents: 4500,
    profitCents: 7500,
    ...over
  })

  it('vendas: coluna Canal, rótulos em português e cliente protegido', () => {
    const r: SalesReport = { items: [line()], sales: [], returns: [] }
    const [items, sales, returns] = salesSheets(r)
    expect([items.name, sales.name, returns.name]).toEqual([
      'Peças vendidas',
      'Vendas',
      'Trocas e devoluções'
    ])
    const csv = toCSV(items).split('\r\n')
    const header = csv[0].replace('﻿', '').split(';')
    const row = csv[1].split(';')
    expect(row[header.indexOf('Canal')]).toBe('Instagram')
    expect(row[header.indexOf('Pagamento')]).toBe('Cartão de crédito')
    expect(row[header.indexOf('Cliente')]).toBe("'=cmd|calc")
    expect(row[header.indexOf('Valor da venda')]).toBe('120,00')
  })

  it('estoque: valores a custo e a preço por linha', () => {
    const sh = stockSheet([
      {
        productName: 'Top',
        productSku: 'BC0002',
        category: null,
        brand: 'Black Cherry',
        color: 'Branco',
        size: 'U',
        sku: 'BC0002-BRANCO-U',
        barcode: '2000000000015',
        quantity: 3,
        unitCostCents: null,
        priceCents: 5000
      }
    ])
    const at = (label: string) => sh.rows[0][sh.columns.findIndex((c) => c.label === label)]
    expect(at('Valor a custo')).toBe(0)
    expect(at('Valor de venda')).toBe(15000)
    expect(at('Código de barras')).toBe('2000000000015') // texto: não perde zeros nem vira 2E+12
  })

  it('desempenho: situação de cada peça e aba só com as paradas', () => {
    const base: PerformanceRow = {
      productName: 'A',
      sku: 'BC0001',
      category: null,
      archived: false,
      stock: 3,
      pieces: 2,
      revenueCents: 1000,
      costCents: 400,
      lastSoldOn: '2026-11-01',
      idleDays: 4,
      stale: false
    }
    expect(performanceStatus(base)).toBe('Vendeu no período')
    expect(performanceStatus({ ...base, pieces: 0 })).toBe('Sem venda no período')
    expect(performanceStatus({ ...base, stock: 0 })).toBe('Esgotada')
    expect(performanceStatus({ ...base, stale: true })).toBe('Parada')
    const [all, stale] = performanceSheets([
      base,
      { ...base, productName: 'B', stale: true, idleDays: 70 },
      { ...base, productName: 'C', stale: true, idleDays: 90 }
    ])
    expect(all.rows).toHaveLength(3)
    expect(stale.rows.map((r) => r[0])).toEqual(['C', 'B'])
  })

  it('financeiro: as linhas do resultado somam o lucro do período', () => {
    const s = {
      grossCents: 51960,
      discountCents: 2000,
      returnedCents: 11990,
      netRevenueCents: 37970,
      cogsCents: 13500,
      grossProfitCents: 24470,
      feeCents: 453,
      lossCents: 9000,
      expenseCents: 5000,
      netProfitCents: 10017,
      receivedCents: 37970,
      refundCents: 0,
      purchaseCents: 36000,
      purchasePieces: 8
    } as FinanceSummary
    const [result, cash, expenses] = financeSheets(s, [])
    const v = (label: string) => result.rows.find((r) => r[0] === label)?.[1] as number
    const parts = result.rows
      .filter((r) => !['Faturamento', 'Lucro bruto', 'Lucro do período'].includes(r[0] as string))
      .reduce((a, r) => a + (r[1] as number), 0)
    expect(parts).toBe(v('Lucro do período'))
    expect(cash.rows.at(-1)).toEqual(['Saldo de caixa estimado', 37970 - 453 - 5000 - 36000])
    expect(expenses.rows).toEqual([])
  })
  it('PDF do estoque: agrupado por peça, com totais e aviso de custo faltando', () => {
    const row = (productSku: string, quantity: number, unitCostCents: number | null) => ({
      productName: productSku === 'BC0001' ? 'Legging' : 'Top',
      productSku,
      category: null,
      brand: 'Black Cherry',
      color: 'Preto',
      size: `T${quantity}`,
      sku: `${productSku}-${quantity}`,
      barcode: '2000000000015',
      quantity,
      unitCostCents,
      priceCents: 1000
    })
    const g = groupStock([row('BC0001', 2, 400), row('BC0001', 0, 400), row('BC0002', 3, null)])
    expect(g.groups.map((x) => [x.sku, x.rows.length, x.pieces, x.costCents])).toEqual([
      ['BC0001', 2, 2, 800],
      ['BC0002', 1, 3, 0]
    ])
    expect([g.pieces, g.costCents, g.valueCents, g.withoutCost]).toEqual([5, 800, 5000, 1])
  })
})

describe('relatório de clientes (etapa 8)', () => {
  const base: CustomerReportRow = {
    name: 'Ana Souza',
    whatsapp: '11987654321',
    birthDay: 10,
    birthMonth: 12,
    birthYear: 1990,
    instagram: 'ana.souza',
    acceptsMarketing: true,
    notes: null,
    createdOn: '2026-11-01',
    firstPurchase: '2026-11-01',
    lastPurchase: '2026-11-20',
    purchases: 1,
    revenueCents: 12990,
    abc: 'A',
    purchasesAll: 2,
    totalCents: 25000
  }
  const col = (sheet: { columns: { label: string }[] }, label: string): number =>
    sheet.columns.findIndex((c) => c.label === label)

  it('uma linha por cliente, com contato formatado, idade e dias sem comprar', () => {
    const [all] = customersSheets([base], '2026-11-29')
    const row = all.rows[0]
    expect(row[col(all, 'WhatsApp')]).toBe('(11) 98765-4321')
    expect(row[col(all, 'Aceita novidades')]).toBe('Sim')
    expect(row[col(all, 'Aniversário')]).toBe('10/12/1990')
    // Ainda não fez aniversário em 2026.
    expect(row[col(all, 'Idade')]).toBe(35)
    expect(row[col(all, 'Faixa etária')]).toBe('35 a 44')
    expect(row[col(all, 'Ticket médio')]).toBe(12500)
    expect(row[col(all, 'Dias sem comprar')]).toBe(9)
  })

  it('sem compra e sem aniversário: campos vazios; aba de aniversários em ordem de data', () => {
    const rows: CustomerReportRow[] = [
      base,
      { ...base, name: 'Bia', birthDay: 3, birthMonth: 2, birthYear: null },
      {
        ...base,
        name: 'Cris',
        birthDay: null,
        birthMonth: null,
        birthYear: null,
        acceptsMarketing: false,
        firstPurchase: null,
        lastPurchase: null,
        purchases: 0,
        revenueCents: 0,
        abc: null,
        purchasesAll: 0,
        totalCents: 0
      }
    ]
    const [all, birthdays] = customersSheets(rows, '2026-11-29')
    const cris = all.rows[2]
    expect(cris[col(all, 'Aniversário')]).toBeNull()
    expect(cris[col(all, 'Faixa etária')]).toBe('Sem ano informado')
    expect(cris[col(all, 'Ticket médio')]).toBeNull()
    expect(cris[col(all, 'Dias sem comprar')]).toBeNull()
    expect(cris[col(all, 'Aceita novidades')]).toBe('Não')
    expect(birthdays.rows.map((r) => r[0])).toEqual(['Bia', 'Ana Souza'])
  })

  it('o CSV sai com os dados da primeira aba', () => {
    const csv = toCSV(customersSheets([base], '2026-11-29')[0])
    expect(csv).toContain('Ana Souza;(11) 98765-4321;Sim;10/12/1990;35')
  })
})
