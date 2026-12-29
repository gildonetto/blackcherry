/**
 * Relatórios da dona (Etapas 7 e 8): o que vem do banco (report_*) e como vira planilha.
 * As regras de período e de valores ficam no banco (migração relatorios); aqui só
 * escolhemos colunas, nomes e rótulos. Testado em tests/reports.test.ts.
 */
import { PAYMENT_METHODS, MOVEMENT_TYPES, type MovementType, type PaymentMethod } from './domain'
import { SALE_CHANNELS, type SaleChannel } from './sale'
import { margin, type FinanceSummary } from './dashboard'
import type { Expense } from './finance'
import { makeSheet, type Column, type Sheet } from './export'
import {
  AGE_BANDS,
  ageBand,
  ageOn,
  birthdayLabel,
  formatWhatsapp,
  type AbcClass
} from './customers'

// ─── Dados (camelCase, como chegam pela api) ─────────────────────────────────

export type LineKind = 'venda' | 'troca' | 'devolucao'

/** Uma peça vendida (+) ou que voltou (−). Valores já com o desconto repartido. */
export interface SaleLine {
  kind: LineKind
  day: string
  saleNumber: number
  returnNumber: number | null
  channel: SaleChannel
  paymentMethod: PaymentMethod | null
  installments: number | null
  userName: string | null
  customerName: string | null
  productName: string
  category: string | null
  sku: string
  color: string
  size: string
  quantity: number
  unitPriceCents: number
  grossCents: number
  discountCents: number
  netCents: number
  unitCostCents: number | null
  costCents: number
  profitCents: number
}

export interface SaleRow {
  day: string
  number: number
  channel: SaleChannel
  paymentMethod: PaymentMethod
  installments: number
  userName: string | null
  customerName: string | null
  pieces: number
  subtotalCents: number
  discountCents: number
  creditCents: number
  totalCents: number
  feeCents: number
  costCents: number
  notes: string | null
}

export interface ReturnRow {
  day: string
  number: number
  kind: 'troca' | 'devolucao'
  saleNumber: number
  newSaleNumber: number | null
  userName: string | null
  pieces: number
  creditCents: number
  refundCents: number
  refundMethod: PaymentMethod | null
  costCents: number
  reason: string | null
}

export interface SalesReport {
  items: SaleLine[]
  sales: SaleRow[]
  returns: ReturnRow[]
}

export interface StockRow {
  productName: string
  productSku: string
  category: string | null
  brand: string
  color: string
  size: string
  sku: string
  barcode: string
  quantity: number
  unitCostCents: number | null
  priceCents: number
}

export interface MovementRow {
  /** "AAAA-MM-DDTHH:MM", já no horário de São Paulo. */
  at: string
  type: MovementType
  productName: string
  sku: string
  color: string
  size: string
  quantity: number
  balanceAfter: number
  reason: string | null
  saleNumber: number | null
  userName: string | null
  unitCostCents: number | null
}

export interface PerformanceRow {
  productName: string
  sku: string
  category: string | null
  archived: boolean
  stock: number
  pieces: number
  revenueCents: number
  costCents: number
  lastSoldOn: string | null
  idleDays: number
  stale: boolean
}

// ─── Rótulos ─────────────────────────────────────────────────────────────────

export const LINE_KIND: Record<LineKind, string> = {
  venda: 'Venda',
  troca: 'Troca (voltou)',
  devolucao: 'Devolução'
}

const pay = (m: PaymentMethod | null): string | null => (m ? PAYMENT_METHODS[m] : null)

export function performanceStatus(r: PerformanceRow): string {
  if (r.archived) return 'Arquivada'
  if (r.stale) return 'Parada'
  if (r.stock === 0) return 'Esgotada'
  return r.pieces > 0 ? 'Vendeu no período' : 'Sem venda no período'
}

// ─── Planilhas ───────────────────────────────────────────────────────────────

