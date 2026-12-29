import { describe, expect, it } from 'vitest'
import {
  barcodeError,
  gs1CheckDigit,
  internalBarcode,
  isValidBarcode,
  normalizeBarcode
} from '@shared/barcode'

describe('código de barras', () => {
  it('dígito verificador GS1', () => {
    expect(gs1CheckDigit('789123456789')).toBe(5) // EAN-13 7891234567895
    expect(gs1CheckDigit('9638507')).toBe(4) // EAN-8 96385074
  })

  it('interno: EAN-13 com prefixo 2, sequencial e válido', () => {
    expect(internalBarcode(1)).toBe('2000000000015')
    expect(internalBarcode(1).startsWith('2')).toBe(true)
    expect(isValidBarcode(internalBarcode(123456))).toBe(true)
    expect(() => internalBarcode(0)).toThrow()
  })

  it('aceita códigos de fornecedor válidos e recusa erros de leitura', () => {
    expect(isValidBarcode('7891234567895')).toBe(true)
    expect(isValidBarcode('96385074')).toBe(true)
    expect(isValidBarcode('7891234567890')).toBe(false) // verificador errado
    expect(isValidBarcode('12345')).toBe(false)
    expect(normalizeBarcode(' 789-1234 567895 ')).toBe('7891234567895')
  })

  it('mensagens simples', () => {
    expect(barcodeError('')).toBeNull()
    expect(barcodeError('78912345678ab')).toBe('O código de barras deve ter só números.')
    expect(barcodeError('123')).toMatch(/8, 12, 13 ou 14/)
    expect(barcodeError('7891234567890')).toMatch(/não confere/)
    expect(barcodeError('789 1234 567895')).toBeNull()
  })
})
