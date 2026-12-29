/** Fuso da loja. Toda data do app usa ele, mesmo que o aparelho esteja em outro. */
const STORE_TZ = 'America/Sao_Paulo'

const DATE: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' }
const calendarFmt = new Intl.DateTimeFormat('pt-BR', { ...DATE, timeZone: 'UTC' })
const dateFmt = new Intl.DateTimeFormat('pt-BR', { ...DATE, timeZone: STORE_TZ })
const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', {
  ...DATE,
  hour: '2-digit',
  minute: '2-digit',
  timeZone: STORE_TZ
})
const isoDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TZ })

/** Data de calendário ("2026-11-28"), sem hora: não tem fuso, então nunca muda de dia. */
const isCalendarDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value)

/** Data de hoje em São Paulo (AAAA-MM-DD), a mesma que o banco usa. */
export function todaySP(now: Date = new Date()): string {
  return isoDayFmt.format(now)
}

/** Dia da loja (AAAA-MM-DD) de uma data de calendário ou de um momento com fuso. */
export function storeDay(value: string): string {
  return isCalendarDate(value) ? value : todaySP(new Date(value))
}

/** "28/11/2026", a partir de um momento ("2026-11-28T15:00:00Z") ou de uma data ("2026-11-28"). */
export function formatDate(value: string): string {
  return (isCalendarDate(value) ? calendarFmt : dateFmt).format(new Date(value))
}

/** "28/11/2026 15:42" */
export function formatDateTime(value: string): string {
  return dateTimeFmt.format(new Date(value)).replace(',', '')
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`
}
