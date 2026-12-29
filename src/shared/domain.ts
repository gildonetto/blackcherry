/** Vocabulário do negócio, compartilhado entre a interface, o banco e os testes. */

export const DEFAULT_SIZES = ['PP', 'P', 'M', 'G', 'GG'] as const

export const PAYMENT_METHODS = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  credito: 'Cartão de crédito',
  debito: 'Cartão de débito',
  outro: 'Outro'
} as const
export type PaymentMethod = keyof typeof PAYMENT_METHODS

export const MOVEMENT_TYPES = {
  entrada: 'Entrada',
  reposicao: 'Reposição',
  venda: 'Venda',
  devolucao: 'Devolução',
  cancelamento: 'Venda cancelada',
  correcao: 'Correção de venda',
  ajuste: 'Ajuste manual',
  avaria_perda: 'Avaria ou perda'
} as const
export type MovementType = keyof typeof MOVEMENT_TYPES

/** Movimentações que ela pode lançar à mão (as demais nascem de vendas). */
export const MANUAL_MOVEMENT_TYPES = ['reposicao', 'devolucao', 'ajuste', 'avaria_perda'] as const
export type ManualMovementType = (typeof MANUAL_MOVEMENT_TYPES)[number]

export type StockStatus = 'disponivel' | 'baixo' | 'esgotado' | 'arquivado'

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  disponivel: 'Disponível',
  baixo: 'Estoque baixo',
  esgotado: 'Esgotado',
  arquivado: 'Arquivado'
}

export interface Settings {
  /** Variação com quantidade entre 1 e este número é "estoque baixo". */
  lowStockThreshold: number
  /** Peça com estoque e sem venda há este número de dias é "parada". */
  staleDays: number
}

export type Role = 'dona' | 'vendedora'

export const ROLE_LABEL: Record<Role, string> = { dona: 'Dona', vendedora: 'Vendedora' }

/** Quem está usando o app. Ids são uuid (texto). */
export interface Profile {
  id: string
  name: string
  role: Role
  active: boolean
}

export interface Category {
  id: string
  name: string
  productCount: number
}

/** Sugestões de cores ao cadastrar (somadas às cores já usadas em outras peças). */
export const DEFAULT_COLORS = [
  'Preto',
  'Branco',
  'Off-white',
  'Cereja',
  'Vinho',
  'Bordô',
  'Nude',
  'Cinza',
  'Chumbo',
  'Azul Marinho',
  'Verde Militar',
  'Rosa',
  'Marrom'
] as const

export interface PhotoFiles {
  /** Caminhos das fotos (pasta do app hoje; Supabase Storage a partir da parte 3). */
  file: string
  thumb: string
}

export interface VariantDetail {
  id: string
  color: string
  size: string
  sku: string
  barcode: string
  quantity: number
  /** null para quem não pode ver custos (vendedora). */
  costCents: number | null
  priceCents: number
  /** Já apareceu em alguma venda: não pode ser removida do cadastro. */
  hasSales: boolean
  status: StockStatus
}

export interface ProductDetail {
  id: string
  sku: string
  name: string
  description: string
  brand: string
  categoryId: string | null
  categoryName: string | null
  archived: boolean
  createdAt: string
  updatedAt: string
  photos: PhotoFiles[]
  variants: VariantDetail[]
  totalQuantity: number
  status: StockStatus
  hasSales: boolean
}

export interface ProductListItem {
  id: string
  sku: string
  name: string
  categoryId: string | null
  categoryName: string | null
  thumb: string | null
  totalQuantity: number
  minPriceCents: number
  maxPriceCents: number
  /** Estoque atual × custo (null para quem não vê custos) / × preço de venda. */
  stockCostCents: number | null
  stockValueCents: number
  /** Cores na ordem do cadastro, sem repetir. */
  colors: string[]
  /** Tamanhos que têm pelo menos uma peça em estoque. */
  sizesInStock: string[]
  /** Cores e tamanhos no limite de estoque baixo ou zerados, dos que têm menos para os que têm mais. */
  lowVariants: { color: string; size: string; quantity: number }[]
  variantSkus: string[]
  archived: boolean
  status: StockStatus
  /** Com estoque e sem vender há mais de "staleDays" dias. */
  stale: boolean
  /** Data (AAAA-MM-DD) da última venda concluída, ou null. */
  lastSoldOn: string | null
  createdAt: string
}

/** Resultado de importar fotos: as que deram certo e mensagens das que falharam. */
export interface PhotoImportResult {
  photos: PhotoFiles[]
  errors: string[]
}

export interface ProductFormOptions {
  nextSku: string
  colors: string[]
  sizes: string[]
}