const saleLineColumns: Column<SaleLine>[] = [
  { label: 'Data', type: 'date', value: (r) => r.day },
  { label: 'Tipo', type: 'text', value: (r) => LINE_KIND[r.kind] },
  { label: 'Venda nº', type: 'int', value: (r) => r.saleNumber },
  { label: 'Troca/devolução nº', type: 'int', value: (r) => r.returnNumber },
  { label: 'Canal', type: 'text', value: (r) => SALE_CHANNELS[r.channel] },
  { label: 'Pagamento', type: 'text', value: (r) => pay(r.paymentMethod) },
  { label: 'Parcelas', type: 'int', value: (r) => r.installments },
  { label: 'Vendedora', type: 'text', value: (r) => r.userName },
  { label: 'Cliente', type: 'text', value: (r) => r.customerName },
  { label: 'Peça', type: 'text', value: (r) => r.productName },
  { label: 'Categoria', type: 'text', value: (r) => r.category },
  { label: 'Código', type: 'text', value: (r) => r.sku },
  { label: 'Cor', type: 'text', value: (r) => r.color },
  { label: 'Tamanho', type: 'text', value: (r) => r.size },
  { label: 'Quantidade', type: 'int', value: (r) => r.quantity, total: true },
  { label: 'Preço unitário', type: 'money', value: (r) => r.unitPriceCents },
  { label: 'Valor de etiqueta', type: 'money', value: (r) => r.grossCents, total: true },
  { label: 'Desconto', type: 'money', value: (r) => r.discountCents, total: true },
  { label: 'Valor da venda', type: 'money', value: (r) => r.netCents, total: true },
  { label: 'Custo unitário', type: 'money', value: (r) => r.unitCostCents },
  { label: 'Custo', type: 'money', value: (r) => r.costCents, total: true },
  { label: 'Lucro bruto', type: 'money', value: (r) => r.profitCents, total: true }
]

const saleRowColumns: Column<SaleRow>[] = [
  { label: 'Data', type: 'date', value: (r) => r.day },
  { label: 'Venda nº', type: 'int', value: (r) => r.number },
  { label: 'Canal', type: 'text', value: (r) => SALE_CHANNELS[r.channel] },
  { label: 'Pagamento', type: 'text', value: (r) => pay(r.paymentMethod) },
  { label: 'Parcelas', type: 'int', value: (r) => r.installments },
  { label: 'Vendedora', type: 'text', value: (r) => r.userName },
  { label: 'Cliente', type: 'text', value: (r) => r.customerName },
  { label: 'Peças', type: 'int', value: (r) => r.pieces, total: true },
  { label: 'Valor de etiqueta', type: 'money', value: (r) => r.subtotalCents, total: true },
  { label: 'Desconto', type: 'money', value: (r) => r.discountCents, total: true },
  {
    label: 'Valor da venda',
    type: 'money',
    value: (r) => r.subtotalCents - r.discountCents,
    total: true
  },
  { label: 'Crédito de troca usado', type: 'money', value: (r) => r.creditCents, total: true },
  { label: 'Pago', type: 'money', value: (r) => r.totalCents, total: true },
  { label: 'Taxa', type: 'money', value: (r) => r.feeCents, total: true },
  { label: 'Custo das peças', type: 'money', value: (r) => r.costCents, total: true },
  {
    label: 'Lucro (venda − custo − taxa)',
    type: 'money',
    value: (r) => r.subtotalCents - r.discountCents - r.costCents - r.feeCents,
    total: true
  },
  { label: 'Observação', type: 'text', value: (r) => r.notes }
]

const returnColumns: Column<ReturnRow>[] = [
  { label: 'Data', type: 'date', value: (r) => r.day },
  { label: 'Nº', type: 'int', value: (r) => r.number },
  { label: 'Tipo', type: 'text', value: (r) => (r.kind === 'troca' ? 'Troca' : 'Devolução') },
  { label: 'Venda original nº', type: 'int', value: (r) => r.saleNumber },
  { label: 'Venda nova nº', type: 'int', value: (r) => r.newSaleNumber },
  { label: 'Quem registrou', type: 'text', value: (r) => r.userName },
  { label: 'Peças que voltaram', type: 'int', value: (r) => r.pieces, total: true },
  { label: 'Valor das peças', type: 'money', value: (r) => r.creditCents, total: true },
  { label: 'Devolvido à cliente', type: 'money', value: (r) => r.refundCents, total: true },
  { label: 'Devolvido em', type: 'text', value: (r) => pay(r.refundMethod) },
  { label: 'Custo que voltou', type: 'money', value: (r) => r.costCents, total: true },
  { label: 'Motivo', type: 'text', value: (r) => r.reason }
]

