/**
 * Código de barras por variação.
 *  - Interno: EAN-13 com prefixo 2 (faixa reservada para uso interno da loja,
 *    nunca colide com produto de fornecedor): 2 + 11 dígitos sequenciais + dígito verificador.
 *  - Do fornecedor: aceita EAN-8, UPC-A (12), EAN-13 e GTIN-14, desde que o
 *    dígito verificador confira (pega erro de digitação ou leitura).
 * A mesma regra existe no banco (função ean_check_digit) — os testes conferem as duas.
 */

/** Dígito verificador GS1 para os dígitos informados (sem o verificador). */
export function gs1CheckDigit(body: string): number {
  let sum = 0
  // Da direita para a esquerda, pesos 3, 1, 3, 1…
  for (let i = 0; i < body.length; i++) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48
    sum += digit * (i % 2 === 0 ? 3 : 1)
  }
  return (10 - (sum % 10)) % 10
}

export function isValidBarcode(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false
  return gs1CheckDigit(code.slice(0, -1)) === Number(code.at(-1))
}

/** EAN-13 interno a partir de um número sequencial (1, 2, 3…). */
export function internalBarcode(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 99_999_999_999) {
    throw new Error('Sequência de código de barras fora da faixa.')
  }
  const body = '2' + String(seq).padStart(11, '0')
  return body + gs1CheckDigit(body)
}

/** Limpa o que veio do leitor ou da digitação (espaços, hífens). */
export function normalizeBarcode(input: string): string {
  return input.replace(/[\s-]/g, '')
}

export function barcodeError(input: string): string | null {
  const code = normalizeBarcode(input)
  if (code === '') return null
  if (!/^\d+$/.test(code)) return 'O código de barras deve ter só números.'
  if (![8, 12, 13, 14].includes(code.length)) {
    return 'O código de barras deve ter 8, 12, 13 ou 14 números.'
  }
  if (!isValidBarcode(code)) return 'Esse código de barras não confere. Leia ou digite de novo.'
  return null
}
