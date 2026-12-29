/**
 * Arquivos para baixar: CSV no formato do Excel brasileiro e .xlsx de verdade.
 * Sem React nem banco (testado em tests/export.test.ts).
 *
 * Uma planilha é uma lista de colunas com tipo + as linhas já em valores simples.
 * Dinheiro chega em centavos e vira número no Excel (dá para somar) e "1234,56" no CSV.
 */

import { loadPart } from './lazy'

export type ColType = 'text' | 'int' | 'money' | 'percent' | 'date' | 'datetime'
export type Cell = string | number | null

export interface Column<R> {
  label: string
  type: ColType
  value: (row: R) => Cell
  /** Soma a coluna na linha "Total" do Excel. */
  total?: boolean
}

export interface Sheet {
  name: string
  columns: { label: string; type: ColType; total?: boolean }[]
  rows: Cell[][]
}

export function makeSheet<R>(name: string, columns: Column<R>[], rows: R[]): Sheet {
  return {
    name,
    columns: columns.map(({ label, type, total }) => ({ label, type, total })),
    rows: rows.map((r) => columns.map((c) => c.value(r)))
  }
}

// ─── Proteção contra fórmula (CSV/formula injection) ───────────────────────────

/**
 * Texto que começa com = + - @ (ou tab / quebra de linha) seria lido pelo Excel como
 * fórmula. Ganha um apóstrofo na frente e passa a ser só texto.
 * Vale para todo texto que veio de digitação (nome de peça, cliente, motivo…).
 */
export function safeText(text: string): string {
  return /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text
}

// ─── CSV ──────────────────────────────────────────────────────────────────────

/** 12345 → "123,45"; −5 → "-0,05" (sem separador de milhar, para o Excel ler como número). */
export function csvMoney(cents: number): string {
  const abs = Math.abs(Math.round(cents))
  const sign = cents < 0 ? '-' : ''
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}

/** "2026-11-05" → "05/11/2026"; "2026-11-05T14:30" → "05/11/2026 14:30". */
function brDate(iso: string, withTime: boolean): string {
  const [d, t] = iso.split('T')
  const [y, m, day] = d.split('-')
  const date = `${day}/${m}/${y}`
  return withTime && t ? `${date} ${t.slice(0, 5)}` : date
}

function csvCell(value: Cell, type: ColType): string {
  if (value === null || value === '') return ''
  let out: string
  if (typeof value === 'number') {
    if (type === 'money') out = csvMoney(value)
    else if (type === 'percent')
      out = `${(Math.round(value * 1000) / 10).toString().replace('.', ',')}%`
    else out = String(value).replace('.', ',')
  } else if (type === 'date' || type === 'datetime') {
    out = brDate(value, type === 'datetime')
  } else {
    out = safeText(value)
  }
  return /[;"\r\n]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out
}

/**
 * CSV que o Excel em português abre direto: separado por ";", vírgula nos centavos,
 * acentos certos (UTF-8 com BOM) e linhas terminando em CRLF. Sem linha de total
 * (quem usa CSV costuma importar em outro lugar).
 */
export function toCSV(sheet: Sheet): string {
  const lines = [
    sheet.columns.map((c) => csvCell(c.label, 'text')).join(';'),
    ...sheet.rows.map((r) => r.map((v, i) => csvCell(v, sheet.columns[i].type)).join(';'))
  ]
  return '﻿' + lines.join('\r\n') + '\r\n'
}

// ─── Excel (.xlsx) ────────────────────────────────────────────────────────────

const FORMATS: Record<ColType, string | undefined> = {
  text: undefined,
  int: '0',
  money: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
  percent: '0.0%',
  date: 'dd/mm/yyyy',
  datetime: 'dd/mm/yyyy hh:mm'
}

/** "2026-11-05" ou "2026-11-05T14:30" → número de série de data do Excel (sem fuso). */
export function excelSerial(iso: string): number {
  const [d, t = '00:00'] = iso.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [h, min] = t.split(':').map(Number)
  return (Date.UTC(y, m - 1, day, h, min) - Date.UTC(1899, 11, 30)) / 86_400_000
}

type XCell = { t: 's' | 'n'; v: string | number; z?: string }

function xlsxCell(value: Cell, type: ColType): XCell | null {
  if (value === null || value === '') return null
  if (typeof value === 'string') {
    if (type === 'date' || type === 'datetime') {
      return { t: 'n', v: excelSerial(value), z: FORMATS[type] }
    }
    return { t: 's', v: safeText(value) }
  }
  if (type === 'money') return { t: 'n', v: value / 100, z: FORMATS.money }
  return { t: 'n', v: value, z: FORMATS[type] }
}

/** Nome de aba aceito pelo Excel: até 31 letras, sem [ ] : * ? / \. */
function sheetName(name: string, used: Set<string>): string {
  const base =
    name
      .replace(/[[\]:*?/\\]/g, ' ')
      .slice(0, 31)
      .trim() || 'Planilha'
  let out = base
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 27)} (${i})`
  used.add(out.toLowerCase())
  return out
}

/** Gera o .xlsx. A biblioteca (SheetJS) só é carregada quando alguém exporta. */
export async function toXLSX(sheets: Sheet[]): Promise<ArrayBuffer> {
  const XLSX = await loadPart(() => import('xlsx'))
  const wb = XLSX.utils.book_new()
  const used = new Set<string>()
  for (const sh of sheets) {
    const hasTotal = sh.rows.length > 0 && sh.columns.some((c) => c.total)
    const body = sh.rows.map((r) => r.map((v, i) => xlsxCell(v, sh.columns[i].type)))
    const total = hasTotal
      ? sh.columns.map((c, i) =>
          i === 0
            ? ({ t: 's', v: 'Total' } as XCell)
            : c.total
              ? xlsxCell(
                  sh.rows.reduce(
                    (a, r) => a + (typeof r[i] === 'number' ? (r[i] as number) : 0),
                    0
                  ),
                  c.type
                )
              : null
        )
      : null
    const aoa = [
      sh.columns.map((c) => ({ t: 's', v: c.label }) as XCell),
      ...body,
      ...(total ? [total] : [])
    ]
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    // Largura de cada coluna pelo maior texto (limitada), filtro no cabeçalho e topo fixo.
    ws['!cols'] = sh.columns.map((c, i) => ({
      wch: Math.min(
        48,
        Math.max(
          c.label.length,
          c.type === 'money' ? 14 : c.type === 'datetime' ? 16 : c.type === 'date' ? 11 : 4,
          ...sh.rows
            .slice(0, 500)
            .map((r) => (typeof r[i] === 'string' ? (r[i] as string).length : 0))
        ) + 2
      )
    }))
    if (sh.rows.length > 0) {
      ws['!autofilter'] = {
        ref: XLSX.utils.encode_range({
          s: { r: 0, c: 0 },
          e: { r: sh.rows.length, c: sh.columns.length - 1 }
        })
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, sheetName(sh.name, used))
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer
}

/** "vendas" + período → "vendas_2026-11-01_a_2026-11-30". */
export function fileBase(name: string, from?: string, to?: string): string {
  if (!from) return name
  return from === to ? `${name}_${from}` : `${name}_${from}_a_${to}`
}
