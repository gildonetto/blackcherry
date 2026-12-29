/**
 * Implementação do DataApi sobre o Supabase. As telas chamam os mesmos métodos
 * de antes (api.products.list(), api.products.save(…)) sem saber de onde vêm os dados.
 *
 * Regras de segurança ficam no banco (RLS + funções): aqui só montamos consultas,
 * validamos a entrada para avisar cedo e traduzimos erros.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AutoBackupStatus, Backup } from '@shared/backup'
import { driveScript } from '@shared/driveScript'
import { camelize, type Dashboard, type FinanceSummary } from '@shared/dashboard'
import type {
  CustomerReportRow,
  MovementRow as MovementReportRow,
  PerformanceRow,
  SalesReport,
  StockRow
} from '@shared/reports'
import {
  monthRange,
  planRepeat,
  previousMonth,
  type Expense,
  type ExpenseInput
} from '@shared/finance'
import type { z } from 'zod'
import type { DataApi, PhotoApi } from '@shared/api'
import type { MovementType, PaymentMethod, PhotoFiles, Profile, Settings } from '@shared/domain'
import { periodTotals, toSaleView, type FeeRow, type SaleRow } from '@shared/history'
import { toSaleForReturn, type SaleForReturnRow } from '@shared/returns'
import { friendlyDbError, type DbErrorLike } from '@shared/dbErrors'
import {
  customerProblem,
  type CreateCustomerResult,
  type CustomerCard,
  type CustomerDetail,
  type CustomerInput,
  type CustomersPanel
} from '@shared/customers'
import {
  categoryNameSchema,
  firstIssue,
  productInputSchema,
  settingsPatchSchema
} from '@shared/schemas'
import {
  toCategory,
  toDetail,
  toFormOptions,
  toListItem,
  toSavePayload,
  toSettings,
  type ProductDetailRow,
  type ProductListRow,
  type SettingRow
} from '@shared/productMapping'
import { variantSku } from '@shared/sku'
import { todaySP } from '@shared/format'
import { summarizeDay, toSellCatalog, type SellProductRow, type SummaryRow } from '@shared/sale'

const DETAIL_SELECT = `
  id, sku, name, description, brand, category_id, archived, created_at, updated_at,
  categories ( name ),
  product_photos ( file, thumb, is_primary, position ),
  product_variants ( id, color, size, sku, barcode, quantity, price_cents, position, created_at,
                     variant_costs ( cost_cents ), sale_items ( count ) )`

/** Tela de venda: peça, foto principal e variações com estoque e preço (nada de custo). */
const SELL_SELECT = `
  id, sku, name,
  product_photos ( thumb, is_primary, position ),
  product_variants ( id, color, size, sku, barcode, quantity, price_cents, position )`

/** Venda com itens, taxa (só a dona recebe), trocas/devoluções e a troca que a originou. */
const SALE_SELECT = `
  id, number, sold_on, created_at, created_by, payment_method, installments, channel,
  customer_id, customer_name, notes, subtotal_cents, discount_cents, credit_cents, total_cents, status, cancel_reason,
  sale_financials ( fee_cents ),
  sale_items ( id, product_id, variant_id, product_name, sku, color, size, quantity, unit_price_cents ),
  returns:sale_returns!sale_returns_sale_id_fkey (
    id, number, kind, credit_cents, refund_cents, refund_method, new_sale_id, reason, created_at,
    created_by, sale_return_items ( sale_item_id, quantity ) ),
  from_exchange:sale_returns!sale_returns_new_sale_id_fkey ( number, sale_id )`

const MOVEMENT_SELECT =
  'id, created_at, type, quantity, balance_after, reason, product_id, product_name, sku, color, size, sale_id, created_by'

interface MovementRow {
  id: string
  created_at: string
  type: MovementType
  quantity: number
  balance_after: number
  reason: string | null
  product_id: string | null
  product_name: string
  sku: string
  color: string
  size: string
  sale_id: string | null
  created_by: string | null
}

type ExpenseRow = {
  id: string
  spent_on: string
  description: string
  category: string
  amount_cents: number
}

const toExpenseRow = (e: ExpenseInput): Omit<ExpenseRow, 'id'> => ({
  spent_on: e.spentOn,
  description: e.description.trim(),
  category: e.category.trim(),
  amount_cents: e.amountCents
})

