/**
 * Clientes (Etapa 8): as mesmas regras do banco (migração clientes), para a tela
 * avisar cedo. tests/customers.test.ts e tests/pg conferem que app e banco concordam.
 */

/** Como chega das funções do banco (a vendedora recebe o WhatsApp mascarado). */
export interface CustomerCard {
  id: string
  name: string
  whatsapp: string | null
  masked: boolean
  anonymized: boolean
}

export interface CustomerInput {
  name: string
  whatsapp: string
  birthDay: number | null
  birthMonth: number | null
  birthYear: number | null
  instagram: string
  notes: string
  acceptsMarketing: boolean
}

export type CreateCustomerResult =
  { status: 'created'; customer: CustomerCard } | { status: 'exists'; customer: CustomerCard }

/** Cadastro em branco. */
export const emptyCustomerInput = (): CustomerInput => ({
  name: '',
  whatsapp: '',
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  instagram: '',
  notes: '',
  acceptsMarketing: false
})

// ─── WhatsApp ────────────────────────────────────────────────────────────────

const VALID = /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/

/**
 * Só números com DDD: "+55 (11) 98765-4321", "011 98765 4321" → "11987654321".
 * Celular antigo sem o 9 ganha o 9. Inválido → null.
 */
export function normalizeWhatsapp(text: string): string | null {
  let d = text.replace(/\D/g, '').replace(/^0+/, '')
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2)
  if (d.length === 10 && d[2] >= '6' && d[2] <= '9') d = `${d.slice(0, 2)}9${d.slice(2)}`
  return VALID.test(d) ? d : null
}

/** "11987654321" → "(11) 98765-4321". Já mascarado ou inválido: devolve como veio. */
export function formatWhatsapp(phone: string | null): string {
  if (!phone) return ''
  if (!/^\d{10,11}$/.test(phone)) return phone
  const ddd = phone.slice(0, 2)
  const rest = phone.slice(2)
  return rest.length === 9
    ? `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`
    : `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`
}

/** O que a vendedora vê: "(11) 9••••-4321". */
export function maskWhatsapp(phone: string): string {
  return phone.length === 11
    ? `(${phone.slice(0, 2)}) ${phone[2]}••••-${phone.slice(7)}`
    : `(${phone.slice(0, 2)}) ••••-${phone.slice(6)}`
}

/** Link que abre a conversa no WhatsApp (app no celular, web no PC). */
export function whatsappLink(phone: string, message?: string): string {
  const base = `https://wa.me/55${phone}`
  return message ? `${base}?text=${encodeURIComponent(message)}` : base
}

// ─── Instagram ───────────────────────────────────────────────────────────────

/** "@Ana.Souza", "instagram.com/ana.souza/" → "ana.souza"; vazio → null; inválido → undefined. */
export function normalizeInstagram(text: string): string | null | undefined {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
  if (!t) return null
  return /^[a-z0-9._]{1,30}$/.test(t) ? t : undefined
}

// ─── Aniversário e idade ─────────────────────────────────────────────────────

export const isLeap = (y: number): boolean => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)

