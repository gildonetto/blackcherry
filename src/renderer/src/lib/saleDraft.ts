import { emptySaleForm, type CartLine, type SaleForm } from '@shared/sale'
import type { SaleView } from '@shared/history'

/**
 * Venda em andamento guardada neste aparelho, por usuária. `requestId` identifica o
 * envio: se a internet cair na hora de confirmar, tentar de novo não registra duas vezes.
 */
export type SaleDraft = { cart: CartLine[]; form: SaleForm; requestId: string }

export const newRequestId = (): string => crypto.randomUUID()

export const draftKey = (userId: string): string => `bc:venda:${userId}`

export function loadDraft(userId: string): SaleDraft {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(userId)) ?? 'null') as SaleDraft | null
    if (d && Array.isArray(d.cart) && d.form) {
      return {
        cart: d.cart,
        form: { ...emptySaleForm(), ...d.form },
        requestId: d.requestId ?? newRequestId()
      }
    }
  } catch {
    /* rascunho estragado: começa do zero */
  }
  return { cart: [], form: emptySaleForm(), requestId: newRequestId() }
}

export function hasDraft(userId: string): boolean {
  return loadDraft(userId).cart.length > 0
}

export function saveDraft(userId: string, draft: SaleDraft): void {
  if (draft.cart.length === 0 && draft.form.paymentMethod === null) {
    localStorage.removeItem(draftKey(userId))
  } else {
    localStorage.setItem(
      draftKey(userId),
      JSON.stringify({
        cart: draft.cart,
        requestId: draft.requestId,
        form: {
          ...draft.form,
          receivedCents: 0,
          // No aparelho fica só o nome e o id da cliente, nunca o WhatsApp.
          customer: draft.form.customer && { ...draft.form.customer, whatsapp: null }
        }
      })
    )
  }
}

/**
 * "Corrigir venda": a venda cancelada volta para a tela de venda, igualzinha,
 * para a dona ajustar e registrar de novo. Estoque e preços são conferidos
 * quando a tela abrir (refreshCart).
 */
export function draftFromSale(sale: SaleView, today: string): SaleDraft {
  return {
    cart: sale.items
      .filter((i) => i.variantId && i.productId)
      .map((i) => ({
        variantId: i.variantId!,
        productId: i.productId!,
        productName: i.productName,
        color: i.color,
        size: i.size,
        sku: i.sku,
        thumb: null,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        catalogPriceCents: i.unitPriceCents,
        available: i.quantity,
        keepPrice: true
      })),
    requestId: newRequestId(),
    form: {
      ...emptySaleForm(),
      discount: { mode: 'valor', cents: sale.discountCents },
      paymentMethod: sale.paymentMethod,
      installments: sale.installments,
      channel: sale.channel,
      // Só o nome e o id: o WhatsApp não precisa ficar guardado no aparelho.
      customer:
        sale.customerId && sale.customerName
          ? {
              id: sale.customerId,
              name: sale.customerName,
              whatsapp: null,
              masked: true,
              anonymized: false
            }
          : null,
      notes: sale.notes ?? '',
      soldOn: sale.soldOn === today ? '' : sale.soldOn
    }
  }
}
