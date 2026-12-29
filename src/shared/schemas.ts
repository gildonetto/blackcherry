/**
 * Validação de entrada: a tela usa para avisar na hora; a garantia final
 * são as regras do banco. Mensagens dizem o que fazer.
 */
import { z } from 'zod'
import { skuPart, variantSku } from './sku'
import { barcodeError, normalizeBarcode } from './barcode'

/** Caminho relativo de foto gerado pelo próprio app: impede apontar para outros arquivos. */
export const PHOTO_FILE_RE = /^(grandes|miniaturas)\/[0-9a-f-]{36}\.(webp|jpg)$/

export const photoRefSchema = z.object({
  file: z.string().regex(PHOTO_FILE_RE, 'Foto inválida. Remova-a e adicione de novo.'),
  thumb: z.string().regex(PHOTO_FILE_RE, 'Foto inválida. Remova-a e adicione de novo.')
})

const MAX_CENTS = 100_000_000 // R$ 1.000.000,00

const cents = (field: string): z.ZodNumber =>
  z
    .number({ error: `Informe o ${field}.` })
    .int(`O ${field} está em formato inválido.`)
    .min(0, `O ${field} não pode ser negativo.`)
    .max(MAX_CENTS, `O ${field} parece alto demais. Confira o valor.`)

// Tipo de retorno inferido de propósito: a cadeia transform/pipe do zod é longa de escrever.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
const text = (max: number, field: string) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, ' '))
    .pipe(z.string().max(max, `${field}: use no máximo ${max} caracteres.`))

export const variantInputSchema = z.object({
  color: text(40, 'Cor').pipe(z.string().min(1, 'Escreva o nome da cor.')),
  size: text(12, 'Tamanho')
    .transform((s) => s.toUpperCase())
    .pipe(z.string().min(1, 'Escreva o tamanho.')),
  quantity: z
    .number({ error: 'Informe a quantidade.' })
    .int('A quantidade deve ser um número inteiro.')
    .min(0, 'A quantidade não pode ser negativa.')
    .max(99_999, 'Quantidade alta demais. Confira o número.'),
  /** Quanto havia quando a tela abriu: o banco soma só a diferença ao estoque de agora. */
  baseQuantity: z.number().int().min(0).optional(),
  costCents: cents('custo'),
  priceCents: cents('preço de venda').min(1, 'Informe o preço de venda.'),
  /** Vazio: o banco gera um código interno (EAN-13 com prefixo 2). */
  barcode: z
    .string()
    .optional()
    .transform((s) => (s ? normalizeBarcode(s) : undefined))
    .superRefine((s, ctx) => {
      const err = s ? barcodeError(s) : null
      if (err) ctx.addIssue({ code: 'custom', message: err })
    })
})

export const productInputSchema = z
  .object({
    id: z.uuid().optional(),
    sku: text(30, 'Código')
      .transform((s) => s.toUpperCase())
      .pipe(
        z
          .string()
          .min(1, 'Informe o código (SKU) da peça.')
          .refine((s) => skuPart(s).length > 0, 'O código precisa ter letras ou números.')
      ),
    name: text(120, 'Nome').pipe(z.string().min(1, 'Escreva o nome da peça.')),
    description: z.string().max(2000, 'Descrição: use no máximo 2000 caracteres.').default(''),
    brand: text(60, 'Marca').default('Black Cherry'),
    categoryId: z.uuid().nullable(),
    variants: z
      .array(variantInputSchema)
      .min(1, 'Adicione pelo menos uma cor e um tamanho, com a quantidade.')
      .max(400, 'Combinações demais. Divida em mais de uma peça.'),
    /** A primeira foto é a principal. */
    photos: z.array(photoRefSchema).max(12, 'Use no máximo 12 fotos por peça.')
  })
  .superRefine((p, ctx) => {
    // Duas combinações que geram o mesmo código (ex.: "Off-white" e "Off white").
    const seen = new Map<string, string>()
    for (const v of p.variants) {
      const code = variantSku(p.sku, v.color, v.size)
      const label = `${v.color} / ${v.size}`
      const prev = seen.get(code)
      if (prev) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message:
            prev.toLowerCase() === label.toLowerCase()
              ? `A combinação ${label} aparece duas vezes.`
              : `As combinações “${prev}” e “${label}” ficariam com o mesmo código. Use nomes de cor diferentes.`
        })
        return
      }
      seen.set(code, label)
    }
  })

export type ProductInput = z.input<typeof productInputSchema>
export type ProductData = z.output<typeof productInputSchema>
export type VariantInput = z.input<typeof variantInputSchema>
export type PhotoRef = z.output<typeof photoRefSchema>

export const settingsPatchSchema = z
  .object({
    lowStockThreshold: z
      .number({ error: 'Informe um número.' })
      .int('Use um número inteiro.')
      .min(0, 'O limite não pode ser negativo.')
      .max(999, 'Use um número menor que 1000.'),
    staleDays: z
      .number({ error: 'Informe um número de dias.' })
      .int('Use um número inteiro de dias.')
      .min(1, 'Use pelo menos 1 dia.')
      .max(3650, 'Use no máximo 3650 dias (10 anos).')
  })
  .partial()
  .strict()

export const categoryNameSchema = z
  .string({ error: 'Escreva o nome da categoria.' })
  .transform((s) => s.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Escreva o nome da categoria.').max(60, 'Use um nome com até 60 letras.'))

/** Primeira mensagem de erro de uma validação zod, pronta para mostrar. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message || 'Alguma informação está incompleta. Confira os campos.'
}