/** Dias do mês (sem ano, fevereiro tem 29: dá para cadastrar 29/02). */
export function daysInMonth(month: number, year?: number | null): number {
  if (month === 2) return isLeap(year ?? 2000) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Aniversário num ano, "AAAA-MM-DD"; 29/02 vira 28/02 nos anos não bissextos. */
export function birthdayOn(year: number, month: number, day: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** "05/03" ou "05/03/1990". */
export function birthdayLabel(
  day: number | null,
  month: number | null,
  year?: number | null
): string {
  if (!day || !month) return ''
  const dm = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`
  return year ? `${dm}/${year}` : dm
}

export const AGE_BANDS = {
  menos_18: 'Menos de 18',
  '18_24': '18 a 24',
  '25_34': '25 a 34',
  '35_44': '35 a 44',
  '45_54': '45 a 54',
  '55_mais': '55 ou mais',
  sem_ano: 'Sem ano informado'
} as const
export type AgeBand = keyof typeof AGE_BANDS

/** Idade em `today` ("AAAA-MM-DD"), ou null sem o ano. */
export function ageOn(
  today: string,
  day: number | null,
  month: number | null,
  year: number | null
): number | null {
  if (!day || !month || !year) return null
  const y = Number(today.slice(0, 4))
  return y - year - (birthdayOn(y, month, day) > today ? 1 : 0)
}

export function ageBand(age: number | null): AgeBand {
  if (age === null) return 'sem_ano'
  if (age < 18) return 'menos_18'
  if (age <= 24) return '18_24'
  if (age <= 34) return '25_34'
  if (age <= 44) return '35_44'
  if (age <= 54) return '45_54'
  return '55_mais'
}

// ─── Validação do cadastro (a mesma do banco) ────────────────────────────────

export function customerProblem(c: CustomerInput, thisYear: number): string | null {
  const name = c.name.trim().replace(/\s+/g, ' ')
  if (name.length < 2) return 'Informe o nome da cliente.'
  if (name.length > 80) return 'O nome pode ter até 80 letras.'
  if (!normalizeWhatsapp(c.whatsapp)) {
    return 'WhatsApp inválido: informe o número com DDD, por exemplo (11) 98765-4321.'
  }
  if ((c.birthDay === null) !== (c.birthMonth === null)) {
    return 'No aniversário, informe o dia e o mês.'
  }
  if (c.birthYear !== null && c.birthDay === null) {
    return 'Para informar o ano, informe também o dia e o mês.'
  }
  if (c.birthDay !== null && c.birthMonth !== null) {
    if (c.birthMonth < 1 || c.birthMonth > 12 || c.birthDay < 1) {
      return 'Data de aniversário inválida.'
    }
    if (c.birthDay > daysInMonth(c.birthMonth, c.birthYear)) return 'Data de aniversário inválida.'
    if (c.birthYear !== null && (c.birthYear < 1900 || c.birthYear > thisYear)) {
      return 'Ano de nascimento inválido.'
    }
  }
  if (normalizeInstagram(c.instagram) === undefined) {
    return 'Instagram inválido: use só o @ da cliente, por exemplo @ana.souza.'
  }
  if (c.notes.trim().length > 500) return 'A observação pode ter até 500 letras.'
  return null
}

// ─── Painel e ficha (só a dona) ──────────────────────────────────────────────

export type AbcClass = 'A' | 'B' | 'C'

export interface PanelBirthday {
  id: string
  name: string
  whatsapp: string | null
  acceptsMarketing: boolean
  /** AAAA-MM-DD, já com 29/02 → 28/02 nos anos não bissextos. */
  date: string
  /** Idade que faz (null sem o ano). */
  turning: number | null
}

export interface CustomersPanel {
  from: string
  to: string
  today: string
  idleDays: number
  customersTotal: number
  totals: {
    revenueCents: number
    withCustomerCents: number
    buyers: number
    newCount: number
    newCents: number
    returningCount: number
    returningCents: number
  }
  ranking: {
    id: string
    name: string
    revenueCents: number
    purchases: number
    pieces: number
    abc: AbcClass
  }[]
  abc: { class: AbcClass; customers: number; revenueCents: number }[]
  birthdaysWeek: PanelBirthday[]
  birthdaysMonth: PanelBirthday[]
  idleCount: number
  idle: {
    id: string
    name: string
    whatsapp: string | null
    acceptsMarketing: boolean
    lastPurchase: string
    idleDays: number
    totalCents: number
    purchases: number
  }[]
  incompleteCount: number
  incomplete: { id: string; name: string; missing: ('aniversario' | 'instagram')[] }[]
  ages: { band: AgeBand; customers: number }[]
}

export interface CustomerData {
  id: string
  name: string
  whatsapp: string | null
  birthDay: number | null
  birthMonth: number | null
  birthYear: number | null
  instagram: string | null
  notes: string | null
  acceptsMarketing: boolean
  anonymized: boolean
  createdAt: string
  createdByName: string | null
}

export interface CustomerDetail {
  customer: CustomerData
  /** null se nunca comprou. */
  stats: {
    totalCents: number
    purchases: number
    ticketCents: number | null
    firstPurchase: string | null
    lastPurchase: string | null
    idleDays: number | null
  } | null
  sizes: { size: string; pieces: number }[]
  sales: {
    id: string
    number: number
    day: string
    status: 'concluida' | 'cancelada'
    channel: string
    paymentMethod: string
    valueCents: number
    totalCents: number
    fromExchange: boolean
    items: { name: string; color: string; size: string; quantity: number }[]
  }[]
  returns: {
    number: number
    kind: 'troca' | 'devolucao'
    day: string
    saleNumber: number
    creditCents: number
    refundCents: number
    reason: string | null
    pieces: number
  }[]
}

export const MISSING_LABEL = { aniversario: 'aniversário', instagram: 'Instagram' } as const

export const ABC_HELP: Record<AbcClass, string> = {
  A: 'as que somam os primeiros 80% do faturamento',
  B: 'as que levam até 95%',
  C: 'o restante'
}

/** Primeiro nome, para a mensagem soar pessoal. */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? ''

export function birthdayMessage(name: string): string {
  return `Oi, ${firstName(name)}! A Black Cherry deseja um feliz aniversário! 🍒 Que seu novo ano seja cheio de treino, saúde e alegria.`
}

export function missYouMessage(name: string): string {
  return `Oi, ${firstName(name)}! Aqui é da Black Cherry. Faz um tempinho que você não passa por aqui e chegaram novidades. Quer que eu te mostre?`
}

/** "2026-12-03" → "03/12". */
export const dayMonth = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/** Ficha → formulário de edição. */
export function inputFromCustomer(c: CustomerData): CustomerInput {
  return {
    name: c.name,
    whatsapp: formatWhatsapp(c.whatsapp),
    birthDay: c.birthDay,
    birthMonth: c.birthMonth,
    birthYear: c.birthYear,
    instagram: c.instagram ? `@${c.instagram}` : '',
    notes: c.notes ?? '',
    acceptsMarketing: c.acceptsMarketing
  }
}