/** Excel: peças, vendas e trocas em abas. CSV: só as peças (a primeira aba). */
export function salesSheets(r: SalesReport): Sheet[] {
  return [
    makeSheet('Peças vendidas', saleLineColumns, r.items),
    makeSheet('Vendas', saleRowColumns, r.sales),
    makeSheet('Trocas e devoluções', returnColumns, r.returns)
  ]
}

const stockColumns: Column<StockRow>[] = [
  { label: 'Peça', type: 'text', value: (r) => r.productName },
  { label: 'Código da peça', type: 'text', value: (r) => r.productSku },
  { label: 'Categoria', type: 'text', value: (r) => r.category },
  { label: 'Marca', type: 'text', value: (r) => r.brand },
  { label: 'Cor', type: 'text', value: (r) => r.color },
  { label: 'Tamanho', type: 'text', value: (r) => r.size },
  { label: 'Código', type: 'text', value: (r) => r.sku },
  { label: 'Código de barras', type: 'text', value: (r) => r.barcode },
  { label: 'Quantidade', type: 'int', value: (r) => r.quantity, total: true },
  { label: 'Custo unitário', type: 'money', value: (r) => r.unitCostCents },
  { label: 'Preço de venda', type: 'money', value: (r) => r.priceCents },
  {
    label: 'Valor a custo',
    type: 'money',
    value: (r) => r.quantity * (r.unitCostCents ?? 0),
    total: true
  },
  { label: 'Valor de venda', type: 'money', value: (r) => r.quantity * r.priceCents, total: true },
  {
    label: 'Lucro potencial',
    type: 'money',
    value: (r) => r.quantity * (r.priceCents - (r.unitCostCents ?? 0)),
    total: true
  }
]

export const stockSheet = (rows: StockRow[]): Sheet => makeSheet('Estoque', stockColumns, rows)

const movementColumns: Column<MovementRow>[] = [
  { label: 'Data e hora', type: 'datetime', value: (r) => r.at },
  { label: 'Tipo', type: 'text', value: (r) => MOVEMENT_TYPES[r.type] },
  { label: 'Peça', type: 'text', value: (r) => r.productName },
  { label: 'Código', type: 'text', value: (r) => r.sku },
  { label: 'Cor', type: 'text', value: (r) => r.color },
  { label: 'Tamanho', type: 'text', value: (r) => r.size },
  { label: 'Quantidade', type: 'int', value: (r) => r.quantity },
  { label: 'Estoque depois', type: 'int', value: (r) => r.balanceAfter },
  { label: 'Motivo', type: 'text', value: (r) => r.reason },
  { label: 'Venda nº', type: 'int', value: (r) => r.saleNumber },
  { label: 'Quem fez', type: 'text', value: (r) => r.userName },
  { label: 'Custo unitário', type: 'money', value: (r) => r.unitCostCents },
  {
    label: 'Valor a custo',
    type: 'money',
    value: (r) => (r.unitCostCents === null ? null : r.quantity * r.unitCostCents)
  }
]

export const movementsSheet = (rows: MovementRow[]): Sheet =>
  makeSheet('Movimentações', movementColumns, rows)

const performanceColumns: Column<PerformanceRow>[] = [
  { label: 'Peça', type: 'text', value: (r) => r.productName },
  { label: 'Código', type: 'text', value: (r) => r.sku },
  { label: 'Categoria', type: 'text', value: (r) => r.category },
  { label: 'Situação', type: 'text', value: performanceStatus },
  { label: 'Vendidas no período', type: 'int', value: (r) => r.pieces, total: true },
  { label: 'Valor vendido', type: 'money', value: (r) => r.revenueCents, total: true },
  { label: 'Custo', type: 'money', value: (r) => r.costCents, total: true },
  { label: 'Lucro bruto', type: 'money', value: (r) => r.revenueCents - r.costCents, total: true },
  {
    label: 'Margem',
    type: 'percent',
    value: (r) => margin(r.revenueCents - r.costCents, r.revenueCents)
  },
  { label: 'Estoque hoje', type: 'int', value: (r) => r.stock, total: true },
  { label: 'Última venda', type: 'date', value: (r) => r.lastSoldOn },
  { label: 'Dias sem vender', type: 'int', value: (r) => r.idleDays }
]

