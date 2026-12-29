import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySaleForm, type CartLine } from '@shared/sale'
import type { SaleView } from '@shared/history'
import {
  draftFromSale,
  draftKey,
  hasDraft,
  loadDraft,
  saveDraft
} from '../src/renderer/src/lib/saleDraft'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  })
})

const line: CartLine = {
  variantId: 'v1',
  productId: 'p1',
  productName: 'Legging Aurora',
  color: 'Preto',
  size: 'P',
  sku: 'BC0001-PRETO-P',
  thumb: null,
  quantity: 1,
  unitPriceCents: 12990,
  catalogPriceCents: 12990,
  available: 3
}
const form = { ...emptySaleForm(), paymentMethod: 'pix' as const }

describe('venda guardada no aparelho', () => {
  it('fechar e abrir o app mantém a mesma chave de envio (não registra duas vezes)', () => {
    saveDraft('u1', { cart: [line], form, requestId: 'chave-1' })
    expect(loadDraft('u1')).toMatchObject({ cart: [line], requestId: 'chave-1' })
    expect(hasDraft('u1')).toBe(true)
    expect(hasDraft('u2')).toBe(false)
  })

  it('rascunho antigo, vazio ou estragado ganha uma chave nova', () => {
    store.set(draftKey('u1'), JSON.stringify({ cart: [line], form }))
    expect(loadDraft('u1').requestId).toMatch(/^[0-9a-f-]{36}$/)
    store.set(draftKey('u1'), '{estragado')
    const a = loadDraft('u1')
    expect(a.cart).toEqual([])
    expect(a.requestId).not.toBe(loadDraft('u1').requestId)
  })

  it('o WhatsApp da cliente não fica no aparelho', () => {
    const customer = {
      id: 'c1',
      name: 'Ana',
      whatsapp: '11987654321',
      masked: false,
      anonymized: false
    }
    saveDraft('u1', { cart: [line], form: { ...form, customer }, requestId: 'x' })
    expect(store.get(draftKey('u1'))).not.toContain('11987654321')
    expect(loadDraft('u1').form.customer).toMatchObject({ id: 'c1', name: 'Ana', whatsapp: null })
  })

  it('corrigir venda: mesmas peças, preço da venda guardado e chave nova', () => {
    const sale = {
      items: [
        {
          id: 'i1',
          productId: 'p1',
          variantId: 'v1',
          productName: 'Legging Aurora',
          sku: 'BC0001-PRETO-P',
          color: 'Preto',
          size: 'P',
          quantity: 2,
          unitPriceCents: 9900,
          returned: 0
        }
      ],
      discountCents: 500,
      paymentMethod: 'credito',
      installments: 3,
      channel: 'whatsapp',
      customerId: null,
      customerName: null,
      notes: null,
      soldOn: '2026-12-20'
    } as unknown as SaleView
    const d = draftFromSale(sale, '2026-12-24')
    expect(d.cart).toMatchObject([{ quantity: 2, unitPriceCents: 9900, keepPrice: true }])
    expect(d.form).toMatchObject({ installments: 3, channel: 'whatsapp', soldOn: '2026-12-20' })
    expect(d.requestId).not.toBe(draftFromSale(sale, '2026-12-24').requestId)
  })
})