/** "2026-11-29" → "2026-11-30" */
function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

/** Cadastro da tela → pacote do banco (o banco limpa e confere de novo). */
const customerPayload = (c: CustomerInput): Record<string, unknown> => ({
  name: c.name,
  whatsapp: c.whatsapp,
  birth_day: c.birthDay,
  birth_month: c.birthMonth,
  birth_year: c.birthYear,
  instagram: c.instagram,
  notes: c.notes,
  accepts_marketing: c.acceptsMarketing
})

type Result<T> = { data: T | null; error: DbErrorLike | null }

/** Executa a consulta e converte qualquer falha numa mensagem em português. */
async function run<T>(query: PromiseLike<Result<T>>): Promise<T> {
  let res: Result<T>
  try {
    res = await query
  } catch (err) {
    console.error(err)
    throw new Error(friendlyDbError({ message: String(err) }), { cause: err })
  }
  if (res.error) {
    console.error(res.error)
    throw new Error(friendlyDbError(res.error))
  }
  return res.data as T
}

function check<T>(parsed: z.ZodSafeParseResult<T>): T {
  if (!parsed.success) throw new Error(firstIssue(parsed.error))
  return parsed.data
}

export function createSupabaseDataApi(
  sb: SupabaseClient,
  photos: PhotoApi,
  /** Endereço e chave pública: vão no script do backup automático. */
  server: { url: string; key: string }
): DataApi {
  const getSettings = async (): Promise<Settings> =>
    toSettings(await run<SettingRow[]>(sb.from('settings').select('key, value')))

  const getProduct = async (id: string): Promise<ReturnType<typeof toDetail>> => {
    const [row, settings] = await Promise.all([
      run<ProductDetailRow | null>(
        sb.from('products').select(DETAIL_SELECT).eq('id', id).maybeSingle()
      ),
      getSettings()
    ])
    if (!row) throw new Error('Esta peça não foi encontrada. Ela pode ter sido excluída.')
    return toDetail(row, settings)
  }

  const profileNames = async (): Promise<Map<string, string>> =>
    new Map(
      (await run<{ id: string; name: string }[]>(sb.from('profiles').select('id, name'))).map(
        (p) => [p.id, p.name]
      )
    )

  const listFees = async (): Promise<FeeRow[]> =>
    (
      await run<{ payment_method: PaymentMethod; installments: number; rate_bp: number }[]>(
        sb.from('payment_fees').select('payment_method, installments, rate_bp')
      )
    ).map((r) => ({
      paymentMethod: r.payment_method,
      installments: r.installments,
      rateBp: r.rate_bp
    }))

  const listExpenses = async (from: string, to: string): Promise<Expense[]> =>
    (
      await run<ExpenseRow[]>(
        sb
          .from('expenses')
          .select('id, spent_on, description, category, amount_cents')
          .gte('spent_on', from)
          .lte('spent_on', to)
          .order('spent_on', { ascending: false })
          .order('created_at', { ascending: false })
      )
    ).map((r) => ({
      id: r.id,
      spentOn: r.spent_on,
      description: r.description,
      category: r.category,
      amountCents: Number(r.amount_cents)
    }))

  const formOptions = async (): Promise<ReturnType<typeof toFormOptions>> =>
    toFormOptions(await run(sb.rpc('product_form_options')))

  const categorySelect = 'id, name, products ( count )'

  return {
    settings: {
      get: getSettings,
      async update(patch) {
        const valid = check(settingsPatchSchema.safeParse(patch))
        for (const [key, value] of Object.entries(valid)) {
          const changed = await run<{ key: string }[]>(
            sb.from('settings').update({ value }).eq('key', key).select('key')
          )
          // A RLS não dá erro ao bloquear: simplesmente não altera nenhuma linha.
          if (changed.length === 0) throw new Error('Só a dona pode mudar as configurações.')
        }
        return getSettings()
      }
    },

    categories: {
      async list() {
        const rows = await run<Parameters<typeof toCategory>[0][]>(
          sb.from('categories').select(categorySelect).order('position').order('name')
        )
        return rows.map(toCategory)
      },
      async create(name) {
        const valid = check(categoryNameSchema.safeParse(name))
        const row = await run<Parameters<typeof toCategory>[0]>(
          sb
            .from('categories')
            .insert({ name: valid, position: 999 })
            .select(categorySelect)
            .single()
        )
        return toCategory(row)
      },
      async rename(id, name) {
        const valid = check(categoryNameSchema.safeParse(name))
        const row = await run<Parameters<typeof toCategory>[0] | null>(
          sb
            .from('categories')
            .update({ name: valid })
            .eq('id', id)
            .select(categorySelect)
            .maybeSingle()
        )
        if (!row) throw new Error('Só a dona pode renomear categorias.')
        return toCategory(row)
      },
      async remove(id) {
        const gone = await run<{ id: string }[]>(
          sb.from('categories').delete().eq('id', id).select('id')
        )
        if (gone.length === 0) throw new Error('Só a dona pode excluir categorias.')
      }
    },

    products: {
      formOptions,

      async list() {
        const [rows, settings] = await Promise.all([
          run<ProductListRow[]>(
            sb.from('product_list').select('*').order('created_at', { ascending: false })
          ),
          getSettings()
        ])
        const now = new Date()
        return rows.map((r) => toListItem(r, settings, now))
      },

      get: getProduct,

      async save(input) {
        const data = check(productInputSchema.safeParse(input))
        const res = await run<{ id: string; removed_photos: PhotoFiles[] }>(
          sb.rpc('save_product', { payload: toSavePayload(data) })
        )
        // Arquivos só são apagados depois que o banco confirmou a gravação.
        if (res.removed_photos.length > 0) {
          await photos.remove(res.removed_photos).catch((e) => console.error(e))
        }
        return { id: res.id }
      },

      async duplicate(id) {
        const [original, options] = await Promise.all([getProduct(id), formOptions()])
        const sku = options.nextSku
        const skus = Object.fromEntries(
          original.variants.map((v) => [v.id, variantSku(sku, v.color, v.size)])
        )
        const copies = await photos.copy(original.photos)
        try {
          const newId = await run<string>(
            sb.rpc('duplicate_product', {
              p_id: id,
              p_sku: sku,
              p_variant_skus: skus,
              p_photos: copies
            })
          )
          return { id: newId }
        } catch (err) {
          await photos.remove(copies).catch(() => {})
          throw err
        }
      },

      async setArchived(id, archived) {
        await run(sb.rpc('set_product_archived', { p_id: id, p_archived: archived }))
      },

      async remove(id) {
        const files = await run<PhotoFiles[]>(sb.rpc('delete_product', { p_id: id }))
        if (files.length > 0) await photos.remove(files).catch((e) => console.error(e))
      }
    },

    sales: {
      async catalog() {
        return toSellCatalog(
          await run<SellProductRow[]>(
            sb.from('products').select(SELL_SELECT).eq('archived', false).order('name')
          )
        )
      },

      async register(payload) {
        const r = await run<{ id: string; number: number; total_cents: number }>(
          sb.rpc('register_sale', { payload })
        )
        return { id: r.id, number: Number(r.number), totalCents: Number(r.total_cents) }
      },

      async myDay() {
        const { data } = await sb.auth.getSession()
        const userId = data.session?.user.id
        if (!userId) return { count: 0, netCents: 0, byMethod: [] }
        const today = todaySP()
        const rows = await run<SummaryRow[]>(
          sb.rpc('sales_summary', { p_from: today, p_to: today })
        )
        return summarizeDay(rows, userId)
      },

      async list(from, to) {
        const [rows, names] = await Promise.all([
          run<SaleRow[]>(
            sb
              .from('sales')
              .select(SALE_SELECT)
              .gte('sold_on', from)
              .lte('sold_on', to)
              .order('created_at', { ascending: false })
              .limit(500)
          ),
          profileNames()
        ])
        return rows.map((r) => toSaleView(r, names))
      },

      async get(id) {
        const [row, names] = await Promise.all([
          run<SaleRow | null>(sb.from('sales').select(SALE_SELECT).eq('id', id).maybeSingle()),
          profileNames()
        ])
        if (!row) {
          throw new Error(
            'Venda não encontrada. Ela pode ser de outra vendedora ou ter mais de 30 dias.'
          )
        }
        return toSaleView(row, names)
      },

      async totals(from, to) {
        return periodTotals(await run(sb.rpc('sales_summary', { p_from: from, p_to: to })))
      },

      async cancel(id, reason) {
        await run(sb.rpc('cancel_sale', { p_sale: id, p_reason: reason }))
      },

      async forReturn(number) {
        return toSaleForReturn(
          await run<SaleForReturnRow>(sb.rpc('sale_for_return', { p_number: number }))
        )
      },

      async registerReturn(payload) {
        const r = await run<{
          number: number
          kind: 'troca' | 'devolucao'
          credit_cents: number
          refund_cents: number
          new_sale: { id: string; number: number; total_cents: number } | null
        }>(sb.rpc('register_return', { payload }))
        return {
          number: Number(r.number),
          kind: r.kind,
          creditCents: Number(r.credit_cents),
          refundCents: Number(r.refund_cents),
          newSale: r.new_sale
            ? {
                id: r.new_sale.id,
                number: Number(r.new_sale.number),
                totalCents: Number(r.new_sale.total_cents)
              }
            : null
        }
      }
    },

    customers: {
      async search(query) {
        if (query.trim().length < 3) return []
        return run<CustomerCard[]>(sb.rpc('search_customers', { p_query: query }))
      },

      async create(input) {
        const problem = customerProblem(input, Number(todaySP().slice(0, 4)))
        if (problem) throw new Error(problem)
        return run<CreateCustomerResult>(
          sb.rpc('create_customer', { payload: customerPayload(input) })
        )
      },

      async forSale(saleId) {
        return run<CustomerCard | null>(sb.rpc('sale_customer', { p_sale: saleId }))
      },

      async panel(from, to, idleDays) {
        return camelize<CustomersPanel>(
          await run(sb.rpc('customers_panel', { p_from: from, p_to: to, p_idle_days: idleDays }))
        )
      },

      async detail(id) {
        return camelize<CustomerDetail>(await run(sb.rpc('customer_detail', { p_id: id })))
      },

      async update(id, input) {
        const problem = customerProblem(input, Number(todaySP().slice(0, 4)))
        if (problem) throw new Error(problem)
        return run<CustomerCard>(
          sb.rpc('update_customer', { p_id: id, payload: customerPayload(input) })
        )
      },

      async anonymize(id) {
        await run(sb.rpc('anonymize_customer', { p_id: id }))
      }
    },

    movements: {
      async list(from, to) {
        const [rows, names] = await Promise.all([
          run<MovementRow[]>(
            sb
              .from('stock_movements')
              .select(MOVEMENT_SELECT)
              // Dias inteiros no horário de São Paulo (UTC−3, sem horário de verão).
              .gte('created_at', `${from}T00:00:00-03:00`)
              .lt('created_at', `${nextDay(to)}T00:00:00-03:00`)
              .order('created_at', { ascending: false })
              .limit(500)
          ),
          profileNames()
        ])
        return rows.map((m) => ({
          id: m.id,
          createdAt: m.created_at,
          type: m.type,
          quantity: m.quantity,
          balanceAfter: m.balance_after,
          reason: m.reason,
          productId: m.product_id,
          productName: m.product_name,
          sku: m.sku,
          color: m.color,
          size: m.size,
          saleId: m.sale_id,
          byName: m.created_by ? (names.get(m.created_by) ?? null) : null
        }))
      },

      async adjust(variantId, type, quantity, reason) {
        return run<number>(
          sb.rpc('adjust_stock', {
            p_variant: variantId,
            p_type: type,
            p_quantity: quantity,
            p_reason: reason
          })
        )
      }
    },

    dashboard: {
      async get() {
        return camelize<Dashboard>(await run(sb.rpc('dashboard')))
      }
    },

    finance: {
      async summary(from, to) {
        return camelize<FinanceSummary>(
          await run(sb.rpc('finance_summary', { p_from: from, p_to: to }))
        )
      }
    },

    reports: {
      async sales(from, to) {
        return camelize<SalesReport>(await run(sb.rpc('report_sales', { p_from: from, p_to: to })))
      },
      async stock() {
        return camelize<StockRow[]>(await run(sb.rpc('report_stock')))
      },
      async movements(from, to) {
        return camelize<MovementReportRow[]>(
          await run(sb.rpc('report_movements', { p_from: from, p_to: to }))
        )
      },
      async performance(from, to) {
        return camelize<PerformanceRow[]>(
          await run(sb.rpc('report_performance', { p_from: from, p_to: to }))
        )
      },
      async customers(from, to) {
        return camelize<CustomerReportRow[]>(
          await run(sb.rpc('report_customers', { p_from: from, p_to: to }))
        )
      }
    },

    expenses: {
      list: listExpenses,

      async save(input, id) {
        const row = toExpenseRow(input)
        await run(
          id ? sb.from('expenses').update(row).eq('id', id) : sb.from('expenses').insert(row)
        )
      },

      async remove(id) {
        await run(sb.from('expenses').delete().eq('id', id))
      },

      async repeatPrevious(month) {
        const prev = monthRange(previousMonth(month))
        const cur = monthRange(month)
        const [before, now] = await Promise.all([
          listExpenses(prev.from, prev.to),
          listExpenses(cur.from, cur.to)
        ])
        const plan = planRepeat(before, now, month)
        if (plan.add.length > 0) await run(sb.from('expenses').insert(plan.add.map(toExpenseRow)))
        return { added: plan.add.length, skipped: plan.skipped }
      }
    },

    fees: {
      list: listFees,

      async save(rows) {
        const key = (r: FeeRow): string => `${r.paymentMethod}:${r.installments}`
        const where = (r: FeeRow): { payment_method: string; installments: number } => ({
          payment_method: r.paymentMethod,
          installments: r.installments
        })
        const current = await listFees()
        const wanted = new Map(rows.map((r) => [key(r), r]))
        for (const old of current) {
          const next = wanted.get(key(old))
          if (!next) {
            await run(sb.from('payment_fees').delete().match(where(old)))
          } else if (next.rateBp !== old.rateBp) {
            await run(sb.from('payment_fees').update({ rate_bp: next.rateBp }).match(where(old)))
          }
        }
        const fresh = rows.filter((r) => !current.some((c) => key(c) === key(r)))
        if (fresh.length > 0) {
          await run(
            sb.from('payment_fees').insert(fresh.map((r) => ({ ...where(r), rate_bp: r.rateBp })))
          )
        }
      }
    },

    backup: {
      async get() {
        return run<Backup>(sb.rpc('export_backup'))
      },
      async autoStatus() {
        return run<AutoBackupStatus | null>(sb.rpc('auto_backup_status'))
      },
      async enableAuto() {
        const bytes = crypto.getRandomValues(new Uint8Array(32))
        const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
        await run(sb.rpc('set_auto_backup', { p_token: token }))
        return driveScript({ ...server, token })
      },
      async disableAuto() {
        await run(sb.rpc('set_auto_backup', { p_token: null }))
      }
    },

    users: {
      async list() {
        return run<Profile[]>(sb.from('profiles').select('id, name, role, active').order('name'))
      },

      async create(input) {
        const { error } = await sb.functions.invoke('criar-usuaria', { body: input })
        if (!error) return
        // A função responde { error: "mensagem em português" } dizendo o motivo.
        const ctx = (error as { context?: Response }).context
        let message = ''
        try {
          message = ((await ctx?.json()) as { error?: string } | undefined)?.error ?? ''
        } catch {
          /* resposta sem JSON */
        }
        console.error(error)
        throw new Error(message || friendlyDbError({ message: error.message }), { cause: error })
      },

      async setRole(id, role, active) {
        await run(sb.rpc('set_user_role', { p_user: id, p_role: role, p_active: active }))
      },

      async changeMyPassword(password) {
        const { error } = await sb.auth.updateUser({ password })
        if (!error) return
        console.error(error)
        throw new Error(
          /different from the old/i.test(error.message)
            ? 'A senha nova precisa ser diferente da atual.'
            : /least|weak|short/i.test(error.message)
              ? 'Senha fraca: use pelo menos 8 caracteres, com letras e números.'
              : friendlyDbError(error),
          { cause: error }
        )
      }
    }
  }
}