/** Excel: todas (mais vendidas primeiro) e uma aba só com as paradas. CSV: todas. */
export function performanceSheets(rows: PerformanceRow[]): Sheet[] {
  const stale = rows.filter((r) => r.stale).sort((a, b) => b.idleDays - a.idleDays)
  return [
    makeSheet('Desempenho', performanceColumns, rows),
    makeSheet('Paradas', performanceColumns, stale)
  ]
}

// ─── Financeiro ──────────────────────────────────────────────────────────────

/** Uma linha do resultado ou do caixa. Subtrações vêm negativas; total = subtotal (=). */
export type FinanceLine = { label: string; cents: number; total?: boolean }

const lineColumns: Column<FinanceLine>[] = [
  { label: 'Linha', type: 'text', value: (r) => r.label },
  { label: 'Valor', type: 'money', value: (r) => r.cents }
]

/** Do preço de etiqueta ao lucro do período (as linhas não-total somam o lucro). */
export function resultLines(s: FinanceSummary): FinanceLine[] {
  return [
    { label: 'Vendas a preço de etiqueta', cents: s.grossCents },
    { label: 'Descontos', cents: -s.discountCents },
    { label: 'Peças que voltaram (trocas e devoluções)', cents: -s.returnedCents },
    { label: 'Faturamento', cents: s.netRevenueCents, total: true },
    { label: 'Custo das peças vendidas', cents: -s.cogsCents },
    { label: 'Lucro bruto', cents: s.grossProfitCents, total: true },
    { label: 'Taxas da maquininha', cents: -s.feeCents },
    { label: 'Perdas, avarias e contagem', cents: -s.lossCents },
    { label: 'Despesas', cents: -s.expenseCents },
    { label: 'Lucro do período', cents: s.netProfitCents, total: true }
  ]
}

/** Lucro × caixa: as compras de mercadoria entram aqui, fora do lucro. */
export function cashLines(s: FinanceSummary): FinanceLine[] {
  return [
    { label: 'Entrou das vendas', cents: s.receivedCents },
    { label: 'Devolvido às clientes', cents: -s.refundCents },
    { label: 'Taxas da maquininha', cents: -s.feeCents },
    { label: 'Despesas', cents: -s.expenseCents },
    {
      label: `Compras de mercadoria (${s.purchasePieces} peças, fora do lucro)`,
      cents: -s.purchaseCents
    },
    {
      label: 'Saldo de caixa estimado',
      cents: s.receivedCents - s.refundCents - s.feeCents - s.expenseCents - s.purchaseCents,
      total: true
    }
  ]
}

const expenseColumns: Column<Expense>[] = [
  { label: 'Data', type: 'date', value: (r) => r.spentOn },
  { label: 'Descrição', type: 'text', value: (r) => r.description },
  { label: 'Categoria', type: 'text', value: (r) => r.category },
  { label: 'Valor', type: 'money', value: (r) => r.amountCents, total: true }
]

/**
 * Excel do Financeiro: o mesmo resultado da tela (subtrações em negativo, para a
 * coluna somar e dar o lucro), o quadro de caixa e as despesas.
 */
export function financeSheets(s: FinanceSummary, expenses: Expense[]): Sheet[] {
  return [
    makeSheet('Resultado', lineColumns, resultLines(s)),
    makeSheet('Lucro x caixa', lineColumns, cashLines(s)),
    makeSheet('Despesas', expenseColumns, expenses)
  ]
}

// ─── Impressão (PDF) ─────────────────────────────────────────────────────────

export interface StockGroup {
  name: string
  sku: string
  category: string | null
  rows: StockRow[]
  pieces: number
  costCents: number
  valueCents: number
}

