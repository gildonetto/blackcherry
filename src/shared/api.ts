/**
 * Contratos que as telas usam. As telas nunca falam SQL nem sabem de onde
 * vêm os dados:
 *  - DataApi: peças, categorias, configurações, vendas, movimentações e usuárias (src/renderer/src/lib/data/supabaseApi.ts).
 *  - PhotoApi: fotos no Supabase Storage (src/renderer/src/lib/photos/storage.ts).
 */
import type {
  Category,
  ManualMovementType,
  Profile,
  Role,
  PhotoFiles,
  PhotoImportResult,
  ProductDetail,
  ProductFormOptions,
  ProductListItem,
  Settings
} from './domain'
import type { ProductInput } from './schemas'
import type { DaySummary, SellProduct } from './sale'
import type { FeeRow, MovementView, PeriodTotals, SaleView } from './history'
import type { SaleForReturn } from './returns'
import type { AutoBackupStatus, Backup } from './backup'
import type { Dashboard, FinanceSummary } from './dashboard'
import type { Expense, ExpenseInput } from './finance'
import type {
  CustomerReportRow,
  MovementRow,
  PerformanceRow,
  SalesReport,
  StockRow
} from './reports'
import type {
  CreateCustomerResult,
  CustomerCard,
  CustomerDetail,
  CustomerInput,
  CustomersPanel
} from './customers'

export interface RegisteredReturn {
  number: number
  kind: 'troca' | 'devolucao'
  creditCents: number
  refundCents: number
  newSale: RegisteredSale | null
}

export interface NewUserInput {
  name: string
  email: string
  password: string
}

export interface RegisteredSale {
  id: string
  number: number
  totalCents: number
}

export interface DataApi {
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
  }
  categories: {
    list(): Promise<Category[]>
    create(name: string): Promise<Category>
    rename(id: string, name: string): Promise<Category>
    remove(id: string): Promise<void>
  }
  products: {
    formOptions(): Promise<ProductFormOptions>
    list(): Promise<ProductListItem[]>
    get(id: string): Promise<ProductDetail>
    save(input: ProductInput): Promise<{ id: string }>
    duplicate(id: string): Promise<{ id: string }>
    setArchived(id: string, archived: boolean): Promise<void>
    remove(id: string): Promise<void>
  }
  sales: {
    /** Peças não arquivadas, com variações, estoque e preço (para a tela de venda). */
    catalog(): Promise<SellProduct[]>
    /** Registra a venda (payload de toSalePayload). */
    register(payload: Record<string, unknown>): Promise<RegisteredSale>
    /** Vendas de hoje de quem está usando (caixa do dia). */
    myDay(): Promise<DaySummary>
    /** Vendas do período (a vendedora recebe só as dela, até 30 dias). Datas AAAA-MM-DD. */
    list(from: string, to: string): Promise<SaleView[]>
    get(id: string): Promise<SaleView>
    totals(from: string, to: string): Promise<PeriodTotals>
    cancel(id: string, reason: string): Promise<void>
    /** Venda pelo número, para troca/devolução. */
    forReturn(number: number): Promise<SaleForReturn>
    registerReturn(payload: Record<string, unknown>): Promise<RegisteredReturn>
  }
  /** Clientes. A vendedora busca e cadastra, mas recebe o WhatsApp mascarado. */
  customers: {
    /** 3+ letras ou números; no máximo 8 resultados. */
    search(query: string): Promise<CustomerCard[]>
    /** Cadastro rápido. Se o WhatsApp já existe, devolve a cliente que já existe. */
    create(input: CustomerInput): Promise<CreateCustomerResult>
    /** Cliente de uma venda que a pessoa pode ver (null se não tem). */
    forSale(saleId: string): Promise<CustomerCard | null>
    /** Só a dona. Período AAAA-MM-DD; sumidas = sem comprar há mais de idleDays. */
    panel(from: string, to: string, idleDays: number): Promise<CustomersPanel>
    /** Só a dona. */
    detail(id: string): Promise<CustomerDetail>
    /** Só a dona. */
    update(id: string, input: CustomerInput): Promise<CustomerCard>
    /** Só a dona. Apaga os dados pessoais (LGPD); as vendas ficam. */
    anonymize(id: string): Promise<void>
  }
  movements: {
    list(from: string, to: string): Promise<MovementView[]>
    /** Só a dona. Em "ajuste", quantity é o NOVO total contado. */
    adjust(
      variantId: string,
      type: ManualMovementType,
      quantity: number,
      reason: string
    ): Promise<number>
  }
  /** Início: a vendedora recebe só as vendas dela e o que está acabando. */
  dashboard: {
    get(): Promise<Dashboard>
  }
  finance: {
    /** Só a dona. Datas AAAA-MM-DD. */
    summary(from: string, to: string): Promise<FinanceSummary>
  }
  /** Relatórios para exportar. Só a dona. Datas AAAA-MM-DD, no horário de São Paulo. */
  reports: {
    sales(from: string, to: string): Promise<SalesReport>
    stock(): Promise<StockRow[]>
    movements(from: string, to: string): Promise<MovementRow[]>
    performance(from: string, to: string): Promise<PerformanceRow[]>
    /** Clientes não apagadas, com WhatsApp completo (dado pessoal). */
    customers(from: string, to: string): Promise<CustomerReportRow[]>
  }
  /** Só a dona. */
  expenses: {
    list(from: string, to: string): Promise<Expense[]>
    save(input: ExpenseInput, id?: string): Promise<void>
    remove(id: string): Promise<void>
    /** Copia as do mês anterior para `month` (AAAA-MM), sem duplicar. */
    repeatPrevious(month: string): Promise<{ added: number; skipped: number }>
  }
  fees: {
    list(): Promise<FeeRow[]>
    /** Grava a tabela inteira de taxas (linhas ausentes são apagadas). */
    save(rows: FeeRow[]): Promise<void>
  }
  /** Só a dona: todas as tabelas, para guardar fora da nuvem. */
  backup: {
    get(): Promise<Backup>
    /** null = backup automático desligado. */
    autoStatus(): Promise<AutoBackupStatus | null>
    /** Liga (ou troca a chave) e devolve o script para colar no Google. */
    enableAuto(): Promise<string>
    disableAuto(): Promise<void>
  }
  users: {
    list(): Promise<Profile[]>
    /** Cria o login (pela função criar-usuaria no servidor). Entra como vendedora. */
    create(input: NewUserInput): Promise<void>
    setRole(id: string, role: Role, active: boolean): Promise<void>
    changeMyPassword(password: string): Promise<void>
  }
}

export interface PhotoApi {
  /** Prepara (gira, reduz, comprime) e envia as fotos escolhidas ou arrastadas. */
  upload(files: File[]): Promise<PhotoImportResult>
  /** Das fotos informadas, as que ainda existem (ex.: ao recuperar um rascunho). */
  existing(photos: PhotoFiles[]): Promise<PhotoFiles[]>
  /** Cópias independentes das fotos (ao duplicar uma peça). */
  copy(photos: PhotoFiles[]): Promise<PhotoFiles[]>
  /** Apaga do Storage fotos que deixaram de ser usadas. */
  remove(photos: PhotoFiles[]): Promise<void>
  /** Apaga fotos de cadastros abandonados (só a dona); devolve quantas. */
  cleanupOrphans(): Promise<number>
}

export type Api = DataApi & { photos: PhotoApi }