/** Estoque agrupado por peça (na ordem em que veio do banco) e os totais gerais. */
export function groupStock(rows: StockRow[]): {
  groups: StockGroup[]
  pieces: number
  costCents: number
  valueCents: number
  withoutCost: number
} {
  const groups: StockGroup[] = []
  for (const r of rows) {
    let g = groups.at(-1)
    if (!g || g.sku !== r.productSku) {
      g = {
        name: r.productName,
        sku: r.productSku,
        category: r.category,
        rows: [],
        pieces: 0,
        costCents: 0,
        valueCents: 0
      }
      groups.push(g)
    }
    g.rows.push(r)
    g.pieces += r.quantity
    g.costCents += r.quantity * (r.unitCostCents ?? 0)
    g.valueCents += r.quantity * r.priceCents
  }
  return {
    groups,
    pieces: groups.reduce((a, g) => a + g.pieces, 0),
    costCents: groups.reduce((a, g) => a + g.costCents, 0),
    valueCents: groups.reduce((a, g) => a + g.valueCents, 0),
    withoutCost: rows.filter((r) => r.quantity > 0 && r.unitCostCents === null).length
  }
}

// ─── Clientes (Etapa 8) ──────────────────────────────────────────────────────

/** Uma cliente (não apagada), com os números do período e de sempre. */
export interface CustomerReportRow {
  name: string
  whatsapp: string
  birthDay: number | null
  birthMonth: number | null
  birthYear: number | null
  instagram: string | null
  acceptsMarketing: boolean
  notes: string | null
  createdOn: string
  firstPurchase: string | null
  lastPurchase: string | null
  purchases: number
  revenueCents: number
  abc: AbcClass | null
  purchasesAll: number
  totalCents: number
}

/** Dias entre duas datas "AAAA-MM-DD". */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

function customerColumns(today: string): Column<CustomerReportRow>[] {
  const age = (r: CustomerReportRow): number | null =>
    ageOn(today, r.birthDay, r.birthMonth, r.birthYear)
  return [
    { label: 'Nome', type: 'text', value: (r) => r.name },
    { label: 'WhatsApp', type: 'text', value: (r) => formatWhatsapp(r.whatsapp) },
    { label: 'Aceita novidades', type: 'text', value: (r) => (r.acceptsMarketing ? 'Sim' : 'Não') },
    {
      label: 'Aniversário',
      type: 'text',
      value: (r) => birthdayLabel(r.birthDay, r.birthMonth, r.birthYear) || null
    },
    { label: 'Idade', type: 'int', value: age },
    { label: 'Faixa etária', type: 'text', value: (r) => AGE_BANDS[ageBand(age(r))] },
    { label: 'Instagram', type: 'text', value: (r) => r.instagram },
    { label: 'Cliente desde', type: 'date', value: (r) => r.createdOn },
    { label: 'Compras no período', type: 'int', value: (r) => r.purchases, total: true },
    { label: 'Valor no período', type: 'money', value: (r) => r.revenueCents, total: true },
    { label: 'Curva ABC', type: 'text', value: (r) => r.abc },
    { label: 'Compras (sempre)', type: 'int', value: (r) => r.purchasesAll, total: true },
    { label: 'Total gasto (sempre)', type: 'money', value: (r) => r.totalCents, total: true },
    {
      label: 'Ticket médio',
      type: 'money',
      value: (r) => (r.purchasesAll > 0 ? Math.round(r.totalCents / r.purchasesAll) : null)
    },
    { label: 'Primeira compra', type: 'date', value: (r) => r.firstPurchase },
    { label: 'Última compra', type: 'date', value: (r) => r.lastPurchase },
    {
      label: 'Dias sem comprar',
      type: 'int',
      value: (r) => (r.lastPurchase ? daysBetween(r.lastPurchase, today) : null)
    },
    { label: 'Observação', type: 'text', value: (r) => r.notes }
  ]
}

/**
 * Excel: todas as clientes (quem mais comprou no período primeiro) e uma aba com
 * as aniversariantes em ordem de calendário. CSV: a primeira aba.
 */
export function customersSheets(rows: CustomerReportRow[], today: string): Sheet[] {
  const cols = customerColumns(today)
  const birthdays = rows
    .filter((r) => r.birthDay && r.birthMonth)
    .sort(
      (a, b) =>
        (a.birthMonth ?? 0) - (b.birthMonth ?? 0) ||
        (a.birthDay ?? 0) - (b.birthDay ?? 0) ||
        a.name.localeCompare(b.name)
    )
  return [makeSheet('Clientes', cols, rows), makeSheet('Aniversários', cols, birthdays)]
}
